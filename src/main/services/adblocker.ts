/**
 * AdShield — request interception: ads, popunder networks, trackers.
 *
 * Two blocking layers, in this order:
 *   1. **Hard rules** (always on when enabled) — the curated domain/path
 *      lists in `shared/adblockRules.ts`: ad networks observed on
 *      rule34video.com and the site's own first-party ad endpoints.
 *   2. **List engine** — `@ghostery/adblocker-electron` (EasyList +
 *      EasyPrivacy), loaded in the background so startup never waits on
 *      the network. When it is unavailable (offline, broken install) the
 *      hard rules are the floor. The engine is consulted via `match()`
 *      from inside our own listener — never left to install its own.
 *
 * Two behaviours exist for real reasons:
 *   - **One unified `onBeforeRequest` listener.** Electron permits a single
 *     listener per event per session — a later registration *replaces* the
 *     earlier one. Letting the engine install its own listener would silently
 *     delete the hard rules.
 *   - **CDN requests get the site `Referer`.** Media CDN hosts answer 403 /
 *     redirect without it; `onBeforeSendHeaders` synthesises it when the
 *     request lacks one (`needsSiteReferer` in shared rules).
 *   - **Localhost is never blocked** — dev servers must keep working.
 *
 * Sessions (main window now, auth window with the auth service) all attach
 * through `attachToSession`. Everything Electron is behind structural
 * types (`SessionLike`) and the engine behind an injected loader, so this
 * file's behaviour is testable without Electron, network, or a GUI.
 */
import { SITE_BASE_URL, isBlockedAdUrl, needsSiteReferer } from '../../shared/adblockRules';
import type { AdShieldStats } from '../../shared/types';

// ── List engine (dependency inversion) ───────────────────────────────────

/** The slice of `@ghostery/adblocker-electron`'s engine we rely on. */
export interface ListEngine {
  match(request: EngineRequest): { match: boolean };
}

export interface EngineRequest {
  url: string;
  sourceUrl: string;
  type: string;
}

/** Produces the list engine, or `null` when it cannot be loaded. */
export type ListEngineLoader = () => Promise<ListEngine | null>;

// ── Session plumbing (structural subset of Electron's Session) ──────────

export interface BeforeRequestDetails {
  url: string;
  referrer?: string;
  resourceType: string;
}

export interface BeforeSendHeadersDetails {
  url: string;
  requestHeaders: Record<string, string>;
}

export interface SessionLike {
  webRequest: {
    onBeforeRequest(
      filter: { urls: string[] },
      listener: (
        details: BeforeRequestDetails,
        callback: (result: { cancel: boolean }) => void
      ) => void
    ): void;
    onBeforeSendHeaders(
      filter: { urls: string[] },
      listener: (
        details: BeforeSendHeadersDetails,
        callback: (result: { requestHeaders: Record<string, string> }) => void
      ) => void
    ): void;
  };
}

// ── Service ───────────────────────────────────────────────────────────────

export interface AdShieldOptions {
  /** Fires with the fresh stats after every state change (blocks, toggles). */
  onUpdate?: (stats: AdShieldStats) => void;
  /** Defaults to the Ghostery loader. Tests inject a stub. */
  loadEngine?: ListEngineLoader;
}

const MAX_RECENT_BLOCKED = 12;

type BlockKind = 'request' | 'popup' | 'navigation';

/** Dev servers and local bridges must never be starved by rules. */
function isLocalHostUrl(url: string): boolean {
  return url.startsWith('http://localhost:') || url.startsWith('http://127.0.0.1:');
}

export class AdShieldService {
  private enabled = true;
  private blockedRequests = 0;
  private blockedPopups = 0;
  private blockedNavigations = 0;
  private recentBlocked: AdShieldStats['recentBlocked'] = [];
  private engine: ListEngine | null = null;
  private engineLoading = false;
  private engineLoadFailed = false;
  private attachedCount = 0;
  private readonly attached = new WeakSet<SessionLike>();
  private readonly onUpdate?: (stats: AdShieldStats) => void;
  private readonly loadEngine: ListEngineLoader;

  constructor(options: AdShieldOptions = {}) {
    this.onUpdate = options.onUpdate;
    this.loadEngine = options.loadEngine ?? loadPrebuiltEngine;
  }

  // ── Rules (pure decision — no counting) ─────────────────────────────────

  /**
   * True when the URL is blocked by the hard rules. Deliberately does not
   * record stats: callers ask this about arbitrary URLs (validation, policy),
   * and only requests the listener actually cancels count as blocks.
   */
  isUrlBlocked(url: string): boolean {
    if (!this.enabled) return false;
    if (isLocalHostUrl(url)) return false;
    return isBlockedAdUrl(url).blocked;
  }

  private engineBlocks(url: string, sourceUrl: string, type: string): boolean {
    if (!this.engine) return false;
    try {
      return this.engine.match({ url, sourceUrl, type }).match;
    } catch {
      return false; // a malformed request must never break the page — fail open
    }
  }

  /**
   * Popup gate for `setWindowOpenHandler`: counts and returns true when the
   * target is an ad (hard rules or engine). False = not an ad popup.
   */
  recordPopup(url: string): boolean {
    if (!this.enabled || isLocalHostUrl(url)) return false;
    if (this.isUrlBlocked(url) || this.engineBlocks(url, '', 'other')) {
      this.recordBlock(url, 'popup');
      return true;
    }
    return false;
  }

  /**
   * Navigation gate for `will-navigate`: counts and returns true when the
   * navigation target is an ad endpoint and should be prevented.
   */
  recordNavigation(url: string): boolean {
    if (!this.enabled || isLocalHostUrl(url)) return false;
    if (this.isUrlBlocked(url)) {
      this.recordBlock(url, 'navigation');
      return true;
    }
    return false;
  }

  // ── Session wiring ──────────────────────────────────────────────────────

  /**
   * Attach the unified request policy to a session. Idempotent per session.
   * Starts the list-engine load once; a failed load retries on the next
   * attach (so a later auth window can still pick it up).
   */
  attachToSession(sess: SessionLike): void {
    if (this.attached.has(sess)) return;
    this.attached.add(sess);
    this.attachedCount += 1;

    // Single unified listener — see the file header: Electron replaces
    // listeners rather than composing them, so everything goes through here.
    sess.webRequest.onBeforeRequest({ urls: ['http://*/*', 'https://*/*'] }, (details, callback) => {
      if (!this.enabled || isLocalHostUrl(details.url)) {
        callback({ cancel: false });
        return;
      }

      // Layer 1 — hard rules.
      if (this.isUrlBlocked(details.url)) {
        this.recordBlock(details.url, 'request');
        callback({ cancel: true });
        return;
      }

      // Layer 2 — EasyList/EasyPrivacy engine, once loaded.
      if (this.engineBlocks(details.url, details.referrer ?? '', details.resourceType)) {
        this.recordBlock(details.url, 'request');
        callback({ cancel: true });
        return;
      }

      callback({ cancel: false });
    });

    // Referer synthesis for media CDN hosts (see header).
    sess.webRequest.onBeforeSendHeaders({ urls: ['https://*/*'] }, (details, callback) => {
      const headers = { ...details.requestHeaders };
      if (needsSiteReferer(details.url) && !headers['Referer'] && !headers['referer']) {
        headers['Referer'] = `${SITE_BASE_URL}/`;
      }
      callback({ requestHeaders: headers });
    });

    this.ensureEngineLoading();
  }

  /**
   * Start the list-engine load once (concurrent calls share it). The
   * outcome is emitted so the title-bar shield pill can reflect readiness
   * without waiting for the next blocked request: a failed load (offline
   * is the normal case) marks the engine not-ready until a later
   * attach/toggle retries successfully.
   */
  private ensureEngineLoading(): void {
    if (this.engine || this.engineLoading) return;
    this.engineLoading = true;
    this.engineLoadFailed = false;
    void this.loadEngine()
      .then((engine) => {
        if (engine) {
          this.engine = engine;
        } else {
          this.engineLoadFailed = true;
        }
      })
      .catch(() => {
        // Loader contract says it resolves null, but never trust that.
        this.engineLoadFailed = true;
      })
      .finally(() => {
        this.engineLoading = false;
        this.emit();
      });
  }

  // ── State ────────────────────────────────────────────────────────────────

  setEnabled(enabled: boolean): AdShieldStats {
    this.enabled = enabled;
    // Re-enabling retries a failed engine load (e.g. back online).
    if (enabled) this.ensureEngineLoading();
    this.emit();
    return this.getStats();
  }

  getStats(): AdShieldStats {
    return {
      enabled: this.enabled,
      // Ready = on, wired into a session, and the engine load has not
      // failed. While the engine is still loading the hard rules are
      // already live, so that counts as ready; a failed load (offline
      // lists) does not, until a retry succeeds.
      engineReady: this.enabled && this.attachedCount > 0 && !this.engineLoadFailed,
      blockedRequests: this.blockedRequests,
      blockedPopups: this.blockedPopups,
      blockedNavigations: this.blockedNavigations,
      recentBlocked: [...this.recentBlocked],
    };
  }

  // ── Internals ───────────────────────────────────────────────────────────

  private recordBlock(url: string, kind: BlockKind): void {
    if (kind === 'request') this.blockedRequests++;
    else if (kind === 'popup') this.blockedPopups++;
    else this.blockedNavigations++;

    let domain = '';
    let reason: string = kind;
    try {
      const verdict = isBlockedAdUrl(url);
      domain = verdict.domain || new URL(url).hostname;
      reason = verdict.reason || kind;
    } catch {
      // Malformed URL — the block still counts, just without a domain entry.
    }

    this.recentBlocked = [
      { url, domain, reason, timestamp: Date.now() },
      ...this.recentBlocked.filter((r) => r.domain !== domain),
    ].slice(0, MAX_RECENT_BLOCKED);
    this.emit();
  }

  private emit(): void {
    this.onUpdate?.(this.getStats());
  }
}

// ── Default engine loader ─────────────────────────────────────────────────

/**
 * Loads Ghostery's prebuilt EasyList + EasyPrivacy engine. Resolves `null`
 * when it cannot load — offline is the normal case for that, and the hard
 * rules keep working. Imported dynamically so this module never drags
 * Electron (or the engine's weight) into test processes.
 */
export async function loadPrebuiltEngine(): Promise<ListEngine | null> {
  try {
    const { ElectronBlocker, Request } = await import('@ghostery/adblocker-electron');
    const blocker = await ElectronBlocker.fromPrebuiltAdsAndTracking(fetch);
    return {
      match: (request) => {
        try {
          const raw = Request.fromRawDetails({
            url: request.url,
            sourceUrl: request.sourceUrl,
            type: request.type as Parameters<typeof Request.fromRawDetails>[0]['type'],
          });
          return { match: blocker.match(raw).match };
        } catch {
          return { match: false };
        }
      },
    };
  } catch {
    return null;
  }
}
