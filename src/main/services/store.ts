/**
 * LocalStore — settings, library, and privacy PIN.
 *
 * One owner for all persisted user state, split across two files:
 *   `settings.json`  preferences (incl. hard-filter settings), PIN material
 *   `library.json`   watch history, watch queue, local favourites
 *
 * Design notes:
 *
 *  - **In-memory first.** The constructor seeds defaults so the app can paint
 *    before any disk I/O. `init()` loads the real values asynchronously.
 *  - **Writes are serialized per file and atomic.** Each file has its own write
 *    queue, and every write goes to a temp file then renames, so concurrent
 *    updates cannot interleave and a crash cannot leave a truncated file.
 *  - **Field-by-field normalisation on load.** A hand-edited config file is
 *    a supported way to fix settings (see HANDOFF) — corrupt or ill-typed
 *    values fall back per field rather than failing wholesale.
 *  - **PIN material is never exposed.** `getSettings()` strips `pinSalt` and
 *    `pinDerived`; only the derived key hash is stored, never the PIN itself.
 */
import crypto from 'node:crypto';
import fsp from 'node:fs/promises';
import { promisify } from 'node:util';

import { getAppDirectories, type AppDirectories } from './appDirectories';
import { DEFAULT_HARD_FILTER, normaliseHardFilter } from '../../shared/hardFilter';
import { asArray, asBoolean, asNumber, asString, isRecord, SUPPORTED_LOCALES } from '../../shared/types';
import type {
  AppSettings,
  DownloadStatus,
  DownloadTask,
  LibraryState,
  LocalFavoriteItem,
  LogLevel,
  OfflineVideoItem,
  QueueItem,
  WatchHistoryEntry,
} from '../../shared/types';

const pbkdf2Async = promisify(crypto.pbkdf2);

/** PBKDF2 parameters for the privacy PIN. Kept together so they are auditable. */
export const PIN_ITERATIONS = 120_000;
export const PIN_KEY_LENGTH = 32;
export const PIN_DIGEST = 'sha256';
export const PIN_MIN_LENGTH = 4;

/** Watch history is capped so the file cannot grow without bound. */
export const HISTORY_LIMIT = 250;
/** Watch queue cap — generous, but the file stays bounded. */
export const QUEUE_LIMIT = 200;

// ── Stored shapes ─────────────────────────────────────────────────────────

/** Settings as persisted — includes PIN material that must never be exposed. */
interface StoredSettings extends AppSettings {
  pinSalt?: string;
  pinDerived?: string;
}

type SettingsListener = (settings: AppSettings) => void;
type LibraryListener = (library: LibraryState) => void;

export interface LocalStoreOptions {
  /** Point the whole store at a different root — used by tests. */
  rootDir?: string;
  directories?: AppDirectories;
}

// ── Defaults ──────────────────────────────────────────────────────────────

function defaultSettings(dirs: AppDirectories): StoredSettings {
  return {
    colorScheme: 'dark',
    locale: 'en',
    downloadsDir: dirs.downloadsDir,
    preferredQuality: '720p',
    offlinePlaybackMode: 'in-app',
    autoplayNext: true,
    defaultLoop: false,
    defaultVolume: 0.8,
    defaultSpeed: 1,
    adshieldEnabled: true,
    ffmpegEnabled: false,
    sfwBlurThumbnails: true,
    privacyPinEnabled: false,
    bossKeyEnabled: false,
    maxConcurrentDownloads: 2,
    // Separate log-level keys per mode: dev defaults to info, production to
    // disabled (null). Neither mode's writes touch the other's key.
    devLogLevel: 'info',
    prodLogLevel: null,
    hardFilter: { ...DEFAULT_HARD_FILTER },
  };
}

function defaultLibrary(): LibraryState {
  return { history: [], queue: [], localFavorites: [], offline: [], downloadTasks: [] };
}

// ── Normalisation helpers ─────────────────────────────────────────────────

/** `null` is explicit (logging disabled); absent/invalid falls back per key. */
function pickLogLevel(v: unknown, fallback: LogLevel | null): LogLevel | null {
  if (v === null) return null;
  return v === 'error' || v === 'warn' || v === 'info' || v === 'debug' ? v : fallback;
}

function pickOneOf<T extends string>(v: unknown, allowed: readonly T[], fallback: T): T {
  return typeof v === 'string' && (allowed as readonly string[]).includes(v) ? (v as T) : fallback;
}

function clampInt(v: number, min: number, max: number, fallback: number): number {
  if (!Number.isFinite(v)) return fallback;
  return Math.min(max, Math.max(min, Math.floor(v)));
}

/**
 * Coerce unknown persisted settings into a valid object, field by field.
 * Never throws.
 */
export function normaliseSettings(raw: unknown, dirs: AppDirectories): StoredSettings {
  const s = isRecord(raw) ? raw : {};
  const defaults = defaultSettings(dirs);

  return {
    colorScheme: pickOneOf(s.colorScheme, ['dark', 'light', 'system'] as const, defaults.colorScheme),
    locale: pickOneOf(s.locale, SUPPORTED_LOCALES, defaults.locale),
    downloadsDir: asString(s.downloadsDir, defaults.downloadsDir) || defaults.downloadsDir,
    preferredQuality: asString(s.preferredQuality, defaults.preferredQuality) || defaults.preferredQuality,
    offlinePlaybackMode: pickOneOf(
      s.offlinePlaybackMode,
      ['in-app', 'system'] as const,
      defaults.offlinePlaybackMode
    ),
    autoplayNext: asBoolean(s.autoplayNext, defaults.autoplayNext),
    defaultLoop: asBoolean(s.defaultLoop, defaults.defaultLoop),
    defaultVolume: Math.min(1, Math.max(0, asNumber(s.defaultVolume, defaults.defaultVolume))),
    defaultSpeed: Math.min(
      2,
      Math.max(0.25, asNumber(s.defaultSpeed, defaults.defaultSpeed))
    ),
    adshieldEnabled: asBoolean(s.adshieldEnabled, defaults.adshieldEnabled),
    ffmpegEnabled: asBoolean(s.ffmpegEnabled, defaults.ffmpegEnabled),
    sfwBlurThumbnails: asBoolean(s.sfwBlurThumbnails, defaults.sfwBlurThumbnails),
    privacyPinEnabled: asBoolean(s.privacyPinEnabled, defaults.privacyPinEnabled),
    bossKeyEnabled: asBoolean(s.bossKeyEnabled, defaults.bossKeyEnabled),
    maxConcurrentDownloads: clampInt(
      asNumber(s.maxConcurrentDownloads, defaults.maxConcurrentDownloads),
      1,
      8,
      defaults.maxConcurrentDownloads
    ),
    devLogLevel: pickLogLevel(s.devLogLevel, defaults.devLogLevel),
    prodLogLevel: pickLogLevel(s.prodLogLevel, defaults.prodLogLevel),
    hardFilter: normaliseHardFilter(s.hardFilter),

    // PIN material survives as-is; only its presence is meaningful here.
    pinSalt: typeof s.pinSalt === 'string' ? s.pinSalt : undefined,
    pinDerived: typeof s.pinDerived === 'string' ? s.pinDerived : undefined,
  };
}

function isPositiveInt(v: unknown): v is number {
  return typeof v === 'number' && Number.isFinite(v) && Math.floor(v) > 0;
}

function normaliseHistory(raw: unknown): WatchHistoryEntry[] {
  return asArray<WatchHistoryEntry>(raw, (item): item is WatchHistoryEntry => {
    if (!isRecord(item) || !isPositiveInt(item.videoId)) return false;
    return true;
  })
    .map((item) => ({
      videoId: Math.floor(item.videoId),
      title: asString(item.title),
      url: asString(item.url),
      thumbUrl: asString(item.thumbUrl),
      durationSec: Math.max(0, asNumber(item.durationSec)),
      positionSec: Math.max(0, asNumber(item.positionSec)),
      updatedAt: Math.max(0, asNumber(item.updatedAt)),
    }))
    .slice(0, HISTORY_LIMIT);
}

function normaliseQueue(raw: unknown): QueueItem[] {
  const seen = new Set<number>();
  const out: QueueItem[] = [];
  for (const item of asArray<QueueItem>(raw, (v): v is QueueItem => isRecord(v) && isPositiveInt(v.videoId))) {
    const videoId = Math.floor(item.videoId);
    if (seen.has(videoId)) continue;
    seen.add(videoId);
    out.push({
      videoId,
      title: asString(item.title),
      url: asString(item.url),
      thumbUrl: asString(item.thumbUrl),
      durationText: asString(item.durationText),
      durationSec: Math.max(0, asNumber(item.durationSec)),
    });
    if (out.length >= QUEUE_LIMIT) break;
  }
  return out;
}

function normaliseFavorites(raw: unknown): LocalFavoriteItem[] {
  return asArray<LocalFavoriteItem>(raw, (v): v is LocalFavoriteItem => isRecord(v) && isPositiveInt(v.videoId)).map(
    (item) => ({
      videoId: Math.floor(item.videoId),
      title: asString(item.title),
      url: asString(item.url),
      thumbUrl: asString(item.thumbUrl),
      addedAt: Math.max(0, asNumber(item.addedAt)),
    })
  );
}

const DOWNLOAD_STATUSES: readonly DownloadStatus[] = [
  'queued',
  'downloading',
  'paused',
  'completed',
  'failed',
  'cancelled',
];

/** Download queue history cap — the file stays bounded across restarts. */
export const DOWNLOAD_TASK_LIMIT = 100;

function normaliseOffline(raw: unknown): OfflineVideoItem[] {
  return asArray<OfflineVideoItem>(
    raw,
    (v): v is OfflineVideoItem => isRecord(v) && isPositiveInt(v.videoId)
  ).map((item) => ({
    videoId: Math.floor(item.videoId),
    title: asString(item.title),
    pageUrl: asString(item.pageUrl),
    filePath: asString(item.filePath),
    mediaUrl: asString(item.mediaUrl),
    posterPath: asString(item.posterPath) || undefined,
    posterUrl: asString(item.posterUrl),
    qualityLabel: asString(item.qualityLabel),
    fileSizeBytes: Math.max(0, asNumber(item.fileSizeBytes)),
    durationSec: Math.max(0, asNumber(item.durationSec)),
    durationText: asString(item.durationText),
    tags: Array.isArray(item.tags) ? item.tags.filter((t): t is string => typeof t === 'string') : [],
    categories: Array.isArray(item.categories)
      ? item.categories.filter((t): t is string => typeof t === 'string')
      : [],
    models: Array.isArray(item.models)
      ? item.models.filter((t): t is string => typeof t === 'string')
      : [],
    downloadedAt: Math.max(0, asNumber(item.downloadedAt)),
  }));
}

function normaliseDownloadTasks(raw: unknown): DownloadTask[] {
  return asArray<DownloadTask>(
    raw,
    (v): v is DownloadTask =>
      isRecord(v) && typeof v.id === 'string' && v.id.length > 0 && isPositiveInt(v.videoId)
  )
    .map((t) => ({
      id: t.id,
      videoId: Math.floor(t.videoId),
      title: asString(t.title),
      qualityLabel: asString(t.qualityLabel),
      url: asString(t.url),
      pageUrl: asString(t.pageUrl),
      thumbUrl: asString(t.thumbUrl),
      fileName: asString(t.fileName),
      destPath: asString(t.destPath),
      status: DOWNLOAD_STATUSES.includes(t.status) ? t.status : 'queued',
      receivedBytes: Math.max(0, asNumber(t.receivedBytes)),
      totalBytes: Math.max(0, asNumber(t.totalBytes)),
      speedBps: 0,
      etaSeconds: 0,
      error: typeof t.error === 'string' && t.error ? t.error : undefined,
      createdAt: Math.max(0, asNumber(t.createdAt)),
    }))
    .slice(0, DOWNLOAD_TASK_LIMIT);
}

function normaliseLibrary(raw: unknown): LibraryState {
  const s = isRecord(raw) ? raw : {};
  return {
    history: normaliseHistory(s.history),
    queue: normaliseQueue(s.queue),
    localFavorites: normaliseFavorites(s.localFavorites),
    offline: normaliseOffline(s.offline),
    downloadTasks: normaliseDownloadTasks(s.downloadTasks),
  };
}

async function readJsonSafe(filePath: string): Promise<unknown> {
  try {
    return JSON.parse(await fsp.readFile(filePath, 'utf8'));
  } catch {
    return {};
  }
}

// ── Store ─────────────────────────────────────────────────────────────────

export class LocalStore {
  readonly dirs: AppDirectories;

  private settings: StoredSettings;
  private library: LibraryState;

  /** Per-file serialized write queue — see `scheduleWrite`. */
  private readonly writeQueues = new Map<string, Promise<void>>();
  private readonly settingsListeners = new Set<SettingsListener>();
  private readonly libraryListeners = new Set<LibraryListener>();

  constructor(options: LocalStoreOptions = {}) {
    this.dirs = options.directories ?? getAppDirectories(options.rootDir);
    // Instant in-memory defaults — no sync disk I/O before first paint.
    this.settings = defaultSettings(this.dirs);
    this.library = defaultLibrary();
  }

  async init(): Promise<void> {
    await Promise.all([
      fsp.mkdir(this.dirs.configDir, { recursive: true }),
      fsp.mkdir(this.dirs.dataDir, { recursive: true }),
      fsp.mkdir(this.dirs.downloadsDir, { recursive: true }),
      fsp.mkdir(this.dirs.cacheDir, { recursive: true }),
    ]);

    const [loadedSettings, loadedLibrary] = await Promise.all([
      readJsonSafe(this.dirs.settingsFile),
      readJsonSafe(this.dirs.libraryFile),
    ]);

    this.settings = normaliseSettings(loadedSettings, this.dirs);
    this.library = normaliseLibrary(loadedLibrary);
  }

  // ── Persistence ─────────────────────────────────────────────────────────

  /**
   * Queue a write, serialized per file.
   *
   * Serialization matters: two rapid updates would otherwise race and the
   * earlier snapshot could land last. Writes are non-blocking to the caller.
   */
  private scheduleWrite(filePath: string, snapshot: string): void {
    const previous = this.writeQueues.get(filePath) ?? Promise.resolve();
    const next = previous
      .catch(() => undefined)
      .then(async () => {
        const tmp = `${filePath}.${process.pid}.${Date.now()}.tmp`;
        await fsp.writeFile(tmp, snapshot, 'utf8');
        await fsp.rename(tmp, filePath);
      })
      .catch(() => {
        // A background flush failure must not break the in-memory state.
      });
    this.writeQueues.set(filePath, next);
  }

  private persistSettings(): void {
    this.scheduleWrite(this.dirs.settingsFile, JSON.stringify(this.settings, null, 2));
  }

  private persistLibrary(): void {
    this.scheduleWrite(this.dirs.libraryFile, JSON.stringify(this.library, null, 2));
  }

  /** Wait for every queued write to settle. Call before exiting. */
  async flushAll(): Promise<void> {
    await Promise.all(this.writeQueues.values());
  }

  // ── Change notification ─────────────────────────────────────────────────

  onSettingsChanged(listener: SettingsListener): () => void {
    this.settingsListeners.add(listener);
    return () => this.settingsListeners.delete(listener);
  }

  onLibraryChanged(listener: LibraryListener): () => void {
    this.libraryListeners.add(listener);
    return () => this.libraryListeners.delete(listener);
  }

  private emitSettings(): void {
    const snapshot = this.getSettings();
    for (const l of this.settingsListeners) {
      try {
        l(snapshot);
      } catch {
        // A broken listener must not prevent the others being notified.
      }
    }
  }

  private emitLibrary(): void {
    const snapshot = this.getLibrary();
    for (const l of this.libraryListeners) {
      try {
        l(snapshot);
      } catch {
        /* ignore */
      }
    }
  }

  // ── Settings ────────────────────────────────────────────────────────────

  /**
   * Public settings view. **PIN material is stripped** — it must never reach
   * the renderer.
   */
  getSettings(): AppSettings {
    const { pinSalt: _salt, pinDerived: _derived, ...publicSettings } = this.settings;
    return publicSettings;
  }

  /**
   * Shallow-merge a patch (nested `hardFilter` merges and re-normalises);
   * PIN material can never be patched in from outside.
   */
  updateSettings(patch: Partial<AppSettings>): AppSettings {
    const { hardFilter, ...rest } = patch;
    this.settings = {
      ...this.settings,
      ...rest,
      hardFilter: hardFilter
        ? normaliseHardFilter({ ...this.settings.hardFilter, ...hardFilter })
        : this.settings.hardFilter,
    };
    // Re-normalise the whole record so a renderer patch cannot smuggle
    // ill-typed values (wrong clamp ranges, bad enum strings) onto disk.
    this.settings = normaliseSettings(this.settings, this.dirs);
    this.persistSettings();
    this.emitSettings();
    return this.getSettings();
  }

  // ── Privacy PIN ─────────────────────────────────────────────────────────

  /** Derive and store a PIN. Returns false for a PIN below the minimum length. */
  async setPin(pin: string): Promise<boolean> {
    const clean = pin.trim();
    if (clean.length < PIN_MIN_LENGTH) return false;

    const salt = crypto.randomBytes(16).toString('hex');
    const derived = (
      await pbkdf2Async(clean, salt, PIN_ITERATIONS, PIN_KEY_LENGTH, PIN_DIGEST)
    ).toString('hex');

    this.settings.pinSalt = salt;
    this.settings.pinDerived = derived;
    this.settings.privacyPinEnabled = true;
    this.persistSettings();
    this.emitSettings();
    return true;
  }

  /**
   * Check a PIN. Returns true when no PIN is configured, so an unconfigured
   * install never blocks.
   */
  async verifyPin(pin: string): Promise<boolean> {
    const { privacyPinEnabled, pinSalt, pinDerived } = this.settings;
    if (!privacyPinEnabled || !pinSalt || !pinDerived) return true;

    const attempt = await pbkdf2Async(pin.trim(), pinSalt, PIN_ITERATIONS, PIN_KEY_LENGTH, PIN_DIGEST);
    const expected = Buffer.from(pinDerived, 'hex');

    // Constant-time compare — never short-circuit on a secret.
    if (attempt.length !== expected.length) return false;
    return crypto.timingSafeEqual(attempt, expected);
  }

  clearPin(): boolean {
    this.settings.privacyPinEnabled = false;
    delete this.settings.pinSalt;
    delete this.settings.pinDerived;
    this.persistSettings();
    this.emitSettings();
    return true;
  }

  // ── Library ─────────────────────────────────────────────────────────────

  getLibrary(): LibraryState {
    return this.library;
  }

  /** Record a watch, de-duplicating the video and keeping the newest first. */
  recordHistory(entry: Omit<WatchHistoryEntry, 'updatedAt'>): LibraryState {
    const clean: WatchHistoryEntry = {
      ...entry,
      videoId: Math.floor(entry.videoId),
      durationSec: Math.max(0, entry.durationSec),
      positionSec: Math.max(0, entry.positionSec),
      updatedAt: Date.now(),
    };
    if (!Number.isFinite(clean.videoId) || clean.videoId <= 0) return this.getLibrary();
    const rest = this.library.history.filter((h) => h.videoId !== clean.videoId);
    rest.unshift(clean);
    this.library.history = rest.slice(0, HISTORY_LIMIT);
    this.persistLibrary();
    this.emitLibrary();
    return this.getLibrary();
  }

  clearHistory(): LibraryState {
    this.library.history = [];
    this.persistLibrary();
    this.emitLibrary();
    return this.getLibrary();
  }

  /** Replace the watch queue (renderer owns ordering; store validates/dedupes). */
  setQueue(items: QueueItem[]): LibraryState {
    this.library.queue = normaliseQueue(items);
    this.persistLibrary();
    this.emitLibrary();
    return this.getLibrary();
  }

  // ── Offline library & download queue ────────────────────────────────────

  getOfflineLibrary(): OfflineVideoItem[] {
    return [...this.library.offline];
  }

  upsertOfflineVideo(item: OfflineVideoItem): OfflineVideoItem[] {
    const rest = this.library.offline.filter((v) => v.videoId !== item.videoId);
    this.library.offline = [item, ...rest];
    this.persistLibrary();
    this.emitLibrary();
    return this.getOfflineLibrary();
  }

  removeOfflineVideo(videoId: number): OfflineVideoItem[] {
    this.library.offline = this.library.offline.filter((v) => v.videoId !== videoId);
    this.persistLibrary();
    this.emitLibrary();
    return this.getOfflineLibrary();
  }

  getDownloadTasks(): DownloadTask[] {
    return [...this.library.downloadTasks];
  }

  /**
   * Persist the download queue snapshot (structural changes only — the
   * manager does not call this on progress ticks). Speed/eta are transient
   * and normalised to zero on load.
   */
  setDownloadTasks(tasks: DownloadTask[]): DownloadTask[] {
    this.library.downloadTasks = normaliseDownloadTasks(tasks);
    this.persistLibrary();
    this.emitLibrary();
    return this.getDownloadTasks();
  }

  toggleLocalFavorite(item: Omit<LocalFavoriteItem, 'addedAt'>): LibraryState {
    const videoId = Math.floor(item.videoId);
    if (!Number.isFinite(videoId) || videoId <= 0) return this.getLibrary();
    const idx = this.library.localFavorites.findIndex((f) => f.videoId === videoId);
    if (idx >= 0) {
      this.library.localFavorites.splice(idx, 1);
    } else {
      this.library.localFavorites.unshift({ ...item, videoId, addedAt: Date.now() });
    }
    this.persistLibrary();
    this.emitLibrary();
    return this.getLibrary();
  }
}
