/**
 * AdShield rule matching — pure decisions, no Electron.
 *
 * Two parts: (1) the curated blocklists (ad/VAST/popunder/tracker domains
 * observed on rule34video.com plus common adult ad networks, and the
 * site's own first-party ad paths), and (2) the navigation/host policy the
 * main process consults (top-level hosts, CDN hosts that need the site
 * `Referer`). The `@ghostery/adblocker-electron` engine layers on top of
 * this in the main process (Phase 2); these rules are the always-on floor
 * and the parts with no engine equivalent (Referer injection, first-party
 * paths).
 */

export const SITE_BASE_URL = 'https://rule34video.com';

/** Hosts whose pages may navigate the app window (exact site host only). */
export const SITE_HOSTS: readonly string[] = ['rule34video.com', 'www.rule34video.com'];

/**
 * Media CDN hosts: playback/download requests to these carry the site
 * `Referer` (the CDN 302-redirects and 403s without it).
 */
export const MEDIA_CDN_HOSTS: readonly string[] = ['rule34video.com', 'boomio-cdn.com'];

/** Known ad, VAST pre-roll, popunder, and tracking domains (suffix-matched). */
export const AD_BLOCK_DOMAINS: readonly string[] = [
  // Observed on rule34video.com
  'smartfloralab.com',
  'ku34bh9la09.com',
  'sadbaguette.com',
  'trialhd.com',
  'jads.co',
  'guidepaparazzisurface.com',
  'rule34gen.com',
  'googletagmanager.com',
  'google-analytics.com',
  // Common adult popunder & VAST ad networks
  'exoclick.com',
  'exosrv.com',
  'realsrv.com',
  'trafficjunky.net',
  'trafficjunky.com',
  'juicyads.com',
  'tsyndicate.com',
  'ts-ads.com',
  'propellerads.com',
  'popads.net',
  'popcash.net',
  'adsterra.com',
  'highperformanceformat.com',
  'doubleclick.net',
  'googlesyndication.com',
  'adnxs.com',
  'chaturbate.com',
  'stripchat.com',
  'bongacams.com',
  'livejasmin.com',
  'camsoda.com',
  'crackrevenue.com',
  'clickadu.com',
  'hilltopads.net',
  'magsrv.com',
  'onclkds.com',
  'acscdn.com',
];

/** First-party ad endpoints on the site host itself (path + query matched). */
export const AD_BLOCK_PATH_PATTERNS: readonly RegExp[] = [
  /\/vast\.php/i,
  /\/banner/i,
  /\/popunder/i,
  /\/ads?\//i,
  /\/bn\.js/i,
  /\/jads\.js/i,
  /\/player\/stats\.php/i,
];

/** True when `hostname` is `domain` or a subdomain of it (case-insensitive). */
export function matchesDomainSuffix(hostname: string, domain: string): boolean {
  const h = hostname.toLowerCase();
  const d = domain.toLowerCase();
  return h === d || h.endsWith(`.${d}`);
}

export interface AdUrlVerdict {
  blocked: boolean;
  domain: string;
  reason: string;
}

/** Decide whether a request/navigation URL is a known ad endpoint. */
export function isBlockedAdUrl(rawUrl: string): AdUrlVerdict {
  let parsed: URL;
  try {
    parsed = new URL(rawUrl);
  } catch {
    return { blocked: false, domain: '', reason: '' };
  }
  const host = parsed.hostname.toLowerCase();

  for (const domain of AD_BLOCK_DOMAINS) {
    if (matchesDomainSuffix(host, domain)) {
      return { blocked: true, domain: host, reason: `ad-domain:${domain}` };
    }
  }

  if (SITE_HOSTS.some((h) => matchesDomainSuffix(host, h))) {
    const fullPath = parsed.pathname + parsed.search;
    for (const rx of AD_BLOCK_PATH_PATTERNS) {
      if (rx.test(fullPath)) {
        return { blocked: true, domain: host, reason: `first-party-ad:${rx.source}` };
      }
    }
  }

  return { blocked: false, domain: host, reason: '' };
}

/** True for https navigations that stay on the site's own hosts. */
export function isAllowedNavigationUrl(rawUrl: string): boolean {
  let parsed: URL;
  try {
    parsed = new URL(rawUrl);
  } catch {
    return false;
  }
  if (parsed.protocol !== 'https:') return false;
  return SITE_HOSTS.some((h) => matchesDomainSuffix(parsed.hostname, h));
}

/** True when the URL is on a media CDN host that requires the site Referer. */
export function needsSiteReferer(rawUrl: string): boolean {
  let parsed: URL;
  try {
    parsed = new URL(rawUrl);
  } catch {
    return false;
  }
  return MEDIA_CDN_HOSTS.some((h) => matchesDomainSuffix(parsed.hostname, h));
}

/** True when the URL belongs to the site itself (any subdomain, https only). */
export function isSiteUrl(rawUrl: string): boolean {
  let parsed: URL;
  try {
    parsed = new URL(rawUrl);
  } catch {
    return false;
  }
  return (
    parsed.protocol === 'https:' &&
    SITE_HOSTS.some((h) => matchesDomainSuffix(parsed.hostname, h))
  );
}
