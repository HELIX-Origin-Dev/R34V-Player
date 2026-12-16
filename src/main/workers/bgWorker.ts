/**
 * Background worker — all CPU-heavy HTML parsing off the main thread.
 *
 * Protocol: `{ id, op, payload }` in, `{ id, ok, result|error }` out.
 * The worker is stateless; a crash loses only in-flight jobs, and the
 * client (`services/workerClient.ts`) respawns lazily on the next call.
 */
import { parentPort } from 'node:worker_threads';
import {
  parseFlashvars,
  parseLoginForm,
  parsePagination,
  parsePlaylists,
  parseTaxonomyList,
  parseVideoCards,
  parseVideoDetail,
} from '../services/parser';
import type { TaxonomyKind } from '../../shared/types';

interface JobMessage {
  id: number;
  op: string;
  payload?: Record<string, unknown>;
}

function runJob(op: string, payload: Record<string, unknown>): unknown {
  switch (op) {
    case 'parseCatalog': {
      const html = String(payload.html ?? '');
      const currentPage = Math.max(1, Math.floor(Number(payload.currentPage) || 1));
      return {
        cards: parseVideoCards(html),
        pagination: parsePagination(html, currentPage),
      };
    }
    case 'parseDetail':
      return parseVideoDetail(String(payload.html ?? ''), String(payload.pageUrl ?? ''));
    case 'parseTaxonomy':
      return parseTaxonomyList(
        String(payload.html ?? ''),
        String(payload.kind ?? 'tags') as TaxonomyKind
      );
    case 'parsePlaylists':
      return parsePlaylists(String(payload.html ?? ''));
    case 'parseLoginForm':
      return parseLoginForm(String(payload.html ?? ''));
    case 'parseFlashvars':
      return parseFlashvars(String(payload.html ?? ''));
    default:
      throw new Error(`Unknown worker op: ${op}`);
  }
}

parentPort?.on('message', (message: JobMessage) => {
  const { id, op } = message;
  try {
    const result = runJob(op, message.payload ?? {});
    parentPort?.postMessage({ id, ok: true, result });
  } catch (err) {
    parentPort?.postMessage({
      id,
      ok: false,
      error: err instanceof Error ? err.message : String(err),
    });
  }
});
