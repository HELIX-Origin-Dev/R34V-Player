/**
 * Phase 2 of the Dual-Phase API Engine: `R34vFeedEngine`.
 *
 * Site-specific local filter and deterministic ID-slot engine coupled to
 * `R34vClient` (which speaks to `rule34video.com` through Phase 1
 * `BrowserAPIEngine` + background worker HTML parser + two-tier in-memory/disk
 * `PersistentCache`).
 *
 * Guarantees:
 *  - Strict disjoint UI slices `[(page - 1) * pageSize, page * pageSize)`
 *    (32 slots = 4 rows × 8 cols on desktop, 10 on mobile).
 *  - Zero duplicates across pages (`Page 1 -> 2 -> 3`).
 *  - Zero upstream calls on Back, Prev, or Discover -> Catalog handoff.
 *  - Per-scope async lock prevents duplicate concurrent upstream fetches.
 */
import type {
  CatalogQuery,
  HardFilterSettings,
  R34vFeedPageRequest,
  R34vFeedPageResponse,
  VideoSummary,
} from '../../shared/types';
import type { CatalogAuthProvider, CatalogSettingsProvider, R34vClient } from './r34vClient';

interface ScopePool {
  orderedIds: number[];
  seenIds: Set<number>;
  itemsById: Map<number, VideoSummary>;
  nextUpstreamPage: number;
  totalUpstreamPages: number;
  upstreamPerPage: number;
  exhausted: boolean;
  hiddenTotal: number;
  title: string;
  verificationRequired: boolean;
  lock: Promise<void>;
}

const MAX_SCOPES = 32;
const MAX_UPSTREAM_PAGES_PER_TURN = 4;

function buildScopeKey(
  query: CatalogQuery,
  hardFilter: HardFilterSettings,
  userId: string
): string {
  const { page: _ignorePage, ...rest } = query;
  void _ignorePage;
  return JSON.stringify({
    query: {
      ...rest,
      tagIds: [...(rest.tagIds ?? [])].sort(),
      categoryIds: [...(rest.categoryIds ?? [])].sort(),
      modelIds: [...(rest.modelIds ?? [])].sort(),
    },
    userId,
    hardFilter,
  });
}

export class R34vFeedEngine {
  private readonly client: R34vClient;
  private readonly auth: CatalogAuthProvider | null;
  private readonly settings: CatalogSettingsProvider;
  private readonly pools = new Map<string, ScopePool>();

  constructor(
    client: R34vClient,
    auth: CatalogAuthProvider | null,
    settings: CatalogSettingsProvider
  ) {
    this.client = client;
    this.auth = auth;
    this.settings = settings;
  }

  clear(): void {
    this.pools.clear();
  }

  private getOrCreatePool(scopeKey: string): ScopePool {
    const existing = this.pools.get(scopeKey);
    if (existing) {
      this.pools.delete(scopeKey);
      this.pools.set(scopeKey, existing);
      return existing;
    }
    if (this.pools.size >= MAX_SCOPES) {
      const oldest = this.pools.keys().next().value;
      if (oldest !== undefined) this.pools.delete(oldest);
    }
    const created: ScopePool = {
      orderedIds: [],
      seenIds: new Set<number>(),
      itemsById: new Map<number, VideoSummary>(),
      nextUpstreamPage: 1,
      totalUpstreamPages: 1,
      upstreamPerPage: 24,
      exhausted: false,
      hiddenTotal: 0,
      title: '',
      verificationRequired: false,
      lock: Promise.resolve(),
    };
    this.pools.set(scopeKey, created);
    return created;
  }

  private async runLocked<T>(pool: ScopePool, fn: () => Promise<T>): Promise<T> {
    const prev = pool.lock;
    let release!: () => void;
    pool.lock = new Promise<void>((resolve) => {
      release = resolve;
    });
    await prev;
    try {
      return await fn();
    } finally {
      release();
    }
  }

  async getFeedPage(req: R34vFeedPageRequest): Promise<R34vFeedPageResponse> {
    const page = Math.max(1, Math.floor(req.page || 1));
    const pageSize = Math.max(1, Math.min(64, Math.floor(req.pageSize || 32)));
    const hardFilter = this.settings.hardFilter();
    const userId = this.auth?.userId() ?? '';
    const scopeKey = buildScopeKey(req.query, hardFilter, userId);

    if (req.forceRefresh) {
      this.pools.delete(scopeKey);
      this.client.invalidateCatalogCache();
    }

    const pool = this.getOrCreatePool(scopeKey);

    return this.runLocked(pool, async () => {
      const start = (page - 1) * pageSize;
      const end = page * pageSize;
      let fetchedUpstreamPages = 0;

      while (
        pool.orderedIds.length < end &&
        !pool.exhausted &&
        fetchedUpstreamPages < MAX_UPSTREAM_PAGES_PER_TURN
      ) {
        const upstreamPage = pool.nextUpstreamPage;
        const res = await this.client.getCatalog({ ...req.query, page: upstreamPage });

        if (res.verificationRequired) {
          pool.verificationRequired = true;
          break;
        }
        pool.verificationRequired = false;

        fetchedUpstreamPages += 1;
        pool.nextUpstreamPage = upstreamPage + 1;
        pool.totalUpstreamPages = Math.max(pool.totalUpstreamPages, res.pagination.totalPages || upstreamPage);
        if (res.totalRawCount > 0) {
          pool.upstreamPerPage = res.totalRawCount;
        }
        if (res.title) pool.title = res.title;
        pool.hiddenTotal += res.hiddenCount;

        for (const item of res.items) {
          if (pool.seenIds.has(item.id)) continue;
          pool.seenIds.add(item.id);
          pool.orderedIds.push(item.id);
          pool.itemsById.set(item.id, item);
        }

        if (!res.pagination.hasNext || (res.totalRawCount === 0 && res.items.length === 0)) {
          pool.exhausted = true;
          break;
        }
      }

      const sliceIds = pool.orderedIds.slice(start, end);
      const items: VideoSummary[] = [];
      for (const id of sliceIds) {
        const summary = pool.itemsById.get(id);
        if (summary) items.push(summary);
      }

      const hasNext = !pool.verificationRequired && (pool.orderedIds.length > end || !pool.exhausted);
      const totalPages = pool.exhausted
        ? Math.max(1, Math.ceil(pool.orderedIds.length / pageSize))
        : Math.max(
            page + (hasNext ? 1 : 0),
            Math.ceil((pool.totalUpstreamPages * pool.upstreamPerPage) / pageSize)
          );

      return {
        items,
        page,
        pageSize,
        totalPages,
        hasNext,
        hiddenCount: pool.hiddenTotal,
        title: pool.title,
        verificationRequired: pool.verificationRequired,
        fetchedUpstreamPages,
      };
    });
  }
}
