import { useCallback, useEffect, useState } from 'react';
import {
  ArrowDown,
  ArrowUp,
  Download,
  FolderDown,
  Heart,
  History,
  ListVideo,
  Loader2,
  Pause,
  Play,
  RotateCcw,
  Trash2,
  X,
} from 'lucide-react';
import type {
  DownloadTask,
  LibraryState,
  OfflineVideoItem,
  VideoSummary,
} from '@shared/types';
import { formatBytes, formatDuration } from '@shared/format';
import { useI18n } from '../i18n/I18nProvider';
import type { MessageKey } from '../i18n/index';
import type { LibraryTab } from '../app/route';
import MirrorImage from '../components/MirrorImage';
import VerificationPanel from '../components/VerificationPanel';
import VideoCard from '../components/VideoCard';
import styles from './LibraryPage.module.scss';

interface LibraryPageProps {
  tab?: LibraryTab;
  onSelectTab: (tab: LibraryTab) => void;
  onOpenVideo: (videoId: number, url?: string) => void;
}

const TABS: Array<{ id: LibraryTab; labelKey: MessageKey; icon: typeof Heart }> = [
  { id: 'favourites', labelKey: 'library-tabFavourites', icon: Heart },
  { id: 'history', labelKey: 'library-tabHistory', icon: History },
  { id: 'queue', labelKey: 'library-tabQueue', icon: ListVideo },
  { id: 'downloads', labelKey: 'library-tabDownloads', icon: Download },
  { id: 'offline', labelKey: 'library-tabOffline', icon: FolderDown },
];

function progressPct(received: number, total: number): number {
  return total > 0 ? Math.min(100, Math.round((received / total) * 100)) : 0;
}

export default function LibraryPage({ tab, onSelectTab, onOpenVideo }: LibraryPageProps) {
  const { t } = useI18n();
  const activeTab: LibraryTab = tab ?? 'favourites';
  const [library, setLibrary] = useState<LibraryState | null>(null);
  const [tasks, setTasks] = useState<DownloadTask[]>([]);
  const [accountFavs, setAccountFavs] = useState<VideoSummary[]>([]);
  const [accountLoading, setAccountLoading] = useState(false);
  const [verification, setVerification] = useState(false);
  const [signedIn, setSignedIn] = useState(false);
  const desktop = window.desktop;

  const refreshLibrary = useCallback(async () => {
    if (!desktop) return;
    const [lib, taskList, auth] = await Promise.all([
      desktop.library.get().catch(() => null),
      desktop.downloads.list().catch(() => [] as DownloadTask[]),
      desktop.auth.getState().catch(() => null),
    ]);
    if (lib) setLibrary(lib);
    setTasks(taskList);
    setSignedIn(Boolean(auth?.user));
  }, [desktop]);

  useEffect(() => {
    void refreshLibrary();
    if (!desktop) return;
    const offLibrary = desktop.on.libraryChanged((next) => setLibrary(next));
    const offDownloads = desktop.on.downloadProgress((next) => setTasks(next));
    const offAuth = desktop.on.authChanged((next) => setSignedIn(Boolean(next.user)));
    return () => {
      offLibrary();
      offDownloads();
      offAuth();
    };
  }, [desktop, refreshLibrary]);

  const loadAccountFavs = useCallback(async () => {
    if (!desktop) return;
    setAccountLoading(true);
    setVerification(false);
    try {
      const res = await desktop.auth.getAccountVideos('favorites', 1);
      if (res.verificationRequired) setVerification(true);
      else setAccountFavs(res.items);
    } catch {
      // signed-out or transient — the section explains itself below
    } finally {
      setAccountLoading(false);
    }
  }, [desktop]);

  useEffect(() => {
    if (activeTab === 'favourites' && signedIn) void loadAccountFavs();
  }, [activeTab, signedIn, loadAccountFavs]);

  async function moveQueueItem(index: number, dir: -1 | 1): Promise<void> {
    if (!desktop || !library) return;
    const next = [...library.queue];
    const swap = index + dir;
    if (swap < 0 || swap >= next.length) return;
    [next[index], next[swap]] = [next[swap], next[index]];
    await desktop.library.setQueue(next).catch(() => undefined);
  }

  return (
    <section className={styles.page}>
      <h1 className={styles.title}>{t('library-title')}</h1>

      <div className={styles.tabs} role="tablist" aria-label={t('library-sectionsLabel')}>
        {TABS.map((tabDef) => {
          const Icon = tabDef.icon;
          const active = activeTab === tabDef.id;
          return (
            <button
              key={tabDef.id}
              type="button"
              role="tab"
              aria-selected={active}
              className={active ? styles.tabActive : styles.tab}
              onClick={() => onSelectTab(tabDef.id)}
            >
              <Icon size={15} aria-hidden /> {t(tabDef.labelKey)}
            </button>
          );
        })}
      </div>

      {activeTab === 'favourites' && (
        <div className={styles.section}>
          <h2>{t('library-onDevice')}</h2>
          {(library?.localFavorites.length ?? 0) === 0 ? (
            <p className={styles.empty}>{t('library-noLocalFavourites')}</p>
          ) : (
            <div className={styles.grid}>
              {library!.localFavorites.map((fav) => (
                <div key={fav.videoId} className={styles.miniCardWrap}>
                  <button
                    type="button"
                    className={styles.miniCard}
                    onClick={() => onOpenVideo(fav.videoId, fav.url)}
                  >
                    <MirrorImage src={fav.thumbUrl} alt={fav.title} className={styles.thumb} />
                    <span className={styles.cardTitle}>{fav.title}</span>
                  </button>
                  <button
                    type="button"
                    className={styles.removeButton}
                    aria-label={t('library-removeFavourite', { title: fav.title })}
                    title={t('library-removeFavouriteTitle')}
                    onClick={() =>
                      void desktop?.library
                        .toggleLocalFavorite({
                          videoId: fav.videoId,
                          title: fav.title,
                          url: fav.url,
                          thumbUrl: fav.thumbUrl,
                        })
                        .catch(() => undefined)
                    }
                  >
                    <X size={14} aria-hidden />
                  </button>
                </div>
              ))}
            </div>
          )}

          <h2>{t('library-onAccount')}</h2>
          {!signedIn ? (
            <p className={styles.empty}>{t('library-signInForFavourites')}</p>
          ) : verification ? (
            <VerificationPanel onRetry={() => void loadAccountFavs()} />
          ) : accountLoading ? (
            <p className={styles.status} role="status">
              <Loader2 size={16} className={styles.spinner} aria-hidden /> {t('common-loading')}
            </p>
          ) : accountFavs.length === 0 ? (
            <p className={styles.empty}>{t('library-noSiteFavourites')}</p>
          ) : (
            <div className={styles.grid}>
              {accountFavs.map((video) => (
                <VideoCard key={video.id} video={video} onOpen={(v) => onOpenVideo(v.id, v.url)} />
              ))}
            </div>
          )}
        </div>
      )}

      {activeTab === 'history' && (
        <div className={styles.section}>
          <div className={styles.sectionHeader}>
            <h2>{t('library-watchHistory')}</h2>
            {(library?.history.length ?? 0) > 0 && (
              <button
                type="button"
                className={styles.textButton}
                onClick={() => void desktop?.library.clearHistory().catch(() => undefined)}
              >
                {t('library-clearHistory')}
              </button>
            )}
          </div>
          {(library?.history.length ?? 0) === 0 ? (
            <p className={styles.empty}>{t('library-historyEmpty')}</p>
          ) : (
            <ul className={styles.rows}>
              {library!.history.map((entry) => (
                <li key={entry.videoId}>
                  <button
                    type="button"
                    className={styles.row}
                    onClick={() => onOpenVideo(entry.videoId, entry.url)}
                  >
                    <MirrorImage src={entry.thumbUrl} alt={entry.title} className={styles.rowThumb} />
                    <span className={styles.rowTitle}>{entry.title}</span>
                    <span className={styles.rowMeta}>
                      {t('library-ofDuration', {
                        position: formatDuration(entry.positionSec),
                        duration: formatDuration(entry.durationSec),
                      })}
                    </span>
                    <span className={styles.progressTrack} aria-hidden>
                      <span
                        className={styles.progressBar}
                        style={{ width: `${progressPct(entry.positionSec, entry.durationSec)}%` }}
                      />
                    </span>
                  </button>
                </li>
              ))}
            </ul>
          )}
        </div>
      )}

      {activeTab === 'queue' && (
        <div className={styles.section}>
          <h2>{t('library-watchQueue')}</h2>
          {(library?.queue.length ?? 0) === 0 ? (
            <p className={styles.empty}>{t('library-queueEmpty')}</p>
          ) : (
            <ol className={styles.rows}>
              {library!.queue.map((item, idx) => (
                <li key={item.videoId} className={styles.queueLi}>
                  <span className={styles.queueIndex}>{idx + 1}</span>
                  <button
                    type="button"
                    className={styles.row}
                    onClick={() => onOpenVideo(item.videoId, item.url)}
                  >
                    <MirrorImage src={item.thumbUrl} alt={item.title} className={styles.rowThumb} />
                    <span className={styles.rowTitle}>{item.title}</span>
                    <span className={styles.rowMeta}>{item.durationText}</span>
                  </button>
                  <button
                    type="button"
                    className={styles.iconButton}
                    aria-label={t('library-moveUp', { title: item.title })}
                    disabled={idx === 0}
                    onClick={() => void moveQueueItem(idx, -1)}
                  >
                    <ArrowUp size={15} aria-hidden />
                  </button>
                  <button
                    type="button"
                    className={styles.iconButton}
                    aria-label={t('library-moveDown', { title: item.title })}
                    disabled={idx === library!.queue.length - 1}
                    onClick={() => void moveQueueItem(idx, 1)}
                  >
                    <ArrowDown size={15} aria-hidden />
                  </button>
                  <button
                    type="button"
                    className={styles.iconButton}
                    aria-label={t('library-removeFromQueue', { title: item.title })}
                    onClick={() =>
                      void desktop?.library
                        .setQueue(library!.queue.filter((q) => q.videoId !== item.videoId))
                        .catch(() => undefined)
                    }
                  >
                    <X size={15} aria-hidden />
                  </button>
                </li>
              ))}
            </ol>
          )}
        </div>
      )}

      {activeTab === 'downloads' && (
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
      )}

      {activeTab === 'offline' && (
        <div className={styles.section}>
          <h2>{t('library-offlineLibrary')}</h2>
          {(library?.offline.length ?? 0) === 0 ? (
            <p className={styles.empty}>{t('library-offlineEmpty')}</p>
          ) : (
            <div className={styles.grid}>
              {library!.offline.map((item) => (
                <OfflineCard
                  key={item.videoId}
                  item={item}
                  onOpenVideo={onOpenVideo}
                />
              ))}
            </div>
          )}
        </div>
      )}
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

function OfflineCard({
  item,
  onOpenVideo,
}: {
  item: OfflineVideoItem;
  onOpenVideo: (videoId: number, url?: string) => void;
}) {
  const { t } = useI18n();
  const desktop = window.desktop;
  return (
    <div className={styles.miniCardWrap}>
      <button
        type="button"
        className={styles.miniCard}
        onClick={() => onOpenVideo(item.videoId, item.pageUrl)}
      >
        <MirrorImage src={item.posterUrl} alt={item.title} className={styles.thumb} />
        <span className={styles.cardTitle}>{item.title}</span>
        <span className={styles.cardSub}>
          {item.qualityLabel} · {formatBytes(item.fileSizeBytes)}
        </span>
      </button>
      <button
        type="button"
        className={styles.removeButton}
        aria-label={t('library-deleteOffline', { title: item.title })}
        title={t('library-deleteOfflineTitle')}
        onClick={() => void desktop?.downloads.deleteOffline(item.videoId).catch(() => undefined)}
      >
        <Trash2 size={14} aria-hidden />
      </button>
    </div>
  );
}
