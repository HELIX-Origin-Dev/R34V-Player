import { useEffect, useState } from 'react';
import { ChevronDown, ChevronLeft, ChevronRight, ListVideo, Loader2, Search } from 'lucide-react';
import type { TaxonomyItem, TaxonomyKind } from '@shared/types';
import { useI18n } from '../i18n/I18nProvider';
import type { MessageKey } from '../i18n/index';
import type { Route } from '../app/route';
import MirrorImage from '../components/MirrorImage';
import VerificationPanel from '../components/VerificationPanel';
import styles from './TaxonomiesPage.module.scss';

type TaxonomiesRoute = Extract<Route, { kind: 'taxonomies' }>;
type CatalogRoute = Extract<Route, { kind: 'catalog' }>;

const KIND_TABS: Array<{ kind: TaxonomyKind; labelKey: MessageKey }> = [
  { kind: 'categories', labelKey: 'directory-kindCategories' },
  { kind: 'tags', labelKey: 'directory-kindTags' },
  { kind: 'models', labelKey: 'directory-kindModels' },
  { kind: 'playlists', labelKey: 'directory-kindPlaylists' },
];

const SORT_OPTIONS: Array<{ value: string; labelKey: MessageKey }> = [
  { value: '', labelKey: 'catalog-sortDefault' },
  { value: 'post_date', labelKey: 'catalog-sortNewest' },
  { value: 'rating', labelKey: 'catalog-sortRating' },
  { value: 'video_viewed', labelKey: 'catalog-sortViewed' },
];

interface TaxonomiesPageProps {
  route: TaxonomiesRoute;
  /** Tab/page/sort changes replace the current history entry (directory-internal navigation). */
  onSelect: (next: TaxonomiesRoute) => void;
  onOpenCatalog: (next: CatalogRoute) => void;
}

/**
 * Taxonomy directory — browse every category/tag/model/playlist the site
 * lists, then drill into the catalog filtered by that entry. Kind tabs,
 * sort, and pagination ride in the route so Back restores the exact list.
 */
export default function TaxonomiesPage({ route, onSelect, onOpenCatalog }: TaxonomiesPageProps) {
  const { t } = useI18n();
  const kind = route.taxonomyKind ?? 'categories';
  const page = Math.max(1, route.page ?? 1);
  const sortBy = route.sortBy ?? '';

  const [items, setItems] = useState<TaxonomyItem[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [verification, setVerification] = useState(false);
  const [hasPrev, setHasPrev] = useState(page > 1);
  const [filterText, setFilterText] = useState('');
  const [reloadNonce, setReloadNonce] = useState(0);
  const desktop = window.desktop;

  useEffect(() => {
    if (!desktop) {
      setError(t('common-bridgeUnavailable'));
      setLoading(false);
      return;
    }
    let cancelled = false;
    setLoading(true);
    setError(null);
    setVerification(false);
    void desktop.api
      .getTaxonomies(kind, page, sortBy || undefined)
      .then((result) => {
        if (cancelled) return;
        setItems(result.items);
        setHasPrev(result.pagination.hasPrev || page > 1);
        setVerification(Boolean(result.verificationRequired));
      })
      .catch((err: unknown) => {
        if (!cancelled) setError(err instanceof Error ? err.message : String(err));
      })
      .finally(() => {
        if (!cancelled) setLoading(false);
      });
    return () => {
      cancelled = true;
    };
  }, [desktop, kind, page, sortBy, reloadNonce, t]);

  const visible = filterText.trim()
    ? items.filter((item) => item.name.toLowerCase().includes(filterText.trim().toLowerCase()))
    : items;

  function openItem(item: TaxonomyItem): void {
    if (item.kind === 'playlists') {
      if (item.id === null) return;
      onOpenCatalog({ kind: 'catalog', feed: 'search', playlistId: item.id });
      return;
    }
    onOpenCatalog({
      kind: 'catalog',
      feed: 'search',
      taxonomyKind: item.kind,
      taxonomySlug: item.slug,
    });
  }

  return (
    <section className={styles.page}>
      <div className={styles.header}>
        <h1 className={styles.title}>{t('directory-title')}</h1>
        <div className={styles.controls}>
          <label className={styles.filterField}>
            <Search size={14} aria-hidden className={styles.filterIcon} />
            <input
              type="search"
              value={filterText}
              placeholder={t('directory-filterPlaceholder')}
              aria-label={t('directory-filterLabel')}
              onChange={(e) => setFilterText(e.target.value)}
            />
          </label>
          <label className={styles.sortLabel}>
            <span className={styles.visuallyHidden}>{t('directory-sortLabel')}</span>
            <select
              value={sortBy}
              onChange={(e) =>
                onSelect({ kind: 'taxonomies', taxonomyKind: kind, page: 1, sortBy: e.target.value || undefined })
              }
            >
              {SORT_OPTIONS.map((option) => (
                <option key={option.value} value={option.value}>
                  {t(option.labelKey)}
                </option>
              ))}
            </select>
            <ChevronDown size={14} aria-hidden className={styles.sortIcon} />
          </label>
        </div>
      </div>

      <div className={styles.tabs} role="tablist" aria-label={t('directory-kindsLabel')}>
        {KIND_TABS.map((tab) => (
          <button
            key={tab.kind}
            type="button"
            role="tab"
            aria-selected={kind === tab.kind}
            className={kind === tab.kind ? styles.tabActive : styles.tab}
            onClick={() =>
              onSelect({ kind: 'taxonomies', taxonomyKind: tab.kind, page: 1, sortBy: sortBy || undefined })
            }
          >
            {t(tab.labelKey)}
          </button>
        ))}
      </div>

      {loading ? (
        <p className={styles.status} role="status">
          <Loader2 size={18} className={styles.spinner} aria-hidden /> {t('common-loading')}
        </p>
      ) : verification ? (
        <VerificationPanel onRetry={() => setReloadNonce((n) => n + 1)} />
      ) : error ? (
        <div className={styles.status}>
          <p role="alert">{error}</p>
          <button type="button" className={styles.retryButton} onClick={() => setReloadNonce((n) => n + 1)}>
            {t('common-retry')}
          </button>
        </div>
      ) : visible.length === 0 ? (
        <p className={styles.status} role="status">
          {items.length === 0
            ? page > 1
              ? t('directory-emptyPage')
              : t('directory-emptyKind')
            : t('directory-emptyFilter')}
        </p>
      ) : kind === 'tags' ? (
        // Tags are text-first: dense two-column rows, no image tiles.
        <div className={styles.textGrid} role="list">
          {visible.map((item) => (
            <button
              key={`${item.kind}-${item.slug}`}
              type="button"
              role="listitem"
              className={styles.textRow}
              title={item.name}
              onClick={() => openItem(item)}
            >
              <span className={styles.textRowName}>{item.name}</span>
              {item.videoCount !== undefined && (
                <span className={styles.textRowMeta}>
                  {t('directory-videos', { count: item.videoCount })}
                </span>
              )}
              {item.ratingPct !== undefined && (
                <span className={styles.textRowMeta}>{item.ratingPct}%</span>
              )}
            </button>
          ))}
        </div>
      ) : kind === 'playlists' ? (
        <div className={styles.rowList} role="list">
          {visible.map((item) => (
            <button
              key={`${item.kind}-${item.id ?? item.slug}`}
              type="button"
              role="listitem"
              className={styles.playlistRow}
              disabled={item.id === null}
              title={item.name}
              onClick={() => openItem(item)}
            >
              <span className={styles.playlistThumb}>
                {item.thumbUrl ? (
                  <MirrorImage src={item.thumbUrl} alt="" className={styles.thumb} />
                ) : (
                  <ListVideo size={20} aria-hidden />
                )}
              </span>
              <span className={styles.textRowName}>{item.name}</span>
              {item.videoCount !== undefined && (
                <span className={styles.textRowMeta}>
                  {t('directory-videos', { count: item.videoCount })}
                </span>
              )}
            </button>
          ))}
        </div>
      ) : (
        // Categories/models: visual cards for entries with art; compact
        // text rows for the rest (no placeholder-tile spam).
        <>
          <div className={styles.grid}>
            {visible
              .filter((item) => item.thumbUrl)
              .map((item) => (
                <button
                  key={`${item.kind}-${item.id ?? item.slug}`}
                  type="button"
                  className={styles.card}
                  title={item.name}
                  onClick={() => openItem(item)}
                >
                  <span className={styles.thumbWrap}>
                    <MirrorImage src={item.thumbUrl ?? ''} alt="" className={styles.thumb} />
                    {item.ratingPct !== undefined && (
                      <span className={styles.ratingBadge}>{item.ratingPct}%</span>
                    )}
                  </span>
                  <span className={styles.cardName}>{item.name}</span>
                  {item.videoCount !== undefined && (
                    <span className={styles.cardMeta}>
                      {t('directory-videos', { count: item.videoCount })}
                    </span>
                  )}
                </button>
              ))}
          </div>
          {visible.some((item) => !item.thumbUrl) && (
            <>
              <h2 className={styles.sectionHeading}>{t('directory-noImage')}</h2>
              <div className={styles.textGrid} role="list">
                {visible
                  .filter((item) => !item.thumbUrl)
                  .map((item) => (
                    <button
                      key={`${item.kind}-${item.slug}`}
                      type="button"
                      role="listitem"
                      className={styles.textRow}
                      title={item.name}
                      onClick={() => openItem(item)}
                    >
                      <span className={styles.textRowName}>{item.name}</span>
                      {item.videoCount !== undefined && (
                        <span className={styles.textRowMeta}>
                          {t('directory-videos', { count: item.videoCount })}
                        </span>
                      )}
                      {item.ratingPct !== undefined && (
                        <span className={styles.textRowMeta}>{item.ratingPct}%</span>
                      )}
                    </button>
                  ))}
              </div>
            </>
          )}
        </>
      )}

      <nav className={styles.pager} aria-label={t('directory-pagerLabel')}>
        <button
          type="button"
          className={styles.pageButton}
          disabled={!hasPrev || loading}
          onClick={() =>
            onSelect({ kind: 'taxonomies', taxonomyKind: kind, page: page - 1, sortBy: sortBy || undefined })
          }
        >
          <ChevronLeft size={16} aria-hidden /> {t('common-previous')}
        </button>
        <span className={styles.pageLabel}>{t('directory-pageLabel', { page })}</span>
        <button
          type="button"
          className={styles.pageButton}
          disabled={loading || (items.length === 0 && !verification)}
          onClick={() =>
            onSelect({ kind: 'taxonomies', taxonomyKind: kind, page: page + 1, sortBy: sortBy || undefined })
          }
        >
          {t('common-next')} <ChevronRight size={16} aria-hidden />
        </button>
      </nav>
    </section>
  );
}
