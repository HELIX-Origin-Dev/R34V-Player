/**
 * Formatting + stream helpers — pure, isomorphic.
 *
 * Duration text from the site (`12:34`, `1:02:03`) parses to seconds and
 * back; byte counts and view/vote counters format compactly. The stream
 * helpers (cache key shaping, HTTP Range parsing) serve the Phase 2
 * stream proxy and offline playback, which must answer Range requests
 * identically on every OS.
 */

/** Parse `mm:ss` / `h:mm:ss` (or bare seconds) to seconds; 0 when invalid. */
export function parseDurationToSeconds(raw: string | undefined | null): number {
  const text = (raw || '').trim();
  if (!text) return 0;
  const parts = text.split(':').map((p) => Number.parseInt(p, 10));
  if (parts.some((n) => Number.isNaN(n) || n < 0)) return 0;
  if (parts.length === 3) return parts[0] * 3600 + parts[1] * 60 + parts[2];
  if (parts.length === 2) return parts[0] * 60 + parts[1];
  if (parts.length === 1) return parts[0];
  return 0;
}

/** Format seconds as `m:ss` (or `h:mm:ss` past an hour). */
export function formatDuration(totalSec: number): string {
  const sec = Math.max(0, Math.floor(totalSec));
  const h = Math.floor(sec / 3600);
  const m = Math.floor((sec % 3600) / 60);
  const s = sec % 60;
  if (h > 0) return `${h}:${String(m).padStart(2, '0')}:${String(s).padStart(2, '0')}`;
  return `${m}:${String(s).padStart(2, '0')}`;
}

const BYTE_UNITS = ['B', 'KB', 'MB', 'GB', 'TB'] as const;

/** Binary byte count, e.g. `1.5 MB`. */
export function formatBytes(bytes: number): string {
  if (!Number.isFinite(bytes) || bytes <= 0) return '0 B';
  let val = bytes;
  let idx = 0;
  while (val >= 1024 && idx < BYTE_UNITS.length - 1) {
    val /= 1024;
    idx++;
  }
  return `${val >= 10 || idx === 0 ? val.toFixed(0) : val.toFixed(1)} ${BYTE_UNITS[idx]}`;
}

/** Compact counter, e.g. `12`, `1.2K`, `3.4M` (views/votes/comments). */
export function formatCount(value: number): string {
  const n = Math.max(0, Math.floor(value));
  if (n < 1000) return String(n);
  const units: Array<[number, string]> = [
    [1_000_000_000, 'B'],
    [1_000_000, 'M'],
    [1_000, 'K'],
  ];
  for (const [divisor, suffix] of units) {
    if (n >= divisor) {
      const v = n / divisor;
      return `${v >= 100 ? Math.floor(v) : v.toFixed(1).replace(/\.0$/, '')}${suffix}`;
    }
  }
  return String(n);
}

/** Disk-cache key for one video rendition (`<id>_<quality>`). */
export function buildStreamKey(videoId: number, qualityLabel: string): string {
  const safeQ =
    (qualityLabel || 'mp4')
      .toLowerCase()
      .replace(/[^a-z0-9_-]+/g, '')
      .slice(0, 24) || 'mp4';
  return `${Math.max(0, Math.floor(videoId))}_${safeQ}`;
}

export interface ParsedRange {
  start: number;
  end: number;
  isRange: boolean;
}

/**
 * Parse a single-range `Range` header against a known (or zero) total.
 * Returns null for malformed/unsatisfiable ranges so callers answer 416
 * instead of guessing. Suffix ranges (`bytes=-500`) count from the end.
 */
export function parseHttpRange(rangeHeader: string | null, totalBytes: number): ParsedRange | null {
  if (totalBytes <= 0) {
    if (!rangeHeader) return { start: 0, end: -1, isRange: false };
    const m = rangeHeader.match(/bytes=(\d+)-(\d*)/i);
    if (!m) return null;
    const start = Number.parseInt(m[1], 10);
    const end = m[2] ? Number.parseInt(m[2], 10) : -1;
    return { start, end, isRange: true };
  }

  if (!rangeHeader) return { start: 0, end: totalBytes - 1, isRange: false };

  const m = rangeHeader.match(/bytes=(\d*)-(\d*)/i);
  if (!m) return null;

  let start: number;
  let end: number;
  if (m[1] === '' && m[2] !== '') {
    const suffix = Number.parseInt(m[2], 10);
    if (!Number.isFinite(suffix) || suffix <= 0) return null;
    start = Math.max(0, totalBytes - suffix);
    end = totalBytes - 1;
  } else {
    start = m[1] ? Number.parseInt(m[1], 10) : 0;
    end = m[2] ? Math.min(totalBytes - 1, Number.parseInt(m[2], 10)) : totalBytes - 1;
  }

  if (!Number.isFinite(start) || !Number.isFinite(end) || start < 0 || start >= totalBytes || start > end) {
    return null;
  }
  return { start, end, isRange: true };
}
