import { useEffect, useMemo, useRef, useState } from 'react';
import {
  ArrowRight,
  ChevronLeft,
  ChevronRight,
  Clock,
  Database,
  Download,
  Eye,
  Flame,
  Heart,
  History,
  LayoutGrid,
  ListVideo,
  Play,
  Star,
  type LucideIcon,
} from 'lucide-react';
import type {
  CacheStats,
  DownloadTask,
  LibraryState,
  VideoSummary,
} from '@shared/types';
import { formatBytes, formatCount, formatDuration } from '@shared/format';
import { useGridColumns } from '../app/useGridColumns';
import { useI18n } from '../i18n/I18nProvider';
import type { LibraryTab, Route } from '../app/route';
import MirrorImage from '../components/MirrorImage';
import VideoCard from '../components/VideoCard';
import styles from './DashboardPage.module.scss';

interface DashboardPageProps {
  onOpenVideo: (videoId: number, url?: string) => void;
  onPlayOffline?: (videoId: number, url?: string) => void;
  onOpenLibraryTab: (tab: LibraryTab) => void;
  onOpenDiscover: () => void;
  onOpenCatalog: (route: Extract<Route, { kind: 'catalog' }>) => void;
  onOpenDownloads: () => void;
  onOpenSettings: () => void;
}

const ACTIVE_DOWNLOAD_STATUSES = new Set<DownloadTask['status']>(['downloading', 'queued', 'paused']);

function EmptyState({ icon: Icon, children }: { icon: LucideIcon; children: string }) {
  return (
    <div className={styles.emptyState}>
      <span className={styles.emptyIcon} aria-hidden="true">
        <Icon size={20} />
      </span>
      <p>{children}</p>
    </div>
  );
}

/**
 * Dashboard — purpose-built video player home screen matching the
 * org dashboard anatomy: header, auto-cycling Popular spotlight hero,
 * status bar underneath, Continue Watching carousel, asymmetric
 * edge-aligned widget row (Favourites wall beside stacked Downloads
 * and Up Next Queue), and a dynamic Latest rail.
 */
export default function DashboardPage({
  onOpenVideo,
  onPlayOffline,
  onOpenLibraryTab,
  onOpenDiscover,
  onOpenCatalog,
  onOpenDownloads,
  onOpenSettings,
}: DashboardPageProps) {
  const playOffline = onPlayOffline ?? onOpenVideo;
  const { t } = useI18n();
  const { cols: gridCols, isMobile: gridIsMobile } = useGridColumns();
  const [library, setLibrary] = useState<LibraryState | null>(null);
  const [downloads, setDownloads] = useState<DownloadTask[]>([]);
  const [cache, setCache] = useState<CacheStats | null>(null);
  const [popular, setPopular] = useState<VideoSummary[]>([]);
  const [latest, setLatest] = useState<VideoSummary[]>([]);
  const [heroIdx, setHeroIdx] = useState(0);
  const [heroPaused, setHeroPaused] = useState(false);

  useEffect(() => {
    const desktop = window.desktop;
    if (!desktop) return;
    let cancelled = false;

    void desktop.library
      .get()
      .then((v) => !cancelled && setLibrary(v))
      .catch(() => undefined);
    void desktop.downloads
      .list()
      .then((v) => !cancelled && setDownloads(v))
      .catch(() => undefined);
    void desktop.api
      .getCacheStats()
      .then((v) => !cancelled && setCache(v))
      .catch(() => undefined);
    void desktop.api
      .getFeedPage({ query: { feed: 'most-popular' }, page: 1, pageSize: 8 })
      .then((res) => {
        if (!cancelled && !res.verificationRequired) setPopular(res.items.slice(0, 8));
      })
      .catch(() => undefined);
    void desktop.api
      .getFeedPage({ query: { feed: 'latest' }, page: 1, pageSize: 16 })
      .then((res) => {
        if (!cancelled && !res.verificationRequired) setLatest(res.items);
      })
      .catch(() => undefined);

    const offDownloads = desktop.on.downloadProgress((tasks) => setDownloads(tasks));
    const offLibrary = desktop.on.libraryChanged((next) => setLibrary(next));
    return () => {
      cancelled = true;
      offDownloads();
      offLibrary();
    };
  }, []);

  // Popular spotlight auto-cycle (pauses on hover/focus/touch)
  const heroIndex = popular.length ? Math.min(heroIdx, popular.length - 1) : 0;
  const heroItem = popular[heroIndex] ?? null;

  useEffect(() => {
    if (heroPaused || popular.length <= 1) return undefined;
    const timer = setInterval(() => {
      setHeroIdx((prev) => (prev + 1) % popular.length);
    }, 6500);
    return () => clearInterval(timer);
  }, [heroPaused, popular.length]);

  const touchResumeRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  useEffect(
    () => () => {
      if (touchResumeRef.current) clearTimeout(touchResumeRef.current);
    },
    []
  );
  const pauseForTouch = () => {
    setHeroPaused(true);
    if (touchResumeRef.current) clearTimeout(touchResumeRef.current);
  };
  const resumeAfterTouch = () => {
    if (touchResumeRef.current) clearTimeout(touchResumeRef.current);
    touchResumeRef.current = setTimeout(() => setHeroPaused(false), 4000);
  };
  const stepHero = (dir: 1 | -1) => {
    if (popular.length <= 1) return;
    setHeroIdx((prev) => (prev + dir + popular.length) % popular.length);
  };

  const offline = library?.offline ?? [];
  const offlineBytes = useMemo(
    () => offline.reduce((sum, item) => sum + item.fileSizeBytes, 0),
    [offline]
  );
  const activeDownloads = useMemo(
    () => downloads.filter((task) => ACTIVE_DOWNLOAD_STATUSES.has(task.status)),
    [downloads]
  );
  const history = library?.history ?? [];
  const favourites = library?.localFavorites ?? [];
  const upNext = library?.queue ?? [];
  const latestCount = gridCols * (gridIsMobile ? 2 : 1);

  return (
    <section className={styles.page}>
      <div className={styles.header}>
        <div>
          <h1 className={styles.pageTitle}>{t('dashboard-title')}</h1>
          <p className={styles.subtitle}>{t('dashboard-subtitle')}</p>
        </div>
        <div className={styles.headerActions}>
          <button
            type="button"
            className={styles.secondaryButton}
            onClick={() => onOpenCatalog({ kind: 'catalog', feed: 'latest' })}
          >
            <LayoutGrid size={14} aria-hidden="true" /> {t('shell-nav-catalog')}
          </button>
          <button type="button" className={styles.primaryButton} onClick={onOpenDiscover}>
            {t('shell-nav-discover')} <ArrowRight size={14} aria-hidden="true" />
          </button>
        </div>
      </div>

      {/* ── Top Popular Spotlight Hero ─────────────────────────────────── */}
      {heroItem && (
        <section
          className={styles.popularHero}
          aria-label={t('discover-popular')}
          onMouseEnter={() => setHeroPaused(true)}
          onMouseLeave={() => setHeroPaused(false)}
          onFocus={() => setHeroPaused(true)}
          onBlur={() => setHeroPaused(false)}
          onTouchStart={pauseForTouch}
          onTouchEnd={resumeAfterTouch}
        >
          <button
            type="button"
            className={styles.popularHeroCard}
            data-testid="dashboard-popular-hero"
            onClick={() => onOpenVideo(heroItem.id, heroItem.url)}
          >
            <MirrorImage
              src={heroItem.thumbUrl}
              alt=""
              className={styles.popularHeroCover}
            />
            <span className={styles.popularHeroOverlay}>
              <span className={styles.popularHeroBadges}>
                <span className={styles.popularHeroBadge}>
                  <Flame size={12} aria-hidden="true" /> {t('discover-popular')}
                </span>
                {heroItem.isHd && <span className={styles.popularHeroHd}>HD</span>}
              </span>
              <span className={styles.popularHeroTitle}>{heroItem.title}</span>
              <span className={styles.popularHeroMeta}>
                {heroItem.durationText && <span>{heroItem.durationText}</span>}
                {heroItem.viewsText && (
                  <span>
                    <Eye size={12} aria-hidden="true" /> {t('video-views', { views: heroItem.viewsText })}
                  </span>
                )}
                {heroItem.ratingPct > 0 && (
                  <span>
                    <Star size={12} aria-hidden="true" /> {heroItem.ratingPct}%
                  </span>
                )}
                <span className={styles.popularHeroPlayCue}>
                  <Play size={12} fill="currentColor" aria-hidden="true" /> {t('player-play')}
                </span>
              </span>
            </span>
          </button>

          {popular.length > 1 && (
            <>
              <button
                type="button"
                className={`${styles.popularHeroNav} ${styles.popularHeroPrev}`}
                aria-label={t('common-previous')}
                onClick={() => stepHero(-1)}
              >
                <ChevronLeft size={18} aria-hidden="true" />
              </button>
              <button
                type="button"
                className={`${styles.popularHeroNav} ${styles.popularHeroNext}`}
                aria-label={t('common-next')}
                onClick={() => stepHero(1)}
              >
                <ChevronRight size={18} aria-hidden="true" />
              </button>
              <div className={styles.popularHeroDots} role="group" aria-label={t('discover-popular')}>
                {popular.map((item, idx) => (
                  <button
                    key={item.id}
                    type="button"
                    className={`${styles.popularHeroDot} ${idx === heroIndex ? styles.popularHeroDotActive : ''}`}
                    onClick={() => setHeroIdx(idx)}
                    aria-label={item.title}
                  />
                ))}
              </div>
            </>
          )}
        </section>
      )}

      {/* ── Status / Stats Bar directly under hero ─────────────────────── */}
      <section className={styles.stats}>
        <button
          type="button"
          className={styles.statCard}
          onClick={() => onOpenLibraryTab('favourites')}
        >
          <span className={styles.statIcon} aria-hidden="true">
            <Heart size={18} />
          </span>
          <span className={styles.statBody}>
            <strong>{formatCount(favourites.length)}</strong>
            <span>{t('library-tabFavourites')}</span>
          </span>
        </button>

        <button
          type="button"
          className={styles.statCard}
          onClick={() => onOpenLibraryTab('history')}
        >
          <span className={styles.statIcon} aria-hidden="true">
            <History size={18} />
          </span>
          <span className={styles.statBody}>
            <strong>{formatCount(history.length)}</strong>
            <span>{t('dashboard-statHistory')}</span>
          </span>
        </button>

        <button
          type="button"
          className={styles.statCard}
          onClick={() => onOpenLibraryTab('queue')}
        >
          <span className={styles.statIcon} aria-hidden="true">
            <ListVideo size={18} />
          </span>
          <span className={styles.statBody}>
            <strong>{formatCount(upNext.length)}</strong>
            <span>{t('dashboard-statQueue')}</span>
          </span>
        </button>

        <button type="button" className={styles.statCard} onClick={onOpenDownloads}>
          <span className={styles.statIcon} aria-hidden="true">
            <Download size={18} />
          </span>
          <span className={styles.statBody}>
            <strong>{formatCount(offline.length)}</strong>
            <span>
              {t('dashboard-downloadsTitle')}
              {offlineBytes > 0 ? ` · ${formatBytes(offlineBytes)}` : ''}
            </span>
          </span>
        </button>

        <button type="button" className={styles.statCard} onClick={onOpenSettings}>
          <span className={styles.statIcon} aria-hidden="true">
            <Database size={18} />
          </span>
          <span className={styles.statBody}>
            <strong>{cache ? formatCount(cache.entries) : '—'}</strong>
            <span>
              {t('dashboard-statCache')}
              {cache ? ` · ${formatBytes(cache.bytes)}` : ''}
            </span>
          </span>
        </button>
      </section>

      {/* ── Continue Watching Carousel (full-width edge-aligned) ───────── */}
      <section className={styles.widget} aria-label={t('dashboard-continueLabel')}>
        <div className={styles.widgetHead}>
          <h2>
            <Clock size={17} aria-hidden="true" /> {t('dashboard-continueTitle')}
          </h2>
          <button
            type="button"
            className={styles.linkButton}
            onClick={() => onOpenLibraryTab('history')}
          >
            {t('library-tabHistory')} <ArrowRight size={14} aria-hidden="true" />
          </button>
        </div>

        {history.length === 0 ? (
          <EmptyState icon={History}>{t('dashboard-continueEmpty')}</EmptyState>
        ) : (
          <div className={styles.resumeRail}>
            {history.slice(0, 8).map((entry) => {
              const pct =
                entry.durationSec > 0
                  ? Math.min(100, Math.round((entry.positionSec / entry.durationSec) * 100))
                  : 0;
              return (
                <button
                  key={entry.videoId}
                  type="button"
                  className={styles.resumeCard}
                  onClick={() => onOpenVideo(entry.videoId, entry.url)}
                >
                  <span className={styles.resumeArt}>
                    <MirrorImage
                      src={entry.thumbUrl}
                      alt=""
                      className={styles.resumeThumb}
                    />
                    <span className={styles.playOverlay} aria-hidden="true">
                      <Play size={18} fill="currentColor" />
                    </span>
                    <span className={styles.resumeProgressOverlay} aria-hidden="true">
                      <span className={styles.progressBar} style={{ width: `${pct}%` }} />
                    </span>
                  </span>
                  <span className={styles.resumeMeta}>
                    <strong>{entry.title}</strong>
                    <span>
                      {t('dashboard-ofDuration', {
                        position: formatDuration(entry.positionSec),
                        duration: formatDuration(entry.durationSec),
                      })}
                      {entry.durationSec > entry.positionSec
                        ? t('dashboard-timeLeft', {
                            time: formatDuration(entry.durationSec - entry.positionSec),
                          })
                        : ''}
                    </span>
                  </span>
                </button>
              );
            })}
          </div>
        )}
      </section>

      {/* ── Asymmetric Multi-Width Edge-Aligned Split (7fr / 5fr) ──────── */}
      <div className={styles.dashCols}>
        {/* Wide left column: Favourites video cover wall */}
        <section className={styles.widget} aria-label={t('library-tabFavourites')}>
          <div className={styles.widgetHead}>
            <h2>
              <Heart size={17} aria-hidden="true" /> {t('library-tabFavourites')}
            </h2>
            <button
              type="button"
              className={styles.linkButton}
              onClick={() => onOpenLibraryTab('favourites')}
            >
              {t('common-viewAll')} <ArrowRight size={14} aria-hidden="true" />
            </button>
          </div>
          {favourites.length === 0 ? (
            <EmptyState icon={Heart}>{t('library-noLocalFavourites')}</EmptyState>
          ) : (
            <div className={styles.favGrid}>
              {favourites.slice(0, 6).map((fav) => (
                <button
                  key={fav.videoId}
                  type="button"
                  className={styles.favTile}
                  onClick={() => onOpenVideo(fav.videoId, fav.url)}
                >
                  <span className={styles.favArt}>
                    <MirrorImage src={fav.thumbUrl} alt="" />
                    <span className={styles.playOverlay} aria-hidden="true">
                      <Play size={16} fill="currentColor" />
                    </span>
                  </span>
                  <strong>{fav.title}</strong>
                </button>
              ))}
            </div>
          )}
        </section>

        {/* Stacked narrow sidebar: Downloads over Up Next Queue */}
        <div className={styles.sideStack}>
          <section className={styles.widget} aria-label={t('dashboard-downloadsLabel')}>
            <div className={styles.widgetHead}>
              <h2>
                <Download size={17} aria-hidden="true" />{' '}
                {activeDownloads.length > 0
                  ? t('dashboard-statActiveDownloads')
                  : t('dashboard-downloadsTitle')}
              </h2>
              <button type="button" className={styles.linkButton} onClick={onOpenDownloads}>
                {t('common-viewAll')} <ArrowRight size={14} aria-hidden="true" />
              </button>
            </div>
            {activeDownloads.length > 0 ? (
              <div className={styles.miniList}>
                {activeDownloads.slice(0, 4).map((task) => {
                  const pct =
                    task.totalBytes > 0
                      ? Math.min(100, Math.round((task.receivedBytes / task.totalBytes) * 100))
                      : 0;
                  return (
                    <button
                      key={task.id}
                      type="button"
                      className={styles.miniRow}
                      onClick={onOpenDownloads}
                    >
                      <MirrorImage src={task.thumbUrl} alt="" className={styles.rowThumb} />
                      <span className={styles.meta}>
                        <strong>{task.title}</strong>
                        <span>{t('dashboard-downloadProgress', { status: task.status, pct })}</span>
                        <span className={styles.progressTrack} aria-hidden="true">
                          <span className={styles.progressBar} style={{ width: `${pct}%` }} />
                        </span>
                      </span>
                    </button>
                  );
                })}
              </div>
            ) : offline.length === 0 ? (
              <EmptyState icon={Download}>{t('dashboard-downloadsEmpty')}</EmptyState>
            ) : (
              <div className={styles.miniList}>
                {offline.slice(0, 4).map((item) => (
                  <button
                    key={item.videoId}
                    type="button"
                    className={styles.miniRow}
                    onClick={() => playOffline(item.videoId, item.pageUrl)}
                  >
                    <MirrorImage src={item.posterUrl} alt="" className={styles.rowThumb} />
                    <span className={styles.meta}>
                      <strong>{item.title}</strong>
                      <span>
                        {item.qualityLabel ? `${item.qualityLabel} · ` : ''}
                        {formatBytes(item.fileSizeBytes)}
                      </span>
                    </span>
                    <ArrowRight size={15} aria-hidden="true" className={styles.rowChevron} />
                  </button>
                ))}
              </div>
            )}
          </section>

          <section className={styles.widget} aria-label={t('dashboard-upNextLabel')}>
            <div className={styles.widgetHead}>
              <h2>
                <ListVideo size={17} aria-hidden="true" /> {t('dashboard-upNextTitle')}
              </h2>
              <button
                type="button"
                className={styles.linkButton}
                onClick={() => onOpenLibraryTab('queue')}
              >
                {t('common-viewAll')} <ArrowRight size={14} aria-hidden="true" />
              </button>
            </div>
            {upNext.length === 0 ? (
              <EmptyState icon={ListVideo}>{t('dashboard-upNextEmpty')}</EmptyState>
            ) : (
              <div className={styles.miniList}>
                {upNext.slice(0, 4).map((item, idx) => (
                  <button
                    key={item.videoId}
                    type="button"
                    className={styles.miniRow}
                    onClick={() => onOpenVideo(item.videoId, item.url)}
                  >
                    <span className={styles.queueIndex}>{idx + 1}</span>
                    <MirrorImage src={item.thumbUrl} alt="" className={styles.rowThumb} />
                    <span className={styles.meta}>
                      <strong>{item.title}</strong>
                      <span>{item.durationText}</span>
                    </span>
                    <ArrowRight size={15} aria-hidden="true" className={styles.rowChevron} />
                  </button>
                ))}
              </div>
            )}
          </section>
        </div>
      </div>

      {/* ── Latest Videos Dynamic Single-Row Rail ──────────────────────── */}
      {latest.length > 0 && (
        <section className={styles.widget} aria-label={t('discover-latest')}>
          <div className={styles.widgetHead}>
            <h2>
              <Clock size={17} aria-hidden="true" /> {t('discover-latest')}
            </h2>
            <button
              type="button"
              className={styles.linkButton}
              onClick={() => onOpenCatalog({ kind: 'catalog', feed: 'latest' })}
            >
              {t('common-viewAll')} <ArrowRight size={14} aria-hidden="true" />
            </button>
          </div>
          <div className={styles.latestRow}>
            {latest.slice(0, latestCount).map((video) => (
              <VideoCard key={video.id} video={video} onOpen={(v) => onOpenVideo(v.id, v.url)} />
            ))}
          </div>
        </section>
      )}
    </section>
  );
}
