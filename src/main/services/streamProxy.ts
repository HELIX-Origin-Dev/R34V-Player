/**
 * Stream proxy — progressive buffer-to-disk playback over `r34v-media://`.
 *
 * Why this exists: the site's CDN stalls naive range playback (long
 * pauses before first byte, dropped connections mid-stream). Instead of
 * proxying byte-by-byte, the proxy downloads the rendition **sequentially
 * to a cache file** (resuming with `Range` after drops) and serves the
 * player from the growing file:
 *
 *  - `prepareStream` starts (or reuses) the sequential buffer and resolves
 *    as soon as the first bytes are on disk, so playback starts fast while
 *    the buffer-to-disk fill stays ahead of the playhead.
 *  - Reads tail the `.part` file: a Range request blocks briefly when it
 *    reaches the buffered edge, then continues as more lands.
 *  - Far-ahead seeks (past the buffered edge by more than a tail
 *    threshold — moov-at-EOF probes, scrubbing ahead) are answered by a
 *    targeted upstream Range fetch of just that chunk.
 *  - Rendition URLs carry expiring tokens: `403`/`410` triggers a fresh
 *    detail re-parse (`FreshUrlResolver`, cache-bypassing) and one retry
 *    with the new URL before the generic retry ladder.
 *  - The on-disk cache is LRU-capped (512 MB / 12 files), evicting only
 *    finished, unread entries.
 *
 * Transfer acceleration note: sequential fill saturates the link with one
 * ordered stream instead of stalling on per-chunk round trips — the
 * behaviour the previous build proved against this CDN. Segmented
 * parallel Range fetching can replace the fill strategy later without
 * changing this service's surface (measure stalls first).
 *
 * Codec handling (see HANDOFF §4.1 for the licence decision): when the
 * FFmpeg engine is enabled, each fresh buffer is probed first. Streams
 * Chromium cannot play are transcoded to fragmented MP4 (playable while
 * encoding); anything else — and any transcode failure, e.g. no usable
 * encoder in the LGPL build — falls back to the direct sequential path.
 * Completed direct buffers are opportunistically faststart-remuxed
 * (stream copy) when nobody is reading them.
 *
 * Everything upstream is injected (`StreamFetcher`), so the whole
 * lifecycle is testable with a stub transport — no network, no Electron.
 */
import { EventEmitter } from 'node:events';
import fs from 'node:fs';
import fsp from 'node:fs/promises';
import path from 'node:path';
import { SITE_BASE_URL } from '../../shared/adblockRules';
import { buildStreamKey, parseHttpRange } from '../../shared/format';
import {
  FfmpegService,
  decidePlayback,
  type FfmpegProbe,
} from './ffmpegService';

/** Structural slice of FfmpegService the proxy needs (injected for tests). */
export interface FfmpegEngineLike {
  probe(input: string | Buffer, headers?: Record<string, string>): Promise<FfmpegProbe | null>;
  transcodeToFragmentedMp4(req: {
    inputUrl: string;
    headers?: Record<string, string>;
    outputFile: string;
    signal?: AbortSignal;
  }): Promise<void>;
  remuxFaststart(inputFile: string, outputFile: string): Promise<boolean>;
}

export { buildStreamKey };

/** One upstream rendition fetch (auth session fetch in production). */
export interface UpstreamResponse {
  status: number;
  ok: boolean;
  headers: { get(name: string): string | null };
  body: AsyncIterable<Uint8Array> | null;
  arrayBuffer(): Promise<ArrayBuffer>;
}

export interface StreamFetchInit {
  headers: Record<string, string>;
  signal?: AbortSignal;
}

export type StreamFetcher = (url: string, init: StreamFetchInit) => Promise<UpstreamResponse>;

/** Re-resolves a rendition URL after token expiry (fresh detail parse). */
export type FreshUrlResolver = (
  videoId: number,
  qualityLabel: string,
  pageUrl: string
) => Promise<string | null>;

export type { PrepareStreamRequest } from '../../shared/types';
import type { PrepareStreamRequest } from '../../shared/types';

export interface StreamProxyDeps {
  /** Full User-Agent (Chrome base + dynamic app name/version token). */
  userAgent: string;
  /** Directory holding buffered `.part` files and completed renditions. */
  cacheDir: string;
  fetcher: StreamFetcher;
  resolveFreshUrl: FreshUrlResolver;
  /** Built-in FFmpeg engine; omit/null disables probe+transcode entirely. */
  ffmpeg?: FfmpegEngineLike | null;
  /** Live toggle (settings); checked per playback start. */
  ffmpegEnabled?: () => boolean;
  /** Byte-budget cap for the on-disk cache (default 512 MB). */
  maxCacheBytes?: number;
  /** File-count cap for the on-disk cache (default 12). */
  maxCacheFiles?: number;
}

interface StreamEntry {
  key: string;
  videoId: number;
  qualityLabel: string;
  streamUrl: string;
  pageUrl: string;
  filePath: string;
  /** Actual path currently on disk (`filePath` once renamed, `.part` while buffering or if rename deferred). */
  servingPath: string;
  totalBytes: number;
  downloadedBytes: number;
  done: boolean;
  error: string | null;
  activeReaders: number;
  faststartAttempted: boolean;
  lastAccessedAt: number;
  emitter: EventEmitter;
  controller: AbortController;
  readyPromise: Promise<void>;
}

const DEFAULT_MAX_CACHE_BYTES = 512 * 1024 * 1024; // 512 MB
const DEFAULT_MAX_CACHE_FILES = 12;
/** Seeks beyond buffered + this many bytes use the targeted-range path. */
const TAIL_THRESHOLD_BYTES = 512 * 1024; // 512 KB
/** Targeted far-range answers are capped to one chunk of this size. */
const FAR_RANGE_CHUNK_BYTES = 2 * 1024 * 1024; // 2 MB
const MAX_BUFFER_RETRIES = 4;
/** Scheme served to the renderer (registered privileged in main). */
export const MEDIA_SCHEME = 'r34v-media';

const sleep = (ms: number) => new Promise<void>((r) => setTimeout(r, ms));

export class StreamProxyService {
  private readonly userAgent: string;
  private readonly streamsDir: string;
  private readonly fetcher: StreamFetcher;
  private readonly resolveFreshUrl: FreshUrlResolver;
  private readonly maxCacheBytes: number;
  private readonly maxCacheFiles: number;
  private readonly ffmpeg: FfmpegEngineLike | null;
  private readonly ffmpegEnabled: (() => boolean) | null;
  private readonly entries = new Map<string, StreamEntry>();

  constructor(deps: StreamProxyDeps) {
    this.userAgent = deps.userAgent;
    this.streamsDir = path.join(deps.cacheDir, 'streams');
    this.fetcher = deps.fetcher;
    this.resolveFreshUrl = deps.resolveFreshUrl;
    this.ffmpeg = deps.ffmpeg ?? null;
    this.ffmpegEnabled = deps.ffmpegEnabled ?? null;
    this.maxCacheBytes = deps.maxCacheBytes ?? DEFAULT_MAX_CACHE_BYTES;
    this.maxCacheFiles = deps.maxCacheFiles ?? DEFAULT_MAX_CACHE_FILES;
  }

  private ffmpegOn(): boolean {
    return Boolean(this.ffmpeg) && (!this.ffmpegEnabled || this.ffmpegEnabled());
  }

  private streamHeaders(entry: StreamEntry, extra?: Record<string, string>): Record<string, string> {
    return {
      'User-Agent': this.userAgent,
      Referer: entry.pageUrl || `${SITE_BASE_URL}/`,
      ...extra,
    };
  }

  /**
   * Start (or reuse) the sequential buffer for one rendition and resolve
   * with its `r34v-media://stream/<key>` URL once the first bytes are
   * buffered (or the whole file is cached). Throws only when the buffer
   * failed before a single byte landed.
   */
  async prepareStream(req: PrepareStreamRequest): Promise<string> {
    const key = buildStreamKey(req.videoId, req.qualityLabel);
    const existing = this.entries.get(key);

    if (existing && !existing.error) {
      existing.lastAccessedAt = Date.now();
      await existing.readyPromise;
      if (!existing.error) return `${MEDIA_SCHEME}://stream/${key}`;
    }
    if (existing) {
      existing.controller.abort();
      this.entries.delete(key);
    }

    await fsp.mkdir(this.streamsDir, { recursive: true });
    const emitter = new EventEmitter();
    emitter.setMaxListeners(50);
    const entry: StreamEntry = {
      key,
      videoId: req.videoId,
      qualityLabel: req.qualityLabel,
      streamUrl: req.streamUrl,
      pageUrl: req.pageUrl || `${SITE_BASE_URL}/video/${req.videoId}/`,
      filePath: path.join(this.streamsDir, `${key}.mp4`),
      servingPath: path.join(this.streamsDir, `${key}.mp4.part`),
      totalBytes: 0,
      downloadedBytes: 0,
      done: false,
      error: null,
      activeReaders: 0,
      faststartAttempted: false,
      lastAccessedAt: Date.now(),
      emitter,
      controller: new AbortController(),
      readyPromise: Promise.resolve(),
    };
    entry.readyPromise = this.startPlayback(entry);
    this.entries.set(key, entry);

    await entry.readyPromise;
    void this.enforceLruCap();

    if (entry.error && entry.downloadedBytes === 0) {
      throw new Error(entry.error);
    }
    return `${MEDIA_SCHEME}://stream/${key}`;
  }

  /** Re-parse the watch page for a fresh rendition token. */
  private async refreshStreamUrl(entry: StreamEntry): Promise<void> {
    try {
      const fresh = await this.resolveFreshUrl(entry.videoId, entry.qualityLabel, entry.pageUrl);
      if (fresh) entry.streamUrl = fresh;
    } catch {
      // Keep the existing URL — the retry ladder decides the outcome.
    }
  }

  /**
   * Choose the playback path for a fresh entry. With FFmpeg enabled, probe
   * first: codecs Chromium cannot play go through fragmented-MP4
   * transcoding; everything else (and every probe failure) uses the
   * direct sequential buffer.
   */
  private async startPlayback(entry: StreamEntry): Promise<void> {
    if (this.ffmpegOn() && this.ffmpeg) {
      try {
        const probe = await this.ffmpeg.probe(entry.streamUrl, this.streamHeaders(entry));
        if (probe && decidePlayback(probe) === 'transcode') {
          const cached = await fsp.stat(entry.filePath).catch(() => null);
          if (!cached || cached.size === 0) {
            return this.startTranscode(entry);
          }
        }
      } catch {
        // Fall through to the direct buffer path.
      }
    }
    return this.startSequentialBuffer(entry);
  }

  /**
   * Transcode to fragmented MP4 in `.part` (playable while encoding).
   * The ready promise resolves once ~128 KB rests on disk so playback can
   * start while the encode continues. Failures before any playable data
   * (typically: no usable encoder in the LGPL build) fall back to the
   * direct sequential buffer untouched.
   */
  private startTranscode(entry: StreamEntry): Promise<void> {
    let resolveReady!: () => void;
    const ready = new Promise<void>((res) => {
      resolveReady = res;
    });
    let readySettled = false;
    const markReady = () => {
      if (!readySettled) {
        readySettled = true;
        resolveReady();
      }
    };

    void (async () => {
      const partPath = `${entry.filePath}.part`;
      await fsp.unlink(partPath).catch(() => undefined);

      const poll = setInterval(() => {
        void fsp
          .stat(partPath)
          .then((st) => {
            if (st.size > entry.downloadedBytes) {
              entry.downloadedBytes = st.size;
              entry.emitter.emit('progress');
            }
            if (st.size > 128 * 1024) markReady();
          })
          .catch(() => undefined);
      }, 250);
      poll.unref?.();

      try {
        await this.ffmpeg!.transcodeToFragmentedMp4({
          inputUrl: entry.streamUrl,
          headers: this.streamHeaders(entry),
          outputFile: partPath,
          signal: entry.controller.signal,
        });
        clearInterval(poll);
        const finalStat = await fsp.stat(partPath);
        await this.promotePartFile(entry, partPath);
        entry.downloadedBytes = finalStat.size;
        entry.totalBytes = finalStat.size;
        entry.done = true;
        entry.emitter.emit('progress');
        markReady();
      } catch (err) {
        clearInterval(poll);
        if (entry.controller.signal.aborted) {
          markReady();
          return;
        }
        const written = await fsp.stat(partPath).then((s) => s.size).catch(() => 0);
        if (!readySettled && written === 0) {
          // Nothing playable was produced — direct buffer takes over so
          // playback still starts (Chromium may cope after all).
          entry.downloadedBytes = 0;
          await fsp.unlink(partPath).catch(() => undefined);
          await this.startSequentialBuffer(entry);
          markReady();
          return;
        }
        entry.error = err instanceof Error ? err.message : String(err);
        entry.emitter.emit('progress');
        markReady();
      }
    })();

    return ready;
  }

  /**
   * Lossless faststart remux of a completed direct buffer (moov moved
   * before mdat for instant progressive start). One attempt per entry;
   * skipped while readers are attached; failures leave the file untouched.
   */
  private async maybeFaststart(entry: StreamEntry): Promise<void> {
    if (!this.ffmpegOn() || !this.ffmpeg || entry.faststartAttempted || !entry.done) return;
    entry.faststartAttempted = true;
    const faststart = await FfmpegService.isMp4Faststart(entry.filePath);
    if (faststart !== false) return;
    if (entry.activeReaders > 0) return;
    const tmpPath = `${entry.filePath}.ffmpeg-tmp.mp4`;
    const ok = await this.ffmpeg.remuxFaststart(entry.filePath, tmpPath);
    if (!ok || entry.activeReaders > 0) {
      await fsp.unlink(tmpPath).catch(() => undefined);
      return;
    }
    const stat = await fsp.stat(tmpPath).catch(() => null);
    if (!stat || stat.size === 0) {
      await fsp.unlink(tmpPath).catch(() => undefined);
      return;
    }
    await fsp.rename(tmpPath, entry.filePath).catch(() => undefined);
    entry.downloadedBytes = stat.size;
    entry.totalBytes = stat.size;
    entry.emitter.emit('progress');
  }

  private startSequentialBuffer(entry: StreamEntry): Promise<void> {
    let resolveReady!: () => void;
    const ready = new Promise<void>((res) => {
      resolveReady = res;
    });
    let readySettled = false;
    const markReady = () => {
      if (!readySettled) {
        readySettled = true;
        resolveReady();
      }
    };

    void (async () => {
      const partPath = `${entry.filePath}.part`;
      let out: fs.WriteStream | null = null;
      let retries = 0;
      let tokenRefreshed = false;

      try {
        // Reuse a completed cache file from an earlier session.
        const cached = await fsp.stat(entry.filePath).catch(() => null);
        if (cached && cached.size > 0) {
          entry.servingPath = entry.filePath;
          entry.totalBytes = cached.size;
          entry.downloadedBytes = cached.size;
          entry.done = true;
          markReady();
          entry.emitter.emit('progress');
          void this.maybeFaststart(entry);
          return;
        }

        await fsp.unlink(partPath).catch(() => undefined);

        while (retries <= MAX_BUFFER_RETRIES && !entry.controller.signal.aborted) {
          try {
            const headers = this.streamHeaders(entry, {
              ...(entry.downloadedBytes > 0 ? { Range: `bytes=${entry.downloadedBytes}-` } : {}),
            });
            let res = await this.fetcher(entry.streamUrl, {
              headers,
              signal: entry.controller.signal,
            });

            if ((res.status === 403 || res.status === 410) && !tokenRefreshed) {
              tokenRefreshed = true;
              await this.refreshStreamUrl(entry);
              res = await this.fetcher(entry.streamUrl, {
                headers: this.streamHeaders(entry, {
                  ...(entry.downloadedBytes > 0
                    ? { Range: `bytes=${entry.downloadedBytes}-` }
                    : {}),
                }),
                signal: entry.controller.signal,
              });
            }

            if (!res.ok || !res.body) {
              throw new Error(`HTTP ${res.status} streaming ${entry.qualityLabel}`);
            }

            if (res.status === 200 && entry.downloadedBytes > 0) {
              // Upstream ignored Range — restart the buffer cleanly.
              entry.downloadedBytes = 0;
              out?.destroy();
              out = null;
            }

            if (entry.totalBytes === 0) {
              const contentRange = res.headers.get('content-range');
              const totalFromRange = contentRange
                ? Number.parseInt(contentRange.split('/')[1] || '0', 10)
                : 0;
              const lengthHeader = Number.parseInt(res.headers.get('content-length') || '0', 10);
              const known =
                totalFromRange > 0
                  ? totalFromRange
                  : lengthHeader > 0
                    ? entry.downloadedBytes + lengthHeader
                    : 0;
              if (Number.isFinite(known) && known > 0) entry.totalBytes = known;
            }

            if (!out) {
              out = fs.createWriteStream(partPath, {
                flags: entry.downloadedBytes > 0 ? 'a' : 'w',
              });
            }
            markReady();

            for await (const chunk of res.body) {
              if (entry.controller.signal.aborted) break;
              if (!chunk || chunk.byteLength === 0) continue;
              const buf = Buffer.from(chunk);
              const drained = out.write(buf);
              entry.downloadedBytes += buf.byteLength;
              entry.emitter.emit('progress');
              if (!drained) {
                await new Promise<void>((r) => out?.once('drain', () => r()));
              }
            }
            if (entry.controller.signal.aborted) return;

            await new Promise<void>((resolve, reject) => {
              if (!out) return resolve();
              out.end(() => resolve());
              out.once('error', reject);
            });
            out = null;

            await this.promotePartFile(entry, partPath);
            const finalStat = await fsp.stat(entry.servingPath);
            entry.downloadedBytes = finalStat.size;
            if (entry.totalBytes === 0) entry.totalBytes = finalStat.size;
            entry.done = true;
            entry.emitter.emit('progress');
            if (entry.servingPath === entry.filePath) {
              void this.maybeFaststart(entry);
            }
            // Enforce at completion, not only at prepare time: `ready` fires
            // at first bytes, long before this file exists under its final
            // name, so prepare-time enforcement alone misses fast downloads.
            void this.enforceLruCap(entry.key);
            return;
          } catch (err) {
            if (entry.controller.signal.aborted) return;
            retries++;
            if (retries > MAX_BUFFER_RETRIES) throw err;
            await sleep(400 * retries);
          }
        }
      } catch (err) {
        entry.error = err instanceof Error ? err.message : String(err);
        markReady();
        entry.emitter.emit('progress');
        await fsp.unlink(partPath).catch(() => undefined);
      } finally {
        out?.destroy();
      }
    })();

    return ready;
  }

  /**
   * Serve one playback request for a prepared stream. Handles Range
   * requests against the growing buffer (tailing), far-ahead seeks via
   * targeted upstream range fetches, and 416 for unsatisfiable ranges.
   */
  async handleStreamRequest(key: string, request: Request): Promise<Response> {
    const entry = this.entries.get(key);
    if (!entry) {
      return new Response('Stream not prepared', { status: 404 });
    }

    entry.lastAccessedAt = Date.now();
    await entry.readyPromise;

    if (entry.error && entry.downloadedBytes === 0) {
      return new Response(entry.error, { status: 502 });
    }

    const total = entry.totalBytes;
    const range = parseHttpRange(request.headers.get('range'), total);
    if (!range) {
      return new Response(null, {
        status: 416,
        headers: total > 0 ? { 'Content-Range': `bytes */${total}` } : undefined,
      });
    }
    const { start, end, isRange } = range;

    // Far-ahead probe (moov at EOF, scrubbing past the buffer edge):
    // answer just that chunk from upstream instead of stalling the tail.
    if (!entry.done && total > 0 && start > entry.downloadedBytes + TAIL_THRESHOLD_BYTES) {
      return this.proxyTargetedRange(entry, start, end, request.signal);
    }

    const activePath = entry.servingPath;
    const effectiveEnd = end >= 0 ? end : Math.max(start, entry.downloadedBytes - 1);
    const stream = this.createTailingStream(entry, activePath, start, end, request.signal);

    const headers: Record<string, string> = {
      'Content-Type': 'video/mp4',
      'Accept-Ranges': 'bytes',
      'Cache-Control': 'no-store',
    };
    if (total > 0) {
      headers['Content-Length'] = String(effectiveEnd - start + 1);
      if (isRange) headers['Content-Range'] = `bytes ${start}-${effectiveEnd}/${total}`;
    }

    return new Response(stream, { status: isRange ? 206 : 200, headers });
  }

  private createTailingStream(
    entry: StreamEntry,
    filePath: string,
    start: number,
    end: number,
    signal: AbortSignal
  ): ReadableStream<Uint8Array> {
    let offset = start;
    let fh: fsp.FileHandle | null = null;
    let closed = false;

    const closeHandle = async () => {
      if (closed) return;
      closed = true;
      entry.activeReaders = Math.max(0, entry.activeReaders - 1);
      if (fh) {
        const h = fh;
        fh = null;
        await h.close().catch(() => undefined);
      }
      if (entry.done && entry.activeReaders === 0 && entry.servingPath !== entry.filePath) {
        await this.promotePartFile(entry, entry.servingPath);
        if (entry.servingPath === entry.filePath) void this.maybeFaststart(entry);
      }
    };

    entry.activeReaders++;

    return new ReadableStream<Uint8Array>({
      async pull(controller) {
        if (closed || signal.aborted) {
          await closeHandle();
          try {
            controller.close();
          } catch {
            // Already closed.
          }
          return;
        }

        try {
          if (!fh) {
            // Wait briefly for the .part file to appear.
            for (let i = 0; i < 10; i++) {
              const target = entry.servingPath || filePath;
              try {
                fh = await fsp.open(target, 'r');
                break;
              } catch {
                if (entry.error) throw new Error(entry.error);
                await sleep(50);
              }
            }
            if (!fh) throw new Error('Stream cache file unavailable');
          }

          while (!closed && !signal.aborted) {
            const avail = entry.downloadedBytes;
            const targetEnd = end >= 0 ? end : avail - 1;

            if (end >= 0 && offset > targetEnd) {
              await closeHandle();
              controller.close();
              return;
            }

            if (offset < avail) {
              const maxToRead =
                end >= 0
                  ? Math.min(64 * 1024, targetEnd - offset + 1)
                  : Math.min(64 * 1024, avail - offset);
              if (maxToRead > 0) {
                const buf = Buffer.allocUnsafe(maxToRead);
                const { bytesRead } = await fh.read(buf, 0, maxToRead, offset);
                if (bytesRead > 0) {
                  offset += bytesRead;
                  controller.enqueue(new Uint8Array(buf.buffer, buf.byteOffset, bytesRead));
                  return;
                }
                if (!entry.done) {
                  // WriteStream may not have flushed the latest bytes to the OS yet.
                  await sleep(25);
                  continue;
                }
              }
            }

            if (entry.done) {
              await closeHandle();
              controller.close();
              return;
            }
            if (entry.error) throw new Error(entry.error);

            // At the buffered edge: wait for the next progress tick.
            await new Promise<void>((resolve) => {
              const onProgress = () => {
                cleanup();
                resolve();
              };
              const onAbort = () => {
                cleanup();
                resolve();
              };
              const cleanup = () => {
                entry.emitter.off('progress', onProgress);
                signal.removeEventListener('abort', onAbort);
              };
              entry.emitter.once('progress', onProgress);
              signal.addEventListener('abort', onAbort, { once: true });
            });
          }

          await closeHandle();
          try {
            controller.close();
          } catch {
            // Already closed.
          }
        } catch (err) {
          await closeHandle();
          try {
            controller.error(err);
          } catch {
            // Already closed.
          }
        }
      },
      async cancel() {
        await closeHandle();
      },
    });
  }

  /** Answer one far-ahead chunk directly from upstream (with token retry). */
  private async proxyTargetedRange(
    entry: StreamEntry,
    start: number,
    end: number,
    signal: AbortSignal
  ): Promise<Response> {
    const chunkEnd = Math.min(
      end >= 0 ? end : entry.totalBytes - 1,
      start + FAR_RANGE_CHUNK_BYTES - 1
    );

    for (let attempt = 0; attempt < 2; attempt++) {
      try {
        const res = await this.fetcher(entry.streamUrl, {
          headers: this.streamHeaders(entry, { Range: `bytes=${start}-${chunkEnd}` }),
          signal,
        });
        if (res.status === 403 || res.status === 410) {
          await this.refreshStreamUrl(entry);
          continue;
        }
        if (!res.ok && res.status !== 206) {
          return new Response(null, { status: res.status });
        }
        const buf = Buffer.from(await res.arrayBuffer());
        return new Response(buf, {
          status: 206,
          headers: {
            'Content-Type': 'video/mp4',
            'Content-Length': String(buf.length),
            'Content-Range': `bytes ${start}-${start + buf.length - 1}/${entry.totalBytes}`,
            'Accept-Ranges': 'bytes',
            'Cache-Control': 'no-store',
          },
        });
      } catch {
        if (signal.aborted) return new Response(null, { status: 499 });
      }
    }
    return new Response('Upstream range failed', { status: 502 });
  }

  /**
   * Evict finished, unread cache files until both caps are satisfied.
   * `exceptKey` protects the just-completed entry from evicting itself
   * when every older entry is still active.
   */
  private async enforceLruCap(exceptKey?: string): Promise<void> {
    try {
      const files = await fsp.readdir(this.streamsDir).catch(() => []);
      const stats: Array<{ filePath: string; size: number; mtimeMs: number }> = [];
      let totalSize = 0;

      for (const f of files) {
        if (!f.endsWith('.mp4')) continue;
        const fp = path.join(this.streamsDir, f);
        const st = await fsp.stat(fp).catch(() => null);
        if (!st) continue;
        totalSize += st.size;
        stats.push({ filePath: fp, size: st.size, mtimeMs: st.mtimeMs });
      }

      if (stats.length <= this.maxCacheFiles && totalSize <= this.maxCacheBytes) return;

      stats.sort((a, b) => a.mtimeMs - b.mtimeMs);
      let remaining = stats.length;
      for (const s of stats) {
        if (remaining <= this.maxCacheFiles && totalSize <= this.maxCacheBytes) break;
        const key = path.basename(s.filePath, '.mp4');
        if (key === exceptKey) continue;
        const active = this.entries.get(key);
        if (active && (!active.done || active.activeReaders > 0)) continue;
        await fsp.unlink(s.filePath).catch(() => undefined);
        this.entries.delete(key);
        totalSize -= s.size;
        remaining--;
      }
    } catch {
      // LRU cleanup is best-effort.
    }
  }

  /**
   * Promote a finished `.part` file to its final `.mp4` cache path.
   * On Windows, renaming a file that currently has an open reader can
   * return EPERM/EBUSY — leave `servingPath` pointing at `.part` until
   * the last reader closes rather than failing playback mid-stream.
   */
  private async promotePartFile(entry: StreamEntry, partPath: string): Promise<void> {
    if (partPath === entry.filePath) {
      entry.servingPath = entry.filePath;
      return;
    }
    try {
      await fsp.rename(partPath, entry.filePath);
      entry.servingPath = entry.filePath;
    } catch {
      entry.servingPath = partPath;
    }
  }

  /** Abort all buffers and drop partial files (app quit). */
  async cleanup(): Promise<void> {
    for (const entry of this.entries.values()) {
      entry.controller.abort();
    }
    this.entries.clear();
    try {
      const files = await fsp.readdir(this.streamsDir).catch(() => []);
      for (const f of files) {
        if (f.endsWith('.part')) {
          await fsp.unlink(path.join(this.streamsDir, f)).catch(() => undefined);
        }
      }
    } catch {
      // Best-effort.
    }
  }
}
