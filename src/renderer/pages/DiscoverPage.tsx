import { useCallback, useEffect, useRef, useState } from 'react';
import { ArrowRight, ChevronLeft, ChevronRight, Loader2 } from 'lucide-react';
import type { VideoSummary } from '@shared/types';
import { useI18n } from '../i18n/I18nProvider';
import type { Route } from '../app/route';
import { useIsMobile } from '../app/useIsMobile';
import VerificationPanel from '../components/VerificationPanel';
import VideoCard from '../components/VideoCard';
import styles from './DiscoverPage.module.scss';

interface DiscoverPageProps {
  page?: number;
  onPageChange?: (page: number) => void;
  onOpenVideo: (video: VideoSummary) => void;
  onOpenCatalog: (route: Extract<Route, { kind: 'catalog' }>) => void;
}

/**
 * Discover: Popular pinned to a single row of 8, Latest paged cleanly
 * through the main-process Dual-Phase API Engine (4 rows × 8 = 32 slots
 * on desktop, sharing the exact same pool with Catalog).
 */
export default function DiscoverPage({
  page: routePage,
  onPageChange,
  onOpenVideo,
  onOpenCatalog,
}: DiscoverPageProps) {
  const { t } = useI18n();
  const isMobile = useIsMobile();
  const popularLimit = isMobile ? 4 : 8;
  const latestLimit = isMobile ? 8 : 32;
  const [localPage, setLocalPage] = useState(Math.max(1, routePage ?? 1));
  const page = Math.max(1, onPageChange ? (routePage ?? 1) : localPage);
  const [popular, setPopular] = useState<VideoSummary[]>([]);
  const [latest, setLatest] = useState<VideoSummary[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [verification, setVerification] = useState(false);
  const [latestHasNext, setLatestHasNext] = useState(false);
  const reqIdRef = useRef(0);
  const desktop = window.desktop;

  useEffect(() => {
    if (!onPageChange) setLocalPage(Math.max(1, routePage ?? 1));
  }, [onPageChange, routePage]);

  const load = useCallback(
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
        const popularRes = await desktop.api.getFeedPage({
          query: { feed: 'most-popular' },
          page: 1,
          pageSize: popularLimit,
          forceRefresh: force,
        });
        if (reqId !== reqIdRef.current) return;
        if (popularRes.verificationRequired) {
          setVerification(true);
          return;
        }
        setPopular(popularRes.items.slice(0, popularLimit));

        const latestRes = await desktop.api.getFeedPage({
          query: { feed: 'latest' },
          page,
          pageSize: latestLimit,
          forceRefresh: force,
        });
        if (reqId !== reqIdRef.current) return;
        if (latestRes.verificationRequired) {
          setVerification(true);
          return;
        }
        setLatest(latestRes.items.slice(0, latestLimit));
        setLatestHasNext(latestRes.hasNext);
      } catch (err) {
        if (reqId !== reqIdRef.current) return;
        setError(err instanceof Error ? err.message : String(err));
      } finally {
        if (reqId === reqIdRef.current) setLoading(false);
      }
    },
    [desktop, page, popularLimit, latestLimit]
  );

  useEffect(() => {
    void load();
  }, [load]);

  function goToPage(nextPage: number): void {
    const clamped = Math.max(1, nextPage);
    if (onPageChange) onPageChange(clamped);
    else setLocalPage(clamped);
  }

  if (verification) {
    return (
      <section className={styles.page}>
        <VerificationPanel onRetry={() => void load(true)} />
      </section>
    );
  }

  return (
    <section className={styles.page}>
      <h1 className={styles.title}>{t('discover-title')}</h1>

      {error && (
        <div className={styles.status} role="alert">
          <p>{error}</p>
          <button type="button" className={styles.retryButton} onClick={() => void load(true)}>
            {t('common-retry')}
          </button>
        </div>
      )}

      {loading ? (
        <p className={styles.status} role="status">
          <Loader2 size={18} className={styles.spinner} aria-hidden /> {t('common-loading')}
        </p>
      ) : (
        <>
          <section aria-label={t('discover-popular')}>
            <div className={styles.sectionHeader}>
              <h2>{t('discover-popular')}</h2>
              <button
                type="button"
                className={styles.viewAll}
                onClick={() => onOpenCatalog({ kind: 'catalog', feed: 'most-popular' })}
              >
                {t('common-viewAll')} <ArrowRight size={14} aria-hidden />
              </button>
            </div>
            {popular.length === 0 ? (
              <p className={styles.empty}>{t('discover-popularEmpty')}</p>
            ) : (
              <div className={styles.popularGrid}>
                {popular.map((video) => (
                  <VideoCard key={video.id} video={video} onOpen={onOpenVideo} />
                ))}
              </div>
            )}
          </section>

          <section aria-label={t('discover-latest')}>
            <div className={styles.sectionHeader}>
              <h2>{t('discover-latest')}</h2>
              <button
                type="button"
                className={styles.viewAll}
                onClick={() => onOpenCatalog({ kind: 'catalog', feed: 'latest' })}
              >
                {t('common-viewAll')} <ArrowRight size={14} aria-hidden />
              </button>
            </div>
            {latest.length === 0 ? (
              <p className={styles.empty}>{t('discover-latestEmpty')}</p>
            ) : (
              <>
                <div className={styles.latestGrid}>
                  {latest.map((video) => (
                    <VideoCard key={video.id} video={video} onOpen={onOpenVideo} />
                  ))}
                </div>
                {(page > 1 || latestHasNext) && (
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
                      disabled={!latestHasNext || loading}
                      onClick={() => goToPage(page + 1)}
                    >
                      {t('common-next')} <ChevronRight size={16} aria-hidden />
                    </button>
                  </nav>
                )}
              </>
            )}
          </section>
        </>
      )}
    </section>
  );
}
