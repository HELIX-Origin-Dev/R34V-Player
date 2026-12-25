import { useCallback, useEffect, useState } from 'react';
import {
  ArrowDown,
  ArrowUp,
  FolderDown,
  Heart,
  History,
  ListVideo,
  Loader2,
  Play,
  Trash2,
  X,
} from 'lucide-react';
import type { LibraryState, OfflineVideoItem, VideoSummary } from '@shared/types';
import { formatBytes, formatDuration } from '@shared/format';
import { useI18n } from '../i18n/I18nProvider';
import type { MessageKey } from '../i18n/index';
import type { LibraryTab } from '../app/route';
import { useGridColumns } from '../app/useGridColumns';
import MirrorImage from '../components/MirrorImage';
import { PaginationPortal } from '../components/PaginationPortal';
import VerificationPanel from '../components/VerificationPanel';
import VideoCard from '../components/VideoCard';
import styles from './LibraryPage.module.scss';

interface LibraryPageProps {
  tab?: LibraryTab;
  onSelectTab: (tab: LibraryTab) => void;
  onOpenVideo: (videoId: number, url?: string) => void;
  onPlayOffline?: (videoId: number, url?: string) => void;
}

function progressPct(received: number, total: number): number {
  return total > 0 ? Math.min(100, Math.round((received / total) * 100)) : 0;
}

const TABS: Array<{ id: LibraryTab; labelKey: MessageKey; icon: typeof Heart }> = [
  { id: 'favourites', labelKey: 'library-tabFavourites', icon: Heart },
  { id: 'history', labelKey: 'library-tabHistory', icon: History },
  { id: 'queue', labelKey: 'library-tabQueue', icon: ListVideo },
  { id: 'offline', labelKey: 'library-tabOffline', icon: FolderDown },
];


export default function LibraryPage({
  tab,
  onSelectTab,
  onOpenVideo,
  onPlayOffline,
}: LibraryPageProps) {
  const playOffline = onPlayOffline ?? onOpenVideo;
  const { t } = useI18n();
  const { pageSize } = useGridColumns();
  const activeTab: LibraryTab = tab ?? 'favourites';
  const [page, setPage] = useState(1);
  const [library, setLibrary] = useState<LibraryState | null>(null);
  const [accountFavs, setAccountFavs] = useState<VideoSummary[]>([]);
  const [accountLoading, setAccountLoading] = useState(false);
  const [verification, setVerification] = useState(false);
  const [signedIn, setSignedIn] = useState(false);
  const desktop = window.desktop;

  useEffect(() => {
    setPage(1);
  }, [activeTab]);

  const refreshLibrary = useCallback(async () => {
    if (!desktop) return;
    const [lib, auth] = await Promise.all([
      desktop.library.get().catch(() => null),
      desktop.auth.getState().catch(() => null),
    ]);
    if (lib) setLibrary(lib);
    setSignedIn(Boolean(auth?.user));
  }, [desktop]);

  useEffect(() => {
    void refreshLibrary();
    if (!desktop) return;
    const offLibrary = desktop.on.libraryChanged((next) => setLibrary(next));
    const offAuth = desktop.on.authChanged((next) => setSignedIn(Boolean(next.user)));
    return () => {
      offLibrary();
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

  const tombstonedFavs = new Set(library?.pendingFavouriteRemovals ?? []);
  const visibleAccountFavs = accountFavs.filter((v) => !tombstonedFavs.has(v.id));
  const activeListCount =
    activeTab === 'favourites'
      ? Math.max(library?.localFavorites.length ?? 0, visibleAccountFavs.length)
      : activeTab === 'history'
        ? (library?.history.length ?? 0)
        : activeTab === 'queue'
          ? (library?.queue.length ?? 0)
          : (library?.offline.length ?? 0);
  const totalPages = Math.max(1, Math.ceil(activeListCount / pageSize));
  const safePage = Math.min(page, totalPages);
  const pageStart = (safePage - 1) * pageSize;
  const pageEnd = pageStart + pageSize;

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
              {library!.localFavorites.slice(pageStart, pageEnd).map((fav) => (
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
          ) : visibleAccountFavs.length === 0 ? (
            <p className={styles.empty}>{t('library-noSiteFavourites')}</p>
          ) : (
            <div className={styles.grid}>
              {visibleAccountFavs.slice(pageStart, pageEnd).map((video) => (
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
              {library!.history.slice(pageStart, pageEnd).map((entry) => (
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
              {library!.queue.slice(pageStart, pageEnd).map((item, relIdx) => {
                const idx = pageStart + relIdx;
                return (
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
              );})}
            </ol>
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
              {library!.offline.slice(pageStart, pageEnd).map((item) => (
                <OfflineCard
                  key={item.videoId}
                  item={item}
                  onPlayOffline={playOffline}
                />
              ))}
            </div>
          )}
        </div>
      )}

      {totalPages > 1 && (
        <PaginationPortal
          page={safePage}
          totalPages={totalPages}
          hasPrev={safePage > 1}
          hasNext={safePage < totalPages}
          onChange={setPage}
        />
      )}
    </section>
  );
}

function OfflineCard({
  item,
  onPlayOffline,
}: {
  item: OfflineVideoItem;
  onPlayOffline: (videoId: number, url?: string) => void;
}) {
  const { t } = useI18n();
  const desktop = window.desktop;
  return (
    <article className={styles.downloadCard}>
      <button
        type="button"
        className={styles.downloadCardOpen}
        onClick={() => onPlayOffline(item.videoId, item.pageUrl)}
        aria-label={item.title}
      >
        <span className={styles.downloadThumbWrap}>
          <MirrorImage src={item.posterUrl} alt={item.title} className={styles.downloadThumb} />
          {item.qualityLabel && <span className={styles.downloadBadge}>{item.qualityLabel}</span>}
        </span>
        <span className={styles.downloadBody}>
          <span className={styles.downloadTitle}>{item.title}</span>
          <span className={styles.downloadStats}>{formatBytes(item.fileSizeBytes)}</span>
        </span>
      </button>
      <div className={styles.downloadCardFooter}>
        <button
          type="button"
          className={styles.iconButton}
          aria-label={t('player-play')}
          title={t('player-play')}
          onClick={() => onPlayOffline(item.videoId, item.pageUrl)}
        >
          <Play size={15} aria-hidden />
        </button>
        <button
          type="button"
          className={styles.iconButton}
          aria-label={t('library-revealFile')}
          title={t('library-revealFile')}
          onClick={() =>
            void desktop?.downloads.openOfflineFolder(item.videoId).catch(() => undefined)
          }
        >
          <FolderDown size={15} aria-hidden />
        </button>
        <button
          type="button"
          className={styles.iconButton}
          aria-label={t('library-deleteOffline', { title: item.title })}
          title={t('library-deleteOfflineTitle')}
          onClick={() => void desktop?.downloads.deleteOffline(item.videoId).catch(() => undefined)}
        >
          <Trash2 size={15} aria-hidden />
        </button>
      </div>
    </article>
  );
}
