import { useCallback, useEffect, useRef, useState } from 'react';
import { ArrowRight, Loader2 } from 'lucide-react';
import type { CatalogQuery, VideoSummary } from '@shared/types';
import { fetchBackfilled } from '../app/feedPaging';
import { useI18n } from '../i18n/I18nProvider';
import type { Route } from '../app/route';
import VerificationPanel from '../components/VerificationPanel';
import VideoCard from '../components/VideoCard';
import styles from './DiscoverPage.module.scss';

interface DiscoverPageProps {
  onOpenVideo: (video: VideoSummary) => void;
  onOpenCatalog: (route: Extract<Route, { kind: 'catalog' }>) => void;
}

const POPULAR_TARGET = 5; // one pinned row of five
const LATEST_TARGET = 14; // two rows of seven

/**
 * Discover: Popular pinned to a single row (no pagination control),
 * Latest backfilled to two full rows and extendable. Both respect the
 * hard filter via the client layer, backfilling past hidden cards.
 */
export default function DiscoverPage({ onOpenVideo, onOpenCatalog }: DiscoverPageProps) {
  const { t } = useI18n();
  const [popular, setPopular] = useState<VideoSummary[]>([]);
  const [latest, setLatest] = useState<VideoSummary[]>([]);
  const [loading, setLoading] = useState(true);
  const [loadingMore, setLoadingMore] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [verification, setVerification] = useState(false);
  const [latestExhausted, setLatestExhausted] = useState(false);
  const latestPageRef = useRef(0);
  const desktop = window.desktop;

  const fetchFeed = useCallback(
    async (feed: CatalogQuery['feed'], page: number) => {
      if (!desktop) throw new Error('Bridge unavailable');
      return desktop.api.getCatalog({ feed, page });
    },
    [desktop]
  );

  const load = useCallback(async () => {
    setLoading(true);
    setError(null);
    setVerification(false);
    try {
      const popularRes = await fetchBackfilled((p) => fetchFeed('most-popular', p), POPULAR_TARGET, {
        maxPages: 3,
      });
      if (popularRes.verificationRequired) {
        setVerification(true);
        return;
      }
      setPopular(popularRes.items);
      const latestRes = await fetchBackfilled((p) => fetchFeed('latest', p), LATEST_TARGET);
      if (latestRes.verificationRequired) {
        setVerification(true);
        return;
      }
      latestPageRef.current = latestRes.lastPage;
      setLatest(latestRes.items);
      setLatestExhausted(latestRes.exhausted);
    } catch (err) {
      setError(err instanceof Error ? err.message : String(err));
    } finally {
      setLoading(false);
    }
  }, [fetchFeed]);

  useEffect(() => {
    void load();
  }, [load]);

  async function loadMoreLatest(): Promise<void> {
    if (loadingMore || latestExhausted) return;
    setLoadingMore(true);
    try {
      const res = await fetchBackfilled((p) => fetchFeed('latest', p), LATEST_TARGET, {
        startPage: latestPageRef.current + 1,
      });
      latestPageRef.current = res.lastPage;
      setLatest((prev) => {
        const seen = new Set(prev.map((v) => v.id));
        return [...prev, ...res.items.filter((v) => !seen.has(v.id))];
      });
      setLatestExhausted(res.exhausted);
      if (res.verificationRequired) setVerification(true);
    } catch (err) {
      setError(err instanceof Error ? err.message : String(err));
    } finally {
      setLoadingMore(false);
    }
  }

  if (verification) {
    return (
      <section className={styles.page}>
        <VerificationPanel onRetry={() => void load()} />
      </section>
    );
  }

  return (
    <section className={styles.page}>
      <h1 className={styles.title}>{t('discover-title')}</h1>

      {error && (
        <div className={styles.status} role="alert">
          <p>{error}</p>
          <button type="button" className={styles.retryButton} onClick={() => void load()}>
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
                {!latestExhausted && (
                  <button
                    type="button"
                    className={styles.loadMore}
                    disabled={loadingMore}
                    onClick={() => void loadMoreLatest()}
                  >
                    {loadingMore ? t('common-loading') : t('common-loadMore')}
                  </button>
                )}
              </>
            )}
          </section>
        </>
      )}
    </section>
  );
}
