import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  Check,
  Download,
  Eye,
  FolderDown,
  Globe,
  Heart,
  ListVideo,
  Loader2,
  MessageSquare,
  Plus,
  Star,
  ThumbsDown,
  ThumbsUp,
  UserPlus,
  UserCheck,
  X,
} from 'lucide-react';
import type {
  AppSettings,
  AuthState,
  LibraryState,
  OfflineVideoItem,
  TagChipState,
  TaxonomyRef,
  VideoDetail,
} from '@shared/types';
import { cycleTagChip } from '@shared/hardFilter';
import { useI18n } from '../i18n/I18nProvider';
import type { MessageKey } from '../i18n/index';
import type { Route } from '../app/route';
import EnhancedVideoPlayer from '../components/EnhancedVideoPlayer';
import MirrorImage from '../components/MirrorImage';
import TagChip from '../components/TagChip';
import VerificationPanel from '../components/VerificationPanel';
import VideoCard from '../components/VideoCard';
import styles from './VideoPage.module.scss';

interface VideoPageProps {
  videoId: number;
  url?: string;
  onOpenVideo: (videoId: number, url?: string) => void;
  onOpenCatalog: (route: Extract<Route, { kind: 'catalog' }>) => void;
}

type TaxonomyGroup = 'categories' | 'models' | 'tags';

function offlineRefs(names: string[], kind: TaxonomyGroup): TaxonomyRef[] {
  return names.map((name) => {
    const slug = name
      .toLowerCase()
      .replace(/[^a-z0-9]+/g, '-')
      .replace(/^-|-$/g, '');
    return { id: null, name, slug, url: `/${kind}/${slug}/` };
  });
}

function buildOfflineDetail(item: OfflineVideoItem): VideoDetail {
  return {
    id: item.videoId,
    title: item.title,
    url: item.pageUrl,
    posterUrl: item.posterUrl,
    durationText: item.durationText,
    durationSec: item.durationSec,
    viewsText: '',
    addedText: '',
    ratingPct: 0,
    votesCount: 0,
    description: '',
    uploader: null,
    categories: offlineRefs(item.categories ?? [], 'categories'),
    models: offlineRefs(item.models ?? [], 'models'),
    tags: offlineRefs(item.tags ?? [], 'tags'),
    sources: [],
    timeline: null,
    isFavorited: false,
    isSubscribedUploader: false,
    comments: [],
    relatedVideos: [],
  };
}

export default function VideoPage({ videoId, url, onOpenVideo, onOpenCatalog }: VideoPageProps) {
  const { t } = useI18n();
  const [detail, setDetail] = useState<VideoDetail | null>(null);
  const [offlineOnly, setOfflineOnly] = useState(false);
  const [loading, setLoading] = useState(true);
  const [loadingOnline, setLoadingOnline] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [verification, setVerification] = useState(false);
  const [qualityLabel, setQualityLabel] = useState('');
  const [theater, setTheater] = useState(false);
  const [settings, setSettings] = useState<AppSettings | null>(null);
  const [library, setLibrary] = useState<LibraryState | null>(null);
  const [authState, setAuthState] = useState<AuthState | null>(null);
  const [commentText, setCommentText] = useState('');
  const [commentBusy, setCommentBusy] = useState(false);
  const [localFav, setLocalFav] = useState(false);
  const [accountFav, setAccountFav] = useState(false);
  const [subscribed, setSubscribed] = useState(false);
  const [vote, setVote] = useState<'like' | 'dislike' | null>(null);
  const [addMenuOpen, setAddMenuOpen] = useState(false);
  const addMenuRef = useRef<HTMLDivElement | null>(null);
  const reqIdRef = useRef(0);
  const desktop = window.desktop;

  useEffect(() => {
    if (!addMenuOpen) return;
    const onPointerDown = (event: MouseEvent) => {
      if (addMenuRef.current && !addMenuRef.current.contains(event.target as Node)) {
        setAddMenuOpen(false);
      }
    };
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'Escape') setAddMenuOpen(false);
    };
    document.addEventListener('mousedown', onPointerDown);
    document.addEventListener('keydown', onKeyDown);
    return () => {
      document.removeEventListener('mousedown', onPointerDown);
      document.removeEventListener('keydown', onKeyDown);
    };
  }, [addMenuOpen]);

  const load = useCallback(
    async (opts: { forceOnline?: boolean } = {}) => {
      if (!desktop) {
        setError(t('common-bridgeUnavailable'));
        setLoading(false);
        return;
      }
      const reqId = ++reqIdRef.current;
      if (opts.forceOnline) setLoadingOnline(true);
      else setLoading(true);
      setError(null);
      setVerification(false);
      setVote(null);
      try {
        const [loadedSettings, loadedLibrary, loadedAuth] = await Promise.all([
          desktop.settings.get().catch(() => null),
          desktop.library.get().catch(() => null),
          desktop.auth.getState().catch(() => null),
        ]);
        if (reqId !== reqIdRef.current) return;
        setSettings(loadedSettings);
        setLibrary(loadedLibrary);
        setAuthState(loadedAuth);

        const offlineItem = (loadedLibrary?.offline ?? []).find((i) => i.videoId === videoId);
        // Play downloaded copies immediately with zero network calls unless
        // the user explicitly asks to fetch online metadata/comments/qualities.
        if (offlineItem && !opts.forceOnline) {
          const synth = buildOfflineDetail(offlineItem);
          setDetail(synth);
          setOfflineOnly(true);
          setLocalFav((loadedLibrary?.localFavorites ?? []).some((f) => f.videoId === synth.id));
          setAccountFav(false);
          setSubscribed(false);
          setQualityLabel(offlineItem.qualityLabel);
          return;
        }

        const loaded = await desktop.api.getVideoDetail(url ?? videoId);
        if (reqId !== reqIdRef.current) return;
        setDetail(loaded);
        setOfflineOnly(false);
        setLocalFav((loadedLibrary?.localFavorites ?? []).some((f) => f.videoId === loaded.id));
        setAccountFav(loaded.isFavorited);
        setSubscribed(loaded.isSubscribedUploader);
        const preferred = loadedSettings?.preferredQuality;
        const initial =
          loaded.sources.find((s) => s.label === offlineItem?.qualityLabel)?.label ??
          loaded.sources.find((s) => s.label === preferred)?.label ??
          loaded.sources[0]?.label ??
          '';
        setQualityLabel(initial);
      } catch (err) {
        if (reqId !== reqIdRef.current) return;
        const message = err instanceof Error ? err.message : String(err);
        if (message.includes('VERIFICATION_REQUIRED')) setVerification(true);
        else setError(message);
      } finally {
        if (reqId === reqIdRef.current) {
          setLoading(false);
          setLoadingOnline(false);
        }
      }
    },
    [desktop, url, videoId, t]
  );

  useEffect(() => {
    void load();
  }, [load]);

  useEffect(() => {
    if (!desktop) return;
    const offSettings = desktop.on.settingsChanged((next) => setSettings(next));
    const offLibrary = desktop.on.libraryChanged((next) => setLibrary(next));
    const offAuth = desktop.on.authChanged((next) => setAuthState(next));
    return () => {
      offSettings();
      offLibrary();
      offAuth();
    };
  }, [desktop]);

  const historyEntry = useMemo(
    () => library?.history.find((h) => h.videoId === videoId) ?? null,
    [library, videoId]
  );
  const inQueue = useMemo(
    () => (library?.queue ?? []).some((q) => q.videoId === videoId),
    [library, videoId]
  );

  const recordProgress = useCallback(
    (positionSec: number) => {
      if (!desktop || !detail) return;
      void desktop.library
        .recordHistory({
          videoId: detail.id,
          title: detail.title,
          url: detail.url,
          thumbUrl: detail.posterUrl,
          durationSec: detail.durationSec,
          positionSec,
        })
        .catch(() => undefined);
    },
    [desktop, detail]
  );

  const advanceQueue = useCallback(() => {
    if (!library || !detail) return;
    const idx = library.queue.findIndex((q) => q.videoId === detail.id);
    const next = idx >= 0 ? library.queue[idx + 1] : library.queue[0];
    if (next && next.videoId !== detail.id) onOpenVideo(next.videoId, next.url);
  }, [library, detail, onOpenVideo]);

  // ── chip cycling into hard-filter settings (ids known from detail) ─────
  function chipState(group: TaxonomyGroup, chipId: number | null, label: string): TagChipState {
    const hf = settings?.hardFilter;
    if (!hf || chipId === null) return 'off';
    const lists = {
      tags: { blocked: hf.blockedTags, required: hf.requiredTags },
      categories: { blocked: hf.blockedCategories, required: [] as typeof hf.requiredTags },
      models: { blocked: hf.blockedModels, required: [] as typeof hf.requiredTags },
    } as const;
    const inList = (list: typeof hf.blockedTags) =>
      list.some((c) => c.id === chipId || c.label.toLowerCase() === label.toLowerCase());
    if (inList(lists[group].blocked)) return 'block';
    if (inList(lists[group].required)) return 'filter';
    return 'off';
  }

  async function cycleChip(
    group: TaxonomyGroup,
    chipId: number | null,
    label: string,
    slug: string
  ): Promise<void> {
    if (!desktop || !settings || chipId === null) return;
    const current = chipState(group, chipId, label);
    const next: TagChipState =
      group === 'tags' ? cycleTagChip(current) : current === 'off' ? 'block' : 'off';
    const hf = settings.hardFilter;
    const without = (list: typeof hf.blockedTags) =>
      list.filter((c) => !(c.id === chipId || c.label.toLowerCase() === label.toLowerCase()));
    const entry = { id: chipId, label, slug };
    const nextHf = { ...hf };
    if (group === 'tags') {
      nextHf.blockedTags = without(hf.blockedTags);
      nextHf.requiredTags = without(hf.requiredTags);
      if (next === 'block') nextHf.blockedTags = [...nextHf.blockedTags, entry];
      if (next === 'filter') nextHf.requiredTags = [...nextHf.requiredTags, entry];
    } else if (group === 'categories') {
      nextHf.blockedCategories = without(hf.blockedCategories);
      if (next === 'block') nextHf.blockedCategories = [...nextHf.blockedCategories, entry];
    } else {
      nextHf.blockedModels = without(hf.blockedModels);
      if (next === 'block') nextHf.blockedModels = [...nextHf.blockedModels, entry];
    }
    await desktop.settings.update({ hardFilter: { ...nextHf, enabled: true } }).catch(() => undefined);
  }

  // ── actions ─────────────────────────────────────────────────────────────
  // Unified favourite state (NH Reader pattern — no local vs site split):
  // toggling updates local favourites and syncs with the site account when signed in.
  const isFavourite = localFav || accountFav;

  async function toggleFavourite(): Promise<void> {
    if (!desktop || !detail) return;
    const want = !isFavourite;
    if (want !== localFav) {
      const next = await desktop.library
        .toggleLocalFavorite({
          videoId: detail.id,
          title: detail.title,
          url: detail.url,
          thumbUrl: detail.posterUrl,
        })
        .catch(() => null);
      if (next) setLocalFav(next.localFavorites.some((f) => f.videoId === detail.id));
    }
    if (signedIn && want !== accountFav) {
      const res = await desktop.auth.toggleFavorite(detail.id, want).catch(() => null);
      if (res?.ok) setAccountFav(want);
    } else if (!want && accountFav) {
      setAccountFav(false);
    }
  }

  async function toggleQueue(): Promise<void> {
    if (!desktop || !detail || !library) return;
    const item = {
      videoId: detail.id,
      title: detail.title,
      url: detail.url,
      thumbUrl: detail.posterUrl,
      durationText: detail.durationText,
      durationSec: detail.durationSec,
    };
    const nextQueue = inQueue
      ? library.queue.filter((q) => q.videoId !== detail.id)
      : [...library.queue, item];
    await desktop.library.setQueue(nextQueue).catch(() => undefined);
  }

  async function startDownload(): Promise<void> {
    if (!desktop || !detail) return;
    const source = detail.sources.find((s) => s.label === qualityLabel) ?? detail.sources[0];
    if (!source) return;
    await desktop.downloads
      .start({
        videoId: detail.id,
        title: detail.title,
        qualityLabel: source.label,
        url: source.downloadUrl ?? source.streamUrl,
        pageUrl: detail.url,
        thumbUrl: detail.posterUrl,
        durationSec: detail.durationSec,
        durationText: detail.durationText,
        tags: detail.tags.map((t) => t.name),
        categories: detail.categories.map((t) => t.name),
        models: detail.models.map((t) => t.name),
      })
      .catch(() => undefined);
  }

  async function toggleSubscribe(): Promise<void> {
    if (!desktop || !detail?.uploader?.id) return;
    const res = await desktop.auth
      .toggleSubscribe('user', detail.uploader.id, !subscribed)
      .catch(() => null);
    if (res?.ok) setSubscribed(!subscribed);
  }

  async function submitComment(): Promise<void> {
    if (!desktop || !detail || commentBusy) return;
    setCommentBusy(true);
    try {
      const res = await desktop.auth.postComment(detail.id, commentText);
      if (res.ok) {
        setDetail((d) =>
          d
            ? {
                ...d,
                comments: [
                  {
                    id: `local-${Date.now()}`,
                    author: authState?.user?.username ?? t('video-you'),
                    dateText: t('video-now'),
                    body: commentText.trim(),
                    score: 0,
                  },
                  ...d.comments,
                ],
              }
            : d
        );
        setCommentText('');
      }
    } catch {
      // surfaced by absence of the comment; retry is one click
    } finally {
      setCommentBusy(false);
    }
  }

  if (verification) {
    return (
      <section className={styles.page}>
        <VerificationPanel onRetry={() => void load()} />
      </section>
    );
  }

  if (loading) {
    return (
      <p className={styles.status} role="status">
        <Loader2 size={18} className={styles.spinner} aria-hidden /> {t('video-loading')}
      </p>
    );
  }

  if (error || !detail) {
    return (
      <div className={styles.status} role="alert">
        <p>{error ?? t('video-notFound')}</p>
        <button type="button" className={styles.retryButton} onClick={() => void load()}>
          {t('common-retry')}
        </button>
      </div>
    );
  }

  const signedIn = Boolean(authState?.user);
  const taxonomyGroups: Array<{
    group: TaxonomyGroup;
    headingKey: MessageKey;
    refs: VideoDetail['tags'];
    kind: 'tags' | 'categories' | 'models' | 'members';
  }> = [
    { group: 'categories', headingKey: 'video-groupCategories', refs: detail.categories, kind: 'categories' },
    { group: 'models', headingKey: 'video-groupModels', refs: detail.models, kind: 'models' },
    { group: 'tags', headingKey: 'video-groupTags', refs: detail.tags, kind: 'tags' },
  ];

  return (
    <section className={`${styles.page} ${theater ? styles.theaterPage : ''}`}>
      <EnhancedVideoPlayer
        detail={detail}
        qualityLabel={qualityLabel}
        onQualityChange={setQualityLabel}
        resumePositionSec={historyEntry?.positionSec ?? 0}
        offlineMediaUrl={
          library?.offline.find((i) => i.videoId === detail.id)?.mediaUrl ?? null
        }
        defaultSpeed={settings?.defaultSpeed}
        defaultLoop={settings?.defaultLoop}
        defaultVolume={settings?.defaultVolume}
        theater={theater}
        onToggleTheater={() => setTheater((t) => !t)}
        onEnded={settings?.autoplayNext ? advanceQueue : undefined}
        onProgress={recordProgress}
      />

      <div className={styles.meta}>
        <div className={styles.titleBlock}>
          <h1 className={styles.title}>{detail.title}</h1>
          <p className={styles.statsLine}>
            <span>
              <Star size={13} aria-hidden fill="currentColor" /> {detail.ratingPct}%
              {detail.votesCount > 0 ? t('video-votes', { count: detail.votesCount }) : ''}
            </span>
            {detail.viewsText && (
              <span>
                <Eye size={13} aria-hidden /> {t('video-views', { views: detail.viewsText })}
              </span>
            )}
            {detail.addedText && <span>{detail.addedText}</span>}
          </p>
        </div>

        <div className={styles.actions}>
          {/* Unified + Add to dropdown (NH Reader pattern): combines Favourites
              (local + account unified) and Watch Queue into one clean menu. */}
          <div className={styles.addMenu} ref={addMenuRef}>
            <button
              type="button"
              className={`${styles.actionButton} ${isFavourite || inQueue ? styles.actionActive : ''}`}
              data-testid="video-add"
              aria-haspopup="menu"
              aria-expanded={addMenuOpen}
              onClick={() => setAddMenuOpen((open) => !open)}
            >
              <Plus size={15} aria-hidden="true" /> {t('video-addTo')}
            </button>
            {addMenuOpen ? (
              <div className={styles.addMenuPanel} role="menu" aria-label={t('video-addTo')}>
                <button
                  type="button"
                  role="menuitemcheckbox"
                  aria-checked={isFavourite}
                  className={styles.addMenuItem}
                  data-testid="video-favourite"
                  onClick={() => void toggleFavourite()}
                >
                  <Heart size={14} aria-hidden="true" fill={isFavourite ? 'currentColor' : 'none'} />
                  {t('library-tabFavourites')}
                  {isFavourite ? <Check size={14} aria-hidden="true" className={styles.addMenuCheck} /> : null}
                </button>
                <button
                  type="button"
                  role="menuitemcheckbox"
                  aria-checked={inQueue}
                  className={styles.addMenuItem}
                  data-testid="video-queue"
                  onClick={() => void toggleQueue()}
                >
                  <ListVideo size={14} aria-hidden="true" />
                  {t('library-watchQueue')}
                  {inQueue ? <Check size={14} aria-hidden="true" className={styles.addMenuCheck} /> : null}
                </button>
              </div>
            ) : null}
          </div>
          {library?.offline.some((i) => i.videoId === detail.id) && (
            <button
              type="button"
              className={styles.actionButton}
              onClick={() =>
                void desktop?.downloads.openOfflineFolder(detail.id).catch(() => undefined)
              }
              title={t('library-revealFile')}
            >
              <FolderDown size={16} aria-hidden /> {t('library-revealFile')}
            </button>
          )}
          {offlineOnly ? (
            <button
              type="button"
              className={styles.actionButton}
              disabled={loadingOnline}
              onClick={() => void load({ forceOnline: true })}
            >
              <Globe size={16} aria-hidden /> {loadingOnline ? t('common-loading') : t('video-loadOnline')}
            </button>
          ) : (
            <button type="button" className={styles.actionButton} onClick={() => void startDownload()} title={t('video-downloadTitle')}>
              <Download size={16} aria-hidden /> {t('video-download')}
            </button>
          )}
          <button
            type="button"
            className={`${styles.actionButton} ${vote === 'like' ? styles.actionLikeActive : styles.actionLike}`}
            onClick={() => {
              const next = vote === 'like' ? null : 'like';
              setVote(next);
              if (signedIn && next === 'like') {
                void desktop?.auth.rateVideo(detail.id, true).catch(() => undefined);
              }
            }}
            aria-pressed={vote === 'like'}
            aria-label={t('video-like')}
            title={t('video-like')}
          >
            <ThumbsUp size={16} aria-hidden fill={vote === 'like' ? 'currentColor' : 'none'} />
          </button>
          <button
            type="button"
            className={`${styles.actionButton} ${vote === 'dislike' ? styles.actionDislikeActive : styles.actionDislike}`}
            onClick={() => {
              const next = vote === 'dislike' ? null : 'dislike';
              setVote(next);
              if (signedIn && next === 'dislike') {
                void desktop?.auth.rateVideo(detail.id, false).catch(() => undefined);
              }
            }}
            aria-pressed={vote === 'dislike'}
            aria-label={t('video-dislike')}
            title={t('video-dislike')}
          >
            <ThumbsDown size={16} aria-hidden fill={vote === 'dislike' ? 'currentColor' : 'none'} />
          </button>
          {detail.uploader && signedIn && (
            <button
              type="button"
              className={`${styles.actionButton} ${subscribed ? styles.actionActive : ''}`}
              onClick={() => void toggleSubscribe()}
              aria-pressed={subscribed}
            >
              {subscribed ? <UserCheck size={16} aria-hidden /> : <UserPlus size={16} aria-hidden />}
              {subscribed ? t('video-subscribed') : t('video-subscribe')}
            </button>
          )}
        </div>
      </div>

      {detail.uploader && (
        <p className={styles.uploader}>
          {t('video-byline')} <span className={styles.uploaderName}>{detail.uploader.name}</span>
        </p>
      )}

      {taxonomyGroups.map(
        ({ group, headingKey, refs, kind }) =>
          refs.length > 0 && (
            <section key={group} className={styles.taxonomy} aria-label={t(headingKey)}>
              <h2>{t(headingKey)}</h2>
              <div className={styles.chipRow}>
                {refs.map((ref) => (
                  <span key={`${ref.slug}-${ref.name}`} className={styles.chipWrap}>
                    <TagChip
                      label={ref.name}
                      state={chipState(group, ref.id, ref.name)}
                      disabled={ref.id === null}
                      onCycle={() => void cycleChip(group, ref.id, ref.name, ref.slug)}
                    />
                    <button
                      type="button"
                      className={styles.browseLink}
                      aria-label={t('video-browse', { name: ref.name })}
                      title={t('video-browse', { name: ref.name })}
                      onClick={() =>
                        onOpenCatalog({ kind: 'catalog', feed: 'search', taxonomyKind: kind, taxonomySlug: ref.slug })
                      }
                    >
                      <Eye size={12} aria-hidden />
                    </button>
                  </span>
                ))}
              </div>
            </section>
          )
      )}

      {detail.description && <p className={styles.description}>{detail.description}</p>}

      <section className={styles.comments} aria-label={t('video-comments')}>
        <h2>
          <MessageSquare size={16} aria-hidden /> {t('video-commentsCount', { count: detail.comments.length })}
        </h2>
        {signedIn ? (
          <form
            className={styles.commentForm}
            onSubmit={(e) => {
              e.preventDefault();
              void submitComment();
            }}
          >
            <textarea
              value={commentText}
              onChange={(e) => setCommentText(e.target.value)}
              placeholder={t('video-commentPlaceholder')}
              aria-label={t('video-commentLabel')}
              rows={2}
            />
            <button type="submit" disabled={commentBusy || commentText.trim().length === 0}>
              {t('video-post')}
            </button>
          </form>
        ) : (
          <p className={styles.signInNote}>{t('video-signInToComment')}</p>
        )}
        {detail.comments.length === 0 ? (
          <p className={styles.empty}>{t('video-noComments')}</p>
        ) : (
          <ul className={styles.commentList}>
            {detail.comments.map((c) => (
              <li key={c.id} className={styles.comment}>
                <span className={styles.commentAuthor}>
                  {c.avatarUrl ? (
                    <MirrorImage src={c.avatarUrl} alt="" className={styles.avatar} />
                  ) : null}
                  {c.author}
                  {c.dateText && <span className={styles.commentDate}>{c.dateText}</span>}
                </span>
                <p className={styles.commentBody}>{c.body}</p>
              </li>
            ))}
          </ul>
        )}
      </section>

      {library && library.queue.length > 0 && (
        <section className={styles.queuePanel} aria-label={t('video-watchQueueLabel')}>
          <h2>
            <ListVideo size={16} aria-hidden /> {t('video-watchQueueHeading', { count: library.queue.length })}
          </h2>
          <ol className={styles.queueList}>
            {library.queue.map((item) => (
              <li key={item.videoId}>
                <button
                  type="button"
                  className={styles.queueRow}
                  onClick={() => onOpenVideo(item.videoId, item.url)}
                >
                  <MirrorImage src={item.thumbUrl} alt={item.title} className={styles.queueThumb} />
                  <span className={styles.queueTitle}>{item.title}</span>
                  <span className={styles.queueDuration}>{item.durationText}</span>
                </button>
                <button
                  type="button"
                  className={styles.queueRemove}
                  aria-label={t('video-removeFromQueue', { title: item.title })}
                  onClick={() =>
                    void desktop?.library
                      .setQueue(library.queue.filter((q) => q.videoId !== item.videoId))
                      .catch(() => undefined)
                  }
                >
                  <X size={14} aria-hidden />
                </button>
              </li>
            ))}
          </ol>
        </section>
      )}

      {detail.relatedVideos.length > 0 && (
        <section aria-label={t('video-relatedLabel')}>
          <h2 className={styles.sectionTitle}>{t('video-related')}</h2>
          <div className={styles.relatedGrid}>
            {detail.relatedVideos.slice(0, 14).map((video) => (
              <VideoCard
                key={video.id}
                video={video}
                onOpen={(v) => onOpenVideo(v.id, v.url)}
              />
            ))}
          </div>
        </section>
      )}
    </section>
  );
}
