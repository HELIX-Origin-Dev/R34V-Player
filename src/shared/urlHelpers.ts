/**
 * KVS URL shaping — pure string logic shared by the catalog client (main)
 * and anything renderer-side that reasons about site URLs.
 *
 * Endpoint shapes (behavioural facts of rule34video.com): feeds are paths
 * (`/latest-updates/`, `/top-rated/`, `/most-popular/`, `/search/<q>/`)
 * with a trailing page segment (`/2/`), taxonomy pages are
 * `/<kind>/<slug>/`, playlists are `/playlists/<id>/`, videos are
 * `/video/<id>/<slug>/`; filters ride as query params (`sort_by`,
 * `tag_ids=all,…`, `category_ids=all,…`, `model_ids=…`,
 * `temp_skip_items=…`).
 */
import { SITE_BASE_URL, matchesDomainSuffix } from './adblockRules';
import type { CatalogQuery } from './types';

/** Resolve a possibly-relative href against the site base. */
export function absolutizeUrl(href: string | undefined | null): string {
  const raw = (href ?? '').trim();
  if (!raw) return '';
  if (/^https?:\/\//i.test(raw)) return raw;
  if (raw.startsWith('//')) return `https:${raw}`;
  return `${SITE_BASE_URL}/${raw.replace(/^\//, '')}`;
}

/**
 * Numeric video id from a watch URL (`/video/4772054/slug/`) or a bare
 * numeric string. Returns null when the shape doesn't match — look-alike
 * hosts are rejected, never prefix-matched.
 */
export function parseVideoIdFromUrl(raw: string): number | null {
  const text = raw.trim();
  if (/^\d+$/.test(text)) {
    const n = Number(text);
    return Number.isSafeInteger(n) && n > 0 ? n : null;
  }
  let parsed: URL;
  try {
    parsed = new URL(text);
  } catch {
    return null;
  }
  if (!matchesDomainSuffix(parsed.hostname, 'rule34video.com')) return null;
  const m = parsed.pathname.match(/^\/video\/(\d+)(?:\/|$)/);
  if (!m) return null;
  const n = Number(m[1]);
  return Number.isSafeInteger(n) && n > 0 ? n : null;
}

/**
 * True when fetched HTML is a DDoS-Guard / browser-verification challenge
 * rather than a real page: the guard markers are present and none of the
 * content markers of a served page are.
 */
export function isVerificationChallengeHtml(html: string): boolean {
  if (!html) return false;
  const lower = html.toLowerCase();
  return (
    (lower.includes('ddos-guard') && !lower.includes('flashvars') && !lower.includes('thumb_title')) ||
    lower.includes('checking your browser before accessing') ||
    lower.includes('cf-browser-verification')
  );
}

/**
 * Build the catalog URL for a query. `serverSkipItems` are the Layer-1
 * `temp_skip_items` tokens from `buildServerSkipItems`.
 */
export function buildFeedUrl(query: CatalogQuery, serverSkipItems: string[] = []): string {
  const page = Math.max(1, Math.floor(query.page || 1));
  const pageSuffix = page > 1 ? `${page}/` : '';

  let base = `${SITE_BASE_URL}/`;
  const params = new URLSearchParams();

  if (query.playlistId) {
    base = `${SITE_BASE_URL}/playlists/${query.playlistId}/${pageSuffix}`;
  } else if (query.taxonomyKind && query.taxonomySlug) {
    base = `${SITE_BASE_URL}/${query.taxonomyKind}/${encodeURIComponent(query.taxonomySlug)}/${pageSuffix}`;
  } else if (query.feed === 'search') {
    const q = (query.query || '').trim();
    base = q
      ? `${SITE_BASE_URL}/search/${encodeURIComponent(q)}/${pageSuffix}`
      : `${SITE_BASE_URL}/search/${pageSuffix}`;
  } else if (query.feed === 'latest') {
    base = `${SITE_BASE_URL}/latest-updates/${pageSuffix}`;
  } else if (query.feed === 'top-rated') {
    base = `${SITE_BASE_URL}/top-rated/${pageSuffix}`;
  } else if (query.feed === 'most-popular') {
    base = `${SITE_BASE_URL}/most-popular/${pageSuffix}`;
  } else if (page > 1) {
    base = `${SITE_BASE_URL}/latest-updates/${pageSuffix}`;
  }

  if (query.sortBy) params.set('sort_by', query.sortBy);
  if (query.tagIds && query.tagIds.length > 0) params.set('tag_ids', `all,${query.tagIds.join(',')}`);
  if (query.categoryIds && query.categoryIds.length > 0) {
    params.set('category_ids', `all,${query.categoryIds.join(',')}`);
  }
  if (query.modelIds && query.modelIds.length > 0) params.set('model_ids', query.modelIds.join(','));
  // Browse filter bar (verified against the site's own filter JS,
  // 2026-12-16): flag1 group ids only apply with rd_flag1=1 set.
  if (query.flag1) {
    params.set('flag1', query.flag1);
    params.set('rd_flag1', '1');
  }
  if (query.isHd) params.set('is_hd', query.isHd);
  if (query.flag2) params.set('flag2', query.flag2);
  if (query.postDateFrom) params.set('post_date_from', query.postDateFrom);
  if (query.postDateTo) params.set('post_date_to', query.postDateTo);
  if (query.durationFrom) params.set('duration_from', query.durationFrom);
  if (query.durationTo) params.set('duration_to', query.durationTo);
  if (serverSkipItems.length > 0) params.set('temp_skip_items', serverSkipItems.join(','));

  const qs = params.toString();
  return qs ? `${base}?${qs}` : base;
}
