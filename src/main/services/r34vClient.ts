/**
 * Catalog client for rule34video.com (KVS).
 *
 * Transport (HTML fetch), parsing (worker), caching, account state, and
 * hard-filter settings are all injected behind narrow interfaces — this
 * class owns only request shaping, verification-challenge detection, cache
 * keys/TTLs, and the two-layer filter application. Auth mutations, stream
 * proxying, and downloads are separate services (Phase 2 later sections).
 *
 * Cache discipline:
 *  - Keys include the account scope (`scopedKey`) and the Layer-1 skip
 *    tokens, so a filter change or account switch never serves stale
 *    shapes. Verification challenges and HTTP errors are never cached
 *    (`getOrFetch` only stores successful fetches).
 *  - Layer 2 (`filterVideos`) runs on the parsed page every time — the
 *    cached value is the *filtered* result for that exact scope+filters.
 */
import { SITE_BASE_URL } from '../../shared/adblockRules';
import { buildServerSkipItems, filterVideos } from '../../shared/hardFilter';
import {
  buildFeedUrl,
  isVerificationChallengeHtml,
  parseVideoIdFromUrl,
} from '../../shared/urlHelpers';
import type {
  AccountFilters,
  AccountTab,
  CatalogQuery,
  CatalogResult,
  HardFilterSettings,
  PaginationInfo,
  PlaylistSummary,
  SubscribeKind,
  TaxonomyItem,
  TaxonomyKind,
  TaxonomyResult,
  TaxonomySuggestion,
  VideoDetail,
  VideoSummary,
} from '../../shared/types';
import type { PersistentCache } from './apiCache';
import { scopedKey } from './apiCache';
import type { HtmlParser } from './workerClient';

/** Fetch one URL's HTML. The main process supplies the cookie session. */
export type HtmlFetcher = (url: string) => Promise<{ status: number; body: string }>;

/** Narrow account view the client needs (auth service implements it). */
export interface CatalogAuthProvider {
  userId(): string | null;
  accountFilters(): AccountFilters | null;
  /** Optional: lets the client flag verification challenges on auth state. */
  setVerificationRequired?(required: boolean): void;
}

/** Session-authenticated fetch for account reads/mutations (auth service). */
export interface AuthFetchInit {
  method?: string;
  headers?: Record<string, string>;
  body?: string;
}

export type AuthFetcher = (
  url: string,
  init?: AuthFetchInit
) => Promise<{ status: number; body: string }>;

/** Narrow settings view (the store implements it). */
export interface CatalogSettingsProvider {
  hardFilter(): HardFilterSettings;
}

export interface R34vClientDeps {
  fetcher: HtmlFetcher;
  parser: HtmlParser;
  cache: PersistentCache;
  auth: CatalogAuthProvider | null;
  settings: CatalogSettingsProvider;
  /**
   * Authenticated session fetch for account reads/mutations. Optional at
   * construction (signed-out browsing works without it); account methods
   * fail with a sign-in-required error when absent.
   */
  authFetch?: AuthFetcher | null;
}

/**
 * The site answered with a DDoS-Guard/browser-verification page instead of
 * content. Typed (not a generic failure) so the UI can open the SafeBrowser
 * verification flow (auth section) instead of showing a dead grid.
 */
export class VerificationChallengeError extends Error {
  readonly code = 'VERIFICATION_REQUIRED' as const;
  constructor(url: string) {
    super(`verification challenge at ${url}`);
    this.name = 'VerificationChallengeError';
  }
}

export const CATALOG_CACHE_TTL = { memoryTtlMs: 10 * 60_000, diskTtlMs: 6 * 60 * 60_000 };
export const DETAIL_CACHE_TTL = { memoryTtlMs: 30 * 60_000, diskTtlMs: 7 * 24 * 60 * 60_000 };
export const TAXONOMY_CACHE_TTL = { memoryTtlMs: 30 * 60_000, diskTtlMs: 7 * 24 * 60 * 60_000 };
export const ACCOUNT_CACHE_TTL = { memoryTtlMs: 10 * 60_000, diskTtlMs: 60 * 60_000 };

function emptyPagination(currentPage: number): PaginationInfo {
  return { currentPage, totalPages: currentPage, hasNext: false, hasPrev: currentPage > 1 };
}

export class R34vClient {
  private readonly deps: R34vClientDeps;

  constructor(deps: R34vClientDeps) {
    this.deps = deps;
  }

  // ── internals ───────────────────────────────────────────────────────────

  private scope(): string {
    return this.deps.auth?.userId() ?? '';
  }

  private accountFilters(): AccountFilters | null {
    return this.deps.auth?.accountFilters() ?? null;
  }

  private async fetchHtml(url: string): Promise<string> {
    const { status, body } = await this.deps.fetcher(url);
    if (status >= 400) {
      throw new Error(`HTTP ${status} fetching ${url}`);
    }
    if (isVerificationChallengeHtml(body)) {
      this.deps.auth?.setVerificationRequired?.(true);
      throw new VerificationChallengeError(url);
    }
    return body;
  }

  /** Authenticated fetch (account pages/actions); fails closed signed-out. */
  private async fetchAuthText(url: string, init?: AuthFetchInit): Promise<string> {
    const fetcher = this.deps.authFetch;
    if (!fetcher) throw new Error('Sign-in required for account actions.');
    const { status, body } = await fetcher(url, init);
    if (status >= 400) {
      throw new Error(`HTTP ${status} fetching ${url}`);
    }
    if (isVerificationChallengeHtml(body)) {
      this.deps.auth?.setVerificationRequired?.(true);
      throw new VerificationChallengeError(url);
    }
    return body;
  }

  private skipTokens(): string[] {
    return buildServerSkipItems(this.deps.settings.hardFilter(), this.accountFilters());
  }

  private applyFilter(cards: VideoSummary[], settings: HardFilterSettings) {
    return filterVideos(cards, settings, this.accountFilters());
  }

  // ── catalog ─────────────────────────────────────────────────────────────

  async getCatalog(query: CatalogQuery): Promise<CatalogResult> {
    const page = Math.max(1, Math.floor(query.page || 1));
    const settings = this.deps.settings.hardFilter();
    const skip = this.skipTokens();
    const key = scopedKey(
      this.scope(),
      `catalog:${JSON.stringify({ ...query, page })}:${skip.join(',')}`
    );
    const url = buildFeedUrl({ ...query, page }, skip);

    try {
      return await this.deps.cache.getOrFetch<CatalogResult>(key, CATALOG_CACHE_TTL, async () => {
        const html = await this.fetchHtml(url);
        const { cards, pagination } = await this.deps.parser.parseCatalog(html, page);
        const filtered = this.applyFilter(cards, settings);
        return {
          items: filtered.items,
          hiddenCount: filtered.hiddenCount,
          hiddenByReason: filtered.hiddenByReason,
          totalRawCount: cards.length,
          pagination,
          title: query.query?.trim() || query.feed,
        } satisfies CatalogResult;
      });
    } catch (err) {
      if (err instanceof VerificationChallengeError) {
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
  }

  // ── video detail ────────────────────────────────────────────────────────

  async getVideoDetail(
    videoUrlOrId: string | number,
    opts: { bypassCache?: boolean } = {}
  ): Promise<VideoDetail> {
    const text = String(videoUrlOrId).trim();
    const id = parseVideoIdFromUrl(text);
    const url = id !== null && !/^https?:\/\//i.test(text) ? `${SITE_BASE_URL}/video/${id}/` : text;
    const settings = this.deps.settings.hardFilter();
    const key = scopedKey(this.scope(), `detail:${id ?? url}`);

    const load = async (): Promise<VideoDetail> => {
      const html = await this.fetchHtml(url);
      const detail = await this.deps.parser.parseDetail(html, url);
      // Related videos pass through the same hard filter as catalog grids.
      detail.relatedVideos = this.applyFilter(detail.relatedVideos, settings).items;
      return detail;
    };

    // Stream-token refresh (proxy 403/410 recovery) must re-read the page:
    // a cached detail carries expired rendition tokens.
    if (opts.bypassCache) {
      const detail = await load();
      this.deps.cache.set(key, detail, DETAIL_CACHE_TTL);
      return detail;
    }
    return this.deps.cache.getOrFetch<VideoDetail>(key, DETAIL_CACHE_TTL, load);
  }

  // ── taxonomies ──────────────────────────────────────────────────────────

  async getTaxonomies(
    kind: TaxonomyKind,
    page = 1,
    sortBy?: string
  ): Promise<TaxonomyResult> {
    const currentPage = Math.max(1, Math.floor(page));
    const pageSuffix = currentPage > 1 ? `${currentPage}/` : '';
    const qs = sortBy ? `?sort_by=${encodeURIComponent(sortBy)}` : '';
    const url = `${SITE_BASE_URL}/${kind}/${pageSuffix}${qs}`;
    const key = scopedKey(this.scope(), `taxonomy:${kind}:${currentPage}:${sortBy ?? ''}`);

    try {
      return await this.deps.cache.getOrFetch<TaxonomyResult>(
        key,
        TAXONOMY_CACHE_TTL,
        async () => {
          const html = await this.fetchHtml(url);
          const items: TaxonomyItem[] = await this.deps.parser.parseTaxonomy(html, kind);
          return { items, pagination: emptyPagination(currentPage) } satisfies TaxonomyResult;
        }
      );
    } catch (err) {
      if (err instanceof VerificationChallengeError) {
        return {
          items: [],
          pagination: emptyPagination(currentPage),
          verificationRequired: true,
        };
      }
      throw err;
    }
  }

  /**
   * Taxonomy autocomplete for the Browse filter bar (site `*_json.php`
   * endpoints → `{items:[{id,title}]}`). Playlists have no endpoint and
   * resolve to an empty list. Not cached: suggestions are interactive.
   */
  async suggestTaxonomies(kind: TaxonomyKind, query: string): Promise<TaxonomySuggestion[]> {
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
    const text = await this.fetchHtml(`${SITE_BASE_URL}/${file}?${params.toString()}`);
    try {
      const parsed = JSON.parse(text) as { items?: Array<Record<string, unknown>> };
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
  }

  // ── account (session-authenticated) ─────────────────────────────────────

  async getAccountVideos(tab: AccountTab, page = 1): Promise<CatalogResult> {
    const currentPage = Math.max(1, Math.floor(page));
    const suffix = currentPage > 1 ? `${currentPage}/` : '';
    const pathMap: Record<AccountTab, string> = {
      favorites: `/my/favourites/videos/${suffix}`,
      history: `/my/history/${suffix}`,
      subscriptions: `/my/subscriptions/${suffix}`,
    };
    const settings = this.deps.settings.hardFilter();
    const key = scopedKey(this.scope(), `account:${tab}:${currentPage}`);

    try {
      return await this.deps.cache.getOrFetch<CatalogResult>(key, ACCOUNT_CACHE_TTL, async () => {
        const html = await this.fetchAuthText(`${SITE_BASE_URL}${pathMap[tab]}`);
        const { cards, pagination } = await this.deps.parser.parseCatalog(html, currentPage);
        const filtered = this.applyFilter(cards, settings);
        return {
          items: filtered.items,
          hiddenCount: filtered.hiddenCount,
          hiddenByReason: filtered.hiddenByReason,
          totalRawCount: cards.length,
          pagination,
          title: tab,
        } satisfies CatalogResult;
      });
    } catch (err) {
      if (err instanceof VerificationChallengeError) {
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
  }

  async getAccountPlaylists(): Promise<PlaylistSummary[]> {
    const key = scopedKey(this.scope(), 'playlists:mine');
    return this.deps.cache.getOrFetch<PlaylistSummary[]>(key, ACCOUNT_CACHE_TTL, async () => {
      const html = await this.fetchAuthText(`${SITE_BASE_URL}/my/playlists/`);
      return this.deps.parser.parsePlaylists(html);
    });
  }

  async getVideoPlaylists(videoId: number): Promise<PlaylistSummary[]> {
    const key = scopedKey(this.scope(), `videoplaylists:${videoId}`);
    const hit = this.deps.cache.get<PlaylistSummary[]>(key);
    if (hit !== null) return hit;
    // Empty results are not cached: the endpoint also answers [] on
    // transient failure, which must not stick.
    try {
      const text = await this.fetchAuthText(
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
      const lists = json.playlists.map((p) => {
        const id = Number.parseInt(String(p.playlist_id ?? p.id ?? '0'), 10);
        return {
          id,
          title: p.title || `Playlist #${id}`,
          videosCount: Number.parseInt(String(p.videos_count ?? '0'), 10) || 0,
          containsVideo: Boolean(p.in_playlist),
          url: `${SITE_BASE_URL}/playlists/${id}/`,
        };
      });
      if (lists.length > 0) this.deps.cache.set(key, lists, ACCOUNT_CACHE_TTL);
      return lists;
    } catch {
      return [];
    }
  }

  /**
   * KVS async actions (`mode=async&format=json` POST to `/`). Every
   * mutation invalidates the scoped catalog/account caches — favourite and
   * rating state is part of those payloads.
   */
  private async postKvsAction(
    params: Record<string, string | number>
  ): Promise<{ status?: string; message?: string }> {
    const body = new URLSearchParams({ mode: 'async', format: 'json' });
    for (const [k, v] of Object.entries(params)) body.set(k, String(v));
    const text = await this.fetchAuthText(`${SITE_BASE_URL}/`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/x-www-form-urlencoded; charset=UTF-8',
        'X-Requested-With': 'XMLHttpRequest',
      },
      body: body.toString(),
    });
    this.invalidateCatalogCache();
    this.deps.cache.deleteByPrefix(scopedKey(this.scope(), 'account:'));
    this.deps.cache.deleteByPrefix(scopedKey(this.scope(), 'playlists:'));
    this.deps.cache.deleteByPrefix(scopedKey(this.scope(), 'videoplaylists:'));
    try {
      return JSON.parse(text) as { status?: string; message?: string };
    } catch {
      return { status: 'success' };
    }
  }

  async rateVideo(
    videoId: number,
    like: boolean
  ): Promise<{ ok: boolean; message?: string }> {
    // Verified against live rule34video.com `kvs.min.js` (2026-12-18):
    // `.rate-like` (`data-vote="5"`) and `.rate-dislike` (`vote=0`) POST to
    // the video URL with `?mode=async&format=json` and a double-submit
    // `csrf_token` cookie + form field.
    const csrfToken =
      Math.random().toString(36).slice(2) + Math.random().toString(36).slice(2);
    const body = new URLSearchParams({
      action: 'rate',
      video_id: String(videoId),
      vote: like ? '5' : '0',
      csrf_token: csrfToken,
    });
    const text = await this.fetchAuthText(
      `${SITE_BASE_URL}/video/${videoId}/?mode=async&format=json`,
      {
        method: 'POST',
        headers: {
          'Content-Type': 'application/x-www-form-urlencoded; charset=UTF-8',
          'X-Requested-With': 'XMLHttpRequest',
          Cookie: `csrf_token=${csrfToken}`,
          Referer: `${SITE_BASE_URL}/video/${videoId}/`,
        },
        body: body.toString(),
      }
    );
    this.invalidateCatalogCache();
    try {
      const res = JSON.parse(text) as { status?: string; message?: string };
      return { ok: res.status !== 'failure', message: res.message };
    } catch {
      return { ok: true };
    }
  }

  async toggleFavorite(videoId: number, add: boolean): Promise<{ ok: boolean }> {
    const res = await this.postKvsAction({
      action: add ? 'add_to_favourites' : 'delete_from_favourites',
      video_id: videoId,
      fav_type: 0,
    });
    return { ok: res.status !== 'failure' };
  }

  async togglePlaylistVideo(
    videoId: number,
    playlistId: number,
    add: boolean
  ): Promise<{ ok: boolean }> {
    const res = await this.postKvsAction({
      action: add ? 'add_to_favourites' : 'delete_from_favourites',
      video_id: videoId,
      fav_type: 10,
      playlist_id: playlistId,
    });
    return { ok: res.status !== 'failure' };
  }

  async toggleSubscribe(
    kind: SubscribeKind,
    targetId: number,
    subscribe: boolean
  ): Promise<{ ok: boolean }> {
    const key =
      kind === 'model'
        ? subscribe
          ? 'subscribe_model_id'
          : 'unsubscribe_model_id'
        : kind === 'category'
          ? subscribe
            ? 'subscribe_category_id'
            : 'unsubscribe_category_id'
          : subscribe
            ? 'subscribe_user_id'
            : 'unsubscribe_user_id';
    const res = await this.postKvsAction({
      action: subscribe ? 'subscribe' : 'unsubscribe',
      [key]: targetId,
    });
    return { ok: res.status !== 'failure' };
  }

  async postComment(
    videoId: number,
    comment: string
  ): Promise<{ ok: boolean; message?: string }> {
    const clean = comment.trim();
    if (!clean) return { ok: false, message: 'Comment cannot be empty.' };
    const res = await this.postKvsAction({
      action: 'add_comment',
      video_id: videoId,
      comment: clean,
    });
    return { ok: res.status !== 'failure', message: res.message };
  }

  // ── cache maintenance ───────────────────────────────────────────────────

  /** Drop cached catalog/detail/taxonomy entries for the current scope. */
  invalidateCatalogCache(): void {
    const scope = this.scope();
    for (const family of ['catalog:', 'detail:', 'taxonomy:']) {
      this.deps.cache.deleteByPrefix(scopedKey(scope, family));
    }
  }
}
