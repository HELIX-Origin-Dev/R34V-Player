/**
 * Route model — navigation state as a typed value, not a URL string.
 *
 * A route carries everything its page needs to rebuild itself (catalog
 * query, video id), so Back restores the exact page the user left. The
 * history stack lives in `useRoute`; per-route scroll positions live in
 * `scrollMemory`. Both key off `routeKey`.
 */
import type { CatalogFeed, SortOption, TaxonomyKind } from '@shared/types';

export type LibraryTab = 'favourites' | 'history' | 'queue' | 'offline';

export type Route =
  | { kind: 'dashboard' }
  | { kind: 'discover'; page?: number }
  | {
      kind: 'catalog';
      feed: CatalogFeed;
      query?: string;
      sortBy?: SortOption;
      page?: number;
      taxonomyKind?: 'tags' | 'categories' | 'models' | 'members';
      taxonomySlug?: string;
      playlistId?: number;
      /** Browse filter bar state (csv ids / site codes; see CatalogQuery). */
      tagIds?: string;
      categoryIds?: string;
      modelIds?: string;
      flag1?: string;
      isHd?: string;
      flag2?: string;
      postDateFrom?: string;
      postDateTo?: string;
      durationFrom?: string;
      durationTo?: string;
    }
  | { kind: 'video'; videoId: number; url?: string }
  | { kind: 'library'; tab?: LibraryTab }
  | { kind: 'downloads' }
  | { kind: 'taxonomies'; taxonomyKind?: TaxonomyKind; page?: number; sortBy?: string }
  | { kind: 'settings'; section?: string };

/** Stable identity for one route occurrence (scroll memory + dedupe). */
export function routeKey(route: Route): string {
  switch (route.kind) {
    case 'dashboard':
      return 'dashboard';
    case 'discover':
      return `discover:${route.page ?? 1}`;
    case 'catalog': {
      const parts = [
        'catalog',
        route.feed,
        route.query ?? '',
        route.sortBy ?? '',
        String(route.page ?? 1),
        route.taxonomyKind ?? '',
        route.taxonomySlug ?? '',
        String(route.playlistId ?? ''),
        route.tagIds ?? '',
        route.categoryIds ?? '',
        route.modelIds ?? '',
        route.flag1 ?? '',
        route.isHd ?? '',
        route.flag2 ?? '',
        route.postDateFrom ?? '',
        route.postDateTo ?? '',
        route.durationFrom ?? '',
        route.durationTo ?? '',
      ];
      return parts.join(':');
    }
    case 'video':
      return `video:${route.videoId}`;
    case 'library':
      return `library:${route.tab ?? 'favourites'}`;
    case 'downloads':
      return 'downloads';
    case 'taxonomies':
      return `taxonomies:${route.taxonomyKind ?? 'categories'}:${route.page ?? 1}:${route.sortBy ?? ''}`;
    case 'settings':
      return `settings:${route.section ?? ''}`;
  }
}
