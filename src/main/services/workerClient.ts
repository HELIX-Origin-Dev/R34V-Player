/**
 * Background-worker client for HTML parsing.
 *
 * Spawns `workers/bgWorker.ts` (compiled alongside) and RPCs parse jobs to
 * it with per-job timeouts. A worker crash rejects in-flight jobs and the
 * next call respawns a fresh worker — parsing failures surface as errors,
 * never as a hung main process. The catalog client depends on the narrow
 * `HtmlParser` interface, so tests can substitute a direct (in-process)
 * parser without worker plumbing.
 */
import path from 'node:path';
import { Worker } from 'node:worker_threads';
import type {
  PaginationInfo,
  PlaylistSummary,
  TaxonomyItem,
  TaxonomyKind,
  VideoDetail,
  VideoSummary,
} from '../../shared/types';

export interface ParsedCatalog {
  cards: VideoSummary[];
  pagination: PaginationInfo;
}

export interface HtmlParser {
  parseCatalog(html: string, currentPage: number): Promise<ParsedCatalog>;
  parseDetail(html: string, pageUrl: string): Promise<VideoDetail>;
  parseTaxonomy(html: string, kind: TaxonomyKind): Promise<TaxonomyItem[]>;
  parsePlaylists(html: string): Promise<PlaylistSummary[]>;
  parseLoginForm(html: string): Promise<{ csrfToken: string; hasCaptcha: boolean }>;
}

interface WorkerReply {
  id: number;
  ok: boolean;
  result?: unknown;
  error?: string;
}

const JOB_TIMEOUT_MS = 30_000;

export class WorkerParserClient implements HtmlParser {
  private worker: Worker | null = null;
  private nextId = 1;
  private readonly pending = new Map<
    number,
    { resolve: (v: unknown) => void; reject: (e: Error) => void; timer: NodeJS.Timeout }
  >();

  private ensureWorker(): Worker {
    if (this.worker) return this.worker;
    // Compiled layout: dist-electron/main/services/workerClient.js
    //                -> dist-electron/main/workers/bgWorker.js
    // Packaging must ship the worker unpacked (Phase 6 packager duty).
    const workerPath = path.join(__dirname, '..', 'workers', 'bgWorker.js');
    const worker = new Worker(workerPath);
    worker.on('message', (reply: WorkerReply) => {
      const entry = this.pending.get(reply.id);
      if (!entry) return;
      this.pending.delete(reply.id);
      clearTimeout(entry.timer);
      if (reply.ok) entry.resolve(reply.result);
      else entry.reject(new Error(reply.error || 'parser worker job failed'));
    });
    const onDead = (err?: Error) => {
      if (this.worker === worker) this.worker = null;
      const failure = err ?? new Error('parser worker exited');
      for (const entry of this.pending.values()) {
        clearTimeout(entry.timer);
        entry.reject(failure);
      }
      this.pending.clear();
    };
    worker.on('error', onDead);
    worker.on('exit', (code) => {
      if (code !== 0) onDead(new Error(`parser worker exited with code ${code}`));
      else if (this.worker === worker) this.worker = null;
    });
    this.worker = worker;
    return worker;
  }

  private call<T>(op: string, payload: Record<string, unknown>): Promise<T> {
    const worker = this.ensureWorker();
    const id = this.nextId++;
    return new Promise<T>((resolve, reject) => {
      const timer = setTimeout(() => {
        this.pending.delete(id);
        // A wedged worker is terminated; the next call respawns it.
        if (this.worker === worker) this.worker = null;
        void worker.terminate().catch(() => undefined);
        reject(new Error(`parser worker job "${op}" timed out after ${JOB_TIMEOUT_MS}ms`));
      }, JOB_TIMEOUT_MS);
      timer.unref?.();
      this.pending.set(id, { resolve: resolve as (v: unknown) => void, reject, timer });
      worker.postMessage({ id, op, payload });
    });
  }

  parseCatalog(html: string, currentPage: number): Promise<ParsedCatalog> {
    return this.call<ParsedCatalog>('parseCatalog', { html, currentPage });
  }

  parseDetail(html: string, pageUrl: string): Promise<VideoDetail> {
    return this.call<VideoDetail>('parseDetail', { html, pageUrl });
  }

  parseTaxonomy(html: string, kind: TaxonomyKind): Promise<TaxonomyItem[]> {
    return this.call<TaxonomyItem[]>('parseTaxonomy', { html, kind });
  }

  parsePlaylists(html: string): Promise<PlaylistSummary[]> {
    return this.call<PlaylistSummary[]>('parsePlaylists', { html });
  }

  parseLoginForm(html: string): Promise<{ csrfToken: string; hasCaptcha: boolean }> {
    return this.call('parseLoginForm', { html });
  }

  /** Terminate the worker (app quit). Safe when already stopped. */
  async dispose(): Promise<void> {
    const worker = this.worker;
    this.worker = null;
    for (const entry of this.pending.values()) {
      clearTimeout(entry.timer);
      entry.reject(new Error('parser worker disposed'));
    }
    this.pending.clear();
    if (worker) await worker.terminate().catch(() => undefined);
  }
}
