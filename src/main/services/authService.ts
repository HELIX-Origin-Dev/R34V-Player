/**
 * AuthService — rule34video.com account session.
 *
 * The site has **no API key and no OAuth** (verified against the previous
 * implementation): login is a KVS form POST (username + password +
 * `remember_me_csrf_token`) against a persistent Electron session
 * partition, plus an embedded **SafeBrowser window** for sign-in and
 * DDoS-Guard browser challenges. There is deliberately no
 * system-browser handoff: the default browser's cookies cannot return to
 * the app without DevTools/manual extraction, and the site offers no
 * redirect-back mechanism.
 *
 * Credential storage: the password is **never stored**. The session
 * cookie lives in Electron's persistent partition storage; the vault
 * (`auth.vault.json` via `safeStorage`, with an explicit `encrypted`
 * flag) holds only the last username as a display hint.
 *
 * Dependency inversion: session, safeStorage, parser, shield, and the
 * auth-window factory are all injected behind narrow structural types,
 * so every behaviour here is testable without Electron or a network.
 */
import fsp from 'node:fs/promises';
import path from 'node:path';
import { SITE_BASE_URL, isAllowedNavigationUrl } from '../../shared/adblockRules';
import { isVerificationChallengeHtml } from '../../shared/urlHelpers';
import type { AccountFilters, AuthState, UserProfile } from '../../shared/types';
import type { HtmlParser } from './workerClient';
import type { AdShieldService, SessionLike } from './adblocker';
import type { CatalogAuthProvider } from './r34vClient';

type Assert<T extends true> = T;
/** The auth service must keep satisfying the catalog client's provider view. */
export type AuthSatisfiesCatalogProvider = Assert<AuthService extends CatalogAuthProvider ? true : false>;

/** Persistent session partition holding the site login session. */
export const AUTH_PARTITION = 'persist:r34v';

/**
 * Site-facing fetches mimic a desktop Chrome (the KVS/DDoS-Guard stack
 * treats bare app UAs as bots). Catalog HTML goes through this same
 * session fetch, so one UA everywhere. The composition root appends
 * the dynamic app identity (`<name-slug>/<version>` from
 * `app.getName()`/`app.getVersion()`) to this base — never hardcode
 * the app name or version here.
 */
export const DESKTOP_CHROME_USER_AGENT =
  'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36';

export interface AuthFetchInit {
  method?: string;
  headers?: Record<string, string>;
  body?: string;
  signal?: AbortSignal;
}

export interface AuthFetchResponse {
  status: number;
  text(): Promise<string>;
  json(): Promise<unknown>;
}

/** Structural subset of Electron's Session the auth service relies on. */
export interface AuthSessionLike {
  fetch(url: string, init?: AuthFetchInit): Promise<AuthFetchResponse>;
  cookies: {
    get(filter: { url: string }): Promise<Array<{ name: string; value: string }>>;
    on(event: 'changed', listener: () => void): void;
  };
  clearStorageData(options: { storages: string[] }): Promise<void>;
  setPermissionRequestHandler(
    handler: (webContents: unknown, permission: string, callback: (granted: boolean) => void) => void
  ): void;
  setPermissionCheckHandler(handler: (webContents: unknown, permission: string) => boolean): void;
}

/** Structural subset of Electron's `safeStorage` (async APIs — the sync
 *  variants are deprecated in Electron 45 and warn at every boot). */
export interface SafeStorageLike {
  isAsyncEncryptionAvailable(): Promise<boolean>;
  encryptStringAsync(plain: string): Promise<Buffer>;
  decryptStringAsync(encrypted: Buffer): Promise<{ shouldReEncrypt: boolean; result: string }>;
}

/** Minimal auth-window surface (the SafeBrowser window). */
export interface AuthWindowLike {
  loadURL(url: string): Promise<unknown>;
  on(event: 'closed', listener: () => void): void;
  close(): void;
  isDestroyed(): boolean;
  webContents: {
    getURL(): string;
    on(event: 'did-finish-load' | 'will-navigate', listener: (...args: never[]) => void): void;
    setUserAgent?(ua: string): void;
    setWindowOpenHandler?(handler: (details: { url: string }) => { action: 'deny' }): void;
  };
}

export interface AuthServiceDeps {
  /** Full User-Agent (Chrome base + dynamic app name/version token). */
  userAgent: string;
  /** App icon for the SafeBrowser window (taskbar/title), when resolved. */
  iconPath?: string;
  vaultFile: string;
  session: AuthSessionLike;
  safeStorage: SafeStorageLike;
  parser: HtmlParser;
  shield: AdShieldService;
  onStateChanged?: (state: AuthState) => void;
  /** Creates the SafeBrowser window; defaults to a real BrowserWindow. */
  createAuthWindow?: (options: {
    width: number;
    height: number;
    title: string;
    icon?: string;
  }) => AuthWindowLike | Promise<AuthWindowLike>;
}

const EMPTY_FILTERS: AccountFilters = {
  loggedIn: false,
  tags: [],
  categories: [],
  models: [],
  uploaders: [],
};

interface VaultData {
  lastUsername?: string;
}

const FETCH_TIMEOUT_MS = 20_000;

function toIdList(values: Array<number | string> | undefined): number[] {
  return (values ?? [])
    .map((x) => Number.parseInt(String(x), 10))
    .filter((n) => Number.isFinite(n) && n > 0);
}

export class AuthService implements CatalogAuthProvider {
  private readonly deps: AuthServiceDeps;
  private vaultHint: VaultData = {};
  private vaultLoadPromise: Promise<void> | null = null;
  private cachedCookieHeader = '';
  private sessionGuarded = false;
  private user: UserProfile | null = null;
  private accountFilterState: AccountFilters = { ...EMPTY_FILTERS };
  private verificationRequired = false;

  constructor(deps: AuthServiceDeps) {
    this.deps = deps;
  }

  // ── lifecycle ─────────────────────────────────────────────────────────

  /**
   * Guard the session once (deny-all permissions + AdShield), load the
   * vault hint, and start background state refresh. Call after the shield
   * exists; refresh failures never block startup (signed-out is valid).
   */
  async init(): Promise<void> {
    this.guardSession();
    await this.ensureVaultLoaded();
    void this.refreshCookieCache();
    void this.refreshState();
  }

  private guardSession(): void {
    if (this.sessionGuarded) return;
    this.sessionGuarded = true;
    const sess = this.deps.session;
    sess.setPermissionRequestHandler((_wc, _perm, callback) => callback(false));
    sess.setPermissionCheckHandler(() => false);
    // The real Electron session carries webRequest too; our minimal
    // AuthSessionLike omits it, so widen at this boundary only.
    this.deps.shield.attachToSession(sess as unknown as SessionLike);
    sess.cookies.on('changed', () => {
      void this.refreshCookieCache();
    });
  }

  /** The persistent auth session (for main-process composition). */
  getSession(): AuthSessionLike {
    this.guardSession();
    return this.deps.session;
  }

  // ── CatalogAuthProvider ───────────────────────────────────────────────

  userId(): string | null {
    return this.user ? String(this.user.id) : null;
  }

  accountFiltersState(): AccountFilters {
    return { ...this.accountFilterState };
  }

  // CatalogAuthProvider.accountFilters() — name kept for the interface.
  accountFilters(): AccountFilters {
    return this.accountFiltersState();
  }

  setVerificationRequired(required: boolean): void {
    if (this.verificationRequired !== required) {
      this.verificationRequired = required;
      this.emitState();
    }
  }

  // ── State ─────────────────────────────────────────────────────────────

  getState(): AuthState {
    return {
      isAuthenticated: Boolean(this.user && this.user.id > 0),
      user: this.user,
      accountFilters: { ...this.accountFilterState },
      verificationRequired: this.verificationRequired,
    };
  }

  private emitState(): void {
    this.deps.onStateChanged?.(this.getState());
  }

  // ── Vault (username hint only — never the password) ───────────────────

  private ensureVaultLoaded(): Promise<void> {
    if (!this.vaultLoadPromise) this.vaultLoadPromise = this.loadVaultHint();
    return this.vaultLoadPromise;
  }

  private async loadVaultHint(): Promise<void> {
    try {
      const text = await fsp.readFile(this.deps.vaultFile, 'utf8');
      const parsed = JSON.parse(text) as { encrypted: boolean; data: string };
      let raw: string;
      if (parsed.encrypted && (await this.deps.safeStorage.isAsyncEncryptionAvailable())) {
        const encryptedBuf = Buffer.from(parsed.data, 'base64');
        let decrypted = await this.deps.safeStorage.decryptStringAsync(encryptedBuf);
        if (decrypted.shouldReEncrypt) {
          decrypted = await this.deps.safeStorage.decryptStringAsync(encryptedBuf);
        }
        raw = decrypted.result;
      } else {
        raw = Buffer.from(parsed.data, 'base64').toString('utf8');
      }
      this.vaultHint = JSON.parse(raw) as VaultData;
    } catch {
      this.vaultHint = {};
    }
  }

  private saveVaultHint(data: VaultData): void {
    this.vaultHint = data;
    void this.persistVaultHint(data).catch(() => undefined);
  }

  private async persistVaultHint(data: VaultData): Promise<void> {
    const json = JSON.stringify(data);
    const payload = (await this.deps.safeStorage.isAsyncEncryptionAvailable())
      ? { encrypted: true, data: (await this.deps.safeStorage.encryptStringAsync(json)).toString('base64') }
      : { encrypted: false, data: Buffer.from(json, 'utf8').toString('base64') };
    await fsp.mkdir(path.dirname(this.deps.vaultFile), { recursive: true });
    await fsp.writeFile(this.deps.vaultFile, JSON.stringify(payload, null, 2), 'utf8');
  }

  // ── Cookies (for the stream proxy / downloads, later sections) ────────

  getCookieHeaderSync(): string {
    return this.cachedCookieHeader;
  }

  async refreshCookieCache(): Promise<string> {
    try {
      const cookies = await this.deps.session.cookies.get({ url: SITE_BASE_URL });
      this.cachedCookieHeader = cookies.map((c) => `${c.name}=${c.value}`).join('; ');
    } catch {
      // Transient cookie read failures keep the last cached header.
    }
    return this.cachedCookieHeader;
  }

  async getCookieHeader(): Promise<string> {
    if (this.cachedCookieHeader) return this.cachedCookieHeader;
    return this.refreshCookieCache();
  }

  // ── Session fetch (catalog transport + mutations) ─────────────────────

  /**
   * GET/POST through the auth session: cookies, browser UA, site Referer,
   * and a hard timeout. Returns status + body text for the client layer.
   */
  async fetchText(url: string, init?: AuthFetchInit): Promise<{ status: number; body: string }> {
    const res = await this.fetchWithSession(url, init);
    return { status: res.status, body: await res.text() };
  }

  /**
   * Raw session fetch for streaming bodies (the stream proxy reads the
   * response as a byte stream; `fetchText` above is for HTML/JSON).
   * Caller-supplied headers win over the UA/Referer defaults.
   */
  async fetchRaw(url: string, init?: AuthFetchInit): Promise<unknown> {
    return this.fetchWithSession(url, init);
  }

  private async fetchWithSession(url: string, init?: AuthFetchInit): Promise<AuthFetchResponse> {
    this.guardSession();
    const sess = this.deps.session;
    return sess.fetch(url, {
      ...init,
      signal: init?.signal ?? AbortSignal.timeout(FETCH_TIMEOUT_MS),
      headers: {
        'User-Agent': this.deps.userAgent,
        'Accept-Language': 'en-US,en;q=0.9',
        Referer: `${SITE_BASE_URL}/`,
        ...(init?.headers ?? {}),
      },
    });
  }

  // ── Account state ─────────────────────────────────────────────────────

  async refreshState(): Promise<AuthState> {
    try {
      const res = await this.fetchWithSession(
        `${SITE_BASE_URL}/?mode=async&format=json&action=js_user_status`,
        { headers: { 'X-Requested-With': 'XMLHttpRequest' } }
      );
      const text = await res.text();
      if (isVerificationChallengeHtml(text)) {
        this.setVerificationRequired(true);
        return this.getState();
      }
      this.setVerificationRequired(false);

      let parsed: Record<string, unknown> | null = null;
      try {
        parsed = JSON.parse(text) as Record<string, unknown>;
      } catch {
        parsed = null;
      }

      const id = Number.parseInt(String(parsed?.id ?? parsed?.user_id ?? '0'), 10);
      if (Number.isFinite(id) && id > 0) {
        const username = String(
          parsed?.username || parsed?.display_name || this.vaultHint.lastUsername || `Member #${id}`
        );
        this.user = {
          id,
          username,
          avatarUrl: parsed?.avatar ? String(parsed.avatar) : undefined,
          profileUrl: `${SITE_BASE_URL}/members/${id}/`,
        };
        await this.syncAccountFilters();
      } else {
        this.user = null;
        this.accountFilterState = { ...EMPTY_FILTERS };
      }
      this.emitState();
      return this.getState();
    } catch {
      return this.getState();
    }
  }

  async syncAccountFilters(): Promise<AccountFilters> {
    try {
      const res = await this.fetchWithSession(`${SITE_BASE_URL}/my_filters.php`, {
        headers: { 'X-Requested-With': 'XMLHttpRequest' },
      });
      const json = (await res.json()) as {
        status?: string;
        logged_in?: boolean;
        tags?: Array<number | string>;
        categories?: Array<number | string>;
        models?: Array<number | string>;
        uploaders?: Array<number | string>;
      };
      if (json && json.status === 'success' && json.logged_in) {
        this.accountFilterState = {
          loggedIn: true,
          tags: toIdList(json.tags),
          categories: toIdList(json.categories),
          models: toIdList(json.models),
          uploaders: toIdList(json.uploaders),
        };
      } else {
        this.accountFilterState = { ...EMPTY_FILTERS };
      }
    } catch {
      // Keep prior filters on transient failure.
    }
    this.emitState();
    return { ...this.accountFilterState };
  }

  // ── Login / logout ────────────────────────────────────────────────────

  async login(username: string, password: string): Promise<AuthState> {
    const cleanUser = username.trim();
    if (!cleanUser || !password) {
      throw new Error('Username and password are required.');
    }

    const loginPageRes = await this.fetchWithSession(`${SITE_BASE_URL}/login/`);
    const loginHtml = await loginPageRes.text();
    if (isVerificationChallengeHtml(loginHtml)) {
      this.setVerificationRequired(true);
      throw new Error('Browser verification required. Please use Safe Browser Sign-In.');
    }

    const { csrfToken, hasCaptcha } = await this.deps.parser.parseLoginForm(loginHtml);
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

    const postRes = await this.fetchWithSession(`${SITE_BASE_URL}/login/`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/x-www-form-urlencoded; charset=UTF-8',
        'X-Requested-With': 'XMLHttpRequest',
      },
      body: body.toString(),
    });

    const postText = await postRes.text();
    let postJson: { status?: string; errors?: Array<{ message?: string }> } | null = null;
    try {
      postJson = JSON.parse(postText) as { status?: string; errors?: Array<{ message?: string }> };
    } catch {
      // Non-JSON response: postJson stays null and refreshState decides.
    }
    if (postJson && postJson.status === 'failure') {
      const msg =
        postJson.errors?.map((e) => e.message).filter(Boolean).join(' ') ||
        'Invalid username or password.';
      throw new Error(msg);
    }

    this.saveVaultHint({ lastUsername: cleanUser });
    await this.refreshCookieCache();
    const nextState = await this.refreshState();
    if (!nextState.isAuthenticated) {
      throw new Error('Login did not establish an active session. Try Safe Browser Sign-In.');
    }
    return nextState;
  }

  async logout(): Promise<AuthState> {
    try {
      await this.fetchWithSession(`${SITE_BASE_URL}/logout/`);
    } catch {
      // Ignore network errors during logout — local state clears regardless.
    }
    await this.deps.session.clearStorageData({ storages: ['cookies'] }).catch(() => undefined);
    this.cachedCookieHeader = '';
    this.user = null;
    this.accountFilterState = { ...EMPTY_FILTERS };
    this.emitState();
    return this.getState();
  }

  // ── SafeBrowser window ────────────────────────────────────────────────

  /**
   * Open the embedded sign-in/verification window on the auth session.
   * Resolves when login is detected (site navigation + authenticated
   * state) or the window is closed; the caller re-reads state either way.
   * Navigation is confined to the site (and challenge hosts); popups are
   * denied and counted by AdShield.
   */
  async openAuthWindow(): Promise<AuthState> {
    this.guardSession();
    const create =
      this.deps.createAuthWindow ?? ((opts) => createElectronAuthWindow(opts));
    const win = await create({ width: 560, height: 700, title: 'Sign In — R34V Player', icon: this.deps.iconPath });
    win.webContents.setUserAgent?.(this.deps.userAgent);
    win.webContents.setWindowOpenHandler?.(({ url }) => {
      this.deps.shield.recordPopup(url);
      return { action: 'deny' };
    });
    win.webContents.on('will-navigate', ((event: { preventDefault(): void }, url: string) => {
      if (this.isAuthWindowNavigationAllowed(url)) return;
      this.deps.shield.recordNavigation(url);
      event.preventDefault();
    }) as never);

    await new Promise<void>((resolve) => {
      let settled = false;
      const finish = () => {
        if (settled) return;
        settled = true;
        if (!win.isDestroyed()) win.close();
        resolve();
      };
      const checkIfLoggedIn = async () => {
        if (settled || win.isDestroyed()) return;
        try {
          const url = win.webContents.getURL();
          if (url.startsWith(SITE_BASE_URL) && !url.includes('/login')) {
            const state = await this.refreshState();
            if (state.isAuthenticated) finish();
          }
        } catch {
          // Navigation races are expected while the page settles.
        }
      };
      win.webContents.on('did-finish-load', (() => {
        void checkIfLoggedIn();
      }) as never);
      win.on('closed', () => {
        if (!settled) {
          settled = true;
          resolve();
        }
      });
      void win.loadURL(`${SITE_BASE_URL}/login/`).catch(() => undefined);
    });

    await this.refreshCookieCache();
    return this.refreshState();
  }

  private isAuthWindowNavigationAllowed(url: string): boolean {
    if (isAllowedNavigationUrl(url)) return true;
    // Browser-verification interstitials redirect through guard hosts.
    try {
      const host = new URL(url).hostname.toLowerCase();
      return host.includes('ddos-guard') || host.includes('cloudflare');
    } catch {
      return false;
    }
  }
}

// ── Default SafeBrowser window (real Electron) ────────────────────────────

async function createElectronAuthWindow(options: {
  width: number;
  height: number;
  title: string;
  icon?: string;
}): Promise<AuthWindowLike> {
  const { BrowserWindow } = await import('electron');
  const win = new BrowserWindow({
    width: options.width,
    height: options.height,
    title: options.title,
    icon: options.icon,
    autoHideMenuBar: true,
    backgroundColor: '#090b12',
    webPreferences: {
      partition: AUTH_PARTITION,
      contextIsolation: true,
      nodeIntegration: false,
      sandbox: true,
      webSecurity: true,
    },
  });
  return win as unknown as AuthWindowLike;
}
