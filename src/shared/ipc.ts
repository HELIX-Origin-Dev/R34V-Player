/**
 * The IPC contract between the main process and the renderer.
 *
 * Three things live here and nowhere else:
 *
 *  1. **Channel names** — one constant registry. The main process registers
 *     handlers against these and the preload forwards to them. No string
 *     literals anywhere else, so a rename is a compile-time change.
 *  2. **Event channels** — what the main process pushes without being asked.
 *  3. **The desktop bridge** — the exact object `contextBridge` exposes as
 *     `window.desktop`. This is the renderer's entire view of the OS: anything
 *     not on this interface is unreachable from the UI. That is the security
 *     boundary, so it is kept explicit and narrow.
 *
 * Isomorphic: no `electron`, no `node:*`, no DOM.
 *
 * Channels land with their services (Phase 2): app/window plus
 * settings/library so far; catalog, downloads, player, auth, and adshield
 * follow. `ipcHandlers.ts` registers every channel in this registry and
 * nothing outside it — no dead channels for unbuilt services.
 */
import type {
  AccountFilters,
  AccountTab,
  AdShieldStats,
  AppInfo,
  AppUpdateInfo,
  AppSettings,
  AuthState,
  CacheStats,
  CatalogQuery,
  CatalogResult,
  DownloadTask,
  EnqueueDownloadRequest,
  LibraryState,
  LocalFavoriteItem,
  OfflineVideoItem,
  PlaylistSummary,
  PrepareStreamRequest,
  QueueItem,
  R34vFeedPageRequest,
  R34vFeedPageResponse,
  SubscribeKind,
  TaxonomyKind,
  TaxonomyResult,
  TaxonomySuggestion,
  VideoDetail,
  WatchHistoryEntry,
} from './types';

/** Registry of every request/response IPC channel, grouped by feature. */
export const IpcChannel = {
  app: {
    info: 'app:info',
    openExternal: 'app:openExternal',
    quit: 'app:quit',
  },

  window: {
    minimize: 'win:minimize',
    maximize: 'win:maximize',
    close: 'win:close',
  },

  settings: {
    get: 'settings:get',
    update: 'settings:update',
    pickDownloadDir: 'settings:pickDownloadDir',
    privacySetPin: 'privacy:setPin',
    privacyVerifyPin: 'privacy:verifyPin',
    privacyClearPin: 'privacy:clearPin',
  },

  library: {
    get: 'library:get',
    recordHistory: 'library:recordHistory',
    clearHistory: 'library:clearHistory',
    setQueue: 'library:setQueue',
    toggleLocalFav: 'library:toggleLocalFav',
  },

  api: {
    catalog: 'api:catalog',
    feedPage: 'api:feedPage',
    detail: 'api:detail',
    taxonomies: 'api:taxonomies',
    suggestTaxonomy: 'api:suggestTaxonomy',
    cacheStats: 'api:cacheStats',
  },

  adshield: {
    stats: 'adshield:stats',
    toggle: 'adshield:toggle',
  },

  auth: {
    state: 'auth:state',
    login: 'auth:login',
    logout: 'auth:logout',
    openWindow: 'auth:openWindow',
    syncFilters: 'auth:syncFilters',
    accountVideos: 'auth:accountVideos',
    playlists: 'auth:playlists',
    videoPlaylists: 'auth:videoPlaylists',
    favoriteToggle: 'auth:favoriteToggle',
    playlistToggle: 'auth:playlistToggle',
    rate: 'auth:rate',
    subscribe: 'auth:subscribe',
    comment: 'auth:comment',
  },

  player: {
    prepareStream: 'player:prepareStream',
  },

  downloads: {
    start: 'download:start',
    cancel: 'download:cancel',
    pause: 'download:pause',
    resume: 'download:resume',
    retry: 'download:retry',
    remove: 'download:remove',
    clearFinished: 'download:clearFinished',
    list: 'download:list',
    openFolder: 'download:openFolder',
    openFile: 'download:openFile',
    openOfflineFolder: 'download:openOfflineFolder',
    offlineList: 'download:offlineList',
    deleteOffline: 'download:deleteOffline',
  },
} as const;

/** Channels the main process pushes to the renderer without being asked. */
export const IpcEvent = {
  settingsChanged: 'evt:settings:changed',
  libraryChanged: 'evt:library:changed',
  adshieldUpdated: 'evt:adshield:updated',
  authChanged: 'evt:auth:changed',
  downloadProgress: 'evt:download:progress',
  bossKey: 'evt:bossKey',
} as const;

/** Maps each event channel to the payload it broadcasts. */
export interface IpcEventMap {
  [IpcEvent.settingsChanged]: AppSettings;
  [IpcEvent.libraryChanged]: LibraryState;
  [IpcEvent.adshieldUpdated]: AdShieldStats;
  [IpcEvent.authChanged]: AuthState;
  [IpcEvent.downloadProgress]: DownloadTask[];
  [IpcEvent.bossKey]: void;
}

export type EventChannel = keyof IpcEventMap;

/**
 * The surface `contextBridge` exposes as `window.desktop`.
 *
 * Grouped by feature to match the channel registry. Every method returns a
 * promise because all of it crosses the process boundary.
 */
export interface DesktopBridge {
  app: {
    getInfo: () => Promise<AppInfo>;
    openExternal: (url: string) => Promise<boolean>;
    quit: () => Promise<void>;
    checkForUpdate: () => Promise<AppUpdateInfo | null>;
    installUpdate: (onProgress?: (percent: number) => void) => Promise<boolean>;
    notifyUpdate: (version: string) => Promise<void>;
  };

  window: {
    minimize: () => Promise<void>;
    maximize: () => Promise<void>;
    close: () => Promise<void>;
  };

  settings: {
    get: () => Promise<AppSettings>;
    update: (patch: Partial<AppSettings>) => Promise<AppSettings>;
    pickDownloadDir: () => Promise<string | null>;
    setPin: (pin: string) => Promise<boolean>;
    verifyPin: (pin: string) => Promise<boolean>;
    clearPin: () => Promise<boolean>;
  };

  api: {
    getCatalog: (query: CatalogQuery) => Promise<CatalogResult>;
    getFeedPage: (req: R34vFeedPageRequest) => Promise<R34vFeedPageResponse>;
    getVideoDetail: (videoUrlOrId: string | number) => Promise<VideoDetail>;
    getTaxonomies: (
      kind: TaxonomyKind,
      page?: number,
      sortBy?: string
    ) => Promise<TaxonomyResult>;
    suggestTaxonomy: (kind: TaxonomyKind, query: string) => Promise<TaxonomySuggestion[]>;
    getCacheStats: () => Promise<CacheStats>;
  };

  library: {
    get: () => Promise<LibraryState>;
    recordHistory: (entry: Omit<WatchHistoryEntry, 'updatedAt'>) => Promise<LibraryState>;
    clearHistory: () => Promise<LibraryState>;
    setQueue: (items: QueueItem[]) => Promise<LibraryState>;
    toggleLocalFavorite: (item: Omit<LocalFavoriteItem, 'addedAt'>) => Promise<LibraryState>;
  };

  adshield: {
    getStats: () => Promise<AdShieldStats>;
    toggle: (enabled: boolean) => Promise<AdShieldStats>;
  };

  auth: {
    getState: () => Promise<AuthState>;
    login: (username: string, password: string) => Promise<AuthState>;
    logout: () => Promise<AuthState>;
    openAuthWindow: () => Promise<AuthState>;
    syncFilters: () => Promise<AccountFilters>;
    getAccountVideos: (tab: AccountTab, page?: number) => Promise<CatalogResult>;
    getAccountPlaylists: () => Promise<PlaylistSummary[]>;
    getVideoPlaylists: (videoId: number) => Promise<PlaylistSummary[]>;
    toggleFavorite: (videoId: number, add: boolean) => Promise<{ ok: boolean }>;
    togglePlaylistVideo: (
      videoId: number,
      playlistId: number,
      add: boolean
    ) => Promise<{ ok: boolean }>;
    rateVideo: (videoId: number, like: boolean) => Promise<{ ok: boolean; message?: string }>;
    toggleSubscribe: (
      kind: SubscribeKind,
      targetId: number,
      subscribe: boolean
    ) => Promise<{ ok: boolean }>;
    postComment: (
      videoId: number,
      comment: string
    ) => Promise<{ ok: boolean; message?: string }>;
  };

  player: {
    prepareStream: (req: PrepareStreamRequest) => Promise<string>;
  };

  downloads: {
    start: (req: EnqueueDownloadRequest) => Promise<DownloadTask>;
    cancel: (taskId: string) => Promise<void>;
    pause: (taskId: string) => Promise<void>;
    resume: (taskId: string) => Promise<void>;
    retry: (taskId: string) => Promise<void>;
    remove: (taskId: string) => Promise<void>;
    clearFinished: () => Promise<void>;
    list: () => Promise<DownloadTask[]>;
    openFolder: (taskId: string) => Promise<void>;
    openFile: (videoId: number) => Promise<void>;
    openOfflineFolder: (videoId: number) => Promise<void>;
    getOfflineLibrary: () => Promise<OfflineVideoItem[]>;
    deleteOffline: (videoId: number) => Promise<OfflineVideoItem[]>;
  };

  /** Subscribe to a push channel. Returns an unsubscribe function. */
  on: {
    settingsChanged: (cb: (settings: AppSettings) => void) => () => void;
    libraryChanged: (cb: (library: LibraryState) => void) => () => void;
    adshieldUpdated: (cb: (stats: AdShieldStats) => void) => () => void;
    authChanged: (cb: (state: AuthState) => void) => () => void;
    downloadProgress: (cb: (tasks: DownloadTask[]) => void) => () => void;
    bossKey: (cb: () => void) => () => void;
  };
}

declare global {
  interface Window {
    /** Populated by `src/preload/index.ts`. Undefined if the preload failed. */
    desktop?: DesktopBridge;
  }
}
