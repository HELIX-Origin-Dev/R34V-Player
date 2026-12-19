/**
 * Electron main-process entry point.
 *
 * Owns application lifecycle and window creation. All feature behaviour lives
 * in `src/main/services/*`; this file stays about wiring and lifecycle so the
 * startup path is easy to read.
 *
 * Composition root: services are constructed in `whenReady` and injected
 * through narrow interfaces (store first; catalog client, stream proxy,
 * downloads, and the player engine follow in Phase 2).
 */
import {
  app,
  BrowserWindow,
  globalShortcut,
  nativeTheme,
  protocol,
  safeStorage,
  screen,
  session,
  shell,
} from 'electron';
import path from 'node:path';
import log, { applyLogLevel, initAppLogger } from './services/appLogger';
import { applyWindowIcon, getWindowIconImage, resolveAppIconPath } from './services/appIcon';
import { broadcastEvent, registerIpcHandlers } from './services/ipcHandlers';
import { IpcEvent } from '../shared/ipc';
import { LocalStore } from './services/store';
import { AdShieldService } from './services/adblocker';
import { PersistentCache } from './services/apiCache';
import { R34vClient } from './services/r34vClient';
import { BrowserAPIEngine } from './services/browserApiEngine';
import { R34vFeedEngine } from './services/r34vFeedEngine';
import { WorkerParserClient } from './services/workerClient';
import {
  AUTH_PARTITION,
  AuthService,
  DESKTOP_CHROME_USER_AGENT,
  type AuthSessionLike,
} from './services/authService';
import {
  MEDIA_SCHEME,
  StreamProxyService,
  type FreshUrlResolver,
  type UpstreamResponse,
} from './services/streamProxy';
import { DownloadManager } from './services/downloadManager';
import { FfmpegService } from './services/ffmpegService';
import { BossKeyService } from './services/bossKey';
import { getPlatform } from './platform';
import { APP_NAME } from './services/appDirectories';
import { isAllowedNavigation, shouldOpenExternal } from './services/navigationPolicy';
import { clampWindowGeometry } from './services/windowSizing';

/**
 * Compiled layout, relative to `dist-electron/main/`:
 *   ../preload/index.js   contextBridge
 *   ../../dist/index.html renderer bundle (production)
 */
// Buffered/played media is served to the renderer over `r34v-media://`
// (stream buffers now, offline downloads join in their section). The scheme
// must be registered as privileged before the app is ready.
protocol.registerSchemesAsPrivileged([
  {
    scheme: MEDIA_SCHEME,
    privileges: { standard: true, secure: true, supportFetchAPI: true, corsEnabled: true, stream: true },
  },
]);

const PRELOAD_PATH = path.join(__dirname, '..', 'preload', 'index.js');
const RENDERER_HTML = path.join(__dirname, '..', '..', 'dist', 'index.html');

/** Initial window background, resolved from the persisted colour scheme at startup. */
let windowBackground = '#090b12';

/**
 * The AdShield service, set once in `whenReady` before any window is
 * created so navigation/window-open policy can consult its rules.
 */
let adShieldRef: AdShieldService | null = null;

// The OS-level app/window name. Electron otherwise falls back to
// "Electron" whenever the launch context has no discoverable
// package.json (dev runs pointed at dist-electron/, shortcuts, ...),
// so set it explicitly from the canonical app name.
app.setName(APP_NAME);
if (getPlatform().id === 'windows') {
  app.setAppUserModelId('com.helixorigin.r34vplayer');
}

/** Set by `scripts/dev/electron.mjs` when running against the Vite dev server. */
function rendererUrl(): string | null {
  return process.env.ELECTRON_RENDERER_URL ?? null;
}

function createWindow(): BrowserWindow {
  const winIcon = getWindowIconImage();
  // Clamp to the primary work area so scaled small displays (high OS
  // scaling % on laptop panels) never get a window wider than the
  // screen; roomy/4K displays keep the familiar defaults.
  const geometry = clampWindowGeometry(screen.getPrimaryDisplay().workAreaSize);
  const win = new BrowserWindow({
    width: geometry.width,
    height: geometry.height,
    minWidth: geometry.minWidth,
    minHeight: geometry.minHeight,
    show: false,
    // Resolved from the persisted colour scheme in `whenReady` (dark tile
    // from the branding kit by default) — covers first paint; the renderer
    // re-resolves the theme live on change.
    backgroundColor: windowBackground,
    icon: winIcon,
    title: app.getName(),
    // Per-OS chrome from the platform adapter: macOS keeps its native
    // traffic lights (hiddenInset), KDE gets native decorations
    // (frame: true), Windows and other Linux desktops are frameless with
    // renderer-drawn controls flush right.
    ...getPlatform().windowChrome(),
    autoHideMenuBar: true,
    webPreferences: {
      preload: PRELOAD_PATH,
      // Hard security defaults: the renderer is untrusted content.
      contextIsolation: true,
      nodeIntegration: false,
      sandbox: true,
      webviewTag: false,
      spellcheck: false,
    },
  });

  // Belt and braces: the `icon` option above is honoured inconsistently
  // across platforms/dev launches, so apply it explicitly (and fall back
  // to the app executable's embedded icon if no branding file was found).
  applyWindowIcon(win, winIcon);

  // Navigation policy: the window may only ever show app surface
  // (dev server / packaged renderer). Anything else is blocked here;
  // genuine external links go to the OS browser.
  win.webContents.on('will-navigate', (event, url) => {
    if (isAllowedNavigation(url, rendererUrl())) return;
    event.preventDefault();
    // Ad endpoints are swallowed entirely — counted, never opened externally.
    if (adShieldRef?.recordNavigation(url)) return;
    if (shouldOpenExternal(url)) {
      void shell.openExternal(url);
    }
  });

  // Never let renderer content open a new window directly — route external
  // links through the OS browser instead (AdShield-blocked URLs, incl.
  // popunders, are swallowed silently).
  win.webContents.setWindowOpenHandler(({ url }) => {
    if (adShieldRef?.recordPopup(url)) {
      return { action: 'deny' };
    }
    if (shouldOpenExternal(url)) {
      void shell.openExternal(url);
    }
    return { action: 'deny' };
  });

  // Renderer crash/load diagnostics — previously these failed silent.
  win.webContents.on('did-fail-load', (_event, errorCode, errorDescription, validatedURL) => {
    log.error(`[main] did-fail-load ${errorCode} ${errorDescription} (${validatedURL})`);
  });
  win.webContents.on('render-process-gone', (_event, details) => {
    log.error(`[main] render-process-gone: ${details.reason}`);
  });

  win.once('ready-to-show', () => {
    applyWindowIcon(win, winIcon);
    win.show();
  });

  return win;
}

async function loadRenderer(win: BrowserWindow): Promise<void> {
  const devUrl = rendererUrl();
  if (devUrl) {
    // The dev server may still be coming up when Electron first loads
    // (ERR_CONNECTION_REFUSED). Retry briefly instead of rejecting the
    // whole whenReady chain and leaving a dead window.
    for (let attempt = 0; attempt < 15; attempt++) {
      try {
        await win.loadURL(devUrl);
        break;
      } catch (err) {
        if (attempt === 14) {
          log.error(`[main] could not load dev renderer at ${devUrl}:`, err);
        } else {
          await new Promise((resolve) => setTimeout(resolve, 1000));
        }
      }
    }
    win.webContents.openDevTools({ mode: 'detach' });
    return;
  }
  await win.loadFile(RENDERER_HTML);
}

// ── lifecycle ─────────────────────────────────────────────────────────────

// A second launch focuses the existing window rather than opening another one.
if (!app.requestSingleInstanceLock()) {
  app.quit();
} else {
  app.whenReady().then(async () => {
    initAppLogger(app.isPackaged);

    const store = new LocalStore();
    // Load persisted state before serving requests, but never before painting —
    // the store starts from in-memory defaults so this is the only wait.
    await store.init();

    // Initial window background follows the persisted colour scheme
    // (the renderer re-resolves live on change; this only covers the
    // first paint before settings arrive).
    const scheme = store.getSettings().colorScheme;
    const resolvedScheme =
      scheme === 'system' ? (nativeTheme.shouldUseDarkColors ? 'dark' : 'light') : scheme;
    windowBackground = resolvedScheme === 'light' ? '#eef1f7' : '#090b12';

    // Log level from the mode-specific settings key (support can ask users to
    // enable debug logging and submit the log file), applied live on change.
    // The other mode's key is never read or written here.
    const effectiveLogLevel = (s: ReturnType<LocalStore['getSettings']>) =>
      app.isPackaged ? s.prodLogLevel : s.devLogLevel;
    applyLogLevel(effectiveLogLevel(store.getSettings()));

    // Settings/library changes broadcast to every renderer — the UI never polls.
    const offSettingsBroadcast = store.onSettingsChanged((next) => {
      applyLogLevel(effectiveLogLevel(next));
      broadcastEvent(IpcEvent.settingsChanged, next);
    });
    const offLibraryBroadcast = store.onLibraryChanged((next) => {
      broadcastEvent(IpcEvent.libraryChanged, next);
    });
    app.on('will-quit', () => {
      offSettingsBroadcast();
      offLibraryBroadcast();
    });

    const cache = new PersistentCache(store.dirs.cacheDir);
    await cache.init();
    const parser = new WorkerParserClient();

    // AdShield on/off is a persisted setting, applied here (like the log
    // level): startup value first, then every settings change live. Both
    // the default session and the auth session attach below.
    const shield = new AdShieldService({
      onUpdate: (stats) => broadcastEvent(IpcEvent.adshieldUpdated, stats),
    });
    adShieldRef = shield;
    shield.setEnabled(store.getSettings().adshieldEnabled);
    const offShieldSettings = store.onSettingsChanged((next) => {
      if (shield.getStats().enabled !== next.adshieldEnabled) {
        shield.setEnabled(next.adshieldEnabled);
      }
    });
    app.on('will-quit', () => offShieldSettings());
    shield.attachToSession(session.defaultSession);

    // Auth: persistent session partition + safeStorage vault (username hint
    // only — the password is never stored). Catalog HTML and account
    // actions run through this session (cookies, browser UA, referer).
    // User-Agent: desktop-Chrome base + the live app identity token
    // (name slug + version derived from the running app, never hardcoded).
    const userAgent = `${DESKTOP_CHROME_USER_AGENT} ${app
      .getName()
      .toLowerCase()
      .replace(/\s+/g, '-')}/${app.getVersion()}`;
    const authSession = session.fromPartition(AUTH_PARTITION);
    const auth = new AuthService({
      userAgent,
      iconPath: resolveAppIconPath(),
      vaultFile: store.dirs.vaultFile,
      session: authSession as unknown as AuthSessionLike,
      safeStorage,
      parser,
      shield,
      onStateChanged: (state) => broadcastEvent(IpcEvent.authChanged, state),
    });
    // Vault/session restore in the background (LZ startup pattern):
    // guardSession still runs synchronously at init() entry; the
    // vault load + state refresh land via authChanged broadcasts
    // whenever they finish — only the store load blocks first paint.
    void auth.init();

    // Dual-Phase API Engine: Phase 1 BrowserAPIEngine (hidden event-driven
    // Chromium session on the same persistent partition) + Phase 2
    // R34vClient & R34vFeedEngine (worker HTML parse, persistent cache,
    // local filter + deterministic ID-slot pool).
    const browserEngine = new BrowserAPIEngine({
      origin: 'https://rule34video.com',
      session: authSession,
      label: 'r34v-browser-api',
    });
    const browserFetch = async (url: string, init?: { method?: string; headers?: Record<string, string>; body?: string }) => {
      if (url.startsWith('https://rule34video.com')) {
        const res = await browserEngine.request(url, init);
        return { status: res.status, body: res.body };
      }
      return auth.fetchText(url, init);
    };

    const client = new R34vClient({
      fetcher: (url) => browserFetch(url),
      authFetch: (url, init) => browserFetch(url, init),
      parser,
      cache,
      auth,
      settings: { hardFilter: () => store.getSettings().hardFilter },
    });
    const feedEngine = new R34vFeedEngine(client, auth, {
      hardFilter: () => store.getSettings().hardFilter,
    });
    app.on('will-quit', () => {
      browserEngine.dispose();
      void parser.dispose().catch(() => undefined);
    });

    // Shared upstream fetcher (auth session) + fresh-token resolver
    // (cache-bypassing detail parse) for both proxy and downloads.
    const upstreamFetch = async (url: string, init: Parameters<typeof auth.fetchRaw>[1]) =>
      (await auth.fetchRaw(url, init)) as UpstreamResponse;
    const resolveFreshUrl: FreshUrlResolver = async (videoId, qualityLabel, pageUrl) => {
      const detail = await client.getVideoDetail(pageUrl || videoId, { bypassCache: true });
      const match =
        detail.sources.find((s) => s.label.toLowerCase() === qualityLabel.toLowerCase()) ??
        detail.sources[0];
      return match?.streamUrl ?? null;
    };

    // Stream proxy: sequential buffer-to-disk over the auth session fetch,
    // with the built-in FFmpeg libraries behind the settings toggle.
    const ffmpeg = new FfmpegService();
    void ffmpeg.availableEncoders().then((encoders) => {
      log.info(`[main] ffmpeg libraries loaded (encoders: ${encoders.join(', ') || 'none usable'})`);
    }).catch(() => undefined);
    const proxy = new StreamProxyService({
      userAgent,
      cacheDir: store.dirs.cacheDir,
      fetcher: upstreamFetch,
      resolveFreshUrl,
      ffmpeg,
      ffmpegEnabled: () => store.getSettings().ffmpegEnabled,
    });

    // Download manager: offline MP4 queue (persists across restarts).
    const downloads = new DownloadManager({
      userAgent,
      store,
      fetcher: upstreamFetch,
      resolveFreshUrl,
      onProgress: (tasks) => broadcastEvent(IpcEvent.downloadProgress, tasks),
    });
    downloads.init();

    protocol.handle(MEDIA_SCHEME, (request) => {
      let url: URL;
      try {
        url = new URL(request.url);
      } catch {
        return new Response('Bad request', { status: 400 });
      }
      // `r34v-media` is registered with `standard: true`, so
      // `r34v-media://stream/<key>`, `r34v-media://local/<id>`, and
      // `r34v-media://poster/<id>` parse with kind in `url.hostname`
      // and the key/id in `url.pathname`.
      const rawKey = url.pathname.replace(/^\/+/, '').replace(/\/+$/, '');
      let key: string;
      try {
        key = decodeURIComponent(rawKey);
      } catch {
        return new Response('Bad request', { status: 400 });
      }
      if (url.hostname === 'stream' && key && !key.includes('/')) {
        return proxy.handleStreamRequest(key, request);
      }
      if (url.hostname === 'local' && key && !key.includes('/')) {
        return downloads.handleLocalRequest(key, request);
      }
      if (url.hostname === 'poster' && key && !key.includes('/')) {
        return downloads.handlePosterRequest(key, request);
      }
      return new Response('Not found', { status: 404 });
    });
    app.on('will-quit', () => {
      void proxy.cleanup().catch(() => undefined);
      downloads.cleanup();
    });

    // Boss key: caught in the main process (must fire while unfocused). A
    // press actually hides/shows the window(s) — the renderer overlay alone
    // still leaves the window visible in taskbar/preview. The event is also
    // broadcast so the BossScreen state stays in sync on return.
    const bossKey = new BossKeyService(
      {
        register: (accelerator, callback) => globalShortcut.register(accelerator, callback),
        unregister: (accelerator) => globalShortcut.unregister(accelerator),
      },
      () => {
        const wins = BrowserWindow.getAllWindows();
        const anyVisible = wins.some((w) => w.isVisible() && !w.isMinimized());
        for (const w of wins) {
          if (anyVisible) w.hide();
          else w.show();
        }
        if (!anyVisible) wins[0]?.focus();
        broadcastEvent(IpcEvent.bossKey, undefined);
      }
    );
    bossKey.apply(store.getSettings().bossKeyEnabled);
    const offBossSettings = store.onSettingsChanged((next) => {
      bossKey.apply(next.bossKeyEnabled);
    });
    app.on('will-quit', () => {
      offBossSettings();
      bossKey.dispose();
    });

    registerIpcHandlers({ store, client, feedEngine, browserEngine, cache, shield, auth, proxy, downloads });

    // Bounded quit flush (shared pattern): pending store/cache writes
    // settle before exit, but background writers can never hang the
    // quit — the 3s deadline wins and the second app.quit() passes
    // the guard.
    let quitFlushed = false;
    app.on('will-quit', (event) => {
      if (quitFlushed) return;
      event.preventDefault();
      quitFlushed = true;
      const deadline = new Promise((resolve) => setTimeout(resolve, 3000));
      void Promise.race([
        Promise.allSettled([store.flushAll(), cache.flush()]),
        deadline,
      ]).finally(() => app.quit());
    });

    // Deny every web permission except fullscreen on the app window
    // itself (the video player uses `requestFullscreen()`). Camera, mic,
    // notifications, clipboard-read, etc. remain strictly denied.
    session.defaultSession.setPermissionRequestHandler((webContents, permission, callback) =>
      callback(permission === 'fullscreen' && !webContents.isDestroyed())
    );
    session.defaultSession.setPermissionCheckHandler((_webContents, permission) =>
      permission === 'fullscreen'
    );

    const win = createWindow();
    await loadRenderer(win);

    // macOS convention: re-create the window when the dock icon is clicked
    // and no other windows are open.
    app.on('activate', () => {
      if (BrowserWindow.getAllWindows().length === 0) {
        void loadRenderer(createWindow());
      }
    });
  });

  // Quit when all windows are closed, except on macOS — where keeping the app
  // alive is the platform convention. Asked of the platform adapter, never
  // branched on inline.
  app.on('window-all-closed', () => {
    if (getPlatform().id !== 'macos') app.quit();
  });
}
