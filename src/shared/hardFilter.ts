/**
 * Two-layer hard filtering — the defining feature, pure and isomorphic.
 *
 * Layer 1 (server): `buildServerSkipItems` turns the blocked sets into KVS
 * `temp_skip_items` tokens (`tag:12`, `category:3`, …) so the site itself
 * skips most blocked items and pages stay dense.
 *
 * Layer 2 (client): `filterVideos` is authoritative — it removes every
 * matching card before the UI sees it (keywords, duration/rating bounds and
 * required tags have no server equivalent) and tallies `hiddenByReason` so
 * the UI can explain short lists. First matching reason wins the tally.
 *
 * With `enabled: false` both layers are inert and nothing is hidden.
 * Account filters (the site's `/my_filters.php` lists) merge into the
 * blocked sets only when `syncAccountFilters` is on and the account is
 * signed in; local blocks never depend on the account.
 */
import type {
  AccountFilters,
  FilterChip,
  HardFilterSettings,
  HideReason,
  TagChipState,
  VideoSummary,
} from './types';

export const DEFAULT_HARD_FILTER: HardFilterSettings = {
  enabled: true,
  syncAccountFilters: true,
  blockedTags: [],
  blockedCategories: [],
  blockedModels: [],
  blockedUploaderIds: [],
  mutedKeywords: [],
  requiredTags: [],
  minDurationSec: 0,
  maxDurationSec: 0,
  minRatingPct: 0,
};

/** Positive-integer id lists, de-duplicated, order-preserved. */
function uniquePositiveIds(ids: Iterable<number>): number[] {
  const seen = new Set<number>();
  const out: number[] = [];
  for (const id of ids) {
    const n = Math.floor(id);
    if (Number.isFinite(n) && n > 0 && !seen.has(n)) {
      seen.add(n);
      out.push(n);
    }
  }
  return out;
}

/** The effective blocked id sets: local ∪ account (when sync is on). */
export function effectiveBlockedIds(
  settings: HardFilterSettings,
  accountFilters?: AccountFilters | null
) {
  const sync = settings.syncAccountFilters && accountFilters?.loggedIn === true;
  return {
    tagIds: uniquePositiveIds([
      ...settings.blockedTags.map((t) => t.id),
      ...(sync ? accountFilters.tags : []),
    ]),
    categoryIds: uniquePositiveIds([
      ...settings.blockedCategories.map((c) => c.id),
      ...(sync ? accountFilters.categories : []),
    ]),
    modelIds: uniquePositiveIds([
      ...settings.blockedModels.map((m) => m.id),
      ...(sync ? accountFilters.models : []),
    ]),
    uploaderIds: uniquePositiveIds([
      ...settings.blockedUploaderIds,
      ...(sync ? accountFilters.uploaders : []),
    ]),
  };
}

/** Layer 1: KVS `temp_skip_items` tokens for the query-shaping pass. */
export function buildServerSkipItems(
  settings: HardFilterSettings,
  accountFilters?: AccountFilters | null
): string[] {
  if (!settings.enabled) return [];
  const blocked = effectiveBlockedIds(settings, accountFilters);
  return [
    ...blocked.tagIds.map((id) => `tag:${id}`),
    ...blocked.categoryIds.map((id) => `category:${id}`),
    ...blocked.modelIds.map((id) => `model:${id}`),
    ...blocked.uploaderIds.map((id) => `uploader:${id}`),
  ];
}

export interface FilterResult {
  items: VideoSummary[];
  hiddenCount: number;
  hiddenByReason: Partial<Record<HideReason, number>>;
}

/** Layer 2: authoritative client-side removal, with per-reason tallies. */
export function filterVideos(
  cards: VideoSummary[],
  settings: HardFilterSettings,
  accountFilters?: AccountFilters | null
): FilterResult {
  if (!settings.enabled) {
    return { items: [...cards], hiddenCount: 0, hiddenByReason: {} };
  }

  const blocked = effectiveBlockedIds(settings, accountFilters);
  const blockedTagIds = new Set(blocked.tagIds);
  const blockedCategoryIds = new Set(blocked.categoryIds);
  const blockedModelIds = new Set(blocked.modelIds);
  const blockedUploaderIds = new Set(blocked.uploaderIds);
  const requiredTagIds = uniquePositiveIds(settings.requiredTags.map((t) => t.id));
  const keywords = settings.mutedKeywords
    .map((k) => k.trim().toLowerCase())
    .filter(Boolean);

  const items: VideoSummary[] = [];
  const hiddenByReason: Partial<Record<HideReason, number>> = {};
  let hiddenCount = 0;

  const hide = (reason: HideReason) => {
    hiddenCount++;
    hiddenByReason[reason] = (hiddenByReason[reason] ?? 0) + 1;
  };

  for (const card of cards) {
    if (blockedTagIds.size > 0 && card.tagIds.some((id) => blockedTagIds.has(id))) {
      hide('tag');
    } else if (
      blockedCategoryIds.size > 0 &&
      card.categoryIds.some((id) => blockedCategoryIds.has(id))
    ) {
      hide('category');
    } else if (
      blockedModelIds.size > 0 &&
      card.modelIds.some((id) => blockedModelIds.has(id))
    ) {
      hide('model');
    } else if (card.uploaderId !== null && blockedUploaderIds.has(card.uploaderId)) {
      hide('uploader');
    } else if (
      requiredTagIds.length > 0 &&
      !requiredTagIds.every((id) => card.tagIds.includes(id))
    ) {
      hide('missing-required-tag');
    } else if (
      keywords.length > 0 &&
      keywords.some((kw) => card.title.toLowerCase().includes(kw))
    ) {
      hide('keyword');
    } else if (
      settings.minDurationSec > 0 &&
      card.durationSec > 0 &&
      card.durationSec < settings.minDurationSec
    ) {
      hide('duration');
    } else if (settings.maxDurationSec > 0 && card.durationSec > settings.maxDurationSec) {
      hide('duration');
    } else if (
      settings.minRatingPct > 0 &&
      card.votesCount > 0 &&
      card.ratingPct < settings.minRatingPct
    ) {
      hide('rating');
    } else {
      items.push(card);
    }
  }

  return { items, hiddenCount, hiddenByReason };
}

// ── Tag chip cycle (org standard interaction) ─────────────────────────────

/** off → filter (required) → block (hidden) → off. */
export function cycleTagChip(state: TagChipState): TagChipState {
  switch (state) {
    case 'off':
      return 'filter';
    case 'filter':
      return 'block';
    case 'block':
      return 'off';
  }
}

// ── Normalisation (store load path) ───────────────────────────────────────

function normaliseChips(value: unknown): FilterChip[] {
  if (!Array.isArray(value)) return [];
  const seen = new Set<number>();
  const out: FilterChip[] = [];
  for (const entry of value) {
    if (typeof entry !== 'object' || entry === null) continue;
    const { id, label, slug } = entry as Partial<FilterChip>;
    const n = typeof id === 'number' ? Math.floor(id) : NaN;
    if (!Number.isFinite(n) || n <= 0 || seen.has(n)) continue;
    seen.add(n);
    out.push({
      id: n,
      label: typeof label === 'string' ? label : String(n),
      ...(typeof slug === 'string' && slug ? { slug } : {}),
    });
  }
  return out;
}

function normalisePositiveInt(value: unknown, fallback: number): number {
  return typeof value === 'number' && Number.isFinite(value) && value >= 0
    ? Math.floor(value)
    : fallback;
}

/**
 * Coerce unknown persisted data into valid hard-filter settings, per-key
 * fallbacks to defaults. The store applies this on load so a hand-edited or
 * older settings file can never produce a half-typed filter.
 */
export function normaliseHardFilter(value: unknown): HardFilterSettings {
  const raw =
    typeof value === 'object' && value !== null
      ? (value as Partial<Record<keyof HardFilterSettings, unknown>>)
      : {};
  return {
    enabled: typeof raw.enabled === 'boolean' ? raw.enabled : DEFAULT_HARD_FILTER.enabled,
    syncAccountFilters:
      typeof raw.syncAccountFilters === 'boolean'
        ? raw.syncAccountFilters
        : DEFAULT_HARD_FILTER.syncAccountFilters,
    blockedTags: normaliseChips(raw.blockedTags),
    blockedCategories: normaliseChips(raw.blockedCategories),
    blockedModels: normaliseChips(raw.blockedModels),
    blockedUploaderIds: uniquePositiveIds(
      Array.isArray(raw.blockedUploaderIds)
        ? raw.blockedUploaderIds.filter((n): n is number => typeof n === 'number')
        : []
    ),
    mutedKeywords: Array.isArray(raw.mutedKeywords)
      ? raw.mutedKeywords
          .filter((k): k is string => typeof k === 'string')
          .map((k) => k.trim())
          .filter(Boolean)
      : [],
    requiredTags: normaliseChips(raw.requiredTags),
    minDurationSec: normalisePositiveInt(
      raw.minDurationSec,
      DEFAULT_HARD_FILTER.minDurationSec
    ),
    maxDurationSec: normalisePositiveInt(
      raw.maxDurationSec,
      DEFAULT_HARD_FILTER.maxDurationSec
    ),
    minRatingPct: normalisePositiveInt(raw.minRatingPct, DEFAULT_HARD_FILTER.minRatingPct),
  };
}
