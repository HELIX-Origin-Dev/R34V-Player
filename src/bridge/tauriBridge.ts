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
const HISTORY_LIMIT = 250;
const QUEUE_LIMIT = 200;
const BOSS_ACCEL = 'CommandOrControl+Shift+R';

interface PersistedState {
  settings: AppSettings;
  library: LibraryState;
}

function defaultSettings(): AppSettings {
  return {
    colorScheme: 'dark',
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
  return { history: [], queue: [], localFavorites: [], offline: [], downloadTasks: [] };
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
      settingsState = { ...defaultSettings(), ...(loaded?.settings ?? {}) };
      if (!settingsState.downloadsDir) settingsState.downloadsDir = '';
      libraryState = { ...defaultLibrary(), ...(loaded?.library ?? {}) };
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
): Promise<{ cards: VideoSummary[]; totalPages: number; title: string; verificationRequired: boolean }> {
  const url = buildFeedUrl({ ...query, page: query.page ?? 1 });
  const html = await fetchText(url);
  if (isVerificationChallengeHtml(html)) {
    return { cards: [], totalPages: 1, title: '', verificationRequired: true };
  }
  const cards = parseVideoCards(html);
  const pagination = parsePagination(html, query.page ?? 1);
  return { cards, totalPages: pagination.totalPages, title: '', verificationRequired: false };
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
      const { cards, totalPages, verificationRequired: challenge } = await fetchCatalogPage({ ...req.query, page: req.page });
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
      const html = await fetchText(url.startsWith('http') ? url : `${SITE_BASE_URL}${url.startsWith('/') ? '' : '/'}${url}`);
      if (isVerificationChallengeHtml(html)) {
        const err = new Error('Browser verification required. Please use Safe Browser Sign-In.');
        (err as { verificationRequired?: boolean }).verificationRequired = true;
        throw err;
      }
      return parseVideoDetail(html, url) as VideoDetail;
    },
    getTaxonomies: async (kind, page = 1, sortBy?: string) => {
      const qs = new URLSearchParams();
      if (page > 1) qs.set('page', String(page));
      if (sortBy) qs.set('sort_by', sortBy);
      const suffix = qs.toString() ? `?${qs.toString()}` : '';
      const url = `${SITE_BASE_URL}/${kind}/${pageSuffix(kind, page)}${suffix}`;
      const html = await fetchText(url);
      const items = parseTaxonomyList(html, kind);
      return {
        items,
        pagination: parsePagination(html, page),
        verificationRequired: isVerificationChallengeHtml(html),
      } satisfies TaxonomyResult;
    },
    suggestTaxonomy: async (kind, query) => {
      const file = kind === 'tags' ? 'tags_json.php' : kind === 'categories' ? 'categories_json.php' : 'models_json.php';
      const params = new URLSearchParams({ q: query });
      try {
        const text = await fetchText(`${SITE_BASE_URL}/${file}?${params.toString()}`);
        const parsed = JSON.parse(text) as { items?: Array<Record<string, unknown>> };
        const items = Array.isArray(parsed.items) ? parsed.items : [];
        return items.map((it) => ({
          id: Number.parseInt(String(it.id ?? it.value ?? '0'), 10),
          title: String(it.name ?? it.label ?? ''),
        })).filter((s) => s.title);
      } catch {
        return [];
      }
    },
    getCacheStats: async (): Promise<CacheStats> => {
      const raw = await cacheGet(STATE_KEY).catch(() => null);
      return { entries: raw ? 1 : 0, bytes: raw ? raw.length : 0 };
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
      const exists = lib.localFavorites.some((f) => f.videoId === item.videoId);
      lib.localFavorites = exists
        ? lib.localFavorites.filter((f) => f.videoId !== item.videoId)
        : [{ ...item, addedAt: Date.now() }, ...lib.localFavorites];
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
        throw new Error('Browser verification required. Please use Safe Browser Sign-In.');
      }
      const { csrfToken, hasCaptcha } = parseLoginForm(loginHtml);
      if (hasCaptcha) {
        throw new Error('Login form requires captcha verification. Please use Safe Browser Sign-In.');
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
        throw new Error('Login did not establish an active session. Try Safe Browser Sign-In.');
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
    syncFilters: async () => syncAccountFilters(),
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

function platformId(): string {
  const ua = typeof navigator !== 'undefined' ? navigator.userAgent : '';
  if (/Windows/.test(ua)) return 'windows';
  if (/Macintosh|Mac OS X/.test(ua)) return 'macos';
  if (/Android/.test(ua)) return 'android';
  if (/iPhone|iPad|iPod/.test(ua)) return 'ios';
  return 'linux';
}

function pageSuffix(_kind: TaxonomyKind, page: number): string {
  return page > 1 ? `${page}/` : '';
}

export function installTauriBridge(): void {
  window.desktop = bridge;
  document.documentElement.dataset.platform = platformId();
  void ensureInit().catch(() => undefined);
  void refreshAuthState().catch(() => undefined);
}
