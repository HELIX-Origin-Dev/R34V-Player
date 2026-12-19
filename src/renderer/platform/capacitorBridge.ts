/**
 * Capacitor (Android / iOS) implementation of the `window.desktop` bridge.
 *
 * Keeps the renderer completely decoupled from OS specifics: calls keep
 * going through `window.desktop.*`, backed here by:
 *   - `CapacitorHttp` + `HelixSafeBrowser` UA/cookie session + shared pure
 *     `kvsParser` & `hardFilter`
 *   - `Preferences` for non-sensitive settings/library state
 *   - `HelixSecureStorage` (AndroidKeyStore AES-256-GCM / iOS Keychain) for
 *     salted PBKDF2-SHA256 privacy PIN verifiers & username hint
 *   - `HelixDownloads` + offline Range streaming (`/__r34v_offline__/...`)
 */
import { Capacitor, CapacitorHttp } from '@capacitor/core';
import { App } from '@capacitor/app';
import { Browser } from '@capacitor/browser';
import { Preferences } from '@capacitor/preferences';
import type { DesktopBridge } from '../../shared/ipc';
import { SITE_BASE_URL } from '../../shared/adblockRules';
import {
  DEFAULT_HARD_FILTER,
  buildServerSkipItems,
  filterVideos,
  normaliseHardFilter,
} from '../../shared/hardFilter';
import {
  parseLoginForm,
  parsePagination,
  parsePlaylists,
  parseTaxonomyList,
  parseVideoCards,
  parseVideoDetail,
} from '../../shared/kvsParser';
import {
  buildFeedUrl,
  isVerificationChallengeHtml,
  parseVideoIdFromUrl,
} from '../../shared/urlHelpers';
import { clearFeedPool, loadBufferedPage } from '../app/feedPaging';
import type {
  AccountFilters,
  AccountTab,
  AdShieldStats,
  AppSettings,
  AuthState,
  CatalogQuery,
  CatalogResult,
  R34vFeedPageRequest,
  R34vFeedPageResponse,
  DownloadTask,
  LibraryState,
  OfflineVideoItem,
  PaginationInfo,
  PlaylistSummary,
  SubscribeKind,
  TaxonomyKind,
  TaxonomySuggestion,
  UserProfile,
  VideoDetail,
} from '../../shared/types';
import { HelixDownloads, HelixSafeBrowser, HelixSecureStorage } from './nativePlugins';

const SETTINGS_KEY = 'r34v.settings.v1';
const LIBRARY_KEY = 'r34v.library.v1';
const AUTH_CACHE_KEY = 'r34v.auth.cache.v1';
const KEYSTORE_PIN_SLOT = 'r34v.pin.v1';
const KEYSTORE_HINT_SLOT = 'r34v.auth.hint.v1';
const PBKDF2_ITERATIONS = 100_000;
const FALLBACK_UA =
  'Mozilla/5.0 (Linux; Android 14) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Mobile Safari/537.36';

const EMPTY_ACCOUNT_FILTERS: AccountFilters = {
  loggedIn: false,
  tags: [],
  categories: [],
  models: [],
  uploaders: [],
};

type Listener = (payload: never) => void;
const listeners = new Map<string, Set<Listener>>();

function emit(channel: string, payload?: unknown): void {
  listeners.get(channel)?.forEach((cb) => (cb as Listener)(payload as never));
}

function subscribe<K extends keyof DesktopBridge['on']>(channel: K): DesktopBridge['on'][K] {
  return ((cb: Listener) => {
    let set = listeners.get(channel);
    if (!set) {
      set = new Set();
      listeners.set(channel, set);
    }
    set.add(cb);
    return () => {
      set?.delete(cb);
    };
  }) as unknown as DesktopBridge['on'][K];
}

function defaultSettings(): AppSettings {
  return {
    colorScheme: 'dark',
    locale: 'en',
    downloadsDir: '',
    preferredQuality: '1080p',
    offlinePlaybackMode: 'in-app',
    autoplayNext: false,
    defaultLoop: false,
    defaultVolume: 1,
    defaultSpeed: 1,
    adshieldEnabled: false,
    ffmpegEnabled: false,
    sfwBlurThumbnails: false,
    privacyPinEnabled: false,
    bossKeyEnabled: false,
    maxConcurrentDownloads: 2,
    devLogLevel: null,
    prodLogLevel: null,
    hardFilter: { ...DEFAULT_HARD_FILTER },
  };
}

function defaultLibrary(): LibraryState {
  return {
    history: [],
    queue: [],
    localFavorites: [],
    offline: [],
    downloadTasks: [],
  };
}

async function loadJson<T>(key: string, fallback: T): Promise<T> {
  const { value } = await Preferences.get({ key });
  if (!value) return fallback;
  try {
    return { ...fallback, ...(JSON.parse(value) as Partial<T>) };
  } catch {
    return fallback;
  }
}

async function saveJson<T>(key: string, value: T): Promise<void> {
  await Preferences.set({ key, value: JSON.stringify(value) });
}

async function loadSettings(): Promise<AppSettings> {
  const raw = await loadJson<AppSettings>(SETTINGS_KEY, defaultSettings());
  return {
    ...raw,
    hardFilter: normaliseHardFilter(raw.hardFilter),
  };
}

async function loadLibraryWithNative(): Promise<LibraryState> {
  const [stored, offlineRes, tasksRes] = await Promise.all([
    loadJson<LibraryState>(LIBRARY_KEY, defaultLibrary()),
    HelixDownloads.getOfflineLibrary().catch(() => ({ offline: [] as OfflineVideoItem[] })),
    HelixDownloads.list().catch(() => ({ tasks: [] as DownloadTask[] })),
  ]);
  return {
    ...stored,
    offline: offlineRes.offline,
    downloadTasks: tasksRes.tasks,
  };
}

async function savePrefsLibrary(lib: LibraryState): Promise<void> {
  await saveJson(LIBRARY_KEY, {
    ...lib,
    offline: [],
    downloadTasks: [],
  });
}

function emptyPagination(page: number): PaginationInfo {
  return { currentPage: page, totalPages: 1, hasNext: false, hasPrev: page > 1 };
}

function toIdList(raw: unknown): number[] {
  if (!Array.isArray(raw)) return [];
  return raw
    .map((v) => Number.parseInt(String(v), 10))
    .filter((n) => Number.isFinite(n) && n > 0);
}

// ── PIN hashing via WebCrypto PBKDF2-SHA256 ──────────────────────────────

function bytesToHex(bytes: Uint8Array): string {
  return Array.from(bytes)
    .map((b) => b.toString(16).padStart(2, '0'))
    .join('');
}

function hexToBytes(hex: string): Uint8Array {
  const out = new Uint8Array(hex.length / 2);
  for (let i = 0; i < out.length; i++) {
    out[i] = parseInt(hex.slice(i * 2, i * 2 + 2), 16);
  }
  return out;
}

function timingSafeEqual(a: Uint8Array, b: Uint8Array): boolean {
  if (a.length !== b.length) return false;
  let diff = 0;
  for (let i = 0; i < a.length; i++) {
    diff |= a[i] ^ b[i];
  }
  return diff === 0;
}

async function derivePinHash(pin: string, salt: Uint8Array): Promise<Uint8Array> {
  const enc = new TextEncoder();
  const base = await crypto.subtle.importKey('raw', enc.encode(pin), 'PBKDF2', false, [
    'deriveBits',
  ]);
  const bits = await crypto.subtle.deriveBits(
    {
      name: 'PBKDF2',
      salt: salt.buffer as ArrayBuffer,
      iterations: PBKDF2_ITERATIONS,
      hash: 'SHA-256',
    },
    base,
    256
  );
  return new Uint8Array(bits);
}

async function hashPin(pin: string): Promise<string> {
  const salt = new Uint8Array(16);
  crypto.getRandomValues(salt);
  const derived = await derivePinHash(pin, salt);
  return `pbkdf2-sha256$${bytesToHex(salt)}$${bytesToHex(derived)}`;
}

async function verifyStoredPin(pin: string, encoded: string): Promise<boolean> {
  const parts = encoded.split('$');
  if (parts.length !== 3 || parts[0] !== 'pbkdf2-sha256') return false;
  const [, saltHex, expectedHex] = parts;
  if (
    !/^[0-9a-f]+$/i.test(saltHex) ||
    !/^[0-9a-f]+$/i.test(expectedHex) ||
    expectedHex.length % 2 !== 0
  ) {
    return false;
  }
  const actual = await derivePinHash(pin, hexToBytes(saltHex));
  return timingSafeEqual(actual, hexToBytes(expectedHex));
}

// ── Network & session helpers ────────────────────────────────────────────

interface CachedAuth {
  user: UserProfile | null;
  accountFilters: AccountFilters;
  verificationRequired: boolean;
}

let memoryAuth: CachedAuth = {
  user: null,
  accountFilters: { ...EMPTY_ACCOUNT_FILTERS },
  verificationRequired: false,
};

async function persistAuthCache(next: CachedAuth): Promise<void> {
  memoryAuth = next;
  await saveJson(AUTH_CACHE_KEY, next);
}

function toAuthState(cached: CachedAuth): AuthState {
  return {
    isAuthenticated: Boolean(cached.user && cached.user.id > 0),
    user: cached.user,
    accountFilters: { ...cached.accountFilters },
    verificationRequired: cached.verificationRequired,
  };
}

async function fetchSite(
  url: string,
  init: { method?: string; headers?: Record<string, string>; body?: string } = {}
): Promise<{ status: number; text: string }> {
  const session = await HelixSafeBrowser.getSessionInfo().catch(() => ({
    userAgent: FALLBACK_UA,
    cookieHeader: '',
  }));
  const headers: Record<string, string> = {
    'User-Agent': session.userAgent || FALLBACK_UA,
    'Accept-Language': 'en-US,en;q=0.9',
    Referer: `${SITE_BASE_URL}/`,
    ...(init.headers ?? {}),
  };
  if (session.cookieHeader) {
    headers['Cookie'] = session.cookieHeader;
  }
  const res = await CapacitorHttp.request({
    url,
    method: init.method ?? 'GET',
    headers,
    data: init.body,
    responseType: 'text',
  });
  const text =
    typeof res.data === 'string'
      ? res.data
      : res.data === undefined || res.data === null
        ? ''
        : JSON.stringify(res.data);
  return { status: res.status, text };
}

async function fetchSiteChecked(
  url: string,
  init: { method?: string; headers?: Record<string, string>; body?: string } = {}
): Promise<string> {
  const res = await fetchSite(url, init);
  if (isVerificationChallengeHtml(res.text)) {
    const next: CachedAuth = { ...memoryAuth, verificationRequired: true };
    await persistAuthCache(next);
    emit('authChanged', toAuthState(next));
    throw new Error(`VERIFICATION_REQUIRED:${url}`);
  }
  if (res.status >= 400) {
    throw new Error(`Site returned HTTP ${res.status}`);
  }
  if (memoryAuth.verificationRequired) {
    const next: CachedAuth = { ...memoryAuth, verificationRequired: false };
    await persistAuthCache(next);
    emit('authChanged', toAuthState(next));
  }
  return res.text;
}

async function syncAccountFilters(): Promise<AccountFilters> {
  try {
    const { text } = await fetchSite(`${SITE_BASE_URL}/my_filters.php`, {
      headers: { 'X-Requested-With': 'XMLHttpRequest' },
    });
    const json = JSON.parse(text) as {
      status?: string;
      logged_in?: boolean;
      tags?: Array<number | string>;
      categories?: Array<number | string>;
      models?: Array<number | string>;
      uploaders?: Array<number | string>;
    };
    const nextFilters: AccountFilters =
      json && json.status === 'success' && json.logged_in
        ? {
            loggedIn: true,
            tags: toIdList(json.tags),
            categories: toIdList(json.categories),
            models: toIdList(json.models),
            uploaders: toIdList(json.uploaders),
          }
        : { ...EMPTY_ACCOUNT_FILTERS };
    const updated: CachedAuth = { ...memoryAuth, accountFilters: nextFilters };
    await persistAuthCache(updated);
    emit('authChanged', toAuthState(updated));
    return nextFilters;
  } catch {
    return { ...memoryAuth.accountFilters };
  }
}

async function refreshAuthState(): Promise<AuthState> {
  try {
    const { text } = await fetchSite(
      `${SITE_BASE_URL}/?mode=async&format=json&action=js_user_status`,
      { headers: { 'X-Requested-With': 'XMLHttpRequest' } }
    );
    if (isVerificationChallengeHtml(text)) {
      const next: CachedAuth = { ...memoryAuth, verificationRequired: true };
      await persistAuthCache(next);
      const state = toAuthState(next);
      emit('authChanged', state);
      return state;
    }

    let parsed: Record<string, unknown> | null = null;
    try {
      parsed = JSON.parse(text) as Record<string, unknown>;
    } catch {
      parsed = null;
    }

    const id = Number.parseInt(String(parsed?.id ?? parsed?.user_id ?? '0'), 10);
    if (Number.isFinite(id) && id > 0) {
      const hintRes = await HelixSecureStorage.getSecret({ key: KEYSTORE_HINT_SLOT }).catch(() => ({
        value: null,
      }));
      const username = String(
        parsed?.username || parsed?.display_name || hintRes.value || `Member #${id}`
      );
      const user: UserProfile = {
        id,
        username,
        avatarUrl: parsed?.avatar ? String(parsed.avatar) : undefined,
        profileUrl: `${SITE_BASE_URL}/members/${id}/`,
      };
      const updated: CachedAuth = {
        ...memoryAuth,
        user,
        verificationRequired: false,
      };
      await persistAuthCache(updated);
      await syncAccountFilters();
      return toAuthState(memoryAuth);
    }

    const cleared: CachedAuth = {
      user: null,
      accountFilters: { ...EMPTY_ACCOUNT_FILTERS },
      verificationRequired: false,
    };
    await persistAuthCache(cleared);
    const state = toAuthState(cleared);
    emit('authChanged', state);
    return state;
  } catch {
    return toAuthState(memoryAuth);
  }
}

async function postKvsAction(
  params: Record<string, string | number>
): Promise<{ status?: string; message?: string }> {
  const body = new URLSearchParams({ mode: 'async', format: 'json' });
  for (const [k, v] of Object.entries(params)) {
    body.set(k, String(v));
  }
  const text = await fetchSiteChecked(`${SITE_BASE_URL}/`, {
    method: 'POST',
    headers: {
      'Content-Type': 'application/x-www-form-urlencoded; charset=UTF-8',
      'X-Requested-With': 'XMLHttpRequest',
    },
    body: body.toString(),
  });
  try {
    return JSON.parse(text) as { status?: string; message?: string };
  } catch {
    return { status: 'success' };
  }
}

function buildOfflineDetail(offline: OfflineVideoItem): VideoDetail {
  return {
    id: offline.videoId,
    title: offline.title,
    url: offline.pageUrl || `${SITE_BASE_URL}/video/${offline.videoId}/`,
    posterUrl: offline.posterUrl,
    durationText: offline.durationText,
    durationSec: offline.durationSec,
    viewsText: '',
    addedText: '',
    ratingPct: 0,
    votesCount: 0,
    description: '',
    sources: [
      {
        label: offline.qualityLabel || 'Offline MP4',
        height: 720,
        streamUrl: offline.mediaUrl,
        isHd: true,
      },
    ],
    timeline: null,
    tags: offline.tags.map((name) => ({ id: null, name, slug: name, url: '' })),
    categories: offline.categories.map((name) => ({ id: null, name, slug: name, url: '' })),
    models: offline.models.map((name) => ({ id: null, name, slug: name, url: '' })),
    uploader: null,
    relatedVideos: [],
    comments: [],
    isFavorited: false,
    isSubscribedUploader: false,
  };
}

let listenersRegistered = false;

export function installCapacitorBridge(): boolean {
  if (!Capacitor.isNativePlatform() || window.desktop) return false;

  const nativePlatform = Capacitor.getPlatform();
  document.documentElement.dataset.platform = nativePlatform;

  void loadJson<CachedAuth>(AUTH_CACHE_KEY, memoryAuth).then((cached) => {
    memoryAuth = cached;
  });

  if (!listenersRegistered) {
    listenersRegistered = true;
    void App.addListener('backButton', ({ canGoBack }) => {
      const hash = window.location.hash;
      const hasSubRoute = Boolean(hash && hash !== '#' && hash !== '#/' && hash !== '#dashboard');
      if (canGoBack || hasSubRoute) {
        window.history.back();
      } else {
        void App.minimizeApp();
      }
    });
    void HelixDownloads.addListener('downloadProgress', (payload) => {
      emit('downloadProgress', payload.tasks);
      if (payload.tasks.some((t) => t.status === 'completed')) {
        void loadLibraryWithNative().then((lib) => emit('libraryChanged', lib));
      }
    });
  }

  const bridge: DesktopBridge = {
    app: {
      getInfo: async () => {
        const info = await App.getInfo().catch(() => null);
        return {
          name: info?.name ?? 'R34V Player',
          version: info?.version ?? '0.0.0',
          electron: '',
          chrome: '',
          node: '',
          platform: nativePlatform,
          windowControls: 'native',
          isPackaged: true,
        };
      },
      openExternal: async (url: string) => {
        await Browser.open({ url });
        return true;
      },
      quit: async () => {},
    },

    window: {
      minimize: async () => {},
      maximize: async () => {},
      close: async () => {},
    },

    settings: {
      get: async () => loadSettings(),
      update: async (patch) => {
        const current = await loadSettings();
        const next: AppSettings = {
          ...current,
          ...patch,
          hardFilter: normaliseHardFilter(patch.hardFilter ?? current.hardFilter),
        };
        await saveJson(SETTINGS_KEY, next);
        emit('settingsChanged', next);
        return next;
      },
      pickDownloadDir: async () => null,
      setPin: async (pin: string) => {
        const encoded = await hashPin(pin);
        await HelixSecureStorage.setSecret({ key: KEYSTORE_PIN_SLOT, value: encoded });
        const settings = await loadSettings();
        const next: AppSettings = { ...settings, privacyPinEnabled: true };
        await saveJson(SETTINGS_KEY, next);
        emit('settingsChanged', next);
        return true;
      },
      verifyPin: async (pin: string) => {
        const { value } = await HelixSecureStorage.getSecret({ key: KEYSTORE_PIN_SLOT });
        if (!value) return false;
        return verifyStoredPin(pin, value);
      },
      clearPin: async () => {
        await HelixSecureStorage.removeSecret({ key: KEYSTORE_PIN_SLOT });
        const settings = await loadSettings();
        const next: AppSettings = { ...settings, privacyPinEnabled: false };
        await saveJson(SETTINGS_KEY, next);
        emit('settingsChanged', next);
        return true;
      },
    },

    api: {
      getCatalog: async (query: CatalogQuery): Promise<CatalogResult> => {
        const page = Math.max(1, Math.floor(query.page || 1));
        const settings = await loadSettings();
        const skip = buildServerSkipItems(settings.hardFilter, memoryAuth.accountFilters);
        const url = buildFeedUrl({ ...query, page }, skip);
        try {
          const html = await fetchSiteChecked(url);
          const cards = parseVideoCards(html);
          const pagination = parsePagination(html, page);
          const filtered = filterVideos(cards, settings.hardFilter, memoryAuth.accountFilters);
          return {
            items: filtered.items,
            hiddenCount: filtered.hiddenCount,
            hiddenByReason: filtered.hiddenByReason,
            totalRawCount: cards.length,
            pagination,
            title: query.query?.trim() || query.feed,
          };
        } catch (err) {
          if (err instanceof Error && err.message.startsWith('VERIFICATION_REQUIRED')) {
            return {
              items: [],
              hiddenCount: 0,
              hiddenByReason: {},
              totalRawCount: 0,
              pagination: emptyPagination(page),
              title: query.query?.trim() || query.feed,
              verificationRequired: true,
            };
          }
          throw err;
        }
      },

      getFeedPage: async (req: R34vFeedPageRequest): Promise<R34vFeedPageResponse> => {
        const page = Math.max(1, Math.floor(req.page || 1));
        const pageSize = Math.max(1, Math.min(64, Math.floor(req.pageSize || 32)));
        const { page: _ignore, ...scopeQuery } = req.query;
        void _ignore;
        const scopeKey = JSON.stringify(scopeQuery);
        if (req.forceRefresh) clearFeedPool(scopeKey);
        const res = await loadBufferedPage({
          scopeKey,
          routePage: page,
          pageSize,
          maxServerPages: 4,
          fetchPage: (serverPage) => bridge.api.getCatalog({ ...req.query, page: serverPage }),
        });
        return {
          items: res.items,
          page,
          pageSize,
          totalPages: res.totalPages,
          hasNext: res.hasNext,
          hiddenCount: res.hiddenCount,
          title: req.query.query?.trim() || req.query.feed,
          verificationRequired: res.verificationRequired,
          fetchedUpstreamPages: 0,
        };
      },

      getVideoDetail: async (videoUrlOrId: string | number): Promise<VideoDetail> => {
        const text = String(videoUrlOrId).trim();
        const id = parseVideoIdFromUrl(text);
        const targetUrl =
          id !== null && !/^https?:\/\//i.test(text) ? `${SITE_BASE_URL}/video/${id}/` : text;
        const settings = await loadSettings();
        try {
          const html = await fetchSiteChecked(targetUrl);
          const detail = parseVideoDetail(html, targetUrl);
          detail.relatedVideos = filterVideos(
            detail.relatedVideos,
            settings.hardFilter,
            memoryAuth.accountFilters
          ).items;
          return detail;
        } catch (err) {
          if (id !== null) {
            const { offline } = await HelixDownloads.getOfflineLibrary().catch(() => ({
              offline: [] as OfflineVideoItem[],
            }));
            const localItem = offline.find((item) => item.videoId === id);
            if (localItem) {
              return buildOfflineDetail(localItem);
            }
          }
          throw err;
        }
      },

      getTaxonomies: async (kind: TaxonomyKind, page = 1, sortBy?: string) => {
        const currentPage = Math.max(1, Math.floor(page));
        const suffix = currentPage > 1 ? `${currentPage}/` : '';
        const qs = sortBy ? `?sort_by=${encodeURIComponent(sortBy)}` : '';
        const url = `${SITE_BASE_URL}/${kind}/${suffix}${qs}`;
        try {
          const html = await fetchSiteChecked(url);
          const items = parseTaxonomyList(html, kind);
          return { items, pagination: parsePagination(html, currentPage) };
        } catch (err) {
          if (err instanceof Error && err.message.startsWith('VERIFICATION_REQUIRED')) {
            return {
              items: [],
              pagination: emptyPagination(currentPage),
              verificationRequired: true,
            };
          }
          throw err;
        }
      },

      suggestTaxonomy: async (kind: TaxonomyKind, query: string): Promise<TaxonomySuggestion[]> => {
        const endpoint: Record<TaxonomyKind, string | null> = {
          tags: 'tags_json.php',
          categories: 'categories_json.php',
          models: 'models_json.php',
          playlists: null,
        };
        const file = endpoint[kind];
        const q = query.trim();
        if (!file || q.length < 2) return [];
        const params = new URLSearchParams({ q });
        if (kind === 'tags') params.set('id', '1');
        try {
          const html = await fetchSiteChecked(`${SITE_BASE_URL}/${file}?${params.toString()}`);
          const parsed = JSON.parse(html) as { items?: Array<Record<string, unknown>> };
          const items = Array.isArray(parsed.items) ? parsed.items : [];
          const out: TaxonomySuggestion[] = [];
          for (const raw of items) {
            const id = Number(raw.id ?? raw.tag_id ?? raw.category_id ?? raw.model_id);
            const title = String(raw.title ?? raw.tag ?? raw.name ?? '').trim();
            if (Number.isFinite(id) && id > 0 && title) out.push({ id, title });
          }
          return out.slice(0, 12);
        } catch {
          return [];
        }
      },

      getCacheStats: async () => ({ entries: 0, bytes: 0 }),
    },

    library: {
      get: async () => loadLibraryWithNative(),
      recordHistory: async (entry) => {
        const lib = await loadLibraryWithNative();
        const nextEntry = { ...entry, updatedAt: Date.now() };
        const history = [nextEntry, ...lib.history.filter((h) => h.videoId !== entry.videoId)].slice(
          0,
          200
        );
        const updated = { ...lib, history };
        await savePrefsLibrary(updated);
        emit('libraryChanged', updated);
        return updated;
      },
      clearHistory: async () => {
        const lib = await loadLibraryWithNative();
        const updated = { ...lib, history: [] };
        await savePrefsLibrary(updated);
        emit('libraryChanged', updated);
        return updated;
      },
      setQueue: async (items) => {
        const lib = await loadLibraryWithNative();
        const updated = { ...lib, queue: items };
        await savePrefsLibrary(updated);
        emit('libraryChanged', updated);
        return updated;
      },
      toggleLocalFavorite: async (item) => {
        const lib = await loadLibraryWithNative();
        const exists = lib.localFavorites.some((f) => f.videoId === item.videoId);
        const localFavorites = exists
          ? lib.localFavorites.filter((f) => f.videoId !== item.videoId)
          : [{ ...item, addedAt: Date.now() }, ...lib.localFavorites];
        const updated = { ...lib, localFavorites };
        await savePrefsLibrary(updated);
        emit('libraryChanged', updated);
        return updated;
      },
    },

    adshield: {
      getStats: async (): Promise<AdShieldStats> => ({
        enabled: false,
        engineReady: false,
        blockedRequests: 0,
        blockedPopups: 0,
        blockedNavigations: 0,
        recentBlocked: [],
      }),
      toggle: async (): Promise<AdShieldStats> => ({
        enabled: false,
        engineReady: false,
        blockedRequests: 0,
        blockedPopups: 0,
        blockedNavigations: 0,
        recentBlocked: [],
      }),
    },

    auth: {
      getState: async () => refreshAuthState(),
      login: async (username: string, password: string) => {
        const cleanUser = username.trim();
        if (!cleanUser || !password) {
          throw new Error('Username and password are required.');
        }
        const loginHtml = await fetchSiteChecked(`${SITE_BASE_URL}/login/`);
        const { csrfToken, hasCaptcha } = parseLoginForm(loginHtml);
        if (hasCaptcha) {
          throw new Error(
            'Login form requires captcha verification. Please use Safe Browser Sign-In.'
          );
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

        const postRes = await fetchSite(`${SITE_BASE_URL}/login/`, {
          method: 'POST',
          headers: {
            'Content-Type': 'application/x-www-form-urlencoded; charset=UTF-8',
            'X-Requested-With': 'XMLHttpRequest',
          },
          body: body.toString(),
        });
        let postJson: { status?: string; errors?: Array<{ message?: string }> } | null = null;
        try {
          postJson = JSON.parse(postRes.text) as {
            status?: string;
            errors?: Array<{ message?: string }>;
          };
        } catch {
          // Inspect refreshed session state below
        }
        if (postJson?.status === 'failure') {
          const msg =
            postJson.errors?.map((e) => e.message).filter(Boolean).join(' ') ||
            'Invalid username or password.';
          throw new Error(msg);
        }
        await HelixSecureStorage.setSecret({ key: KEYSTORE_HINT_SLOT, value: cleanUser }).catch(
          () => undefined
        );
        const state = await refreshAuthState();
        if (!state.isAuthenticated) {
          throw new Error('Login did not establish an active session. Try Safe Browser Sign-In.');
        }
        return state;
      },
      logout: async () => {
        await fetchSite(`${SITE_BASE_URL}/logout/`).catch(() => undefined);
        await HelixSafeBrowser.clearCookies().catch(() => undefined);
        const cleared: CachedAuth = {
          user: null,
          accountFilters: { ...EMPTY_ACCOUNT_FILTERS },
          verificationRequired: false,
        };
        await persistAuthCache(cleared);
        const state = toAuthState(cleared);
        emit('authChanged', state);
        return state;
      },
      openAuthWindow: async () => {
        await HelixSafeBrowser.openBrowser({
          url: `${SITE_BASE_URL}/login/`,
          title: 'Sign In — R34V Player',
        });
        return refreshAuthState();
      },
      syncFilters: async () => syncAccountFilters(),
      getAccountVideos: async (tab: AccountTab, page = 1): Promise<CatalogResult> => {
        const currentPage = Math.max(1, Math.floor(page));
        const suffix = currentPage > 1 ? `${currentPage}/` : '';
        const pathMap: Record<AccountTab, string> = {
          favorites: `/my/favourites/videos/${suffix}`,
          history: `/my/history/${suffix}`,
          subscriptions: `/my/subscriptions/${suffix}`,
        };
        const settings = await loadSettings();
        try {
          const html = await fetchSiteChecked(`${SITE_BASE_URL}${pathMap[tab]}`);
          const cards = parseVideoCards(html);
          const filtered = filterVideos(cards, settings.hardFilter, memoryAuth.accountFilters);
          return {
            items: filtered.items,
            hiddenCount: filtered.hiddenCount,
            hiddenByReason: filtered.hiddenByReason,
            totalRawCount: cards.length,
            pagination: parsePagination(html, currentPage),
            title: tab,
          };
        } catch (err) {
          if (err instanceof Error && err.message.startsWith('VERIFICATION_REQUIRED')) {
            return {
              items: [],
              hiddenCount: 0,
              hiddenByReason: {},
              totalRawCount: 0,
              pagination: emptyPagination(currentPage),
              title: tab,
              verificationRequired: true,
            };
          }
          throw err;
        }
      },
      getAccountPlaylists: async () => {
        const html = await fetchSiteChecked(`${SITE_BASE_URL}/my/playlists/`);
        return parsePlaylists(html);
      },
      getVideoPlaylists: async (videoId: number): Promise<PlaylistSummary[]> => {
        try {
          const text = await fetchSiteChecked(
            `${SITE_BASE_URL}/my_playlists.php?video_id=${videoId}`,
            { headers: { 'X-Requested-With': 'XMLHttpRequest' } }
          );
          const json = JSON.parse(text) as {
            status?: string;
            playlists?: Array<{
              playlist_id?: number | string;
              id?: number | string;
              title?: string;
              videos_count?: number | string;
              in_playlist?: boolean | number;
            }>;
          };
          if (json.status !== 'success' || !Array.isArray(json.playlists)) return [];
          return json.playlists.map((p) => {
            const id = Number.parseInt(String(p.playlist_id ?? p.id ?? '0'), 10);
            return {
              id,
              title: p.title || `Playlist #${id}`,
              videosCount: Number.parseInt(String(p.videos_count ?? '0'), 10) || 0,
              containsVideo: Boolean(p.in_playlist),
              url: `${SITE_BASE_URL}/playlists/${id}/`,
            };
          });
        } catch {
          return [];
        }
      },
      toggleFavorite: async (videoId: number, add: boolean) => {
        const res = await postKvsAction({
          action: add ? 'add_to_favourites' : 'delete_from_favourites',
          video_id: videoId,
          fav_type: 0,
        });
        return { ok: res.status !== 'failure' };
      },
      togglePlaylistVideo: async (videoId: number, playlistId: number, add: boolean) => {
        const res = await postKvsAction({
          action: add ? 'add_to_favourites' : 'delete_from_favourites',
          video_id: videoId,
          fav_type: 10,
          playlist_id: playlistId,
        });
        return { ok: res.status !== 'failure' };
      },
      rateVideo: async (videoId: number, like: boolean) => {
        const res = await postKvsAction({
          action: 'rate',
          video_id: videoId,
          vote: like ? 5 : 0,
        });
        return { ok: res.status !== 'failure', message: res.message };
      },
      toggleSubscribe: async (kind: SubscribeKind, targetId: number, subscribeTarget: boolean) => {
        const key =
          kind === 'model'
            ? subscribeTarget
              ? 'subscribe_model_id'
              : 'unsubscribe_model_id'
            : kind === 'category'
              ? subscribeTarget
                ? 'subscribe_category_id'
                : 'unsubscribe_category_id'
              : subscribeTarget
                ? 'subscribe_user_id'
                : 'unsubscribe_user_id';
        const res = await postKvsAction({
          action: subscribeTarget ? 'subscribe' : 'unsubscribe',
          [key]: targetId,
        });
        return { ok: res.status !== 'failure' };
      },
      postComment: async (videoId: number, comment: string) => {
        const clean = comment.trim();
        if (!clean) return { ok: false, message: 'Comment cannot be empty.' };
        const res = await postKvsAction({
          action: 'add_comment',
          video_id: videoId,
          comment: clean,
        });
        return { ok: res.status !== 'failure', message: res.message };
      },
    },

    player: {
      prepareStream: async (req) => {
        const { offline } = await HelixDownloads.getOfflineLibrary().catch(() => ({
          offline: [] as OfflineVideoItem[],
        }));
        const found = offline.find((item) => item.videoId === req.videoId);
        if (found) return found.mediaUrl;
        return req.streamUrl;
      },
    },

    downloads: {
      start: async (req) => {
        const settings = await loadSettings();
        const res = await HelixDownloads.start({
          ...req,
          maxConcurrentDownloads: settings.maxConcurrentDownloads || 2,
        });
        return res.task;
      },
      cancel: async (taskId: string) => HelixDownloads.cancel({ taskId }),
      pause: async (taskId: string) => HelixDownloads.pause({ taskId }),
      resume: async (taskId: string) => HelixDownloads.resume({ taskId }),
      retry: async (taskId: string) => HelixDownloads.retry({ taskId }),
      remove: async (taskId: string) => HelixDownloads.remove({ taskId }),
      clearFinished: async () => HelixDownloads.clearFinished(),
      list: async () => (await HelixDownloads.list()).tasks,
      openFolder: async (taskId: string) => HelixDownloads.openFolder({ taskId }),
      openFile: async () => undefined,
      openOfflineFolder: async () => undefined,
      getOfflineLibrary: async () => (await HelixDownloads.getOfflineLibrary()).offline,
      deleteOffline: async (videoId: number) => {
        const res = await HelixDownloads.deleteOffline({ videoId });
        const lib = await loadLibraryWithNative();
        emit('libraryChanged', lib);
        return res.offline;
      },
    },

    on: {
      settingsChanged: subscribe('settingsChanged'),
      libraryChanged: subscribe('libraryChanged'),
      adshieldUpdated: subscribe('adshieldUpdated'),
      authChanged: subscribe('authChanged'),
      downloadProgress: subscribe('downloadProgress'),
      bossKey: subscribe('bossKey'),
    },
  };

  window.desktop = bridge;
  return true;
}
