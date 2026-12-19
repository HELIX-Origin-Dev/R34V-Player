/**
 * Buffered slot paging over server catalog pages.
 *
 * Server pages typically return 24–36 cards, while fixed desktop grids
 * render a clean slot count (e.g. 21 in Catalog, 14 in Discover). Rather
 * than discarding extra cards from a server page or hammering many server
 * pages per click, extra items are carried in `buffer` and served on the
 * next `Load more` (zero API calls when the buffer already satisfies the
 * slot count).
 */

export interface FeedPageLike<T> {
  items: T[];
  pagination: { hasNext: boolean; totalPages: number };
  verificationRequired?: boolean;
}

export interface BackfillResult<T> {
  items: T[];
  /** Leftover items from the last fetched server page for the next batch. */
  buffer: T[];
  /** Last server page fetched (0 when nothing was fetched). */
  lastPage: number;
  /** True only when both the server AND leftover buffer are exhausted. */
  exhausted: boolean;
  /** True when the server reported no further pages after `lastPage`. */
  serverExhausted: boolean;
  verificationRequired: boolean;
}

export interface BackfillOptions<T = { id: number }> {
  /** First server page to fetch when buffer is insufficient (default 1). */
  startPage?: number;
  /** Hard cap on server pages fetched per call (default 2). */
  maxPages?: number;
  /** Leftover items carried over from an earlier call. */
  buffer?: T[];
  /** True when the server already reported no further pages. */
  serverExhausted?: boolean;
  /** Already-rendered item ids to deduplicate across pages. */
  excludeIds?: Iterable<number>;
}

export async function fetchBackfilled<T extends { id: number }>(
  fetchPage: (page: number) => Promise<FeedPageLike<T>>,
  target: number,
  opts: BackfillOptions<T> = {}
): Promise<BackfillResult<T>> {
  const maxPages = Math.max(1, opts.maxPages ?? 2);
  let page = Math.max(1, opts.startPage ?? 1);
  const seen = new Set<number>(opts.excludeIds ?? []);
  const items: T[] = [];
  let fetched = 0;
  let serverExhausted = Boolean(opts.serverExhausted);
  let lastFetched = page - 1;

  for (const buffered of opts.buffer ?? []) {
    if (seen.has(buffered.id)) continue;
    seen.add(buffered.id);
    items.push(buffered);
  }

  while (items.length < target && fetched < maxPages && !serverExhausted) {
    const result = await fetchPage(page);
    fetched++;
    lastFetched = page;
    if (result.verificationRequired) {
      return {
        items: [],
        buffer: [],
        lastPage: page - 1,
        exhausted: false,
        serverExhausted: false,
        verificationRequired: true,
      };
    }
    for (const item of result.items) {
      if (seen.has(item.id)) continue;
      seen.add(item.id);
      items.push(item);
    }
    const { hasNext, totalPages } = result.pagination;
    serverExhausted = !hasNext || page >= totalPages;
    if (serverExhausted) break;
    page++;
  }

  const pageItems = items.slice(0, target);
  const leftover = items.slice(target);

  return {
    items: pageItems,
    buffer: leftover,
    lastPage: lastFetched,
    serverExhausted,
    exhausted: serverExhausted && leftover.length === 0,
    verificationRequired: false,
  };
}

// ── Buffered slot pool (paged browsing — zero Load-More drift) ────────────

export interface BufferedFeedPage<T> {
  items: T[];
  hiddenCount: number;
  hasNext: boolean;
  totalPages: number;
  verificationRequired: boolean;
}

interface PoolEntry<T> {
  pool: T[];
  seenIds: Set<number>;
  nextServerPage: number;
  totalServerPages: number;
  exhausted: boolean;
  hiddenTotal: number;
}

const MAX_POOLS = 24;
const feedPools = new Map<string, PoolEntry<unknown>>();

function getOrCreatePool<T>(scopeKey: string): PoolEntry<T> {
  const existing = feedPools.get(scopeKey) as PoolEntry<T> | undefined;
  if (existing) {
    feedPools.delete(scopeKey);
    feedPools.set(scopeKey, existing as PoolEntry<unknown>);
    return existing;
  }
  if (feedPools.size >= MAX_POOLS) {
    const oldest = feedPools.keys().next().value;
    if (oldest !== undefined) feedPools.delete(oldest);
  }
  const created: PoolEntry<T> = {
    pool: [],
    seenIds: new Set<number>(),
    nextServerPage: 1,
    totalServerPages: 1,
    exhausted: false,
    hiddenTotal: 0,
  };
  feedPools.set(scopeKey, created as PoolEntry<unknown>);
  return created;
}

export function clearFeedPool(scopeKey?: string): void {
  if (scopeKey) feedPools.delete(scopeKey);
  else feedPools.clear();
}

export async function loadBufferedPage<T extends { id: number }>(args: {
  scopeKey: string;
  routePage: number;
  pageSize: number;
  fetchPage: (serverPage: number) => Promise<FeedPageLike<T> & { hiddenCount?: number }>;
  maxServerPages?: number;
}): Promise<BufferedFeedPage<T>> {
  const page = Math.max(1, Math.floor(args.routePage));
  const pageSize = Math.max(1, Math.floor(args.pageSize));
  const maxServerPages = Math.max(1, args.maxServerPages ?? 2);
  const state = getOrCreatePool<T>(args.scopeKey);

  const start = (page - 1) * pageSize;
  const end = page * pageSize;
  let fetched = 0;

  while (state.pool.length < end && !state.exhausted && fetched < maxServerPages) {
    const serverPage = state.nextServerPage;
    const result = await args.fetchPage(serverPage);
    if (result.verificationRequired) {
      return {
        items: [],
        hiddenCount: state.hiddenTotal,
        hasNext: false,
        totalPages: page,
        verificationRequired: true,
      };
    }
    fetched++;
    state.nextServerPage = serverPage + 1;
    state.hiddenTotal += result.hiddenCount ?? 0;

    const { hasNext, totalPages } = result.pagination;
    state.totalServerPages = Math.max(1, totalPages || serverPage);

    if (result.items.length === 0) {
      state.exhausted = true;
      break;
    }
    for (const item of result.items) {
      if (state.seenIds.has(item.id)) continue;
      state.seenIds.add(item.id);
      state.pool.push(item);
    }

    if (!hasNext || serverPage >= state.totalServerPages) {
      state.exhausted = true;
    }
  }

  const items = state.pool.slice(start, end);
  const hasNext = state.pool.length > end || !state.exhausted;
  const totalPages = state.exhausted
    ? Math.max(1, Math.ceil(state.pool.length / pageSize))
    : Math.max(page + (hasNext ? 1 : 0), state.totalServerPages);

  return {
    items,
    hiddenCount: state.hiddenTotal,
    hasNext,
    totalPages,
    verificationRequired: false,
  };
}
