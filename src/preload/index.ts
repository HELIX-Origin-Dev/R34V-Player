/**
 * Preload script — the security boundary between the renderer and the OS.
 *
 * This is the only code that touches both `ipcRenderer` and the page. It
 * publishes a single typed object on `window.desktop` (see `DesktopBridge` in
 * `src/shared/ipc.ts`) and nothing else.
 *
 * Because `contextIsolation` stays on and `nodeIntegration` stays off, this
 * file is the complete attack surface for renderer content — keep it thin.
 *
 * The channel constants below are **inlined, not imported**: a sandboxed
 * preload (`sandbox: true`) may only require `electron` and Node built-ins,
 * so `require("../shared/ipc")` fails and `window.desktop` never appears.
 * They must mirror `src/shared/ipc.ts` exactly — update both together.
 */
import { contextBridge, ipcRenderer } from 'electron';
import type { DesktopBridge, IpcEventMap } from '../shared/ipc';

/** Mirrors IpcChannel in src/shared/ipc.ts — see header. */
const IpcChannel = {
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

/** Mirrors IpcEvent in src/shared/ipc.ts — see header. */
const IpcEvent = {
  settingsChanged: 'evt:settings:changed',
  libraryChanged: 'evt:library:changed',
  adshieldUpdated: 'evt:adshield:updated',
  authChanged: 'evt:auth:changed',
  downloadProgress: 'evt:download:progress',
  bossKey: 'evt:bossKey',
} as const;

/** Invoke a request/response channel. */
function invoke<T>(channel: string, payload?: unknown): Promise<T> {
  return ipcRenderer.invoke(channel, payload) as Promise<T>;
}

/**
 * Subscribe to a push channel and return an unsubscribe function.
 * The wrapper is essential — without removal, handlers leak across renders.
 */
function subscribe<C extends keyof IpcEventMap>(
  channel: C,
  listener: (payload: IpcEventMap[C]) => void
): () => void {
  const wrapped = (_event: Electron.IpcRendererEvent, payload: IpcEventMap[C]) => listener(payload);
  ipcRenderer.on(channel, wrapped);
  return () => {
    ipcRenderer.removeListener(channel, wrapped);
  };
}

const bridge: DesktopBridge = {
  app: {
    getInfo: () => invoke(IpcChannel.app.info),
    openExternal: (url: string) => invoke(IpcChannel.app.openExternal, { url }),
    quit: () => invoke(IpcChannel.app.quit),
  },

  window: {
    minimize: () => invoke(IpcChannel.window.minimize),
    maximize: () => invoke(IpcChannel.window.maximize),
    close: () => invoke(IpcChannel.window.close),
  },

  settings: {
    get: () => invoke(IpcChannel.settings.get),
    update: (patch) => invoke(IpcChannel.settings.update, patch),
    pickDownloadDir: () => invoke(IpcChannel.settings.pickDownloadDir),
    setPin: (pin: string) => invoke(IpcChannel.settings.privacySetPin, { pin }),
    verifyPin: (pin: string) => invoke(IpcChannel.settings.privacyVerifyPin, { pin }),
    clearPin: () => invoke(IpcChannel.settings.privacyClearPin),
  },

  api: {
    getCatalog: (query) => invoke(IpcChannel.api.catalog, { query }),
    getFeedPage: (req) => invoke(IpcChannel.api.feedPage, req),
    getVideoDetail: (videoUrlOrId: string | number) =>
      invoke(IpcChannel.api.detail, { videoUrlOrId }),
    getTaxonomies: (kind, page?: number, sortBy?: string) =>
      invoke(IpcChannel.api.taxonomies, { kind, page, sortBy }),
    suggestTaxonomy: (kind, query: string) =>
      invoke(IpcChannel.api.suggestTaxonomy, { kind, query }),
    getCacheStats: () => invoke(IpcChannel.api.cacheStats),
  },

  library: {
    get: () => invoke(IpcChannel.library.get),
    recordHistory: (entry) => invoke(IpcChannel.library.recordHistory, entry),
    clearHistory: () => invoke(IpcChannel.library.clearHistory),
    setQueue: (items) => invoke(IpcChannel.library.setQueue, { items }),
    toggleLocalFavorite: (item) => invoke(IpcChannel.library.toggleLocalFav, item),
  },

  adshield: {
    getStats: () => invoke(IpcChannel.adshield.stats),
    toggle: (enabled: boolean) => invoke(IpcChannel.adshield.toggle, { enabled }),
  },

  auth: {
    getState: () => invoke(IpcChannel.auth.state),
    login: (username: string, password: string) =>
      invoke(IpcChannel.auth.login, { username, password }),
    logout: () => invoke(IpcChannel.auth.logout),
    openAuthWindow: () => invoke(IpcChannel.auth.openWindow),
    syncFilters: () => invoke(IpcChannel.auth.syncFilters),
    getAccountVideos: (tab, page?: number) =>
      invoke(IpcChannel.auth.accountVideos, { tab, page }),
    getAccountPlaylists: () => invoke(IpcChannel.auth.playlists),
    getVideoPlaylists: (videoId: number) =>
      invoke(IpcChannel.auth.videoPlaylists, { videoId }),
    toggleFavorite: (videoId: number, add: boolean) =>
      invoke(IpcChannel.auth.favoriteToggle, { videoId, add }),
    togglePlaylistVideo: (videoId: number, playlistId: number, add: boolean) =>
      invoke(IpcChannel.auth.playlistToggle, { videoId, playlistId, add }),
    rateVideo: (videoId: number, like: boolean) =>
      invoke(IpcChannel.auth.rate, { videoId, like }),
    toggleSubscribe: (kind, targetId: number, subscribe: boolean) =>
      invoke(IpcChannel.auth.subscribe, { kind, targetId, subscribe }),
    postComment: (videoId: number, comment: string) =>
      invoke(IpcChannel.auth.comment, { videoId, comment }),
  },

  player: {
    prepareStream: (req) => invoke(IpcChannel.player.prepareStream, req),
  },

  downloads: {
    start: (req) => invoke(IpcChannel.downloads.start, req),
    cancel: (taskId: string) => invoke(IpcChannel.downloads.cancel, { taskId }),
    pause: (taskId: string) => invoke(IpcChannel.downloads.pause, { taskId }),
    resume: (taskId: string) => invoke(IpcChannel.downloads.resume, { taskId }),
    retry: (taskId: string) => invoke(IpcChannel.downloads.retry, { taskId }),
    remove: (taskId: string) => invoke(IpcChannel.downloads.remove, { taskId }),
    clearFinished: () => invoke(IpcChannel.downloads.clearFinished),
    list: () => invoke(IpcChannel.downloads.list),
    openFolder: (taskId: string) => invoke(IpcChannel.downloads.openFolder, { taskId }),
    openFile: (videoId: number) => invoke(IpcChannel.downloads.openFile, { videoId }),
    openOfflineFolder: (videoId: number) =>
      invoke(IpcChannel.downloads.openOfflineFolder, { videoId }),
    getOfflineLibrary: () => invoke(IpcChannel.downloads.offlineList),
    deleteOffline: (videoId: number) => invoke(IpcChannel.downloads.deleteOffline, { videoId }),
  },

  on: {
    settingsChanged: (cb) => subscribe(IpcEvent.settingsChanged, cb),
    libraryChanged: (cb) => subscribe(IpcEvent.libraryChanged, cb),
    adshieldUpdated: (cb) => subscribe(IpcEvent.adshieldUpdated, cb),
    authChanged: (cb) => subscribe(IpcEvent.authChanged, cb),
    downloadProgress: (cb) => subscribe(IpcEvent.downloadProgress, cb),
    bossKey: (cb) => subscribe(IpcEvent.bossKey, cb),
  },
};

contextBridge.exposeInMainWorld('desktop', bridge);
