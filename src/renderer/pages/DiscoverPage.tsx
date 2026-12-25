import { useCallback, useEffect, useRef, useState } from 'react';
import { ArrowRight, Loader2 } from 'lucide-react';
import type { VideoSummary } from '@shared/types';
import { useI18n } from '../i18n/I18nProvider';
import type { Route } from '../app/route';
import { useGridColumns } from '../app/useGridColumns';
import VerificationPanel from '../components/VerificationPanel';
import VideoCard from '../components/VideoCard';
import styles from './DiscoverPage.module.scss';

interface DiscoverPageProps {
  onOpenVideo: (video: VideoSummary) => void;
  onOpenCatalog: (route: Extract<Route, { kind: 'catalog' }>) => void;
}

/**
 * Discover — single-page overview matching NH Reader: one dynamic
 * Popular rail (1 row desktop / 2 rows mobile) and one dynamic Latest
 * grid (4 rows), with View All links opening the paginated Catalog tab.
 */
export default function DiscoverPage({ onOpenVideo, onOpenCatalog }: DiscoverPageProps) {
  const { t } = useI18n();
  const { cols, pageSize, isMobile } = useGridColumns();
  const popularLimit = cols * (isMobile ? 2 : 1);
  const latestLimit = pageSize;
  const [popular, setPopular] = useState<VideoSummary[]>([]);
  const [latest, setLatest] = useState<VideoSummary[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [verification, setVerification] = useState(false);
  const reqIdRef = useRef(0);
  const desktop = window.desktop;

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
          page: 1,
          pageSize: latestLimit,
          forceRefresh: force,
        });
        if (reqId !== reqIdRef.current) return;
        if (latestRes.verificationRequired) {
          setVerification(true);
          return;
        }
        setLatest(latestRes.items.slice(0, latestLimit));
      } catch (err) {
        if (reqId !== reqIdRef.current) return;
        setError(err instanceof Error ? err.message : String(err));
      } finally {
        if (reqId === reqIdRef.current) setLoading(false);
      }
    },
    [desktop, popularLimit, latestLimit]
  );

  useEffect(() => {
    void load();
  }, [load]);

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
              <div className={styles.latestGrid}>
                {latest.map((video) => (
                  <VideoCard key={video.id} video={video} onOpen={onOpenVideo} />
                ))}
              </div>
            )}
          </section>
        </>
      )}
    </section>
  );
}
