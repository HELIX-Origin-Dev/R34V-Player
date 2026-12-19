/**
 * Registers IPC handlers in the main process.
 *
 * One place owns the mapping from `IpcChannel` to behaviour, mirroring
 * `src/shared/ipc.ts` which owns the names and shapes. Adding a capability is:
 * declare it in the shared contract, implement it in a service, register it
 * here, wrap it in preload.
 *
 * Handlers stay thin: they validate the payload shape and delegate. Business
 * rules belong in services, not here — this file should read as a table of
 * routes. Channels land with their services (Phase 2): app/window plus
 * settings/library so far.
 */
import { BrowserWindow, app, dialog, ipcMain, shell } from 'electron';
import { IpcEvent, IpcChannel, type EventChannel, type IpcEventMap } from '../../shared/ipc';
import type {
  AccountTab,
  AppInfo,
  AppSettings,
  CatalogQuery,
  EnqueueDownloadRequest,
  PrepareStreamRequest,
  QueueItem,
  R34vFeedPageRequest,
  SubscribeKind,
  TaxonomyKind,
} from '../../shared/types';
import { getPlatform } from '../platform';
import type { LocalStore } from './store';
import { VerificationChallengeError, type R34vClient } from './r34vClient';
import type { R34vFeedEngine } from './r34vFeedEngine';
import type { BrowserFetchTransport } from './browserApiEngine';
import type { PersistentCache } from './apiCache';
import type { AdShieldService } from './adblocker';
import type { AuthService } from './authService';
import type { StreamProxyService } from './streamProxy';
import type { DownloadManager } from './downloadManager';

/** The window that sent an IPC message, for window-scoped operations. */
function senderWindow(event: Electron.IpcMainInvokeEvent): BrowserWindow | null {
  return BrowserWindow.fromWebContents(event.sender);
}

/** Send a payload to every open window, on a contract-declared channel. */
export function broadcastEvent<C extends EventChannel>(channel: C, payload: IpcEventMap[C]): void {
  for (const win of BrowserWindow.getAllWindows()) {
    win.webContents.send(channel, payload);
  }
}

// ── App info ──────────────────────────────────────────────────────────────

function registerAppInfoHandlers(): void {
  ipcMain.handle(IpcChannel.app.info, (): AppInfo => ({
    name: app.getName(),
    version: app.getVersion(),
    electron: process.versions.electron ?? '',
    chrome: process.versions.chrome ?? '',
    node: process.versions.node ?? '',
    // Deliberately the raw `process.platform` string: this *reports* the
    // platform to the renderer; it makes no behavioural decision.
    platform: process.platform,
    // The adapter's chrome decision, reported so the renderer draws window
    // controls only when the platform says `custom` (Windows, most Linux
    // desktops); macOS and KDE keep native decorations.
    windowControls: getPlatform().windowChrome().controls,
    isPackaged: app.isPackaged,
  }));

  ipcMain.handle(IpcChannel.app.quit, () => {
    app.quit();
  });

  // Only http(s) may be handed to the OS browser. Never file:, never a custom
  // scheme — that would let renderer content escape the sandbox.
  ipcMain.handle(IpcChannel.app.openExternal, async (_event, payload: { url: string }) => {
    const url = String(payload?.url ?? '');
    let parsed: URL;
    try {
      parsed = new URL(url);
    } catch {
      return false;
    }
    if (parsed.protocol !== 'https:' && parsed.protocol !== 'http:') return false;
    await shell.openExternal(parsed.href);
    return true;
  });
}

// ── Window chrome ─────────────────────────────────────────────────────────

function registerWindowHandlers(): void {
  ipcMain.handle(IpcChannel.window.minimize, (event) => {
    senderWindow(event)?.minimize();
  });

  ipcMain.handle(IpcChannel.window.maximize, (event) => {
    const win = senderWindow(event);
    if (!win) return;
    if (win.isMaximized()) win.unmaximize();
    else win.maximize();
  });

  ipcMain.handle(IpcChannel.window.close, (event) => {
    senderWindow(event)?.close();
  });
}

// ── Settings & privacy PIN ────────────────────────────────────────────────

function registerSettingsHandlers(store: LocalStore): void {
  ipcMain.handle(IpcChannel.settings.get, (): AppSettings => store.getSettings());

  ipcMain.handle(
    IpcChannel.settings.update,
    (_event, patch: Partial<AppSettings>): AppSettings => store.updateSettings(patch ?? {})
  );

  ipcMain.handle(IpcChannel.settings.pickDownloadDir, async (event): Promise<string | null> => {
    const win = senderWindow(event);
    const options: Electron.OpenDialogOptions = {
      properties: ['openDirectory', 'createDirectory'],
      title: 'Choose a download folder',
    };
    const result = win
      ? await dialog.showOpenDialog(win, options)
      : await dialog.showOpenDialog(options);
    return result.canceled || result.filePaths.length === 0 ? null : result.filePaths[0];
  });

  ipcMain.handle(IpcChannel.settings.privacySetPin, async (_event, payload: { pin: string }) =>
    store.setPin(String(payload?.pin ?? ''))
  );
  ipcMain.handle(IpcChannel.settings.privacyVerifyPin, async (_event, payload: { pin: string }) =>
    store.verifyPin(String(payload?.pin ?? ''))
  );
  ipcMain.handle(IpcChannel.settings.privacyClearPin, () => store.clearPin());
}

// ── Library ───────────────────────────────────────────────────────────────

function registerLibraryHandlers(store: LocalStore): void {
  ipcMain.handle(IpcChannel.library.get, () => store.getLibrary());

  ipcMain.handle(IpcChannel.library.recordHistory, (_event, entry) =>
    store.recordHistory(entry)
  );
  ipcMain.handle(IpcChannel.library.clearHistory, () => store.clearHistory());
  ipcMain.handle(IpcChannel.library.setQueue, (_event, payload: { items: QueueItem[] }) =>
    store.setQueue(Array.isArray(payload?.items) ? payload.items : [])
  );
  ipcMain.handle(IpcChannel.library.toggleLocalFav, (_event, item) =>
    store.toggleLocalFavorite(item)
  );
}

// ── Catalog API ───────────────────────────────────────────────────────────

function registerCatalogHandlers(
  client: R34vClient,
  feedEngine: R34vFeedEngine,
  cache: PersistentCache
): void {
  ipcMain.handle(IpcChannel.api.catalog, (_event, payload: { query: CatalogQuery }) =>
    client.getCatalog(payload?.query ?? { feed: 'home' })
  );

  ipcMain.handle(IpcChannel.api.feedPage, (_event, req: R34vFeedPageRequest) =>
    feedEngine.getFeedPage(req)
  );

  ipcMain.handle(
    IpcChannel.api.detail,
    async (_event, payload: { videoUrlOrId: string | number }) => {
      try {
        return await client.getVideoDetail(payload?.videoUrlOrId ?? '');
      } catch (err) {
        // Custom error classes don't survive IPC serialisation — surface the
        // stable code so the renderer can open the verification flow.
        if (err instanceof VerificationChallengeError) {
          throw new Error(VerificationChallengeErrorCode, { cause: err });
        }
        throw err;
      }
    }
  );

  ipcMain.handle(
    IpcChannel.api.taxonomies,
    (_event, payload: { kind: TaxonomyKind; page?: number; sortBy?: string }) =>
      client.getTaxonomies(payload?.kind ?? 'tags', payload?.page, payload?.sortBy)
  );

  ipcMain.handle(
    IpcChannel.api.suggestTaxonomy,
    (_event, payload: { kind: TaxonomyKind; query: string }) =>
      client.suggestTaxonomies(payload?.kind ?? 'tags', payload?.query ?? '')
  );

  ipcMain.handle(IpcChannel.api.cacheStats, () => cache.stats());
}

/** Renderer-visible code for a verification challenge on the detail channel. */
const VerificationChallengeErrorCode = 'VERIFICATION_REQUIRED';

// ── AdShield ──────────────────────────────────────────────────────────────

function registerAdShieldHandlers(shield: AdShieldService, store: LocalStore): void {
  ipcMain.handle(IpcChannel.adshield.stats, () => shield.getStats());

  ipcMain.handle(IpcChannel.adshield.toggle, (_event, payload: { enabled: boolean }) => {
    const enabled = payload?.enabled === true;
    // Persist like any other setting; the store listener in main applies it
    // live, and setEnabled here makes the effect immediate for this call.
    store.updateSettings({ adshieldEnabled: enabled });
    return shield.setEnabled(enabled);
  });
}

// ── Auth & account ────────────────────────────────────────────────────────

function registerAuthHandlers(
  auth: AuthService,
  client: R34vClient,
  feedEngine: R34vFeedEngine,
  browserEngine?: BrowserFetchTransport
): void {
  ipcMain.handle(IpcChannel.auth.state, () => auth.getState());
  ipcMain.handle(IpcChannel.auth.login, async (_event, payload: { username: string; password: string }) => {
    const res = await auth.login(String(payload?.username ?? ''), String(payload?.password ?? ''));
    feedEngine.clear();
    return res;
  });
  ipcMain.handle(IpcChannel.auth.logout, async () => {
    const res = await auth.logout();
    feedEngine.clear();
    return res;
  });
  ipcMain.handle(IpcChannel.auth.openWindow, async () => {
    const res = await auth.openAuthWindow();
    browserEngine?.resetOrigin();
    feedEngine.clear();
    return res;
  });
  ipcMain.handle(IpcChannel.auth.syncFilters, () => auth.syncAccountFilters());

  ipcMain.handle(
    IpcChannel.auth.accountVideos,
    (_event, payload: { tab: AccountTab; page?: number }) =>
      client.getAccountVideos(payload?.tab ?? 'favorites', payload?.page)
  );
  ipcMain.handle(IpcChannel.auth.playlists, () => client.getAccountPlaylists());
  ipcMain.handle(IpcChannel.auth.videoPlaylists, (_event, payload: { videoId: number }) =>
    client.getVideoPlaylists(Number(payload?.videoId ?? 0))
  );
  ipcMain.handle(
    IpcChannel.auth.favoriteToggle,
    (_event, payload: { videoId: number; add: boolean }) =>
      client.toggleFavorite(Number(payload?.videoId ?? 0), payload?.add === true)
  );
  ipcMain.handle(
    IpcChannel.auth.playlistToggle,
    (_event, payload: { videoId: number; playlistId: number; add: boolean }) =>
      client.togglePlaylistVideo(
        Number(payload?.videoId ?? 0),
        Number(payload?.playlistId ?? 0),
        payload?.add === true
      )
  );
  ipcMain.handle(IpcChannel.auth.rate, (_event, payload: { videoId: number; like: boolean }) =>
    client.rateVideo(Number(payload?.videoId ?? 0), payload?.like === true)
  );
  ipcMain.handle(
    IpcChannel.auth.subscribe,
    (_event, payload: { kind: SubscribeKind; targetId: number; subscribe: boolean }) =>
      client.toggleSubscribe(payload?.kind ?? 'model', Number(payload?.targetId ?? 0), payload?.subscribe === true)
  );
  ipcMain.handle(
    IpcChannel.auth.comment,
    (_event, payload: { videoId: number; comment: string }) =>
      client.postComment(Number(payload?.videoId ?? 0), String(payload?.comment ?? ''))
  );
}

// ── Player / stream proxy ─────────────────────────────────────────────────

function registerPlayerHandlers(proxy: StreamProxyService): void {
  ipcMain.handle(
    IpcChannel.player.prepareStream,
    (_event, req: PrepareStreamRequest) => proxy.prepareStream(req)
  );
}

// ── Downloads & offline library ───────────────────────────────────────────

function registerDownloadHandlers(downloads: DownloadManager): void {
  ipcMain.handle(IpcChannel.downloads.start, (_event, req: EnqueueDownloadRequest) =>
    downloads.enqueue(req)
  );
  ipcMain.handle(IpcChannel.downloads.cancel, (_event, payload: { taskId: string }) =>
    downloads.cancel(String(payload?.taskId ?? ''))
  );
  ipcMain.handle(IpcChannel.downloads.pause, (_event, payload: { taskId: string }) =>
    downloads.pause(String(payload?.taskId ?? ''))
  );
  ipcMain.handle(IpcChannel.downloads.resume, (_event, payload: { taskId: string }) =>
    downloads.resume(String(payload?.taskId ?? ''))
  );
  ipcMain.handle(IpcChannel.downloads.retry, (_event, payload: { taskId: string }) =>
    downloads.retry(String(payload?.taskId ?? ''))
  );
  ipcMain.handle(IpcChannel.downloads.remove, (_event, payload: { taskId: string }) =>
    downloads.remove(String(payload?.taskId ?? ''))
  );
  ipcMain.handle(IpcChannel.downloads.clearFinished, () => downloads.clearFinished());
  ipcMain.handle(IpcChannel.downloads.list, () => downloads.getTasks());
  ipcMain.handle(IpcChannel.downloads.openFolder, (_event, payload: { taskId: string }) => {
    const task = downloads.getTask(String(payload?.taskId ?? ''));
    if (task) shell.showItemInFolder(task.destPath);
  });
  ipcMain.handle(IpcChannel.downloads.openFile, async (_event, payload: { videoId: number }) => {
    const videoId = Number(payload?.videoId ?? 0);
    const offline = downloads.getOfflineLibrary().find((i) => i.videoId === videoId);
    const filePath =
      offline?.filePath ??
      downloads.getTasks().find((t) => t.videoId === videoId && t.status === 'completed')?.destPath;
    if (filePath) await shell.openPath(filePath);
  });
  ipcMain.handle(IpcChannel.downloads.openOfflineFolder, (_event, payload: { videoId: number }) => {
    const videoId = Number(payload?.videoId ?? 0);
    const offline = downloads.getOfflineLibrary().find((i) => i.videoId === videoId);
    const filePath =
      offline?.filePath ??
      downloads.getTasks().find((t) => t.videoId === videoId && t.status === 'completed')?.destPath;
    if (filePath) shell.showItemInFolder(filePath);
  });
  ipcMain.handle(IpcChannel.downloads.offlineList, () => downloads.getOfflineLibrary());
  ipcMain.handle(IpcChannel.downloads.deleteOffline, (_event, payload: { videoId: number }) =>
    downloads.deleteOfflineVideo(Number(payload?.videoId ?? 0))
  );
}

/**
 * Register every channel in the shared contract. Feature registrations are
 * added here as their services land (Phase 2); the contract-completeness
 * rule is that this function covers `IpcChannel` exactly — no more, no less.
 */
export function registerIpcHandlers(deps: {
  store: LocalStore;
  client: R34vClient;
  feedEngine: R34vFeedEngine;
  browserEngine?: BrowserFetchTransport;
  cache: PersistentCache;
  shield: AdShieldService;
  auth: AuthService;
  proxy: StreamProxyService;
  downloads: DownloadManager;
}): void {
  registerAppInfoHandlers();
  registerWindowHandlers();
  registerSettingsHandlers(deps.store);
  registerLibraryHandlers(deps.store);
  registerCatalogHandlers(deps.client, deps.feedEngine, deps.cache);
  registerAdShieldHandlers(deps.shield, deps.store);
  registerAuthHandlers(deps.auth, deps.client, deps.feedEngine, deps.browserEngine);
  registerPlayerHandlers(deps.proxy);
  registerDownloadHandlers(deps.downloads);

  // Referenced so the event registry stays part of the typed surface even
  // before broadcast call sites for every event land.
  void IpcEvent;
}
