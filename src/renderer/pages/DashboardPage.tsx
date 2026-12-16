import { useEffect, useState } from 'react';
import {
  ArrowRight,
  Clock3,
  Database,
  Download,
  FolderDown,
  Heart,
  History,
  ListVideo,
  Play,
  Shield,
  type LucideIcon,
} from 'lucide-react';
import type {
  AdShieldStats,
  CacheStats,
  DownloadTask,
  LibraryState,
} from '@shared/types';
import { formatBytes, formatCount, formatDuration } from '@shared/format';
import { useI18n } from '../i18n/I18nProvider';
import type { LibraryTab } from '../app/route';
import MirrorImage from '../components/MirrorImage';
import styles from './DashboardPage.module.scss';

interface DashboardPageProps {
  onOpenVideo: (videoId: number, url?: string) => void;
  onOpenLibraryTab: (tab: LibraryTab) => void;
}

/**
 * Dashboard — media-player home screen.
 *
 * Layout follows the proven reader-app pattern (clickable stat cards,
 * purpose-sized panels on a 6-column grid with fixed minimum slot
 * heights, panel headers with View-all links, empty states that hold
 * their slot) with media-player surfaces adapted from Plex/Jellyfin
 * home screens: a hero resume banner, then wide 16:9 Continue Watching
 * tiles with play overlay + progress (Plex On Deck pattern), a distinct
 * Up Next rail (Jellyfin separation of resume vs next-up), downloads,
 * and recent offline. All data is local/bridge state (works
 * signed-out) and stays live via push events.
 */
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

function StatCard({
  icon: Icon,
  label,
  value,
  sub,
  onClick,
}: {
  icon: LucideIcon;
  label: string;
  value: string;
  sub?: string;
  onClick?: () => void;
}) {
  const body = (
    <>
      <span className={styles.statIcon} aria-hidden="true">
        <Icon size={18} />
      </span>
      <span className={styles.statBody}>
        <strong>{value}</strong>
        <span>{label}</span>
        {sub && <span className={styles.statSub}>{sub}</span>}
      </span>
    </>
  );
  if (!onClick) return <div className={styles.statCard}>{body}</div>;
  return (
    <button type="button" className={styles.statCard} onClick={onClick}>
      {body}
    </button>
  );
}

export default function DashboardPage({ onOpenVideo, onOpenLibraryTab }: DashboardPageProps) {
  const { t } = useI18n();
  const [library, setLibrary] = useState<LibraryState | null>(null);
  const [downloads, setDownloads] = useState<DownloadTask[]>([]);
  const [shield, setShield] = useState<AdShieldStats | null>(null);
  const [cache, setCache] = useState<CacheStats | null>(null);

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
    void desktop.adshield
      .getStats()
      .then((v) => !cancelled && setShield(v))
      .catch(() => undefined);
    void desktop.api
      .getCacheStats()
      .then((v) => !cancelled && setCache(v))
      .catch(() => undefined);

    const offDownloads = desktop.on.downloadProgress((tasks) => setDownloads(tasks));
    const offShield = desktop.on.adshieldUpdated((next) => setShield(next));
    const offLibrary = desktop.on.libraryChanged((next) => setLibrary(next));
    return () => {
      cancelled = true;
      offDownloads();
      offShield();
      offLibrary();
    };
  }, []);

  const offline = library?.offline ?? [];
  const offlineBytes = offline.reduce((sum, i) => sum + i.fileSizeBytes, 0);
  const activeDownloads = downloads.filter(
    (t) => t.status === 'downloading' || t.status === 'queued' || t.status === 'paused'
  );
  const recentDownloads = downloads.filter((t) => t.status === 'completed').slice(0, 3);
  const blockedTotal = shield
    ? shield.blockedRequests + shield.blockedPopups + shield.blockedNavigations
    : 0;
  const continueWatching = (library?.history ?? []).slice(0, 6);
  const hero = continueWatching[0] ?? null;
  const upNext = (library?.queue ?? []).slice(0, 5);

  const panelHeader = (title: React.ReactNode, tab: LibraryTab) => (
    <div className={styles.panelHeader}>
      <h2>{title}</h2>
      <button type="button" className={styles.linkButton} onClick={() => onOpenLibraryTab(tab)}>
        {t('common-viewAll')} <ArrowRight size={13} aria-hidden />
      </button>
    </div>
  );

  return (
    <section className={styles.page}>
      <header>
        <h1 className={styles.pageTitle}>{t('dashboard-title')}</h1>
        <p className={styles.subtitle}>{t('dashboard-subtitle')}</p>
      </header>

      {hero && (
        <section className={styles.hero} aria-label={t('dashboard-heroLabel')}>
          <MirrorImage src={hero.thumbUrl} alt="" className={styles.heroArt} />
          <div className={styles.heroShade} aria-hidden="true" />
          <div className={styles.heroBody}>
            <p className={styles.heroKicker}>{t('dashboard-continueKicker')}</p>
            <h2 className={styles.heroTitle}>{hero.title}</h2>
            <p className={styles.heroMeta}>
              {t('dashboard-ofDuration', {
                position: formatDuration(hero.positionSec),
                duration: formatDuration(hero.durationSec),
              })}
              {hero.durationSec > hero.positionSec
                ? t('dashboard-timeLeft', { time: formatDuration(hero.durationSec - hero.positionSec) })
                : ''}
            </p>
            <button
              type="button"
              className={styles.heroPlay}
              onClick={() => onOpenVideo(hero.videoId, hero.url)}
            >
              <Play size={16} aria-hidden fill="currentColor" /> {t('dashboard-resume')}
            </button>
          </div>
        </section>
      )}

      <div className={styles.stats}>
        <StatCard
          icon={Heart}
          label={t('dashboard-statFavourites')}
          value={formatCount(library?.localFavorites.length ?? 0)}
          onClick={() => onOpenLibraryTab('favourites')}
        />
        <StatCard
          icon={History}
          label={t('dashboard-statHistory')}
          value={formatCount(library?.history.length ?? 0)}
          onClick={() => onOpenLibraryTab('history')}
        />
        <StatCard
          icon={ListVideo}
          label={t('dashboard-statQueue')}
          value={formatCount(library?.queue.length ?? 0)}
          onClick={() => onOpenLibraryTab('queue')}
        />
        <StatCard
          icon={FolderDown}
          label={t('dashboard-statOffline')}
          value={formatCount(offline.length)}
          sub={offlineBytes > 0 ? formatBytes(offlineBytes) : undefined}
          onClick={() => onOpenLibraryTab('offline')}
        />
        <StatCard
          icon={Download}
          label={t('dashboard-statActiveDownloads')}
          value={formatCount(activeDownloads.length)}
          onClick={() => onOpenLibraryTab('downloads')}
        />
        <StatCard
          icon={Shield}
          label={t('dashboard-statAdshieldBlocks')}
          value={formatCount(blockedTotal)}
          sub={shield ? (shield.enabled ? t('dashboard-statAdshieldReady') : t('dashboard-statAdshieldOff')) : undefined}
        />
        <StatCard
          icon={Database}
          label={t('dashboard-statCache')}
          value={formatCount(cache?.entries ?? 0)}
          sub={cache ? formatBytes(cache.bytes) : undefined}
        />
      </div>

      <div className={styles.split}>
        <section className={`${styles.panel} ${styles.panelContinue}`} aria-label={t('dashboard-continueLabel')}>
          {panelHeader(
            <>
              <Clock3 size={16} aria-hidden /> {t('dashboard-continueTitle')}
            </>,
            'history'
          )}
          {continueWatching.length === 0 ? (
            <EmptyState icon={History}>{t('dashboard-continueEmpty')}</EmptyState>
          ) : (
            <div className={styles.continueGrid}>
              {continueWatching.map((entry) => {
                const pct =
                  entry.durationSec > 0
                    ? Math.min(100, Math.round((entry.positionSec / entry.durationSec) * 100))
                    : 0;
                return (
                  <button
                    key={entry.videoId}
                    type="button"
                    className={styles.resumeTile}
                    onClick={() => onOpenVideo(entry.videoId, entry.url)}
                  >
                    <span className={styles.tileArt}>
                      <MirrorImage src={entry.thumbUrl} alt={entry.title} className={styles.tileThumb} />
                      <span className={styles.playBadge} aria-hidden="true">
                        <Play size={18} fill="currentColor" />
                      </span>
                      <span className={styles.progressTrack} aria-hidden="true">
                        <span className={styles.progressBar} style={{ width: `${pct}%` }} />
                      </span>
                    </span>
                    <span className={styles.tileTitle}>{entry.title}</span>
                    <span className={styles.tileSub}>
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
                  </button>
                );
              })}
            </div>
          )}
        </section>

        <section className={`${styles.panel} ${styles.panelNext}`} aria-label={t('dashboard-upNextLabel')}>
          {panelHeader(
            <>
              <ListVideo size={16} aria-hidden /> {t('dashboard-upNextTitle')}
            </>,
            'queue'
          )}
          {upNext.length === 0 ? (
            <EmptyState icon={ListVideo}>{t('dashboard-upNextEmpty')}</EmptyState>
          ) : (
            <ol className={styles.rows}>
              {upNext.map((item, idx) => (
                <li key={item.videoId}>
                  <button
                    type="button"
                    className={styles.row}
                    onClick={() => onOpenVideo(item.videoId, item.url)}
                  >
                    <span className={styles.queueIndex}>{idx + 1}</span>
                    <MirrorImage src={item.thumbUrl} alt={item.title} className={styles.queueThumb} />
                    <span className={styles.rowMeta}>
                      <strong>{item.title}</strong>
                      <span>{item.durationText}</span>
                    </span>
                  </button>
                </li>
              ))}
            </ol>
          )}
        </section>

        <section className={`${styles.panel} ${styles.panelDownloads}`} aria-label={t('dashboard-downloadsLabel')}>
          {panelHeader(
            <>
              <Download size={16} aria-hidden /> {t('dashboard-downloadsTitle')}
            </>,
            'downloads'
          )}
          {activeDownloads.length === 0 && recentDownloads.length === 0 ? (
            <EmptyState icon={Download}>{t('dashboard-downloadsEmpty')}</EmptyState>
          ) : (
            <ul className={styles.rows}>
              {[...activeDownloads.slice(0, 3), ...recentDownloads].map((task) => {
                const pct =
                  task.totalBytes > 0
                    ? Math.min(100, Math.round((task.receivedBytes / task.totalBytes) * 100))
                    : 0;
                return (
                  <li key={task.id}>
                    <button
                      type="button"
                      className={styles.row}
                      onClick={() => onOpenVideo(task.videoId, task.pageUrl)}
                    >
                      <span className={styles.rowMeta}>
                        <strong>{task.title}</strong>
                        <span>
                          {task.status === 'completed'
                            ? t('dashboard-downloadDone', { size: formatBytes(task.receivedBytes) })
                            : t('dashboard-downloadProgress', { status: task.status, pct })}
                        </span>
                        <span className={styles.progressTrack} aria-hidden="true">
                          <span className={styles.progressBar} style={{ width: `${pct}%` }} />
                        </span>
                      </span>
                    </button>
                  </li>
                );
              })}
            </ul>
          )}
        </section>

        <section className={`${styles.panel} ${styles.panelOffline}`} aria-label={t('dashboard-offlineLabel')}>
          {panelHeader(
            <>
              <FolderDown size={16} aria-hidden /> {t('dashboard-offlineTitle')}
            </>,
            'offline'
          )}
          {offline.length === 0 ? (
            <EmptyState icon={FolderDown}>{t('dashboard-offlineEmpty')}</EmptyState>
          ) : (
            <div className={styles.offlineGrid}>
              {offline.slice(0, 4).map((item) => (
                <button
                  key={item.videoId}
                  type="button"
                  className={styles.offlineCard}
                  onClick={() => onOpenVideo(item.videoId, item.pageUrl)}
                >
                  <MirrorImage src={item.posterUrl} alt={item.title} className={styles.offlineThumb} />
                  <span className={styles.offlineTitle}>{item.title}</span>
                  <span className={styles.cardSub}>
                    {item.qualityLabel} · {formatBytes(item.fileSizeBytes)}
                  </span>
                </button>
              ))}
            </div>
          )}
        </section>
      </div>
    </section>
  );
}
