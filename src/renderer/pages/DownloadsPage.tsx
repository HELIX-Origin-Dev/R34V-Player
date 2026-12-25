import { useEffect, useMemo, useState } from 'react';
import {
  Activity,
  AlertTriangle,
  CheckCircle2,
  Download,
  FolderDown,
  HardDrive,
  Pause,
  Play,
  RotateCcw,
  X,
} from 'lucide-react';
import type { DownloadTask, LibraryState } from '@shared/types';
import { formatBytes, formatDuration } from '@shared/format';
import { useGridColumns } from '../app/useGridColumns';
import { useI18n } from '../i18n/I18nProvider';
import MirrorImage from '../components/MirrorImage';
import { PaginationPortal } from '../components/PaginationPortal';
import styles from './LibraryPage.module.scss';

type DownloadFilter = 'all' | 'active' | 'completed' | 'failed';

function progressPct(received: number, total: number): number {
  return total > 0 ? Math.min(100, Math.round((received / total) * 100)) : 0;
}

interface DownloadsPageProps {
  onOpenVideo: (videoId: number, url?: string) => void;
  onPlayOffline?: (videoId: number, url?: string) => void;
}

/**
 * Downloads — download management & statistics hub:
 * aggregate metrics (active jobs, live throughput, completed count,
 * offline storage used, failed jobs), filter tabs, bulk queue controls
 * (Pause all / Resume all / Retry failed / Clear finished), and a
 * Modern-XP card grid with preview thumbnails & per-job tracking.
 */
export default function DownloadsPage({ onOpenVideo, onPlayOffline }: DownloadsPageProps) {
  const playOffline = onPlayOffline ?? onOpenVideo;
  const { t } = useI18n();
  const { pageSize } = useGridColumns();
  const [tasks, setTasks] = useState<DownloadTask[]>([]);
  const [library, setLibrary] = useState<LibraryState | null>(null);
  const [filter, setFilter] = useState<DownloadFilter>('all');
  const [page, setPage] = useState(1);
  const desktop = window.desktop;

  useEffect(() => {
    setPage(1);
  }, [filter]);

  useEffect(() => {
    if (!desktop) return;
    let cancelled = false;
    void desktop.downloads
      .list()
      .then((taskList) => {
        if (!cancelled) setTasks(taskList);
      })
      .catch(() => undefined);
    void desktop.library
      .get()
      .then((lib) => {
        if (!cancelled) setLibrary(lib);
      })
      .catch(() => undefined);
    const offDownloads = desktop.on.downloadProgress((next) => setTasks(next));
    const offLibrary = desktop.on.libraryChanged((next) => setLibrary(next));
    return () => {
      cancelled = true;
      offDownloads();
      offLibrary();
    };
  }, [desktop]);

  const stats = useMemo(() => {
    let active = 0;
    let downloading = 0;
    let paused = 0;
    let completed = 0;
    let failed = 0;
    let speedBps = 0;
    for (const task of tasks) {
      if (task.status === 'downloading') {
        active++;
        downloading++;
        speedBps += task.speedBps || 0;
      } else if (task.status === 'queued') {
        active++;
      } else if (task.status === 'paused') {
        active++;
        paused++;
      } else if (task.status === 'completed') {
        completed++;
      } else if (task.status === 'failed' || task.status === 'cancelled') {
        failed++;
      }
    }
    const offlineBytes = (library?.offline ?? []).reduce((sum, item) => sum + item.fileSizeBytes, 0);
    return { active, downloading, paused, completed, failed, speedBps, offlineBytes };
  }, [tasks, library]);

  const visibleTasks = useMemo(() => {
    if (filter === 'active') {
      return tasks.filter(
        (task) => task.status === 'downloading' || task.status === 'queued' || task.status === 'paused'
      );
    }
    if (filter === 'completed') return tasks.filter((task) => task.status === 'completed');
    if (filter === 'failed') {
      return tasks.filter((task) => task.status === 'failed' || task.status === 'cancelled');
    }
    return tasks;
  }, [tasks, filter]);

  async function pauseAll(): Promise<void> {
    if (!desktop) return;
    const targets = tasks.filter((task) => task.status === 'downloading');
    for (const task of targets) {
      await desktop.downloads.pause(task.id).catch(() => undefined);
    }
  }

  async function resumeAll(): Promise<void> {
    if (!desktop) return;
    const targets = tasks.filter((task) => task.status === 'paused');
    for (const task of targets) {
      await desktop.downloads.resume(task.id).catch(() => undefined);
    }
  }

  async function retryFailed(): Promise<void> {
    if (!desktop) return;
    const targets = tasks.filter((task) => task.status === 'failed' || task.status === 'cancelled');
    for (const task of targets) {
      await desktop.downloads.retry(task.id).catch(() => undefined);
    }
  }

  return (
    <section className={styles.page}>
      <h1 className={styles.title}>{t('library-downloads')}</h1>

      <div className={styles.downloadStatsGrid}>
        <div className={styles.downloadStatCard}>
          <span className={styles.downloadStatIcon} aria-hidden>
            <Download size={17} />
          </span>
          <span className={styles.downloadStatBody}>
            <strong>{stats.active}</strong>
            <span>{t('downloads-statActive')}</span>
          </span>
        </div>
        <div className={styles.downloadStatCard}>
          <span className={styles.downloadStatIcon} aria-hidden>
            <Activity size={17} />
          </span>
          <span className={styles.downloadStatBody}>
            <strong>{stats.speedBps > 0 ? `${formatBytes(stats.speedBps)}/s` : '0 B/s'}</strong>
            <span>{t('downloads-statSpeed')}</span>
          </span>
        </div>
        <div className={styles.downloadStatCard}>
          <span className={styles.downloadStatIcon} aria-hidden>
            <CheckCircle2 size={17} />
          </span>
          <span className={styles.downloadStatBody}>
            <strong>{stats.completed}</strong>
            <span>{t('downloads-statCompleted')}</span>
          </span>
        </div>
        <div className={styles.downloadStatCard}>
          <span className={styles.downloadStatIcon} aria-hidden>
            <HardDrive size={17} />
          </span>
          <span className={styles.downloadStatBody}>
            <strong>{formatBytes(stats.offlineBytes)}</strong>
            <span>{t('downloads-statStorage')}</span>
          </span>
        </div>
        <div className={styles.downloadStatCard}>
          <span className={styles.downloadStatIcon} aria-hidden>
            <AlertTriangle size={17} />
          </span>
          <span className={styles.downloadStatBody}>
            <strong>{stats.failed}</strong>
            <span>{t('downloads-statFailed')}</span>
          </span>
        </div>
      </div>

      <div className={styles.section}>
        <div className={styles.downloadToolbar}>
          <div className={styles.tabs} role="tablist" aria-label={t('library-downloads')}>
            {(
              [
                ['all', t('downloads-filterAll', { count: tasks.length })],
                ['active', t('downloads-filterActive', { count: stats.active })],
                ['completed', t('downloads-filterCompleted', { count: stats.completed })],
                ['failed', t('downloads-filterFailed', { count: stats.failed })],
              ] as const
            ).map(([id, label]) => (
              <button
                key={id}
                type="button"
                role="tab"
                aria-selected={filter === id}
                className={filter === id ? styles.tabActive : styles.tab}
                onClick={() => setFilter(id)}
              >
                {label}
              </button>
            ))}
          </div>
          <div className={styles.downloadBulkActions}>
            {stats.downloading > 0 && (
              <button type="button" className={styles.textButton} onClick={() => void pauseAll()}>
                {t('downloads-pauseAll')}
              </button>
            )}
            {stats.paused > 0 && (
              <button type="button" className={styles.textButton} onClick={() => void resumeAll()}>
                {t('downloads-resumeAll')}
              </button>
            )}
            {stats.failed > 0 && (
              <button type="button" className={styles.textButton} onClick={() => void retryFailed()}>
                {t('downloads-retryFailed')}
              </button>
            )}
            {stats.completed > 0 && (
              <button
                type="button"
                className={styles.textButton}
                onClick={() => void desktop?.downloads.clearFinished().catch(() => undefined)}
              >
                {t('library-clearFinished')}
              </button>
            )}
          </div>
        </div>

        {tasks.length === 0 ? (
          <p className={styles.empty}>{t('library-noDownloads')}</p>
        ) : visibleTasks.length === 0 ? (
          <p className={styles.empty}>{t('downloads-filterEmpty')}</p>
        ) : (
          <>
            <div className={styles.grid}>
              {visibleTasks
                .slice((Math.min(page, Math.max(1, Math.ceil(visibleTasks.length / pageSize))) - 1) * pageSize, Math.min(page, Math.max(1, Math.ceil(visibleTasks.length / pageSize))) * pageSize)
                .map((task) => (
                  <DownloadCard
                    key={task.id}
                    task={task}
                    onOpenVideo={onOpenVideo}
                    onPlayOffline={playOffline}
                  />
                ))}
            </div>
            {visibleTasks.length > pageSize && (
              <PaginationPortal
                page={Math.min(page, Math.ceil(visibleTasks.length / pageSize))}
                totalPages={Math.ceil(visibleTasks.length / pageSize)}
                hasPrev={page > 1}
                hasNext={page < Math.ceil(visibleTasks.length / pageSize)}
                onChange={setPage}
              />
            )}
          </>
        )}
      </div>
    </section>
  );
}

function DownloadCard({
  task,
  onOpenVideo,
  onPlayOffline,
}: {
  task: DownloadTask;
  onOpenVideo: (videoId: number, url?: string) => void;
  onPlayOffline: (videoId: number, url?: string) => void;
}) {
  const { t } = useI18n();
  const desktop = window.desktop;
  const pct = progressPct(task.receivedBytes, task.totalBytes);
  const act = (fn: (id: string) => Promise<unknown>) => () => void fn(task.id).catch(() => undefined);
  const openTarget = () =>
    task.status === 'completed'
      ? onPlayOffline(task.videoId, task.pageUrl)
      : onOpenVideo(task.videoId, task.pageUrl);
  const posterSrc =
    task.status === 'completed' ? `r34v-media://poster/${task.videoId}` : task.thumbUrl;
  const isActive =
    task.status === 'downloading' || task.status === 'queued' || task.status === 'paused';
  const sizeLabel =
    task.totalBytes > 0
      ? task.status === 'completed'
        ? formatBytes(task.totalBytes)
        : `${formatBytes(task.receivedBytes)} / ${formatBytes(task.totalBytes)}`
      : task.receivedBytes > 0
        ? formatBytes(task.receivedBytes)
        : '';

  return (
    <article className={styles.downloadCard}>
      <button
        type="button"
        className={styles.downloadCardOpen}
        onClick={openTarget}
        aria-label={task.title}
      >
        <span className={styles.downloadThumbWrap}>
          <MirrorImage
            src={posterSrc}
            fallbackSrc={task.thumbUrl}
            alt={task.title}
            className={styles.downloadThumb}
          />
          {task.qualityLabel && <span className={styles.downloadBadge}>{task.qualityLabel}</span>}
          <span className={styles.downloadStatusBadge} data-status={task.status}>
            {task.status === 'downloading' && task.totalBytes > 0 ? `${pct}%` : task.status}
          </span>
          {isActive && (
            <span className={styles.downloadProgressOverlay} aria-hidden>
              <span className={styles.progressBar} style={{ width: `${pct}%` }} />
            </span>
          )}
        </span>
        <span className={styles.downloadBody}>
          <span className={styles.downloadTitle}>{task.title}</span>
          {sizeLabel && <span className={styles.downloadStats}>{sizeLabel}</span>}
          <span className={styles.downloadMeta}>
            {task.status === 'downloading' && task.speedBps > 0
              ? `${formatBytes(task.speedBps)}/s${task.totalBytes > 0 ? t('library-downloadEta', { pct, eta: formatDuration(task.etaSeconds) }) : ''}`
              : task.status === 'failed' && task.error
                ? task.error
                : task.status}
          </span>
          {isActive && (
            <span className={styles.progressTrackStatic} aria-hidden>
              <span className={styles.progressBar} style={{ width: `${pct}%` }} />
            </span>
          )}
        </span>
      </button>
      <div className={styles.downloadCardFooter}>
        {task.status === 'downloading' && (
          <button
            type="button"
            className={styles.iconButton}
            aria-label={t('library-pauseDownload')}
            title={t('library-pauseDownload')}
            onClick={act((id) => desktop!.downloads.pause(id))}
          >
            <Pause size={15} aria-hidden />
          </button>
        )}
        {task.status === 'paused' && (
          <button
            type="button"
            className={styles.iconButton}
            aria-label={t('library-resumeDownload')}
            title={t('library-resumeDownload')}
            onClick={act((id) => desktop!.downloads.resume(id))}
          >
            <Play size={15} aria-hidden />
          </button>
        )}
        {(task.status === 'failed' || task.status === 'cancelled') && (
          <button
            type="button"
            className={styles.iconButton}
            aria-label={t('library-retryDownload')}
            title={t('library-retryDownload')}
            onClick={act((id) => desktop!.downloads.retry(id))}
          >
            <RotateCcw size={15} aria-hidden />
          </button>
        )}
        {(task.status === 'queued' || task.status === 'downloading' || task.status === 'paused') && (
          <button
            type="button"
            className={styles.iconButton}
            aria-label={t('library-cancelDownload')}
            title={t('library-cancelDownload')}
            onClick={act((id) => desktop!.downloads.cancel(id))}
          >
            <X size={15} aria-hidden />
          </button>
        )}
        {task.status === 'completed' && (
          <>
            <button
              type="button"
              className={styles.iconButton}
              aria-label={t('player-play')}
              title={t('player-play')}
              onClick={() => onPlayOffline(task.videoId, task.pageUrl)}
            >
              <Play size={15} aria-hidden />
            </button>
            <button
              type="button"
              className={styles.iconButton}
              aria-label={t('library-revealFile')}
              title={t('library-revealFile')}
              onClick={act((id) => desktop!.downloads.openFolder(id))}
            >
              <FolderDown size={15} aria-hidden />
            </button>
          </>
        )}
      </div>
    </article>
  );
}
