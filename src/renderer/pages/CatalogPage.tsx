import { useCallback, useEffect, useRef, useState, type FormEvent } from 'react';
import { ChevronDown, ChevronLeft, ChevronRight, EyeOff, Loader2, Search } from 'lucide-react';
import type {
  AppSettings,
  CatalogQuery,
  FilterChip,
  SortOption,
  TagChipState,
  VideoSummary,
} from '@shared/types';
import { cycleTagChip } from '@shared/hardFilter';
import { useI18n } from '../i18n/I18nProvider';
import type { TFunction } from '../i18n/index';
import { type Route } from '../app/route';
import { useIsMobile } from '../app/useIsMobile';
import BrowseFilters, { type BrowseFilterValues } from '../components/BrowseFilters';
import TagChip from '../components/TagChip';
import VerificationPanel from '../components/VerificationPanel';
import VideoCard from '../components/VideoCard';
import styles from './CatalogPage.module.scss';

type CatalogRoute = Extract<Route, { kind: 'catalog' }>;

/** Strict desktop grid standard: eight across × four rows (32 slots); mobile single-column × 8. */
const DESKTOP_PAGE_SIZE = 32;
const MOBILE_PAGE_SIZE = 8;

const SORT_VALUES: SortOption[] = [
  '',
  'post_date',
  'rating',
  'video_viewed',
  'most_commented',
  'most_favourited',
  'duration',
];

function sortLabelFor(value: SortOption, t: TFunction): string {
  switch (value) {
    case 'post_date':
      return t('catalog-sortNewest');
    case 'rating':
      return t('catalog-sortRating');
    case 'video_viewed':
      return t('catalog-sortViewed');
    case 'most_commented':
      return t('catalog-sortCommented');
    case 'most_favourited':
      return t('catalog-sortFavourited');
    case 'duration':
      return t('catalog-sortDuration');
    default:
      return t('catalog-sortDefault');
  }
}

function titleFor(route: CatalogRoute, t: TFunction): string {
  if (route.feed === 'search') return t('catalog-searchTitle', { query: route.query ?? '' });
  if (route.taxonomySlug) return route.taxonomySlug.replace(/-/g, ' ');
  switch (route.feed) {
    case 'home':
      return t('catalog-feedHome');
    case 'latest':
      return t('catalog-feedLatest');
    case 'top-rated':
      return t('catalog-feedTopRated');
    case 'most-popular':
      return t('catalog-feedMostPopular');
    default:
      return t('catalog-feedSearch');
  }
}

function queryFromRoute(route: CatalogRoute, page: number, sortBy: SortOption): CatalogQuery {
  return {
    feed: route.feed,
    page,
    query: route.query,
    sortBy: sortBy || undefined,
    taxonomyKind: route.taxonomyKind,
    taxonomySlug: route.taxonomySlug,
    playlistId: route.playlistId,
    tagIds: splitCsv(route.tagIds),
    categoryIds: splitCsv(route.categoryIds),
    modelIds: splitCsv(route.modelIds),
    flag1: route.flag1 || undefined,
    isHd: route.isHd || undefined,
    flag2: route.flag2 || undefined,
    postDateFrom: route.postDateFrom || undefined,
    postDateTo: route.postDateTo || undefined,
    durationFrom: route.durationFrom || undefined,
    durationTo: route.durationTo || undefined,
  };
}

function splitCsv(csv: string | undefined): string[] {
  return csv ? csv.split(',').filter(Boolean) : [];
}

interface CatalogPageProps {
  route: CatalogRoute;
  onOpenVideo: (video: VideoSummary) => void;
  /** Browse filter changes replace this route (page resets to 1 in App). */
  onFiltersChange?: (next: BrowseFilterValues) => void;
  /** Sort changes replace this route (page resets to 1 in App). */
  onSortChange?: (sortBy: SortOption) => void;
  /** Page turns replace the route page so Back returns to the exact page. */
  onPageChange?: (page: number) => void;
  /** Search submit (App owns routing; pasted video URLs open directly). */
  onSearch: (text: string) => void;
}

export default function CatalogPage({
  route,
  onOpenVideo,
  onFiltersChange,
  onSortChange,
  onPageChange,
  onSearch,
}: CatalogPageProps) {
  const { t } = useI18n();
  const isMobile = useIsMobile();
  const pageSize = isMobile ? MOBILE_PAGE_SIZE : DESKTOP_PAGE_SIZE;
  const [items, setItems] = useState<VideoSummary[]>([]);
  const [localSortBy, setLocalSortBy] = useState<SortOption>(route.sortBy ?? '');
  const [localPage, setLocalPage] = useState<number>(Math.max(1, route.page ?? 1));
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [verification, setVerification] = useState(false);
  const [hasNext, setHasNext] = useState(false);
  const [hiddenTotal, setHiddenTotal] = useState(0);
  const [settings, setSettings] = useState<AppSettings | null>(null);
  const [queryDraft, setQueryDraft] = useState(route.feed === 'search' ? (route.query ?? '') : '');

  const sortBy: SortOption = onSortChange ? (route.sortBy ?? '') : localSortBy;
  const page = Math.max(1, onPageChange ? (route.page ?? 1) : localPage);

  useEffect(() => {
    if (route.feed === 'search') setQueryDraft(route.query ?? '');
  }, [route.feed, route.query]);

  useEffect(() => {
    if (!onSortChange) setLocalSortBy(route.sortBy ?? '');
  }, [onSortChange, route.sortBy]);

  useEffect(() => {
    if (!onPageChange) setLocalPage(Math.max(1, route.page ?? 1));
  }, [onPageChange, route.page]);

  // Search lives here (its consuming page), not the titlebar. The
  // submit itself is App's (routing + pasted-URL handling).
  const submitSearch = (event: FormEvent) => {
    event.preventDefault();
    const text = queryDraft.trim();
    if (text) onSearch(text);
  };
  const reqIdRef = useRef(0);
  const desktop = window.desktop;

  const loadPage = useCallback(
    async (force = false) => {
      if (!desktop) {
        setError('Bridge unavailable');
        setLoading(false);
        return;
      }
      const reqId = ++reqIdRef.current;
      setLoading(true);
      setError(null);
      setVerification(false);
      try {
        const res = await desktop.api.getFeedPage({
          query: queryFromRoute(route, 1, sortBy),
          page,
          pageSize,
          forceRefresh: force,
        });
        if (reqId !== reqIdRef.current) return;
        setItems(res.items.slice(0, pageSize));
        setHasNext(res.hasNext);
        setVerification(res.verificationRequired);
        setHiddenTotal(res.hiddenCount);
      } catch (err) {
        if (reqId !== reqIdRef.current) return;
        setError(err instanceof Error ? err.message : String(err));
      } finally {
        if (reqId === reqIdRef.current) setLoading(false);
      }
    },
    [desktop, route, sortBy, page, pageSize]
  );

  useEffect(() => {
    void loadPage();
  }, [loadPage]);

  // Settings (chip states) + live updates.
  useEffect(() => {
    if (!desktop) return;
    let cancelled = false;
    void desktop.settings
      .get()
      .then((v) => !cancelled && setSettings(v))
      .catch(() => undefined);
    const off = desktop.on.settingsChanged((next) => setSettings(next));
    return () => {
      cancelled = true;
      off();
    };
  }, [desktop]);

  function goToPage(nextPage: number): void {
    const clamped = Math.max(1, nextPage);
    if (onPageChange) onPageChange(clamped);
    else setLocalPage(clamped);
  }

  function changeSort(nextSort: SortOption): void {
    if (onSortChange) onSortChange(nextSort);
    else {
      setLocalSortBy(nextSort);
      setLocalPage(1);
    }
  }

  // ── taxonomy chip (filter/block cycle into hard-filter settings) ───────
  const chip = deriveChip(route, settings);
  async function cycleChip(): Promise<void> {
    if (!desktop || !settings || !chip) return;
    const next: TagChipState =
      chip.kind === 'categories' || chip.kind === 'models'
        ? chip.state === 'off'
          ? 'block'
          : 'off'
        : cycleTagChip(chip.state);
    const hf = settings.hardFilter;
    const without = (list: FilterChip[]) => list.filter((c) => !sameChip(c, chip.slug, chip.label));
    const entry: FilterChip = { id: chip.id ?? 0, label: chip.label, slug: chip.slug };
    const nextHf = { ...hf };
    if (chip.kind === 'tags') {
      nextHf.blockedTags = without(hf.blockedTags);
      nextHf.requiredTags = without(hf.requiredTags);
      if (next === 'block') nextHf.blockedTags = [...nextHf.blockedTags, entry];
      if (next === 'filter') nextHf.requiredTags = [...nextHf.requiredTags, entry];
    } else if (chip.kind === 'categories') {
      nextHf.blockedCategories = without(hf.blockedCategories);
      if (next === 'block') nextHf.blockedCategories = [...nextHf.blockedCategories, entry];
    } else {
      nextHf.blockedModels = without(hf.blockedModels);
      if (next === 'block') nextHf.blockedModels = [...nextHf.blockedModels, entry];
    }
    // Chips need a numeric site id for server tokens; slug-only chips
    // still filter client-side by… nothing (ids unknown) — keep the entry
    // only when we resolved an id from the settings lists. The label is
    // kept in-state for display; a missing id means the chip records
    // intent but cannot match cards yet (detail-page chips carry ids).
    try {
      await desktop.settings.update({ hardFilter: { ...nextHf, enabled: true } });
      await loadPage(true);
    } catch {
      // surfaces via settings subscription failure silently; reload anyway
      await loadPage(true);
    }
  }

  return (
    <section className={styles.page}>
      <header className={styles.header}>
        <h1 className={styles.title}>{titleFor(route, t)}</h1>
        <div className={styles.controls}>
          <form className={styles.searchForm} onSubmit={submitSearch} role="search">
            <Search size={16} aria-hidden className={styles.searchIcon} />
            <input
              className={styles.searchInput}
              value={queryDraft}
              onChange={(e) => setQueryDraft(e.target.value)}
              placeholder={t('shell-searchPlaceholder')}
              aria-label={t('shell-searchLabel')}
            />
          </form>
          {chip && (
            <TagChip label={chip.label} state={chip.state} onCycle={() => void cycleChip()} />
          )}
          <label className={styles.sortLabel}>
            <span className={styles.visuallyHidden}>{t('catalog-sortBy')}</span>
            <select
              value={sortBy}
              onChange={(e) => changeSort(e.target.value as SortOption)}
              aria-label={t('catalog-sortBy')}
            >
              {SORT_VALUES.map((value) => (
                <option key={value || 'default'} value={value}>
                  {sortLabelFor(value, t)}
                </option>
              ))}
            </select>
            <ChevronDown size={14} aria-hidden className={styles.sortIcon} />
          </label>
        </div>
      </header>

      {onFiltersChange && (
        <BrowseFilters
          values={{
            tagIds: route.tagIds ?? '',
            categoryIds: route.categoryIds ?? '',
            modelIds: route.modelIds ?? '',
            flag1: route.flag1 ?? '',
            isHd: route.isHd ?? '',
            flag2: route.flag2 ?? '',
            postDateFrom: route.postDateFrom ?? '',
            postDateTo: route.postDateTo ?? '',
            durationFrom: route.durationFrom ?? '',
            durationTo: route.durationTo ?? '',
          }}
          onChange={onFiltersChange}
        />
      )}

      {hiddenTotal > 0 && (
        <p className={styles.hiddenNote}>
          <EyeOff size={13} aria-hidden /> {t('catalog-hiddenByFilters', { count: hiddenTotal })}
        </p>
      )}

      {verification ? (
        <VerificationPanel onRetry={() => void loadPage(true)} />
      ) : loading ? (
        <p className={styles.status} role="status">
          <Loader2 size={18} className={styles.spinner} aria-hidden /> {t('common-loading')}
        </p>
      ) : error ? (
        <div className={styles.status} role="alert">
          <p>{error}</p>
          <button type="button" className={styles.retryButton} onClick={() => void loadPage(true)}>
            {t('common-retry')}
          </button>
        </div>
      ) : items.length === 0 ? (
        <p className={styles.status}>{t('catalog-empty')}</p>
      ) : (
        <>
          <div className={styles.grid}>
            {items.map((video) => (
              <VideoCard key={video.id} video={video} onOpen={onOpenVideo} />
            ))}
          </div>
          {(page > 1 || hasNext) && (
            <nav className={styles.pager} aria-label={t('directory-pagerLabel')}>
              <button
                type="button"
                className={styles.pageButton}
                disabled={page <= 1 || loading}
                onClick={() => goToPage(page - 1)}
              >
                <ChevronLeft size={16} aria-hidden /> {t('common-previous')}
              </button>
              <span className={styles.pageLabel}>{t('directory-pageLabel', { page })}</span>
              <button
                type="button"
                className={styles.pageButton}
                disabled={!hasNext || loading}
                onClick={() => goToPage(page + 1)}
              >
                {t('common-next')} <ChevronRight size={16} aria-hidden />
              </button>
            </nav>
          )}
        </>
      )}
    </section>
  );
}

interface ChipInfo {
  kind: 'tags' | 'categories' | 'models';
  slug: string;
  label: string;
  id: number | null;
  state: TagChipState;
}

function sameChip(chip: FilterChip, slug: string, label: string): boolean {
  return chip.slug === slug || chip.label.toLowerCase() === label.toLowerCase();
}

function deriveChip(route: CatalogRoute, settings: AppSettings | null): ChipInfo | null {
  if (!route.taxonomySlug || !route.taxonomyKind) return null;
  const kind =
    route.taxonomyKind === 'tags' || route.taxonomyKind === 'categories' || route.taxonomyKind === 'models'
      ? route.taxonomyKind
      : null;
  if (!kind) return null;
  const label = route.taxonomySlug.replace(/-/g, ' ');
  const hf = settings?.hardFilter;
  const lists =
    kind === 'tags'
      ? { blocked: hf?.blockedTags ?? [], required: hf?.requiredTags ?? [] }
      : kind === 'categories'
        ? { blocked: hf?.blockedCategories ?? [], required: [] as FilterChip[] }
        : { blocked: hf?.blockedModels ?? [], required: [] as FilterChip[] };
  const blocked = lists.blocked.find((c) => sameChip(c, route.taxonomySlug!, label));
  const required = lists.required.find((c) => sameChip(c, route.taxonomySlug!, label));
  return {
    kind,
    slug: route.taxonomySlug,
    label,
    id: blocked?.id ?? required?.id ?? null,
    state: blocked ? 'block' : required ? 'filter' : 'off',
  };
}
