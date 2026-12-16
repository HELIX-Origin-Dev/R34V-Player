/**
 * DownloadManager — offline MP4 queue over the auth session fetch.
 *
 * Behaviour (revived from the previous implementation, queue QoL completed):
 *  - Concurrency from settings (`maxConcurrentDownloads`), newest-first
 *    queue, progress events throttled to ~400 ms ticks with speed/ETA.
 *  - Downloads land as `<dest>.part` and rename atomically on completion;
 *    pauses and restarts **resume** by Range from the partial size, and a
 *    `200` answer to a resumed request restarts the file cleanly.
 *  - `403`/`410` (expired rendition tokens) resolve a fresh URL once via
 *    the same resolver the stream proxy uses, then continue.
 *  - The queue **persists** in `library.json` (structural changes only —
 *    progress ticks never touch disk): queued jobs resume after a restart,
 *    paused jobs stay paused, finished jobs remain as history until
 *    cleared. Interrupted `downloading` jobs restart as `queued`.
 *  - Completion writes an `OfflineVideoItem` record (poster fetched
 *    best-effort), played back over `r34v-media://local/<videoId>` and
 *    `r34v-media://poster/<videoId>` with Range support.
 *  - Deletion is guarded: only files inside the configured downloads
 *    directory can be unlinked (a tampered library record must never
 *    become an arbitrary-file-delete primitive).
 *
 * Threading: all I/O is async (libuv); no CPU-heavy work runs here.
 */
import crypto from 'node:crypto';
import fs from 'node:fs';
import fsp from 'node:fs/promises';
import path from 'node:path';
import { Readable } from 'node:stream';
import { portableFileName } from '../platform';
import { SITE_BASE_URL } from '../../shared/adblockRules';
import { parseHttpRange } from '../../shared/format';
import type {
  AppSettings,
  DownloadStatus,
  DownloadTask,
  EnqueueDownloadRequest,
  OfflineVideoItem,
} from '../../shared/types';
import type { FreshUrlResolver, StreamFetcher } from './streamProxy';
import { DOWNLOAD_TASK_LIMIT, type LocalStore } from './store';

/** The slice of LocalStore the manager needs (LocalStore satisfies it). */
export interface DownloadStoreLike {
  getSettings(): AppSettings;
  getOfflineLibrary(): OfflineVideoItem[];
  upsertOfflineVideo(item: OfflineVideoItem): OfflineVideoItem[];
  removeOfflineVideo(videoId: number): OfflineVideoItem[];
  getDownloadTasks(): DownloadTask[];
  setDownloadTasks(tasks: DownloadTask[]): DownloadTask[];
}

type Assert<T extends true> = T;
export type StoreSatisfiesDownloadStore = Assert<LocalStore extends DownloadStoreLike ? true : false>;

export interface DownloadManagerDeps {
  /** Full User-Agent (Chrome base + dynamic app name/version token). */
  userAgent: string;
  store: DownloadStoreLike;
  fetcher: StreamFetcher;
  resolveFreshUrl: FreshUrlResolver;
  /** Fires with the full task list on progress ticks and structural changes. */
  onProgress?: (tasks: DownloadTask[]) => void;
}

const PROGRESS_TICK_MS = 400;

export class DownloadManager {
  private readonly deps: DownloadManagerDeps;
  private tasks: DownloadTask[] = [];
  private readonly controllers = new Map<string, AbortController>();
  /** Enqueue payloads for tasks created this session (records already carry
   *  title/tags/etc for completion; kept for parity with the old design). */
  private readonly reqMeta = new Map<string, EnqueueDownloadRequest>();

  constructor(deps: DownloadManagerDeps) {
    this.deps = deps;
  }

  /**
   * Restore the persisted queue: interrupted downloads requeue (resuming
   * from `.part`), paused stay paused, then pump. Call once at startup.
   */
  init(): void {
    const restored = this.deps.store.getDownloadTasks().map((t) =>
      t.status === 'downloading' ? { ...t, status: 'queued' as const, speedBps: 0, etaSeconds: 0 } : t
    );
    this.tasks = restored;
    this.pumpQueue();
  }

  // ── queries ─────────────────────────────────────────────────────────────

  getTasks(): DownloadTask[] {
    return [...this.tasks];
  }

  getOfflineLibrary(): OfflineVideoItem[] {
    return this.deps.store.getOfflineLibrary();
  }

  getTask(taskId: string): DownloadTask | undefined {
    return this.tasks.find((t) => t.id === taskId);
  }

  // ── emission / persistence ──────────────────────────────────────────────

  private emit(): void {
    this.deps.onProgress?.([...this.tasks]);
  }

  /** Structural-change emission: broadcast + persist the queue snapshot. */
  private emitStructural(): void {
    this.deps.store.setDownloadTasks(this.tasks);
    this.emit();
  }

  // ── commands ────────────────────────────────────────────────────────────

  enqueue(req: EnqueueDownloadRequest): DownloadTask {
    const existing = this.tasks.find(
      (t) =>
        t.videoId === req.videoId &&
        t.qualityLabel === req.qualityLabel &&
        (t.status === 'queued' || t.status === 'downloading' || t.status === 'paused')
    );
    if (existing) return existing;

    const downloadsDir = this.deps.store.getSettings().downloadsDir;
    const baseName = portableFileName(`${req.videoId}_${req.title}_${req.qualityLabel}`) || `video-${req.videoId}`;
    const fileName = `${baseName}.mp4`;
    const task: DownloadTask = {
      id: crypto.randomUUID(),
      videoId: req.videoId,
      title: req.title,
      qualityLabel: req.qualityLabel,
      url: req.url,
      pageUrl: req.pageUrl,
      thumbUrl: req.thumbUrl,
      fileName,
      destPath: path.join(downloadsDir, fileName),
      status: 'queued',
      receivedBytes: 0,
      totalBytes: 0,
      speedBps: 0,
      etaSeconds: 0,
      createdAt: Date.now(),
    };
    this.reqMeta.set(task.id, req);
    this.tasks = [task, ...this.tasks].slice(0, DOWNLOAD_TASK_LIMIT);
    this.emitStructural();
    this.pumpQueue();
    return task;
  }

  /** Pause: abort the transfer but keep the `.part` for a Range resume. */
  pause(taskId: string): void {
    const task = this.tasks.find((t) => t.id === taskId);
    if (!task) return;
    if (task.status === 'downloading') {
      this.controllers.get(taskId)?.abort();
      task.status = 'paused';
      task.speedBps = 0;
      task.etaSeconds = 0;
      this.emitStructural();
    } else if (task.status === 'queued') {
      task.status = 'paused';
      this.emitStructural();
    }
  }

  resume(taskId: string): void {
    const task = this.tasks.find((t) => t.id === taskId);
    if (!task || task.status !== 'paused') return;
    task.status = 'queued';
    task.error = undefined;
    this.emitStructural();
    this.pumpQueue();
  }

  /** Cancel: abort and discard the partial file. */
  cancel(taskId: string): void {
    const task = this.tasks.find((t) => t.id === taskId);
    if (!task) return;
    this.controllers.get(taskId)?.abort();
    if (task.status === 'queued' || task.status === 'downloading' || task.status === 'paused') {
      task.status = 'cancelled';
      task.speedBps = 0;
      task.etaSeconds = 0;
      void fsp.unlink(`${task.destPath}.part`).catch(() => undefined);
      this.emitStructural();
    }
    this.pumpQueue();
  }

  retry(taskId: string): void {
    const task = this.tasks.find((t) => t.id === taskId);
    if (!task || task.status === 'downloading' || task.status === 'queued') return;
    task.status = 'queued';
    task.error = undefined;
    task.speedBps = 0;
    task.etaSeconds = 0;
    this.emitStructural();
    this.pumpQueue();
  }

  /** Remove one job from the list (aborts if active, discards `.part`). */
  remove(taskId: string): void {
    const task = this.tasks.find((t) => t.id === taskId);
    if (!task) return;
    this.controllers.get(taskId)?.abort();
    void fsp.unlink(`${task.destPath}.part`).catch(() => undefined);
    this.tasks = this.tasks.filter((t) => t.id !== taskId);
    this.reqMeta.delete(taskId);
    this.emitStructural();
    this.pumpQueue();
  }

  /** Drop completed/failed/cancelled jobs from the list (offline records stay). */
  clearFinished(): void {
    this.tasks = this.tasks.filter(
      (t) => t.status === 'queued' || t.status === 'downloading' || t.status === 'paused'
    );
    this.emitStructural();
  }

  async deleteOfflineVideo(videoId: number): Promise<OfflineVideoItem[]> {
    const target = this.deps.store.getOfflineLibrary().find((i) => i.videoId === videoId);
    if (target) {
      await this.deleteOwnedFile(target.filePath);
      if (target.posterPath) await this.deleteOwnedFile(target.posterPath);
    }
    return this.deps.store.removeOfflineVideo(videoId);
  }

  /** Abort everything (app quit). Partial files stay for resume. */
  cleanup(): void {
    for (const controller of this.controllers.values()) controller.abort();
  }

  // ── queue engine ────────────────────────────────────────────────────────

  private pumpQueue(): void {
    const limit = Math.max(1, this.deps.store.getSettings().maxConcurrentDownloads || 2);
    const active = this.tasks.filter((t) => t.status === 'downloading').length;
    const slots = limit - active;
    if (slots <= 0) return;
    for (const task of this.tasks.filter((t) => t.status === 'queued').slice(0, slots)) {
      void this.runTask(task);
    }
  }

  private async runTask(task: DownloadTask): Promise<void> {
    const controller = new AbortController();
    this.controllers.set(task.id, controller);
    task.status = 'downloading';
    this.emit();
    const partPath = `${task.destPath}.part`;

    try {
      await fsp.mkdir(path.dirname(task.destPath), { recursive: true });

      // Resume offset from any surviving partial file.
      let offset = 0;
      const partStat = await fsp.stat(partPath).catch(() => null);
      if (partStat && partStat.size > 0) offset = partStat.size;
      task.receivedBytes = offset;

      const headers = (): Record<string, string> => ({
        'User-Agent': this.deps.userAgent,
        Referer: task.pageUrl || `${SITE_BASE_URL}/`,
        ...(offset > 0 ? { Range: `bytes=${offset}-` } : {}),
      });

      let downloadUrl = task.url;
      let res = await this.deps.fetcher(downloadUrl, { headers: headers(), signal: controller.signal });

      if (res.status === 403 || res.status === 410) {
        const fresh = await this.deps.resolveFreshUrl(task.videoId, task.qualityLabel, task.pageUrl);
        if (fresh) {
          downloadUrl = fresh;
          task.url = fresh;
          res = await this.deps.fetcher(downloadUrl, { headers: headers(), signal: controller.signal });
        }
      }

      if (!res.ok || !res.body) {
        throw new Error(`HTTP ${res.status} downloading video`);
      }

      if (res.status === 200 && offset > 0) {
        // Upstream ignored Range — restart from zero.
        offset = 0;
        task.receivedBytes = 0;
        await fsp.unlink(partPath).catch(() => undefined);
      }

      const contentRange = res.headers.get('content-range');
      const rangeTotal = contentRange ? Number.parseInt(contentRange.split('/')[1] || '0', 10) : 0;
      const contentLen = Number.parseInt(res.headers.get('content-length') || '0', 10);
      task.totalBytes =
        rangeTotal > 0 ? rangeTotal : contentLen > 0 ? offset + contentLen : task.totalBytes;

      const out = fs.createWriteStream(partPath, { flags: offset > 0 ? 'a' : 'w' });
      let lastTick = Date.now();
      let bytesSinceTick = 0;

      try {
        for await (const chunk of res.body) {
          if (controller.signal.aborted) break;
          if (!chunk || chunk.byteLength === 0) continue;
          const buf = Buffer.from(chunk);
          if (!out.write(buf)) {
            await new Promise<void>((r) => out.once('drain', () => r()));
          }
          task.receivedBytes += buf.byteLength;
          bytesSinceTick += buf.byteLength;
          const now = Date.now();
          if (now - lastTick >= PROGRESS_TICK_MS) {
            const dt = (now - lastTick) / 1000;
            task.speedBps = Math.round(bytesSinceTick / dt);
            task.etaSeconds =
              task.totalBytes > task.receivedBytes && task.speedBps > 0
                ? Math.max(0, Math.round((task.totalBytes - task.receivedBytes) / task.speedBps))
                : 0;
            lastTick = now;
            bytesSinceTick = 0;
            this.emit();
          }
        }
      } finally {
        await new Promise<void>((resolve) => out.end(() => resolve()));
      }

      if (controller.signal.aborted) {
        // pause()/cancel() already set the status. Pause keeps the partial
        // for a Range resume; cancel discards it (now safe: writer closed).
        const readStatus = (): DownloadStatus => task.status;
        const statusNow = readStatus();
        const wasCancelled = statusNow === 'cancelled';
        if (statusNow === 'downloading') task.status = 'paused';
        if (wasCancelled) {
          await fsp.unlink(partPath).catch(() => undefined);
        }
        this.emitStructural();
        return;
      }

      await fsp.rename(partPath, task.destPath);
      const stat = await fsp.stat(task.destPath);
      task.receivedBytes = stat.size;
      task.totalBytes = stat.size;
      task.speedBps = 0;
      task.etaSeconds = 0;
      task.status = 'completed';
      task.error = undefined;

      const posterPath = await this.downloadPoster(task);
      const meta = this.reqMeta.get(task.id);
      this.deps.store.upsertOfflineVideo({
        videoId: task.videoId,
        title: task.title,
        pageUrl: task.pageUrl,
        filePath: task.destPath,
        mediaUrl: `r34v-media://local/${task.videoId}`,
        posterPath,
        posterUrl: posterPath ? `r34v-media://poster/${task.videoId}` : task.thumbUrl,
        qualityLabel: task.qualityLabel,
        fileSizeBytes: stat.size,
        durationSec: meta?.durationSec ?? 0,
        durationText: meta?.durationText ?? '',
        tags: meta?.tags ?? [],
        categories: meta?.categories ?? [],
        models: meta?.models ?? [],
        downloadedAt: Date.now(),
      });
      this.emitStructural();
    } catch (err) {
      if (controller.signal.aborted) {
        if (task.status === 'downloading') task.status = 'paused';
      } else {
        task.status = 'failed';
        task.error = err instanceof Error ? err.message : String(err);
        await fsp.unlink(partPath).catch(() => undefined);
      }
      task.speedBps = 0;
      task.etaSeconds = 0;
      this.emitStructural();
    } finally {
      this.controllers.delete(task.id);
      this.pumpQueue();
    }
  }

  private async downloadPoster(task: DownloadTask): Promise<string | undefined> {
    if (!task.thumbUrl) return undefined;
    try {
      const res = await this.deps.fetcher(task.thumbUrl, {
        headers: { 'User-Agent': this.deps.userAgent, Referer: `${SITE_BASE_URL}/` },
      });
      if (!res.ok) return undefined;
      const buf = Buffer.from(await res.arrayBuffer());
      if (buf.byteLength === 0) return undefined;
      const posterPath = path.join(path.dirname(task.destPath), `${task.videoId}_poster.jpg`);
      await fsp.writeFile(posterPath, buf);
      return posterPath;
    } catch {
      return undefined;
    }
  }

  /** Unlink only when the target resolves inside the downloads directory. */
  private async deleteOwnedFile(filePath: string): Promise<void> {
    const root = path.resolve(this.deps.store.getSettings().downloadsDir);
    const target = path.resolve(filePath);
    if (target !== root && !target.startsWith(`${root}${path.sep}`)) return;
    await fsp.unlink(target).catch(() => undefined);
  }

  // ── offline playback (`r34v-media://local|poster/<id>`) ─────────────────

  async handleLocalRequest(videoIdText: string, request: Request): Promise<Response> {
    const videoId = Number.parseInt(videoIdText, 10);
    const item = this.deps.store.getOfflineLibrary().find((i) => i.videoId === videoId);
    if (!item) return new Response('Offline video not found', { status: 404 });
    return this.serveFileRange(item.filePath, request, 'video/mp4');
  }

  async handlePosterRequest(videoIdText: string, _request: Request): Promise<Response> {
    const videoId = Number.parseInt(videoIdText, 10);
    const item = this.deps.store.getOfflineLibrary().find((i) => i.videoId === videoId);
    if (!item?.posterPath) return new Response('Poster not found', { status: 404 });
    return this.serveFileRange(item.posterPath, _request, 'image/jpeg');
  }

  private async serveFileRange(
    filePath: string,
    request: Request,
    contentType: string
  ): Promise<Response> {
    const stat = await fsp.stat(filePath).catch(() => null);
    if (!stat) return new Response('File missing', { status: 404 });

    const total = stat.size;
    const range = parseHttpRange(request.headers.get('range'), total);
    if (!range) {
      return new Response(null, {
        status: 416,
        headers: { 'Content-Range': `bytes */${total}` },
      });
    }
    const { start, end, isRange } = range;
    const effectiveEnd = end >= 0 ? end : total - 1;
    const stream = isRange || start > 0
      ? Readable.toWeb(fs.createReadStream(filePath, { start, end: effectiveEnd })) as ReadableStream<Uint8Array>
      : Readable.toWeb(fs.createReadStream(filePath)) as ReadableStream<Uint8Array>;

    return new Response(stream, {
      status: isRange ? 206 : 200,
      headers: {
        'Content-Type': contentType,
        'Accept-Ranges': 'bytes',
        'Content-Length': String(effectiveEnd - start + 1),
        ...(isRange ? { 'Content-Range': `bytes ${start}-${effectiveEnd}/${total}` } : {}),
      },
    });
  }
}
