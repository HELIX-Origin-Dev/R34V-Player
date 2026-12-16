/**
 * Backfilled feed paging.
 *
 * Hard filtering removes cards client-side, so one server page rarely
 * fills a fixed grid (7×3 = 21 visible in Catalog). Keep fetching
 * subsequent server pages until the visible-row target is met (or the
 * feed is exhausted / the page budget runs out), de-duplicating by video
 * id across pages. The result is sliced to the exact target so fixed
 * grids never show short rows while more results exist.
 */

export interface FeedPageLike<T> {
  items: T[];
  pagination: { hasNext: boolean; totalPages: number };
  verificationRequired?: boolean;
}

export interface BackfillResult<T> {
  items: T[];
  /** Last server page fetched (0 when nothing was fetched). */
  lastPage: number;
  /** True when the server has no further pages. */
  exhausted: boolean;
  verificationRequired: boolean;
}

export interface BackfillOptions {
  /** First server page to fetch (default 1). */
  startPage?: number;
  /** Hard cap on server pages fetched per call (default 8). */
  maxPages?: number;
}

export async function fetchBackfilled<T extends { id: number }>(
  fetchPage: (page: number) => Promise<FeedPageLike<T>>,
  target: number,
  opts: BackfillOptions = {}
): Promise<BackfillResult<T>> {
  const maxPages = Math.max(1, opts.maxPages ?? 8);
  let page = Math.max(1, opts.startPage ?? 1);
  const seen = new Set<number>();
  const items: T[] = [];
  let fetched = 0;
  let exhausted = false;
  let lastFetched = page - 1;

  while (items.length < target && fetched < maxPages) {
    const result = await fetchPage(page);
    fetched++;
    lastFetched = page;
    if (result.verificationRequired) {
      return { items: [], lastPage: page - 1, exhausted: false, verificationRequired: true };
    }
    for (const item of result.items) {
      if (seen.has(item.id)) continue;
      seen.add(item.id);
      items.push(item);
    }
    const { hasNext, totalPages } = result.pagination;
    exhausted = !hasNext || page >= totalPages;
    if (exhausted) break;
    page++;
  }

  return {
    items: items.slice(0, target),
    lastPage: lastFetched,
    exhausted,
    verificationRequired: false,
  };
}
