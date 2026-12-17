import { useEffect, useState } from 'react';
import { FolderDown, Pause, Play, RotateCcw, X } from 'lucide-react';
import type { DownloadTask } from '@shared/types';
import { formatBytes, formatDuration } from '@shared/format';
import { useI18n } from '../i18n/I18nProvider';
import MirrorImage from '../components/MirrorImage';
import styles from './LibraryPage.module.scss';

function progressPct(received: number, total: number): number {
  return total > 0 ? Math.min(100, Math.round((received / total) * 100)) : 0;
}

interface DownloadsPageProps {
  onOpenVideo: (videoId: number, url?: string) => void;
}

/**
 * Downloads — the standalone downloads destination (org page set):
 * live queue jobs with progress/speed/ETA and per-job actions, plus
 * clear-finished. Extracted from the old Library downloads tab;
 * Library keeps Favourites/History/Queue/Offline.
 */
export default function DownloadsPage({ onOpenVideo }: DownloadsPageProps) {
  const { t } = useI18n();
  const [tasks, setTasks] = useState<DownloadTask[]>([]);
  const desktop = window.desktop;

  useEffect(() => {
    if (!desktop) return;
    let cancelled = false;
    void desktop.downloads
      .list()
      .then((taskList) => {
        if (!cancelled) setTasks(taskList);
      })
      .catch(() => undefined);
    const offDownloads = desktop.on.downloadProgress((next) => setTasks(next));
    return () => {
      cancelled = true;
      offDownloads();
    };
  }, [desktop]);

  return (
    <section className={styles.page}>
      <h1 className={styles.title}>{t('library-downloads')}</h1>

      <div className={styles.section}>
        <div className={styles.sectionHeader}>
          <h2>{t('library-downloads')}</h2>
          <button
            type="button"
            className={styles.textButton}
            onClick={() => void desktop?.downloads.clearFinished().catch(() => undefined)}
          >
            {t('library-clearFinished')}
          </button>
        </div>
        {tasks.length === 0 ? (
          <p className={styles.empty}>{t('library-noDownloads')}</p>
        ) : (
          <ul className={styles.rows}>
            {tasks.map((task) => (
              <DownloadRow key={task.id} task={task} onOpenVideo={onOpenVideo} />
            ))}
          </ul>
        )}
      </div>
    </section>
  );
}

function DownloadRow({
  task,
  onOpenVideo,
}: {
  task: DownloadTask;
  onOpenVideo: (videoId: number, url?: string) => void;
}) {
  const { t } = useI18n();
  const desktop = window.desktop;
  const pct = progressPct(task.receivedBytes, task.totalBytes);
  const act = (fn: (id: string) => Promise<unknown>) => () => void fn(task.id).catch(() => undefined);

  return (
    <li className={styles.downloadLi}>
      <button type="button" className={styles.row} onClick={() => onOpenVideo(task.videoId, task.pageUrl)}>
        <MirrorImage src={task.thumbUrl} alt={task.title} className={styles.rowThumb} />
        <span className={styles.downloadMain}>
          <span className={styles.rowTitle}>{task.title}</span>
          <span className={styles.downloadMeta}>
            {task.status}
            {task.status === 'downloading' && task.speedBps > 0
              ? t('library-downloadSpeed', { speed: formatBytes(task.speedBps) })
              : ''}
            {task.status === 'downloading' && task.totalBytes > 0
              ? t('library-downloadEta', { pct, eta: formatDuration(task.etaSeconds) })
              : ''}
            {task.status === 'failed' && task.error
              ? t('library-downloadError', { error: task.error })
              : ''}
          </span>
          <span className={styles.progressTrackStatic} aria-hidden>
            <span className={styles.progressBar} style={{ width: `${pct}%` }} />
          </span>
        </span>
      </button>
      <span className={styles.rowActions}>
        {task.status === 'downloading' && (
          <button type="button" className={styles.iconButton} aria-label={t('library-pauseDownload')} onClick={act((id) => desktop!.downloads.pause(id))}>
            <Pause size={15} aria-hidden />
          </button>
        )}
        {task.status === 'paused' && (
          <button type="button" className={styles.iconButton} aria-label={t('library-resumeDownload')} onClick={act((id) => desktop!.downloads.resume(id))}>
            <Play size={15} aria-hidden />
          </button>
        )}
        {(task.status === 'failed' || task.status === 'cancelled') && (
          <button type="button" className={styles.iconButton} aria-label={t('library-retryDownload')} onClick={act((id) => desktop!.downloads.retry(id))}>
            <RotateCcw size={15} aria-hidden />
          </button>
        )}
        {(task.status === 'queued' || task.status === 'downloading' || task.status === 'paused') && (
          <button type="button" className={styles.iconButton} aria-label={t('library-cancelDownload')} onClick={act((id) => desktop!.downloads.cancel(id))}>
            <X size={15} aria-hidden />
          </button>
        )}
        {task.status === 'completed' && (
          <button type="button" className={styles.iconButton} aria-label={t('library-revealFile')} onClick={act((id) => desktop!.downloads.openFolder(id))}>
            <FolderDown size={15} aria-hidden />
          </button>
        )}
      </span>
    </li>
  );
}
