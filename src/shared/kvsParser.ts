/**
 * KVS HTML parser — pure cheerio DOM extraction, no Electron.
 *
 * Runs in the background worker (`workers/bgWorker.ts`): parsing a catalog
 * page is CPU-heavy and must never block the main/UI threads. The shapes
 * below are the site's DOM facts (learned from the live site and the
 * previous implementation's fixtures):
 *
 *  - Cards: `.item.thumb` carrying `data-video-card-id` and CSV id lists
 *    `data-ft` (tags), `data-fc` (categories), `data-fm` (models),
 *    `data-fu` (uploader); title link `a.th`, lazy thumb (`data-rd-src` /
 *    `data-rd-jpg`), hover-preview MP4 on `.wrap_image[data-preview]`,
 *    duration `.time`, rating `.rating` ("83% (6)").
 *  - Detail: no JSON API — renditions hide in a `flashvars` JS object
 *    (`video_url` + `video_alt_url{,2,3,4}` with `_text` quality labels);
 *    download links (`a.tag_item_download`) carry human file sizes;
 *    timeline sprites via `timeline_screens_*` flashvars.
 *  - Taxonomy refs: `.video_info` anchor tags pointing at
 *    `/tags|/categories|/models|/members/…`, flashvars CSV as fallback.
 *
 * Every function is total: malformed HTML yields empty/zero fields, never
 * a throw — a changed site layout degrades to empty grids, not crashes.
 */
import * as cheerio from 'cheerio';
import { SITE_BASE_URL } from './adblockRules';
import { formatDuration, parseDurationToSeconds } from './format';
import { absolutizeUrl } from './urlHelpers';
import type {
  PaginationInfo,
  PlaylistSummary,
  TaxonomyItem,
  TaxonomyKind,
  TaxonomyRef,
  TimelinePreviewConfig,
  VideoComment,
  VideoDetail,
  VideoSource,
  VideoSummary,
} from './types';

// ── Small helpers ─────────────────────────────────────────────────────────

function parseIdCsv(raw: string | undefined): number[] {
  if (!raw) return [];
  return raw
    .split(',')
    .map((s) => Number.parseInt(s.trim(), 10))
    .filter((n) => Number.isFinite(n) && n > 0);
}

function slugFromPath(url: string): string {
  const clean = url.split('?')[0].replace(/\/+$/, '');
  const parts = clean.split('/');
  return parts[parts.length - 1] || '';
}

function slugifyName(name: string): string {
  return name
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-|-$/g, '');
}

function qualityHeight(label: string): number {
  const m = label.match(/(\d{3,4})p/i);
  if (m) return Number.parseInt(m[1], 10);
  if (/4k|uhd/i.test(label)) return 2160;
  if (/hd/i.test(label)) return 720;
  return 360;
}

function textOf($: cheerio.CheerioAPI, selector: string): string {
  return $(selector).first().text().replace(/\s+/g, ' ').trim();
}

// ── Flashvars ─────────────────────────────────────────────────────────────

/**
 * Extract the KVS `var flashvars = { ... }` string/number pairs without
 * eval: a tokeniser-free regex over the object literal, unescaping the
 * quote/backslash escapes the site emits.
 */
export function parseFlashvars(html: string): Record<string, string> {
  const result: Record<string, string> = {};
  const block = html.match(/var\s+flashvars\s*=\s*\{([\s\S]*?)\};/i);
  if (!block) return result;
  const pairRe = /([a-zA-Z0-9_]+)\s*:\s*(?:'((?:\\'|[^'])*)'|"((?:\\"|[^"])*)"|(-?\d+(?:\.\d+)?))/g;
  let m: RegExpExecArray | null;
  while ((m = pairRe.exec(block[1])) !== null) {
    const value = m[2] ?? m[3] ?? m[4] ?? '';
    result[m[1]] = value.replace(/\\'/g, "'").replace(/\\"/g, '"').replace(/\\\//g, '/');
  }
  return result;
}

// ── Catalog cards ─────────────────────────────────────────────────────────

export function parseVideoCards(html: string): VideoSummary[] {
  const $ = cheerio.load(html);
  const cards: VideoSummary[] = [];
  const seen = new Set<number>();

  $('.item.thumb').each((_, el) => {
    const $item = $(el);
    const $link = $item.find('a.th').first();
    const href = absolutizeUrl($link.attr('href'));
    if (!href || !/\/video\/\d+/i.test(href)) return;

    const attrId = Number.parseInt($item.attr('data-video-card-id') || '', 10);
    const urlMatch = href.match(/\/video\/(\d+)(?:\/([^/?#]+))?/i);
    const id = Number.isFinite(attrId) && attrId > 0 ? attrId : Number(urlMatch?.[1] ?? 0);
    if (!id || seen.has(id)) return;
    seen.add(id);

    const $img = $item.find('img.thumb').first();
    const src = ($img.attr('src') || '').trim();
    const rdSrc = ($img.attr('data-rd-src') || '').trim();
    const rdJpg = ($img.attr('data-rd-jpg') || '').trim();
    const thumbUrl = absolutizeUrl(rdSrc || (!src.startsWith('data:') ? src : '') || rdJpg);
    const thumbFallbackUrl = absolutizeUrl(rdJpg || thumbUrl);

    const durationText = $item.find('.time').first().text().trim();
    const durationSec = parseDurationToSeconds(durationText);
    const title =
      $item.find('.thumb_title').first().text().trim() ||
      ($link.attr('title') || '').trim() ||
      `Video #${id}`;

    const ratingRaw = $item.find('.rating').first().text().replace(/\s+/g, ' ').trim();
    const ratingMatch = ratingRaw.match(/(\d+)\s*%(?:\s*\((\d+)\))?/);
    const uploaderRaw = Number.parseInt($item.attr('data-fu') || '', 10);
    const commentsRaw = $item.find('.comments').first().text().replace(/[^\d]/g, '');

    cards.push({
      id,
      title,
      url: href,
      slug: urlMatch?.[2] || '',
      thumbUrl,
      thumbFallbackUrl,
      previewMp4Url: absolutizeUrl($item.find('.wrap_image').attr('data-preview')) || undefined,
      durationText: durationText || formatDuration(durationSec),
      durationSec,
      isHd: $item.find('.quality').length > 0,
      ratingPct: ratingMatch ? Number.parseInt(ratingMatch[1], 10) : 0,
      votesCount: ratingMatch?.[2] ? Number.parseInt(ratingMatch[2], 10) : 0,
      // Only an explicit comments element counts — never reuse the views
      // counter (the previous build derived this from `.views`, wrongly).
      commentsCount: commentsRaw ? Number.parseInt(commentsRaw, 10) || 0 : 0,
      viewsText: $item.find('.views').first().text().replace(/\s+/g, ' ').trim(),
      addedText: $item.find('.added').first().text().replace(/\s+/g, ' ').trim(),
      watched: $item.hasClass('watched') || $item.find('.watched-badge').length > 0,
      tagIds: parseIdCsv($item.attr('data-ft')),
      categoryIds: parseIdCsv($item.attr('data-fc')),
      modelIds: parseIdCsv($item.attr('data-fm')),
      uploaderId: Number.isFinite(uploaderRaw) && uploaderRaw > 0 ? uploaderRaw : null,
    });
  });

  return cards;
}

// ── Pagination ────────────────────────────────────────────────────────────

export function parsePagination(html: string, currentPage = 1): PaginationInfo {
  const $ = cheerio.load(html);
  let maxPage = currentPage;
  let hasNext = false;

  $('.pagination-holder a, .pagination a, .load-more a').each((_, el) => {
    const $a = $(el);
    const text = $a.text().trim();
    const num = Number.parseInt(text, 10);
    if (Number.isFinite(num) && num > maxPage) maxPage = num;
    const from = ($a.attr('data-parameters') || '').match(/(?:from|from_videos[^:]*):(\d+)/);
    if (from) {
      const pNum = Number.parseInt(from[1], 10);
      if (Number.isFinite(pNum) && pNum > maxPage) maxPage = pNum;
    }
    if (/next/i.test($a.attr('class') || '') || /next/i.test(text)) hasNext = true;
  });

  if (maxPage > currentPage) hasNext = true;
  return {
    currentPage,
    totalPages: Math.max(currentPage, maxPage),
    hasNext,
    hasPrev: currentPage > 1,
  };
}

// ── Video detail ──────────────────────────────────────────────────────────

export function parseVideoDetail(html: string, pageUrl: string): VideoDetail {
  const $ = cheerio.load(html);
  const fv = parseFlashvars(html);
  const urlMatch = pageUrl.match(/\/video\/(\d+)/i);
  const id = Number.parseInt(fv.video_id || '', 10) || Number(urlMatch?.[1] ?? 0);

  const title =
    $('h1.title_video').first().text().trim() ||
    fv.video_title ||
    $('title').text().trim() ||
    `Video #${id}`;

  // Download links carry human file-size labels ("MP4 1080p" + "24 MB").
  const downloadByHeight = new Map<number, { downloadUrl: string; fileSizeText: string }>();
  $('a.tag_item_download').each((_, el) => {
    const $a = $(el);
    const href = absolutizeUrl($a.attr('href'));
    if (!href) return;
    const sizeText = $a.find('.vp-sheet__meta').text().trim();
    const labelText = $a.text().replace(sizeText, '').trim();
    downloadByHeight.set(qualityHeight(labelText || href), {
      downloadUrl: href,
      fileSizeText: sizeText,
    });
  });

  const slots: Array<{ urlKey: string; textKey: string; hdKey?: string }> = [
    { urlKey: 'video_alt_url4', textKey: 'video_alt_url4_text', hdKey: 'video_alt_url4_hd' },
    { urlKey: 'video_alt_url3', textKey: 'video_alt_url3_text', hdKey: 'video_alt_url3_hd' },
    { urlKey: 'video_alt_url2', textKey: 'video_alt_url2_text', hdKey: 'video_alt_url2_hd' },
    { urlKey: 'video_alt_url', textKey: 'video_alt_url_text', hdKey: 'video_alt_url_hd' },
    { urlKey: 'video_url', textKey: 'video_url_text' },
  ];

  const sources: VideoSource[] = [];
  const seenLabels = new Set<string>();
  for (const slot of slots) {
    const streamUrl = absolutizeUrl(fv[slot.urlKey]);
    if (!streamUrl) continue;
    const label = (fv[slot.textKey] || '').trim() || `${qualityHeight(streamUrl)}p`;
    if (seenLabels.has(label)) continue;
    seenLabels.add(label);
    const height = qualityHeight(label);
    const dl = downloadByHeight.get(height);
    sources.push({
      label,
      height,
      streamUrl,
      downloadUrl: dl?.downloadUrl || streamUrl,
      fileSizeText: dl?.fileSizeText || undefined,
      isHd: height >= 720 || (slot.hdKey ? fv[slot.hdKey] === '1' : false),
    });
  }

  if (sources.length === 0 && fv.event_reporting2) {
    const streamUrl = absolutizeUrl(fv.event_reporting2);
    sources.push({ label: 'MP4', height: 720, streamUrl, downloadUrl: streamUrl, isHd: true });
  }
  if (sources.length === 0) {
    for (const [height, meta] of downloadByHeight) {
      sources.push({
        label: `${height}p`,
        height,
        streamUrl: meta.downloadUrl.replace(/&download=true(&download_filename=[^&]+)?/i, ''),
        downloadUrl: meta.downloadUrl,
        fileSizeText: meta.fileSizeText || undefined,
        isHd: height >= 720,
      });
    }
  }
  sources.sort((a, b) => b.height - a.height);

  let timeline: TimelinePreviewConfig | null = null;
  if (fv.timeline_screens_url && fv.timeline_screens_url.includes('{time}')) {
    timeline = {
      urlTemplate: absolutizeUrl(fv.timeline_screens_url),
      intervalSec: Math.max(1, Number.parseInt(fv.timeline_screens_interval || '10', 10) || 10),
      count: Math.max(0, Number.parseInt(fv.timeline_screens_count || '0', 10) || 0),
    };
  }

  // Taxonomy refs from the info-box anchors, flashvars CSV as fallback.
  const tags: TaxonomyRef[] = [];
  const categories: TaxonomyRef[] = [];
  const models: TaxonomyRef[] = [];
  let uploader: TaxonomyRef | null = null;
  const seen = { tag: new Set<string>(), category: new Set<string>(), model: new Set<string>() };

  $('.video_info a.tag_item, .tags_info a, .row_info a').each((_, el) => {
    const $a = $(el);
    if ($a.hasClass('tag_item_download') || $a.hasClass('tag_item_suggest')) return;
    const href = absolutizeUrl($a.attr('href'));
    const name = $a.text().replace(/\s+/g, ' ').trim();
    if (!href || !name) return;
    const slug = slugFromPath(href);
    const idAttr = Number.parseInt($a.attr('data-id') || '', 10);
    const refId = Number.isFinite(idAttr) && idAttr > 0 ? idAttr : null;
    const ref: TaxonomyRef = { id: refId, name, slug, url: href };

    if (href.includes('/tags/') && !seen.tag.has(slug)) {
      seen.tag.add(slug);
      tags.push(ref);
    } else if (href.includes('/categories/') && !seen.category.has(slug)) {
      seen.category.add(slug);
      categories.push(ref);
    } else if (href.includes('/models/') && !seen.model.has(slug)) {
      seen.model.add(slug);
      models.push(ref);
    } else if (href.includes('/members/') && !uploader) {
      const mId = href.match(/\/members\/(\d+)/);
      uploader = { ...ref, id: mId ? Number.parseInt(mId[1], 10) : refId };
    }
  });

  const fromCsv = (raw: string | undefined, kind: string): TaxonomyRef[] =>
    (raw || '')
      .split(',')
      .map((s) => s.trim())
      .filter(Boolean)
      .map((name) => ({ id: null, name, slug: slugifyName(name), url: `${SITE_BASE_URL}/${kind}/${slugifyName(name)}/` }));

  if (tags.length === 0) tags.push(...fromCsv(fv.video_tags, 'tags'));
  if (categories.length === 0) categories.push(...fromCsv(fv.video_categories, 'categories'));
  if (models.length === 0) models.push(...fromCsv(fv.video_models, 'models'));

  // Rating: the like button's aria-label ("83% of 18 votes") beats `.vp-score`.
  const aria = $('.rate-like').first().attr('aria-label') || '';
  const ariaMatch = aria.match(/(\d+)\s*%\s*of\s*(\d+)\s*votes/i);
  const pctMatch = $('.vp-score').first().text().match(/(\d+)\s*%/);
  const ratingPct = ariaMatch
    ? Number.parseInt(ariaMatch[1], 10)
    : pctMatch
      ? Number.parseInt(pctMatch[1], 10)
      : 0;
  const votesCount = ariaMatch ? Number.parseInt(ariaMatch[2], 10) : 0;

  let durationText = '';
  let viewsText = '';
  let addedText = '';
  $('.video_info .row_info .item_info, .video-meta-item, .info_item').each((_, el) => {
    const txt = $(el).text().replace(/\s+/g, ' ').trim();
    if (/duration/i.test(txt)) {
      const m = txt.match(/(\d+:\d+(?::\d+)?)/);
      if (m) durationText = m[1];
    } else if (/views/i.test(txt)) {
      viewsText = txt.replace(/views:?/i, '').trim();
    } else if (/added|submitted/i.test(txt)) {
      addedText = txt.replace(/added:?|submitted:?/i, '').trim();
    }
  });

  const comments: VideoComment[] = [];
  $('#list_comments .item, .list_comments .item, .comment_item').each((idx, el) => {
    const $c = $(el);
    const body = $c.find('.text_comment, .comment_text, .text').first().text().trim();
    if (!body) return;
    const $author = $c.find('.username, .author a, .name a').first();
    const author =
      $author.text().trim() || $c.find('.name, .author').first().text().trim() || 'Anonymous';
    const scoreRaw = Number.parseInt($c.find('.rating, .votes').first().text().trim(), 10);
    comments.push({
      id: $c.attr('data-comment-id') || `c-${idx}`,
      author,
      authorUrl: absolutizeUrl($author.attr('href')) || undefined,
      dateText: $c.find('.date, .added, .time').first().text().trim(),
      body,
      score: Number.isFinite(scoreRaw) ? scoreRaw : 0,
    });
  });

  const relatedHtml = $('#custom_list_videos_related_videos').html() || '';

  return {
    id,
    title,
    url: absolutizeUrl(pageUrl),
    posterUrl: absolutizeUrl(fv.preview_url || fv.preview_url1 || ''),
    durationText,
    durationSec: parseDurationToSeconds(durationText),
    viewsText,
    addedText,
    ratingPct,
    votesCount,
    description: textOf($, '.video_description, .row_description .text'),
    uploader,
    categories,
    models,
    tags,
    sources,
    timeline,
    isFavorited:
      $('.button_fav.active, .button_fav.done, #delete_fav_0:not(.hidden)').length > 0,
    isSubscribedUploader: $('[data-unsubscribe-to]').length > 0,
    comments,
    relatedVideos: relatedHtml ? parseVideoCards(relatedHtml) : [],
  };
}

// ── Taxonomies & playlists ────────────────────────────────────────────────

export function parseTaxonomyList(html: string, kind: TaxonomyKind): TaxonomyItem[] {
  const $ = cheerio.load(html);
  const items: TaxonomyItem[] = [];
  const seen = new Set<string>();
  const pathPrefix =
    kind === 'categories'
      ? '/categories/'
      : kind === 'tags'
        ? '/tags/'
        : kind === 'models'
          ? '/models/'
          : '/playlists/';

  $('.list_categories .item, .list_models .item, .list_tags .item, .list_playlists .item, .thumbs .item, a[href]').each(
    (_, el) => {
      const $el = $(el);
      if ($el.closest('.pagination').length > 0) return;
      const $a = $el.is('a') ? $el : $el.find('a').first();
      const href = absolutizeUrl($a.attr('href'));
      if (!href || !href.includes(pathPrefix)) return;
      const slug = slugFromPath(href);
      if (!slug || seen.has(slug)) return;
      // Index-root links ("All Categories" → /categories/) are not entries.
      if (slug === kind) return;
      // Pagination links are bare numbers on category/model indexes; on
      // tag indexes, numeric slugs are real tag IDs (/tags/223/) as long
      // as the link text is a real tag label rather than a page number.
      const isNumericSlug = /^\d+$/.test(slug);
      if (isNumericSlug && kind !== 'playlists' && kind !== 'tags') return;

      const $img = $el.find('img').first();
      const imgSrc = $img.attr('src') || '';
      const thumbUrl = absolutizeUrl(
        $img.attr('data-rd-src') || (!imgSrc.startsWith('data:') ? imgSrc : '')
      );
      const $labelEl = $el.find('.title, .name').first();
      const labelText = $labelEl.length
        ? $labelEl.clone().find('.count, .videos, .rating, .total').remove().end().text().replace(/\s+/g, ' ').trim()
        : '';
      let name =
        labelText ||
        ($a.attr('title') || '').trim() ||
        $a.text().replace(/\s+/g, ' ').trim();
      if (!name) return;
      if (isNumericSlug && kind === 'tags' && (/^\d+$/.test(name) || /^(next|prev|last|first)$/i.test(name))) return;
      // Index-root labels ("All Categories" etc.) are not entries.
      if (/^all (categories|tags|models|playlists|artists)$/i.test(name)) return;
      seen.add(slug);

      const countText = $el.find('.videos, .count, .total').first().text().replace(/[^\d]/g, '');
      const videoCount = countText ? Number.parseInt(countText, 10) : undefined;
      // Titles often end with the count ("Ben 10 385") while the count is
      // also extracted separately — strip the duplicate trailing number
      // only when it exactly matches the extracted count.
      if (videoCount !== undefined) {
        const m = name.match(/^(.*\S)\s+(\d{1,3}(?:,\d{3})*|\d+)\s*$/);
        if (m && Number.parseInt(m[2].replace(/,/g, ''), 10) === videoCount) {
          name = m[1].trim();
        }
      }
      const ratingMatch = $el.find('.rating').first().text().match(/(\d+)\s*%/);
      const idMatch = href.match(/\/playlists\/(\d+)/);
      const parsedId = idMatch
        ? Number.parseInt(idMatch[1], 10)
        : isNumericSlug && kind === 'tags'
          ? Number.parseInt(slug, 10)
          : null;

      items.push({
        id: parsedId,
        name,
        slug,
        url: href,
        thumbUrl: thumbUrl || undefined,
        videoCount,
        ratingPct: ratingMatch ? Number.parseInt(ratingMatch[1], 10) : undefined,
        kind,
      });
    }
  );

  return items;
}

export function parsePlaylists(html: string): PlaylistSummary[] {
  const $ = cheerio.load(html);
  const lists: PlaylistSummary[] = [];
  const seen = new Set<number>();

  $('a[href*="/playlists/"]').each((_, el) => {
    const $a = $(el);
    const href = absolutizeUrl($a.attr('href'));
    const m = href.match(/\/playlists\/(\d+)/);
    if (!m) return;
    const id = Number.parseInt(m[1], 10);
    if (!id || seen.has(id)) return;
    seen.add(id);

    const $parent = $a.closest('.item');
    const countRaw = $parent.find('.videos, .count').first().text().replace(/[^\d]/g, '');
    const $img = $parent.find('img').first();
    lists.push({
      id,
      title:
        $parent.find('.title').first().text().trim() ||
        ($a.attr('title') || '').trim() ||
        $a.text().replace(/\s+/g, ' ').trim() ||
        `Playlist #${id}`,
      videosCount: countRaw ? Number.parseInt(countRaw, 10) : 0,
      url: href,
      thumbUrl: absolutizeUrl($img.attr('data-rd-src') || $img.attr('src')) || undefined,
    });
  });

  return lists;
}

// ── Login form ────────────────────────────────────────────────────────────

export function parseLoginForm(html: string): { csrfToken: string; hasCaptcha: boolean } {
  const $ = cheerio.load(html);
  const csrfToken = $('input[name="remember_me_csrf_token"]').first().val()?.toString() || '';
  const hasCaptcha =
    html.includes('g-recaptcha') ||
    html.includes('h-captcha') ||
    html.includes('cf-turnstile') ||
    $('img[src*="/captcha/"]').length > 0;
  return { csrfToken, hasCaptcha };
}
