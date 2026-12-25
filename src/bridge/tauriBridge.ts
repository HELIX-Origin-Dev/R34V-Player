/**
 * Tauri bridge implementing the `window.desktop` contract for R34V
 * Player (see src/shared/ipc.ts).
 *
 * Port of the former Electron main-process services onto the
 * template's legitimate surfaces only:
 *   - catalog/detail/taxonomy/account pages: plugin-http fetch of
 *     the real site HTML, parsed with the shared KVS parser
 *     (no hidden browser, no CDP — same approach as NH Reader);
 *   - settings/library/downloads state: Rust SQLite store commands
 *     (cache/secure vault), serialized snapshot writes;
 *   - downloads: streamed fetch -> plugin-fs file writes with
 *     progress events; offline items keep their file path and are
 *     served to the player through the asset protocol;
 *   - playback: direct CDN stream URL (phase 1; a local range
 *     proxy follows only if WebKitGTK rejects a rendition);
 *   - account actions: the site's async JSON form endpoints,
 *     session cookies held by the plugin-http client;
 *   - app update check/install + notifications: template updater
 *     wiring shared with NH Reader.
 */
import { convertFileSrc, invoke } from '@tauri-apps/api/core';
import { getVersion } from '@tauri-apps/api/app';
import { getCurrentWindow } from '@tauri-apps/api/window';
import { fetch as httpFetch } from '@tauri-apps/plugin-http';
import { open as dialogOpen } from '@tauri-apps/plugin-dialog';
import { mkdir, open as openFile, remove } from '@tauri-apps/plugin-fs';
import { openPath, openUrl } from '@tauri-apps/plugin-opener';
import { register as registerShortcut, unregister as unregisterShortcut } from '@tauri-apps/plugin-global-shortcut';
import { check as checkUpdater, type Update } from '@tauri-apps/plugin-updater';
import { isPermissionGranted, requestPermission, sendNotification } from '@tauri-apps/plugin-notification';
import type { DesktopBridge } from '../shared/ipc';
import type {
  AccountFilters,
  AccountTab,
  AdShieldStats,
  AppInfo,
  AppSettings,
  AppUpdateInfo,
  AuthState,
  CacheStats,
  CatalogQuery,
  CatalogResult,
  DownloadTask,
  EnqueueDownloadRequest,
  LibraryState,
  OfflineVideoItem,
  PrepareStreamRequest,
  SubscribeKind,
  TaxonomyKind,
  TaxonomyResult,
  VideoDetail,
  VideoSummary,
} from '../shared/types';
import {
  parseLoginForm,
  parsePagination,
  parsePlaylists,
  parseTaxonomyList,
  parseVideoCards,
  parseVideoDetail,
} from '../shared/kvsParser';
import { buildFeedUrl, isVerificationChallengeHtml, parseVideoIdFromUrl } from '../shared/urlHelpers';
import { DEFAULT_HARD_FILTER, filterVideos } from '../shared/hardFilter';
import { SITE_BASE_URL } from '../shared/adblockRules';

// ── Store helpers (Rust SQLite worker via store commands) ──────────

async function cacheGet(key: string): Promise<string | null> {
  return (await invoke<string | null>('cache_get', { key })) ?? null;
}
async function cachePut(key: string, value: string): Promise<void> {
  await invoke('cache_put', { key, value });
}
async function secureGet(key: string): Promise<string | null> {
  return (await invoke<string | null>('secure_get', { key })) ?? null;
}
async function secureSet(key: string, value: string): Promise<void> {
  await invoke('secure_set', { key, value });
}

const STATE_KEY = 'r34v.state.v1';
const API_CACHE_PREFIX = 'r34v.apicache.';
const API_CACHE_INDEX_KEY = 'r34v.apicache.index.v1';
const API_CACHE_MAX_ENTRIES = 250;
const CATALOG_TTL_MS = 5 * 60_000;
const DETAIL_TTL_MS = 30 * 60_000;
const TAXONOMY_TTL_MS = 15 * 60_000;
const HISTORY_LIMIT = 250;
const QUEUE_LIMIT = 200;
const BOSS_ACCEL = 'CommandOrControl+Shift+R';

const yieldTurn = () => new Promise<void>((resolve) => setTimeout(resolve, 0));

function hashKey(s: string): string {
  let h = 5381;
  for (let i = 0; i < s.length; i++) h = ((h << 5) + h + s.charCodeAt(i)) >>> 0;
  return h.toString(36);
}

interface ApiCacheEntry<T = unknown> {
  value: T;
  fetchedAt: number;
  ttlMs: number;
  bytes: number;
}

// Authoritative in-memory API cache backed by the Rust SQLite CacheWorker
// thread: reads resolve from RAM in <1ms; writes flush asynchronously on a
// debounced background queue so disk I/O never blocks UI interaction.
const apiCacheMem = new Map<string, ApiCacheEntry>();
const apiCacheIndex = new Map<string, { fetchedAt: number; ttlMs: number; bytes: number }>();
const inflightRequests = new Map<string, Promise<unknown>>();
let apiCacheIndexDirty = false;
let apiCacheIndexTimer: ReturnType<typeof setTimeout> | null = null;

function scheduleCacheIndexFlush(): void {
  apiCacheIndexDirty = true;
  if (apiCacheIndexTimer) return;
  apiCacheIndexTimer = setTimeout(() => {
    apiCacheIndexTimer = null;
    if (!apiCacheIndexDirty) return;
    apiCacheIndexDirty = false;
    const obj: Record<string, { fetchedAt: number; ttlMs: number; bytes: number }> = {};
    for (const [k, meta] of apiCacheIndex.entries()) obj[k] = meta;
    void cachePut(API_CACHE_INDEX_KEY, JSON.stringify(obj)).catch(() => undefined);
  }, 250);
}

async function readApiCache<T>(key: string): Promise<ApiCacheEntry<T> | null> {
  const mem = apiCacheMem.get(key) as ApiCacheEntry<T> | undefined;
  if (mem) return mem;
  if (!apiCacheIndex.has(key)) return null;
  const raw = await cacheGet(`${API_CACHE_PREFIX}${hashKey(key)}`).catch(() => null);
  if (!raw) {
    apiCacheIndex.delete(key);
    return null;
  }
  try {
    const parsed = JSON.parse(raw) as ApiCacheEntry<T>;
    apiCacheMem.set(key, parsed);
    return parsed;
  } catch {
    apiCacheIndex.delete(key);
    return null;
  }
}

function writeApiCache<T>(key: string, value: T, ttlMs: number): void {
  const serialized = JSON.stringify({ value, fetchedAt: Date.now(), ttlMs, bytes: 0 });
  const bytes = serialized.length;
  const entry: ApiCacheEntry<T> = { value, fetchedAt: Date.now(), ttlMs, bytes };
  apiCacheMem.set(key, entry);
  apiCacheIndex.set(key, { fetchedAt: entry.fetchedAt, ttlMs, bytes });
  // Bound memory + SQLite index size by evicting oldest entries in background.
  if (apiCacheIndex.size > API_CACHE_MAX_ENTRIES) {
    const oldest = [...apiCacheIndex.entries()].sort((a, b) => a[1].fetchedAt - b[1].fetchedAt);
    while (apiCacheIndex.size > API_CACHE_MAX_ENTRIES && oldest.length > 0) {
      const [evictKey] = oldest.shift()!;
      apiCacheIndex.delete(evictKey);
      apiCacheMem.delete(evictKey);
      void invoke('cache_delete', { key: `${API_CACHE_PREFIX}${hashKey(evictKey)}` }).catch(() => undefined);
    }
  }
  void cachePut(`${API_CACHE_PREFIX}${hashKey(key)}`, JSON.stringify(entry)).catch(() => undefined);
  scheduleCacheIndexFlush();
}

async function cachedFetch<T>(
  key: string,
  ttlMs: number,
  forceRefresh: boolean,
  loader: () => Promise<T>,
  shouldCache: (val: T) => boolean = () => true,
): Promise<T> {
  await ensureInit();
  const cached = !forceRefresh ? await readApiCache<T>(key) : null;
  const now = Date.now();
  if (cached && now - cached.fetchedAt < cached.ttlMs) {
    return cached.value;
  }
  const runFresh = (): Promise<T> => {
    const existing = inflightRequests.get(key) as Promise<T> | undefined;
    if (existing) return existing;
    const promise = (async () => {
      try {
        const fresh = await loader();
        if (shouldCache(fresh)) writeApiCache(key, fresh, ttlMs);
        return fresh;
      } finally {
        inflightRequests.delete(key);
      }
    })();
    inflightRequests.set(key, promise);
    return promise;
  };
  // Stale-while-revalidate: serve stale in-memory/SQLite entry immediately and
  // refresh in the background so navigation never blocks on network latency.
  if (cached) {
    void runFresh().catch(() => undefined);
    return cached.value;
  }
  return await runFresh();
}

interface PersistedState {
  settings: AppSettings;
  library: LibraryState;
}

function defaultSettings(): AppSettings {
  return {
    colorScheme: 'system',
    locale: 'en',
    downloadsDir: '',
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
    devLogLevel: 'info',
    prodLogLevel: null,
    hardFilter: { ...DEFAULT_HARD_FILTER },
  };
}

function defaultLibrary(): LibraryState {
  return {
    history: [],
    queue: [],
    localFavorites: [],
    pendingFavouriteRemovals: [],
    offline: [],
    downloadTasks: [],
  };
}

let settingsState: AppSettings | null = null;
let libraryState: LibraryState | null = null;
let initPromise: Promise<void> | null = null;
let persistTimer: ReturnType<typeof setTimeout> | null = null;

const listeners = {
  settingsChanged: new Set<(s: AppSettings) => void>(),
  libraryChanged: new Set<(s: LibraryState) => void>(),
  adshieldUpdated: new Set<(s: AdShieldStats) => void>(),
  authChanged: new Set<(s: AuthState) => void>(),
  downloadProgress: new Set<(s: DownloadTask[]) => void>(),
  bossKey: new Set<() => void>(),
};

function emit(channel: keyof typeof listeners, value: unknown): void {
  for (const cb of listeners[channel]) {
    try {
      (cb as (v: unknown) => void)(value);
    } catch {
      // listener errors never break the bridge
    }
  }
}
function emitSettings(): void {
  if (settingsState) emit('settingsChanged', settingsState);
}
function emitLibrary(): void {
  if (libraryState) emit('libraryChanged', libraryState);
}

function schedulePersist(): void {
  if (persistTimer) return;
  persistTimer = setTimeout(() => {
    persistTimer = null;
    void persistNow();
  }, 150);
}

async function persistNow(): Promise<void> {
  try {
    const payload: PersistedState = {
      settings: settingsState ?? defaultSettings(),
      library: libraryState ?? defaultLibrary(),
    };
    await cachePut(STATE_KEY, JSON.stringify(payload));
  } catch {
    // persistence is best-effort; in-memory state stays authoritative
  }
}

async function ensureInit(): Promise<void> {
  if (settingsState && libraryState) return;
  if (!initPromise) {
    initPromise = (async () => {
      let loaded: PersistedState | null = null;
      try {
        const raw = await cacheGet(STATE_KEY);
        if (raw) loaded = JSON.parse(raw) as PersistedState;
      } catch {
        loaded = null;
      }
      settingsState = { ...defaultSettings(), ...(loaded?.settings ?? {}), colorScheme: 'system' };
      if (!settingsState.downloadsDir) settingsState.downloadsDir = '';
      libraryState = { ...defaultLibrary(), ...(loaded?.library ?? {}) };
      try {
        const idxRaw = await cacheGet(API_CACHE_INDEX_KEY);
        if (idxRaw) {
          const parsed = JSON.parse(idxRaw) as Record<string, { fetchedAt: number; ttlMs: number; bytes: number }>;
          for (const [k, meta] of Object.entries(parsed)) {
            if (meta && typeof meta.fetchedAt === 'number') apiCacheIndex.set(k, meta);
          }
        }
      } catch {
        // corrupt cache index starts clean
      }
      await applyBossKeySetting();
    })();
  }
  await initPromise;
}

// ── HTTP helpers (plugin-http; session cookies persist in-client) ──

async function fetchText(url: string, init?: RequestInit): Promise<string> {
  const resp = await httpFetch(url, init);
  return await resp.text();
}

async function fetchJson<T>(url: string, init?: RequestInit): Promise<T> {
  const text = await fetchText(url, init);
  return JSON.parse(text) as T;
}

const ASYNC_HEADERS: Record<string, string> = {
  'Content-Type': 'application/x-www-form-urlencoded; charset=UTF-8',
  'X-Requested-With': 'XMLHttpRequest',
};

async function postKvsAction(params: Record<string, string | number>): Promise<{ status?: string; message?: string }> {
  const body = new URLSearchParams({ mode: 'async', format: 'json' });
  for (const [k, v] of Object.entries(params)) body.set(k, String(v));
  const text = await fetchText(`${SITE_BASE_URL}/`, {
    method: 'POST',
    headers: ASYNC_HEADERS,
    body: body.toString(),
  });
  try {
    return JSON.parse(text) as { status?: string; message?: string };
  } catch {
    return { status: 'success' };
  }
}

// ── Auth state ──────────────────────────────────────────────────────

const EMPTY_FILTERS: AccountFilters = { loggedIn: false, tags: [], categories: [], models: [], uploaders: [] };
let authUser: AuthState['user'] = null;
let accountFilters: AccountFilters = { ...EMPTY_FILTERS };
let verificationRequired = false;
let lastUsername = '';

function currentAuthState(): AuthState {
  return {
    isAuthenticated: authUser !== null,
    user: authUser,
    accountFilters,
    verificationRequired,
  };
}

function emitAuth(): void {
  emit('authChanged', currentAuthState());
}

async function refreshAuthState(): Promise<AuthState> {
  try {
    const text = await fetchText(`${SITE_BASE_URL}/?mode=async&format=json&action=js_user_status`, {
      headers: { 'X-Requested-With': 'XMLHttpRequest' },
    });
    if (isVerificationChallengeHtml(text)) {
      verificationRequired = true;
      emitAuth();
      return currentAuthState();
    }
    verificationRequired = false;
    let parsed: Record<string, unknown> | null = null;
    try {
      parsed = JSON.parse(text) as Record<string, unknown>;
    } catch {
      parsed = null;
    }
    const id = Number.parseInt(String(parsed?.id ?? parsed?.user_id ?? '0'), 10);
    if (Number.isFinite(id) && id > 0) {
      authUser = {
        id,
        username: String(parsed?.username || parsed?.display_name || lastUsername || `Member #${id}`),
        avatarUrl: parsed?.avatar ? String(parsed.avatar) : undefined,
        profileUrl: `${SITE_BASE_URL}/members/${id}/`,
      };
      await syncAccountFilters();
    } else {
      authUser = null;
      accountFilters = { ...EMPTY_FILTERS };
    }
  } catch {
    // offline/network failure: keep the last known state
  }
  emitAuth();
  return currentAuthState();
}

function toIdList(v: unknown): number[] {
  if (!Array.isArray(v)) return [];
  return v.map((x) => Number.parseInt(String(x), 10)).filter((n) => Number.isFinite(n) && n > 0);
}

async function syncAccountFilters(): Promise<AccountFilters> {
  try {
    const json = await fetchJson<{
      status?: string;
      logged_in?: boolean;
      tags?: unknown[];
      categories?: unknown[];
      models?: unknown[];
      uploaders?: unknown[];
    }>(`${SITE_BASE_URL}/my_filters.php`, { headers: { 'X-Requested-With': 'XMLHttpRequest' } });
    if (json?.status === 'success' && json.logged_in) {
      accountFilters = {
        loggedIn: true,
        tags: toIdList(json.tags),
        categories: toIdList(json.categories),
        models: toIdList(json.models),
        uploaders: toIdList(json.uploaders),
      };
    }
  } catch {
    // keep previous filters
  }
  return accountFilters;
}

// ── Catalog ─────────────────────────────────────────────────────────

async function fetchCatalogPage(
  query: CatalogQuery,
  forceRefresh = false,
): Promise<{ cards: VideoSummary[]; totalPages: number; title: string; verificationRequired: boolean }> {
  const url = buildFeedUrl({ ...query, page: query.page ?? 1 });
  return cachedFetch(
    `catalog:${url}`,
    CATALOG_TTL_MS,
    forceRefresh,
    async () => {
      const html = await fetchText(url);
      await yieldTurn();
      if (isVerificationChallengeHtml(html)) {
        return { cards: [], totalPages: 1, title: '', verificationRequired: true };
      }
      const cards = parseVideoCards(html);
      const pagination = parsePagination(html, query.page ?? 1);
      return { cards, totalPages: pagination.totalPages, title: '', verificationRequired: false };
    },
    (res) => !res.verificationRequired && res.cards.length > 0,
  );
}

async function applyHardFilter(cards: VideoSummary[]) {
  await ensureInit();
  const settings = settingsState ?? defaultSettings();
  const account = authUser && settings.hardFilter.syncAccountFilters ? accountFilters : null;
  return filterVideos(cards, settings.hardFilter, account);
}

// ── Downloads ───────────────────────────────────────────────────────

const activeDownloads = new Map<string, AbortController>();
const pausedTasks = new Set<string>();
const downloadMeta = new Map<string, { durationSec: number; durationText: string; tags: string[]; categories: string[]; models: string[] }>();
let downloadPumpRunning = false;

function emitDownloads(): void {
  if (libraryState) emit('downloadProgress', libraryState.downloadTasks);
}

function sanitizeFileName(title: string): string {
  return title.replace(/[<>:"/\\|?*\u0000-\u001f]/g, ' ').replace(/\s+/g, ' ').trim().slice(0, 120) || 'video';
}

function extFromUrl(url: string): string {
  const m = url.split('?')[0].match(/\.([a-z0-9]{2,5})$/i);
  return m ? `.${m[1].toLowerCase()}` : '.mp4';
}

async function persistLibrary(): Promise<void> {
  schedulePersist();
  emitLibrary();
  emitDownloads();
}

async function runDownload(taskId: string): Promise<void> {
  await ensureInit();
  const lib = libraryState;
  if (!lib) return;
  const task = lib.downloadTasks.find((t) => t.id === taskId);
  if (!task || task.status !== 'queued') return;
  const settings = settingsState ?? defaultSettings();
  await allowDir(settings.downloadsDir || task.destPath.slice(0, task.destPath.lastIndexOf('/')));
  task.status = 'downloading';
  task.error = undefined;
  emitDownloads();
  const controller = new AbortController();
  activeDownloads.set(taskId, controller);
  let handle: Awaited<ReturnType<typeof openFile>> | null = null;
  try {
    const resp = await httpFetch(task.url, { signal: controller.signal });
    if (!resp.ok) throw new Error(`HTTP ${resp.status} when downloading ${task.title}`);
    const total = Number(resp.headers.get('content-length') ?? 0) || task.totalBytes || 0;
    task.totalBytes = total;
    const reader = resp.body?.getReader();
    if (!reader) throw new Error('Download stream unavailable.');
    const destDir = task.destPath.slice(0, task.destPath.lastIndexOf('/'));
    if (destDir) await mkdir(destDir, { recursive: true }).catch(() => undefined);
    handle = await openFile(task.destPath, { create: true, write: true, truncate: true });
    const started = Date.now();
    let lastBytes = 0;
    let lastAt = started;
    for (;;) {
      const { done, value } = await reader.read();
      if (done) break;
      if (controller.signal.aborted) throw new Error('__aborted__');
      await handle.write(value);
      task.receivedBytes += value.byteLength;
      const now = Date.now();
      if (now - lastAt >= 500) {
        const dt = (now - lastAt) / 1000;
        task.speedBps = dt > 0 ? Math.round((task.receivedBytes - lastBytes) / dt) : 0;
        task.etaSeconds = task.speedBps > 0 && total > 0 ? Math.max(0, Math.round((total - task.receivedBytes) / task.speedBps)) : 0;
        lastBytes = task.receivedBytes;
        lastAt = now;
        emitDownloads();
      }
    }
    await handle.close();
    handle = null;
    task.status = 'completed';
    task.speedBps = 0;
    task.etaSeconds = 0;
    const offline: OfflineVideoItem = {
      videoId: task.videoId,
      title: task.title,
      pageUrl: task.pageUrl,
      filePath: task.destPath,
      mediaUrl: convertFileSrc(task.destPath),
      posterUrl: task.thumbUrl,
      qualityLabel: task.qualityLabel,
      fileSizeBytes: task.receivedBytes,
      durationSec: downloadMeta.get(task.id)?.durationSec ?? 0,
      durationText: downloadMeta.get(task.id)?.durationText ?? '',
      tags: downloadMeta.get(task.id)?.tags ?? [],
      categories: downloadMeta.get(task.id)?.categories ?? [],
      models: downloadMeta.get(task.id)?.models ?? [],
      downloadedAt: Date.now(),
    };
    lib.offline = [offline, ...lib.offline.filter((o) => o.videoId !== offline.videoId)];
  } catch (err) {
    if (handle) await handle.close().catch(() => undefined);
    if (controller.signal.aborted) {
      task.status = pausedTasks.has(task.id) ? 'paused' : 'cancelled';
    } else {
      task.status = 'failed';
      task.error = err instanceof Error ? err.message : String(err);
    }
    task.speedBps = 0;
    task.etaSeconds = 0;
  } finally {
    activeDownloads.delete(taskId);
    await persistLibrary();
    void pumpDownloads();
  }
}

async function pumpDownloads(): Promise<void> {
  if (downloadPumpRunning || !libraryState) return;
  downloadPumpRunning = true;
  try {
    await ensureInit();
    const max = Math.max(1, settingsState?.maxConcurrentDownloads ?? 2);
    for (;;) {
      const active = libraryState.downloadTasks.filter((t) => t.status === 'downloading').length;
      if (active >= max) break;
      const next = libraryState.downloadTasks.find((t) => t.status === 'queued');
      if (!next) break;
      void runDownload(next.id);
    }
  } finally {
    downloadPumpRunning = false;
  }
}

// ── Boss key ────────────────────────────────────────────────────────

let bossKeyRegistered = false;
async function applyBossKeySetting(): Promise<void> {
  const enabled = Boolean(settingsState?.bossKeyEnabled);
  try {
    if (enabled && !bossKeyRegistered) {
      await registerShortcut(BOSS_ACCEL, () => emit('bossKey', undefined));
      bossKeyRegistered = true;
    } else if (!enabled && bossKeyRegistered) {
      await unregisterShortcut(BOSS_ACCEL);
      bossKeyRegistered = false;
    }
  } catch {
    // shortcut registration is best-effort (conflicts, permissions)
  }
}

// ── PIN (WebCrypto PBKDF2; material only in the secure vault) ──────

async function pinDerive(pin: string, saltB64: string): Promise<string> {
  const enc = new TextEncoder();
  const saltBytes = Uint8Array.from(atob(saltB64), (c) => c.charCodeAt(0));
  const key = await crypto.subtle.importKey('raw', enc.encode(pin), 'PBKDF2', false, ['deriveBits']);
  const bits = await crypto.subtle.deriveBits(
    { name: 'PBKDF2', salt: saltBytes, iterations: 120_000, hash: 'SHA-256' },
    key,
    256,
  );
  let bin = '';
  for (const b of new Uint8Array(bits)) bin += String.fromCharCode(b);
  return btoa(bin);
}

// ── Updater (template pattern shared with NH Reader) ───────────────

let pendingAppUpdate: Update | null = null;

// ── Directory allowlisting (runtime fs scope extension) ────────────

const allowedDirs = new Set<string>();
async function allowDir(dir: string): Promise<void> {
  if (!dir || allowedDirs.has(dir)) return;
  allowedDirs.add(dir);
  await invoke('fs_allow_dir', { path: dir }).catch(() => undefined);
}

// ── Bridge ──────────────────────────────────────────────────────────

const bridge: DesktopBridge = {
  app: {
    getInfo: async (): Promise<AppInfo> => {
      let version = '0.0.0';
      try {
        version = await getVersion();
      } catch {
        version = '0.0.0';
      }
      const ua = typeof navigator !== 'undefined' ? navigator.userAgent : '';
      const chrome = /Chrome\/([\d.]+)/.exec(ua)?.[1] ?? '';
      return {
        name: 'R34V Player',
        version,
        electron: 'tauri',
        chrome,
        node: '',
        platform: platformId(),
        windowControls: 'native',
        isPackaged: false,
      };
    },
    openExternal: async (url: string) => {
      try {
        const parsed = new URL(url);
        if (parsed.protocol !== 'http:' && parsed.protocol !== 'https:') return false;
        await openUrl(parsed.href);
        return true;
      } catch {
        return false;
      }
    },
    quit: async () => {
      await getCurrentWindow().close();
    },
    checkForUpdate: async () => {
      try {
        const update = await checkUpdater();
        if (!update) return null;
        pendingAppUpdate = update;
        return { version: update.version, notes: update.body ?? '', date: update.date ?? '' } satisfies AppUpdateInfo;
      } catch {
        return null;
      }
    },
    installUpdate: async (onProgress?: (percent: number) => void) => {
      try {
        if (!pendingAppUpdate) {
          pendingAppUpdate = await checkUpdater();
          if (!pendingAppUpdate) return false;
        }
        const layout = await invoke<string>('install_layout').catch(() => 'portable');
        if (layout === 'package') {
          await openUrl(
            `https://github.com/HELIX-Origin-Dev/R34V-Player/releases/tag/v${pendingAppUpdate.version}`,
          ).catch(() => undefined);
          return false;
        }
        let downloaded = 0;
        let total = 0;
        await pendingAppUpdate.downloadAndInstall((event) => {
          if (event.event === 'Started') {
            total = event.data.contentLength ?? 0;
          } else if (event.event === 'Progress') {
            downloaded += event.data.chunkLength;
            onProgress?.(total > 0 ? Math.round((downloaded / total) * 100) : 0);
          }
        });
        await invoke('relaunch_app').catch(() => undefined);
        return true;
      } catch {
        return false;
      }
    },
    notifyUpdate: async (version: string) => {
      try {
        let granted = await isPermissionGranted();
        if (!granted) granted = (await requestPermission()) === 'granted';
        if (!granted) return;
        sendNotification({
          title: 'R34V Player update available',
          body: `Version ${version} is ready to install.`,
        });
      } catch {
        // best-effort
      }
    },
  },

  window: {
    minimize: async () => {
      await getCurrentWindow().minimize();
    },
    maximize: async () => {
      await getCurrentWindow().toggleMaximize();
    },
    close: async () => {
      await getCurrentWindow().close();
    },
  },

  settings: {
    get: async () => {
      await ensureInit();
      return settingsState ?? defaultSettings();
    },
    update: async (patch) => {
      await ensureInit();
      const next = { ...(settingsState ?? defaultSettings()), ...patch };
      settingsState = next;
      emitSettings();
      await persistNow();
      await applyBossKeySetting();
      return next;
    },
    pickDownloadDir: async () => {
      const picked = await dialogOpen({ directory: true, multiple: false }).catch(() => null);
      if (typeof picked !== 'string' || !picked) return null;
      await allowDir(picked);
      return picked;
    },
    setPin: async (pin: string) => {
      if (pin.length < 4) return false;
      const salt = crypto.getRandomValues(new Uint8Array(16));
      const saltB64 = btoa(String.fromCharCode(...salt));
      const hash = await pinDerive(pin, saltB64);
      await secureSet('pin.salt', saltB64);
      await secureSet('pin.hash', hash);
      await ensureInit();
      if (settingsState) {
        settingsState = { ...settingsState, privacyPinEnabled: true };
        emitSettings();
        await persistNow();
      }
      return true;
    },
    verifyPin: async (pin: string) => {
      const salt = await secureGet('pin.salt').catch(() => null);
      const hash = await secureGet('pin.hash').catch(() => null);
      if (!salt || !hash || !pin) return false;
      return (await pinDerive(pin, salt)) === hash;
    },
    clearPin: async () => {
      await invoke('secure_delete', { key: 'pin.salt' }).catch(() => undefined);
      await invoke('secure_delete', { key: 'pin.hash' }).catch(() => undefined);
      await ensureInit();
      if (settingsState) {
        settingsState = { ...settingsState, privacyPinEnabled: false };
        emitSettings();
        await persistNow();
      }
      return true;
    },
  },

  api: {
    getCatalog: async (query) => {
      await ensureInit();
      const { cards, totalPages, verificationRequired: challenge } = await fetchCatalogPage({ ...query, page: query.page ?? 1 });
      const filtered = await applyHardFilter(cards);
      const page = query.page ?? 1;
      return {
        items: filtered.items,
        hiddenCount: filtered.hiddenCount,
        hiddenByReason: filtered.hiddenByReason,
        totalRawCount: cards.length,
        pagination: { currentPage: page, totalPages, hasNext: page < totalPages, hasPrev: page > 1 },
        title: '',
        verificationRequired: challenge,
      } satisfies CatalogResult;
    },
    getFeedPage: async (req) => {
      await ensureInit();
      const { cards, totalPages, verificationRequired: challenge } = await fetchCatalogPage(
        { ...req.query, page: req.page },
        Boolean(req.forceRefresh),
      );
      const filtered = await applyHardFilter(cards);
      const items = filtered.items.slice(0, req.pageSize);
      return {
        items,
        page: req.page,
        pageSize: req.pageSize,
        totalPages,
        hasNext: req.page < totalPages,
        hiddenCount: filtered.hiddenCount,
        title: '',
        verificationRequired: challenge,
        fetchedUpstreamPages: 1,
      };
    },
    getVideoDetail: async (videoUrlOrId) => {
      const text = String(videoUrlOrId);
      const id = parseVideoIdFromUrl(text);
      const url = id !== null && !/^https?:\/\//i.test(text) ? `${SITE_BASE_URL}/video/${id}/` : text;
      const fullUrl = url.startsWith('http') ? url : `${SITE_BASE_URL}${url.startsWith('/') ? '' : '/'}${url}`;
      return cachedFetch(
        `detail:${fullUrl}`,
        DETAIL_TTL_MS,
        false,
        async () => {
          const html = await fetchText(fullUrl);
          await yieldTurn();
          if (isVerificationChallengeHtml(html)) {
            const err = new Error('Verification required — please retry.');
            (err as { verificationRequired?: boolean }).verificationRequired = true;
            throw err;
          }
          return parseVideoDetail(html, fullUrl) as VideoDetail;
        },
        (detail) => Boolean(detail && detail.id > 0),
      );
    },
    getTaxonomies: async (kind, page = 1, sortBy?: string) => {
      const qs = new URLSearchParams();
      if (page > 1) qs.set('page', String(page));
      if (sortBy) qs.set('sort_by', sortBy);
      const suffix = qs.toString() ? `?${qs.toString()}` : '';
      const url = `${SITE_BASE_URL}/${kind}/${pageSuffix(kind, page)}${suffix}`;
      return cachedFetch(
        `tax:${url}`,
        TAXONOMY_TTL_MS,
        false,
        async () => {
          const html = await fetchText(url);
          await yieldTurn();
          const items = parseTaxonomyList(html, kind);
          return {
            items,
            pagination: parsePagination(html, page),
            verificationRequired: isVerificationChallengeHtml(html),
          } satisfies TaxonomyResult;
        },
        (res) => !res.verificationRequired && res.items.length > 0,
      );
    },
    suggestTaxonomy: async (kind, query) => {
      const file = kind === 'tags' ? 'tags_json.php' : kind === 'categories' ? 'categories_json.php' : 'models_json.php';
      const params = new URLSearchParams({ q: query, advanced_search: 'true' });
      if (kind === 'tags') params.set('id', 'true');
      const reqUrl = `${SITE_BASE_URL}/${file}?${params.toString()}`;
      return cachedFetch(
        `suggest:${reqUrl}`,
        TAXONOMY_TTL_MS,
        false,
        async () => {
          try {
            const text = await fetchText(reqUrl);
            const parsed = JSON.parse(text) as { items?: Array<Record<string, unknown>> };
            const items = Array.isArray(parsed.items) ? parsed.items : [];
            return items
              .map((it) => ({
                id: Number.parseInt(String(it.id ?? it.value ?? '0'), 10),
                title: String(it.title ?? it.name ?? it.label ?? ''),
              }))
              .filter((s) => Number.isFinite(s.id) && s.id > 0 && s.title);
          } catch {
            return [];
          }
        },
        (list) => list.length > 0,
      );
    },
    getCacheStats: async (): Promise<CacheStats> => {
      await ensureInit();
      let bytes = 0;
      for (const meta of apiCacheIndex.values()) bytes += meta.bytes;
      return { entries: apiCacheIndex.size, bytes };
    },
  },

  library: {
    get: async () => {
      await ensureInit();
      return libraryState ?? defaultLibrary();
    },
    recordHistory: async (entry) => {
      await ensureInit();
      const lib = libraryState ?? defaultLibrary();
      const stamped = { ...entry, updatedAt: Date.now() };
      lib.history = [stamped, ...lib.history.filter((h) => h.videoId !== stamped.videoId)].slice(0, HISTORY_LIMIT);
      libraryState = lib;
      await persistLibrary();
      return lib;
    },
    clearHistory: async () => {
      await ensureInit();
      const lib = libraryState ?? defaultLibrary();
      lib.history = [];
      libraryState = lib;
      await persistLibrary();
      return lib;
    },
    setQueue: async (items) => {
      await ensureInit();
      const lib = libraryState ?? defaultLibrary();
      lib.queue = items.slice(0, QUEUE_LIMIT);
      libraryState = lib;
      await persistLibrary();
      return lib;
    },
    toggleLocalFavorite: async (item) => {
      await ensureInit();
      const lib = libraryState ?? defaultLibrary();
      const pending = new Set(lib.pendingFavouriteRemovals ?? []);
      const exists = lib.localFavorites.some((f) => f.videoId === item.videoId);
      if (exists) {
        lib.localFavorites = lib.localFavorites.filter((f) => f.videoId !== item.videoId);
        // Tombstone local removal so two-way sync deletes it on the account
        // instead of restoring it back into local favourites.
        pending.add(item.videoId);
      } else {
        lib.localFavorites = [{ ...item, addedAt: Date.now() }, ...lib.localFavorites];
        pending.delete(item.videoId);
      }
      lib.pendingFavouriteRemovals = [...pending];
      libraryState = lib;
      await persistLibrary();
      return lib;
    },
  },

  adshield: {
    getStats: async () => {
      await ensureInit();
      return {
        enabled: Boolean(settingsState?.adshieldEnabled),
        engineReady: true,
        blockedRequests: 0,
        blockedPopups: 0,
        blockedNavigations: 0,
        recentBlocked: [],
      } satisfies AdShieldStats;
    },
    toggle: async (enabled) => {
      await ensureInit();
      if (settingsState) {
        settingsState = { ...settingsState, adshieldEnabled: enabled };
        emitSettings();
        await persistNow();
      }
      const stats: AdShieldStats = {
        enabled,
        engineReady: true,
        blockedRequests: 0,
        blockedPopups: 0,
        blockedNavigations: 0,
        recentBlocked: [],
      };
      emit('adshieldUpdated', stats);
      return stats;
    },
  },

  auth: {
    getState: async () => refreshAuthState(),
    login: async (username, password) => {
      const cleanUser = username.trim();
      if (!cleanUser || !password) throw new Error('Username and password are required.');
      const loginHtml = await fetchText(`${SITE_BASE_URL}/login/`);
      if (isVerificationChallengeHtml(loginHtml)) {
        verificationRequired = true;
        throw new Error('Site verification challenge active — please retry shortly.');
      }
      const { csrfToken, hasCaptcha } = parseLoginForm(loginHtml);
      if (hasCaptcha) {
        throw new Error('Site requires captcha verification before signing in.');
      }
      const body = new URLSearchParams({
        username: cleanUser,
        pass: password,
        remember_me: '1',
        action: 'login',
        email_link: `${SITE_BASE_URL}/email/`,
        redirect_to: '/',
        mode: 'async',
        format: 'json',
      });
      if (csrfToken) body.set('remember_me_csrf_token', csrfToken);
      const postText = await fetchText(`${SITE_BASE_URL}/login/`, {
        method: 'POST',
        headers: ASYNC_HEADERS,
        body: body.toString(),
      });
      let postJson: { status?: string; errors?: Array<{ message?: string }> } | null = null;
      try {
        postJson = JSON.parse(postText) as { status?: string; errors?: Array<{ message?: string }> };
      } catch {
        postJson = null;
      }
      if (postJson?.status === 'failure') {
        const msg = postJson.errors?.map((e) => e.message).filter(Boolean).join(' ') || 'Invalid username or password.';
        throw new Error(msg);
      }
      lastUsername = cleanUser;
      const state = await refreshAuthState();
      if (!state.isAuthenticated) {
        throw new Error('Login did not establish an active session.');
      }
      return state;
    },
    logout: async () => {
      try {
        await fetchText(`${SITE_BASE_URL}/logout/`);
      } catch {
        // local state clears regardless
      }
      authUser = null;
      accountFilters = { ...EMPTY_FILTERS };
      emitAuth();
      return currentAuthState();
    },
    openAuthWindow: async () => {
      await openUrl(`${SITE_BASE_URL}/login/`).catch(() => undefined);
      return refreshAuthState();
    },
    syncFilters: async () => {
      const filters = await syncAccountFilters();
      // Two-way favourites sync with removal tombstones (exact NH Reader
      // semantics): push tombstoned removals FIRST and clear each tombstone
      // only after remote confirmation; then push local additions; then pull
      // remote additions skipping tombstoned ids so removed items never
      // resurrect on resync.
      await ensureInit();
      if (authUser && libraryState) {
        const lib = libraryState;
        const tombstones = new Set(lib.pendingFavouriteRemovals ?? []);
        const remoteFavs: VideoSummary[] = [];
        const pace = () => new Promise<void>((r) => setTimeout(r, 400));
        try {
          for (let page = 1; page <= 10; page++) {
            if (page > 1) await pace();
            const suffix = page > 1 ? `${page}/` : '';
            const html = await fetchText(`${SITE_BASE_URL}/my/favourites/videos/${suffix}`);
            if (isVerificationChallengeHtml(html)) break;
            const cards = parseVideoCards(html);
            remoteFavs.push(...cards);
            const pag = parsePagination(html, page);
            if (!pag.hasNext || cards.length === 0) break;
          }
          const remoteIds = new Set(remoteFavs.map((v) => v.id));
          const remainingTombstones = new Set(tombstones);

          // 1. Push tombstoned removals first.
          for (const id of tombstones) {
            if (remoteIds.has(id)) {
              await pace();
              const res = await postKvsAction({ action: 'delete_from_favourites', video_id: id, fav_type: 0 })
                .then((r) => r.status !== 'failure')
                .catch(() => false);
              if (res) {
                remainingTombstones.delete(id);
                remoteIds.delete(id);
              }
            } else {
              // Already absent remotely — tombstone fulfilled.
              remainingTombstones.delete(id);
            }
          }

          // 2. Push local additions not yet on account and not tombstoned.
          const localIds = new Set(lib.localFavorites.map((f) => f.videoId));
          for (const fav of lib.localFavorites) {
            if (!remoteIds.has(fav.videoId) && !tombstones.has(fav.videoId)) {
              await pace();
              await postKvsAction({ action: 'add_to_favourites', video_id: fav.videoId, fav_type: 0 }).catch(
                () => undefined
              );
            }
          }

          // 3. Pull remote additions — NEVER resurrect any tombstoned id.
          for (const v of remoteFavs) {
            if (!localIds.has(v.id) && !tombstones.has(v.id) && !remainingTombstones.has(v.id)) {
              lib.localFavorites = [
                { videoId: v.id, title: v.title, url: v.url, thumbUrl: v.thumbUrl, addedAt: Date.now() },
                ...lib.localFavorites,
              ];
              localIds.add(v.id);
            }
          }

          lib.pendingFavouriteRemovals = [...remainingTombstones];
          libraryState = lib;
          await persistLibrary();
        } catch {
          // Network failure preserves all pending tombstones for the next sync.
        }
      }
      return filters;
    },
    getAccountVideos: async (tab: AccountTab, page = 1) => {
      await ensureInit();
      const suffix = page > 1 ? `${page}/` : '';
      const pathMap: Record<AccountTab, string> = {
        favorites: `/my/favourites/videos/${suffix}`,
        history: `/my/history/${suffix}`,
        subscriptions: `/my/subscriptions/${suffix}`,
      };
      const html = await fetchText(`${SITE_BASE_URL}${pathMap[tab]}`);
      const cards = parseVideoCards(html);
      const pagination = parsePagination(html, page);
      const filtered = await applyHardFilter(cards);
      return {
        items: filtered.items,
        hiddenCount: filtered.hiddenCount,
        hiddenByReason: filtered.hiddenByReason,
        totalRawCount: cards.length,
        pagination,
        title: '',
        verificationRequired: isVerificationChallengeHtml(html),
      } satisfies CatalogResult;
    },
    getAccountPlaylists: async () => {
      const html = await fetchText(`${SITE_BASE_URL}/my/playlists/`);
      return parsePlaylists(html);
    },
    getVideoPlaylists: async (videoId) => {
      try {
        const text = await fetchText(`${SITE_BASE_URL}/my_playlists.php?video_id=${videoId}`);
        const parsed = JSON.parse(text) as { playlists?: Array<Record<string, unknown>> };
        const list = Array.isArray(parsed?.playlists) ? parsed.playlists : [];
        return list.map((p) => ({
          id: Number.parseInt(String(p.playlist_id ?? p.id ?? '0'), 10),
          title: String(p.title ?? p.name ?? ''),
          videosCount: Number.parseInt(String(p.videos_count ?? '0'), 10) || 0,
          url: `${SITE_BASE_URL}/playlists/${Number.parseInt(String(p.playlist_id ?? p.id ?? '0'), 10) || 0}/`,
        })).filter((p) => p.id > 0);
      } catch {
        return [];
      }
    },
    toggleFavorite: async (videoId, add) => {
      const res = await postKvsAction({ action: add ? 'add_to_favourites' : 'delete_from_favourites', video_id: videoId, fav_type: 0 });
      return { ok: res.status !== 'failure' };
    },
    togglePlaylistVideo: async (videoId, playlistId, add) => {
      const res = await postKvsAction({ action: add ? 'add_to_favourites' : 'delete_from_favourites', video_id: videoId, fav_type: 10, playlist_id: playlistId });
      return { ok: res.status !== 'failure' };
    },
    rateVideo: async (videoId, like) => {
      const csrfToken = Math.random().toString(36).slice(2) + Math.random().toString(36).slice(2);
      const body = new URLSearchParams({ action: 'rate', video_id: String(videoId), vote: like ? '5' : '0', csrf_token: csrfToken });
      const text = await fetchText(`${SITE_BASE_URL}/video/${videoId}/?mode=async&format=json`, {
        method: 'POST',
        headers: { ...ASYNC_HEADERS, Cookie: `csrf_token=${csrfToken}`, Referer: `${SITE_BASE_URL}/video/${videoId}/` },
        body: body.toString(),
      });
      try {
        const res = JSON.parse(text) as { status?: string; message?: string };
        return { ok: res.status !== 'failure', message: res.message };
      } catch {
        return { ok: true };
      }
    },
    toggleSubscribe: async (kind: SubscribeKind, targetId, subscribe) => {
      const key =
        kind === 'model' ? (subscribe ? 'subscribe_model_id' : 'unsubscribe_model_id')
        : kind === 'category' ? (subscribe ? 'subscribe_category_id' : 'unsubscribe_category_id')
        : subscribe ? 'subscribe_user_id' : 'unsubscribe_user_id';
      const res = await postKvsAction({ action: subscribe ? 'subscribe' : 'unsubscribe', [key]: targetId });
      return { ok: res.status !== 'failure' };
    },
    postComment: async (videoId, comment) => {
      const clean = comment.trim();
      if (!clean) return { ok: false, message: 'Comment cannot be empty.' };
      const res = await postKvsAction({ action: 'add_comment', video_id: videoId, comment: clean });
      return { ok: res.status !== 'failure', message: res.message };
    },
  },

  player: {
    prepareStream: async (req: PrepareStreamRequest) => {
      // Phase 1: direct CDN URL (WebKitGTK range-requests natively
      // for progressive MP4s). A local range proxy follows if live
      // playback proves a rendition needs one.
      void req.videoId;
      void req.qualityLabel;
      void req.pageUrl;
      return req.streamUrl;
    },
  },

  downloads: {
    start: async (req: EnqueueDownloadRequest) => {
      await ensureInit();
      const lib = libraryState ?? defaultLibrary();
      const settings = settingsState ?? defaultSettings();
      const dir = settings.downloadsDir || '';
      const fileName = `${sanitizeFileName(req.title)} [${req.videoId}]${extFromUrl(req.url)}`;
      const destPath = dir ? `${dir.replace(/\/$/, '')}/${fileName}` : fileName;
      const task: DownloadTask = {
        id: `dl-${req.videoId}-${Date.now()}`,
        videoId: req.videoId,
        title: req.title,
        qualityLabel: req.qualityLabel,
        url: req.url,
        pageUrl: req.pageUrl,
        thumbUrl: req.thumbUrl,
        fileName,
        destPath,
        status: 'queued',
        receivedBytes: 0,
        totalBytes: 0,
        speedBps: 0,
        etaSeconds: 0,
        createdAt: Date.now(),
      };
      downloadMeta.set(task.id, {
        durationSec: req.durationSec,
        durationText: req.durationText,
        tags: req.tags,
        categories: req.categories,
        models: req.models,
      });
      lib.downloadTasks = [task, ...lib.downloadTasks.filter((t) => t.videoId !== req.videoId || t.status === 'downloading')];
      libraryState = lib;
      await persistLibrary();
      void pumpDownloads();
      return task;
    },
    cancel: async (taskId) => {
      const task = libraryState?.downloadTasks.find((t) => t.id === taskId);
      if (!task) return;
      activeDownloads.get(taskId)?.abort();
      task.status = 'cancelled';
      pausedTasks.delete(taskId);
        await persistLibrary();
    },
    pause: async (taskId) => {
      const task = libraryState?.downloadTasks.find((t) => t.id === taskId);
      if (!task) return;
      task.status = 'paused';
      pausedTasks.add(taskId);
      activeDownloads.get(taskId)?.abort();
        await persistLibrary();
    },
    resume: async (taskId) => {
      const task = libraryState?.downloadTasks.find((t) => t.id === taskId);
      if (!task) return;
      task.status = 'queued';
      pausedTasks.delete(taskId);
      task.receivedBytes = 0;
        await persistLibrary();
      void pumpDownloads();
    },
    retry: async (taskId) => {
      const task = libraryState?.downloadTasks.find((t) => t.id === taskId);
      if (!task) return;
      task.status = 'queued';
      pausedTasks.delete(taskId);
      task.error = undefined;
      task.receivedBytes = 0;
        await persistLibrary();
      void pumpDownloads();
    },
    remove: async (taskId) => {
      const task = libraryState?.downloadTasks.find((t) => t.id === taskId);
      if (!task || !libraryState) return;
      activeDownloads.get(taskId)?.abort();
      libraryState.downloadTasks = libraryState.downloadTasks.filter((t) => t.id !== taskId);
      await persistLibrary();
    },
    clearFinished: async () => {
      await ensureInit();
      if (!libraryState) return;
      libraryState.downloadTasks = libraryState.downloadTasks.filter(
        (t) => t.status === 'queued' || t.status === 'downloading' || t.status === 'paused',
      );
      await persistLibrary();
    },
    list: async () => {
      await ensureInit();
      return libraryState?.downloadTasks ?? [];
    },
    openFolder: async (taskId) => {
      const task = libraryState?.downloadTasks.find((t) => t.id === taskId);
      if (!task) return;
      const dir = task.destPath.slice(0, task.destPath.lastIndexOf('/'));
      if (dir) await openPath(dir).catch(() => undefined);
    },
    openFile: async (videoId) => {
      const item = libraryState?.offline.find((o) => o.videoId === videoId);
      if (item) await openPath(item.filePath).catch(() => undefined);
    },
    openOfflineFolder: async (videoId) => {
      const item = libraryState?.offline.find((o) => o.videoId === videoId);
      if (!item) return;
      const dir = item.filePath.slice(0, item.filePath.lastIndexOf('/'));
      if (dir) await openPath(dir).catch(() => undefined);
    },
    getOfflineLibrary: async () => {
      await ensureInit();
      return libraryState?.offline ?? [];
    },
    deleteOffline: async (videoId) => {
      await ensureInit();
      const lib = libraryState ?? defaultLibrary();
      const item = lib.offline.find((o) => o.videoId === videoId);
      if (item) {
        await allowDir(item.filePath.slice(0, item.filePath.lastIndexOf('/')));
        await remove(item.filePath).catch(() => undefined);
      }
      lib.offline = lib.offline.filter((o) => o.videoId !== videoId);
      libraryState = lib;
      await persistLibrary();
      return lib.offline;
    },
  },

  on: {
    settingsChanged: (cb) => {
      listeners.settingsChanged.add(cb);
      return () => { listeners.settingsChanged.delete(cb); };
    },
    libraryChanged: (cb) => {
      listeners.libraryChanged.add(cb);
      return () => { listeners.libraryChanged.delete(cb); };
    },
    adshieldUpdated: (cb) => {
      listeners.adshieldUpdated.add(cb);
      return () => { listeners.adshieldUpdated.delete(cb); };
    },
    authChanged: (cb) => {
      listeners.authChanged.add(cb);
      return () => { listeners.authChanged.delete(cb); };
    },
    downloadProgress: (cb) => {
      listeners.downloadProgress.add(cb);
      return () => { listeners.downloadProgress.delete(cb); };
    },
    bossKey: (cb) => {
      listeners.bossKey.add(cb);
      return () => { listeners.bossKey.delete(cb); };
    },
  },
};

// ── System accent & palette colorization ──────────────────────────────────
// The OS accent and system colours (Rust `system_accent` / `system_colors`
// commands) override the fallback keywords live per resolved theme, and
// re-read whenever `data-theme` flips or the window regains focus.

type Rgb = { r: number; g: number; b: number };

function hexToRgb(hex: string): Rgb | null {
  const m = /^#?([0-9a-f]{6})$/i.exec(hex.trim());
  if (!m) return null;
  const n = parseInt(m[1], 16);
  return { r: (n >> 16) & 0xff, g: (n >> 8) & 0xff, b: n & 0xff };
}

function rgbToHex({ r, g, b }: Rgb): string {
  const p = (v: number) => Math.round(Math.max(0, Math.min(255, v))).toString(16).padStart(2, '0');
  return `#${p(r)}${p(g)}${p(b)}`;
}

function mixRgb(a: Rgb, b: Rgb, t: number): Rgb {
  return { r: a.r + (b.r - a.r) * t, g: a.g + (b.g - a.g) * t, b: a.b + (b.b - a.b) * t };
}

function luminance({ r, g, b }: Rgb): number {
  const f = (v: number) => {
    const s = v / 255;
    return s <= 0.03928 ? s / 12.92 : Math.pow((s + 0.055) / 1.055, 2.4);
  };
  return 0.2126 * f(r) + 0.7152 * f(g) + 0.0722 * f(b);
}

function contrast(a: Rgb, b: Rgb): number {
  const [hi, lo] = luminance(a) >= luminance(b) ? [luminance(a), luminance(b)] : [luminance(b), luminance(a)];
  return (hi + 0.05) / (lo + 0.05);
}

let systemAccentHex: string | null = null;

function accentCacheKey(light: boolean): string {
  return `r34v.system-accent.${light ? 'light' : 'dark'}.v1`;
}

function cachedAccentHex(light: boolean): string | null {
  try {
    const v = window.localStorage.getItem(accentCacheKey(light));
    return v && /^#[0-9a-f]{6}$/i.test(v) ? v.toLowerCase() : null;
  } catch {
    return null;
  }
}

function storeAccentHex(hex: string, light: boolean): void {
  try {
    window.localStorage.setItem(accentCacheKey(light), hex);
  } catch {
    // storage unavailable — live reads still apply
  }
}

function deriveAccentShades(base: Rgb, light: boolean) {
  const white: Rgb = { r: 255, g: 255, b: 255 };
  const black: Rgb = { r: 0, g: 0, b: 0 };
  const accent = base;
  const hover = mixRgb(base, white, 0.1);
  const deep = mixRgb(base, black, light ? 0.14 : 0.12);
  let text = base;
  const bg: Rgb = light ? { r: 243, g: 243, b: 243 } : { r: 32, g: 32, b: 32 };
  const target = light ? black : white;
  let guard = 0;
  while (contrast(text, bg) < 3.5 && guard++ < 8) text = mixRgb(text, target, 0.12);
  const softAlpha = light ? 0.1 : 0.16;
  const onAccent = contrast(accent, white) >= contrast(accent, black) ? '#ffffff' : '#000000';
  return {
    accent: rgbToHex(accent),
    hover: rgbToHex(hover),
    deep: rgbToHex(deep),
    text: rgbToHex(text),
    soft: `rgba(${base.r}, ${base.g}, ${base.b}, ${softAlpha})`,
    onAccent,
  };
}

function applySystemAccent(): void {
  if (!systemAccentHex) return;
  const base = hexToRgb(systemAccentHex);
  if (!base) return;
  const light = document.documentElement.dataset.theme === 'light';
  const shades = deriveAccentShades(base, light);
  const root = document.documentElement.style;
  root.setProperty('--color-accent', shades.accent, 'important');
  root.setProperty('--color-accent-hover', shades.hover, 'important');
  root.setProperty('--color-accent-deep', shades.deep, 'important');
  root.setProperty('--color-accent-text', shades.text, 'important');
  root.setProperty('--color-accent-soft', shades.soft, 'important');
  root.setProperty('--color-on-accent', shades.onAccent, 'important');
}

interface SystemColorsReply {
  background: string;
  foreground: string;
}

function sysColorsCacheKey(light: boolean): string {
  return `r34v.syscolors.${light ? 'light' : 'dark'}.v1`;
}

function applySystemPalette(bgHex: string, fgHex: string, light: boolean): void {
  const bg = hexToRgb(bgHex);
  const fg = hexToRgb(fgHex);
  if (!bg || !fg) return;
  const root = document.documentElement.style;
  const set = (name: string, value: string) => root.setProperty(name, value, 'important');
  const mix = (t: number) => rgbToHex(mixRgb(bg, fg, t));
  set('--color-bg', rgbToHex(bg));
  set('--color-bg-raised', mix(light ? 0.04 : 0.08));
  set('--color-surface', mix(light ? 0 : 0.12));
  set('--color-surface-hover', mix(light ? 0.05 : 0.16));
  set('--color-surface-active', mix(light ? 0.09 : 0.2));
  set('--color-text', rgbToHex(fg));
  set('--color-text-muted', mix(0.72));
  set('--color-text-subtle', mix(0.52));
  set('--color-text-disabled', mix(0.36));
  set('--color-border', `rgba(${fg.r}, ${fg.g}, ${fg.b}, 0.1)`);
  set('--color-border-strong', `rgba(${fg.r}, ${fg.g}, ${fg.b}, 0.22)`);
  set('--frame-from', mix(light ? 0.12 : 0.06));
  set('--frame-to', rgbToHex(bg));
}

function cachedSystemColors(light: boolean): SystemColorsReply | null {
  try {
    const raw = window.localStorage.getItem(sysColorsCacheKey(light));
    if (!raw) return null;
    const parsed = JSON.parse(raw) as SystemColorsReply;
    return parsed && /^#[0-9a-f]{6}$/i.test(parsed.background) && /^#[0-9a-f]{6}$/i.test(parsed.foreground)
      ? parsed
      : null;
  } catch {
    return null;
  }
}

async function refreshSystemAccent(): Promise<void> {
  const light = document.documentElement.dataset.theme === 'light';
  const hex = await invoke<string | null>('system_accent', { light }).catch(() => null);
  if (hex && /^#[0-9a-f]{6}$/i.test(hex)) {
    systemAccentHex = hex.toLowerCase();
    storeAccentHex(systemAccentHex, light);
    applySystemAccent();
  }
  const colors = await invoke<SystemColorsReply | null>('system_colors', { light }).catch(() => null);
  if (colors && /^#[0-9a-f]{6}$/i.test(colors.background) && /^#[0-9a-f]{6}$/i.test(colors.foreground)) {
    applySystemPalette(colors.background, colors.foreground, light);
    try {
      window.localStorage.setItem(sysColorsCacheKey(light), JSON.stringify(colors));
    } catch {
      // storage unavailable — live reads still apply
    }
  }
}

function initSystemAccent(): void {
  const light = document.documentElement.dataset.theme === 'light';
  systemAccentHex = cachedAccentHex(light);
  if (systemAccentHex) applySystemAccent();
  const cachedColors = cachedSystemColors(light);
  if (cachedColors) applySystemPalette(cachedColors.background, cachedColors.foreground, light);
  void refreshSystemAccent();
  let themeRefreshTimer: ReturnType<typeof setTimeout> | undefined;
  new MutationObserver(() => {
    if (themeRefreshTimer) clearTimeout(themeRefreshTimer);
    themeRefreshTimer = setTimeout(() => void refreshSystemAccent(), 60);
  }).observe(document.documentElement, {
    attributes: true,
    attributeFilter: ['data-theme'],
  });
  void getCurrentWindow()
    .onFocusChanged(({ payload: focused }) => {
      if (focused) void refreshSystemAccent();
    })
    .catch(() => undefined);
}

function platformId(): string {
  const ua = typeof navigator !== 'undefined' ? navigator.userAgent : '';
  const platform = typeof navigator !== 'undefined' ? navigator.platform : '';
  const hay = `${platform} ${ua}`;
  if (/android/i.test(hay)) return 'android';
  if (/iphone|ipad|ipod/i.test(hay)) return 'ios';
  if (/mac/i.test(hay)) return 'darwin';
  if (/win/i.test(hay)) return 'win32';
  return 'linux';
}

function pageSuffix(_kind: TaxonomyKind, page: number): string {
  return page > 1 ? `${page}/` : '';
}

export function installTauriBridge(): void {
  window.desktop = bridge;
  document.documentElement.dataset.platform = platformId();
  initSystemAccent();
  void ensureInit().catch(() => undefined);
  void refreshAuthState().catch(() => undefined);
}
