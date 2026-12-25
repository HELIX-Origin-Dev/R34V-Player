/**
 * Shared domain types — isomorphic (no electron, no node:*, no DOM).
 *
 * The domain model for a rule34video.com (KVS) video client: catalog cards
 * and detail, taxonomies (categories/tags/models/playlists), hard-filter
 * settings, account state, library (history/queue/downloads), and player
 * progress. Behavioural semantics follow the previous implementation's
 * proven shapes; names follow the org standard (`VideoSummary` like the
 * reader's gallery summaries, `AdShieldStats`, `hiddenByReason` tallies).
 */

// ── Catalog ───────────────────────────────────────────────────────────────

/** Catalog feeds as the KVS site paths them. */
export type CatalogFeed = 'home' | 'latest' | 'top-rated' | 'most-popular' | 'search';

/** KVS `sort_by` values (empty = the feed's default order). */
export type SortOption =
  | ''
  | 'post_date'
  | 'rating'
  | 'video_viewed'
  | 'most_commented'
  | 'most_favourited'
  | 'duration';

/** Browseable taxonomies. `playlists` is account-scoped, the rest are global. */
export type TaxonomyKind = 'categories' | 'tags' | 'models' | 'playlists';

/** A card in any catalog grid. Ids are the site's numeric taxonomy ids. */
export interface VideoSummary {
  id: number;
  title: string;
  /** Canonical watch-page URL (`/video/<id>/<slug>/`). */
  url: string;
  slug: string;
  thumbUrl: string;
  /** Second thumbnail source for mirror fallthrough on load failure. */
  thumbFallbackUrl: string;
  previewMp4Url?: string;
  durationText: string;
  durationSec: number;
  isHd: boolean;
  ratingPct: number;
  votesCount: number;
  commentsCount: number;
  viewsText: string;
  addedText: string;
  watched: boolean;
  tagIds: number[];
  categoryIds: number[];
  modelIds: number[];
  uploaderId: number | null;
}

/** One playable rendition of a video (from `flashvars` sources). */
export interface VideoSource {
  label: string;
  height: number;
  streamUrl: string;
  downloadUrl?: string;
  fileSizeText?: string;
  isHd: boolean;
}

/** Hover-scrub sprite sheet description for the player timeline. */
export interface TimelinePreviewConfig {
  urlTemplate: string;
  intervalSec: number;
  count: number;
}

/** A taxonomy reference as attached to a video (category/tag/model/uploader). */
export interface TaxonomyRef {
  id: number | null;
  name: string;
  slug: string;
  url: string;
}

export interface VideoComment {
  id: string;
  author: string;
  authorUrl?: string;
  avatarUrl?: string;
  dateText: string;
  body: string;
  score: number;
}

export interface VideoDetail {
  id: number;
  title: string;
  url: string;
  posterUrl: string;
  durationText: string;
  durationSec: number;
  viewsText: string;
  addedText: string;
  ratingPct: number;
  votesCount: number;
  description: string;
  uploader: TaxonomyRef | null;
  categories: TaxonomyRef[];
  models: TaxonomyRef[];
  tags: TaxonomyRef[];
  sources: VideoSource[];
  timeline: TimelinePreviewConfig | null;
  isFavorited: boolean;
  isSubscribedUploader: boolean;
  comments: VideoComment[];
  relatedVideos: VideoSummary[];
}

export interface TaxonomyItem {
  id: number | null;
  name: string;
  slug: string;
  url: string;
  thumbUrl?: string;
  videoCount?: number;
  ratingPct?: number;
  kind: TaxonomyKind;
}

/** One autocomplete entry (`*_json.php` endpoints): numeric id + title. */
export interface TaxonomySuggestion {
  id: number;
  title: string;
}

export interface PaginationInfo {
  currentPage: number;
  totalPages: number;
  hasNext: boolean;
  hasPrev: boolean;
}

export interface CatalogQuery {
  feed: CatalogFeed;
  page?: number;
  query?: string;
  sortBy?: SortOption;
  tagIds?: string[];
  categoryIds?: string[];
  modelIds?: string[];
  /** Browse filter bar (site parameters, verified 2026-12-16): */
  /** Type/source group ids csv (`flag1`, requires `rd_flag1=1` server-side). */
  flag1?: string;
  /** Quality floor: "1" HD 720p+, "2" 1080p+, "3" 4K (`is_hd`). */
  isHd?: string;
  /** Uploader filter: "1" verified uploaders, "2" unverified (`flag2`). */
  flag2?: string;
  /** Date preset code "1"–"6" (sent verbatim) or ISO date (`post_date_from`). */
  postDateFrom?: string;
  postDateTo?: string;
  /** Duration bounds in seconds (`duration_from`/`duration_to`). */
  durationFrom?: string;
  durationTo?: string;
  playlistId?: number;
  taxonomySlug?: string;
  /** Site path segment for taxonomy pages (`tags`, `categories`, `members`…). */
  taxonomyKind?: 'tags' | 'categories' | 'models' | 'members';
}

/** Why a card was hidden by the hard filter (first-match reason wins). */
export type HideReason =
  | 'tag'
  | 'category'
  | 'model'
  | 'uploader'
  | 'keyword'
  | 'duration'
  | 'rating'
  | 'missing-required-tag';

export interface CatalogResult {
  items: VideoSummary[];
  /** Total cards the hard filter removed from the raw page. */
  hiddenCount: number;
  /** Per-reason tallies summing to `hiddenCount` (UI explains short lists). */
  hiddenByReason: Partial<Record<HideReason, number>>;
  totalRawCount: number;
  pagination: PaginationInfo;
  title: string;
  verificationRequired?: boolean;
}

export interface R34vFeedPageRequest {
  query: CatalogQuery;
  /** 1-based UI page number. */
  page: number;
  /** Exact UI slot count (32 = 4 rows × 8 cols on desktop, 10 on mobile). */
  pageSize: number;
  /** True only on explicit user Refresh to drop the local pool for this scope. */
  forceRefresh?: boolean;
}

export interface R34vFeedPageResponse {
  items: VideoSummary[];
  page: number;
  pageSize: number;
  totalPages: number;
  hasNext: boolean;
  hiddenCount: number;
  title: string;
  verificationRequired: boolean;
  /** Number of upstream catalog pages fetched to satisfy this request (0 on pool hit). */
  fetchedUpstreamPages: number;
}

export interface TaxonomyResult {
  items: TaxonomyItem[];
  pagination: PaginationInfo;
  verificationRequired?: boolean;
}

export interface AutocompleteSuggestion {
  id: string;
  title: string;
  dir: string;
  total?: number;
  kind: 'categories' | 'tags' | 'models' | 'channels' | 'search';
}

// ── Hard filtering ────────────────────────────────────────────────────────

/** A blocked/required taxonomy entry as kept in filter settings. */
export interface FilterChip {
  id: number;
  label: string;
  slug?: string;
}

/**
 * Hard-filter settings (persisted in the store's settings file). Two layers:
 * `buildServerSkipItems` shapes the KVS query; `filterVideos` is the
 * authoritative client-side pass. `enabled: false` disables both layers.
 */
export interface HardFilterSettings {
  enabled: boolean;
  /** Merge the signed-in account's site filters (`/my_filters.php`). */
  syncAccountFilters: boolean;
  blockedTags: FilterChip[];
  blockedCategories: FilterChip[];
  blockedModels: FilterChip[];
  blockedUploaderIds: number[];
  /** Videos whose title contains any (case-insensitive) keyword are hidden. */
  mutedKeywords: string[];
  /** Required tags: a video must carry all of them to be shown. */
  requiredTags: FilterChip[];
  /** 0 = unbounded. Duration 0 (unknown) is never hidden by bounds. */
  minDurationSec: number;
  maxDurationSec: number;
  /** 0 = unbounded. Unvoted videos are never hidden by rating. */
  minRatingPct: number;
}

/**
 * Taxonomy chip cycle (org standard interaction): click cycles
 * off → filter → block → off. `filter` = required, `block` = hidden.
 */
export type TagChipState = 'off' | 'filter' | 'block';

/** The account's own site-side filters, as id lists. */
export interface AccountFilters {
  loggedIn: boolean;
  tags: number[];
  categories: number[];
  models: number[];
  uploaders: number[];
}

// ── Account ───────────────────────────────────────────────────────────────

export interface UserProfile {
  id: number;
  username: string;
  avatarUrl?: string;
  profileUrl?: string;
}

export interface AuthState {
  isAuthenticated: boolean;
  user: UserProfile | null;
  accountFilters: AccountFilters;
  /** A DDoS-Guard/browser-verification challenge is blocking the session. */
  verificationRequired: boolean;
}

/** Account library tabs (`/my/…` pages). */
export type AccountTab = 'favorites' | 'history' | 'subscriptions';

/** Subscription targets the site supports. */
export type SubscribeKind = 'model' | 'user' | 'category';

export interface PlaylistSummary {
  id: number;
  title: string;
  videosCount: number;
  containsVideo?: boolean;
  url: string;
  thumbUrl?: string;
}

// ── Library: history, queue, downloads ────────────────────────────────────

export interface WatchHistoryEntry {
  videoId: number;
  title: string;
  url: string;
  thumbUrl: string;
  durationSec: number;
  /** Resume position in seconds. */
  positionSec: number;
  updatedAt: number;
}

export interface QueueItem {
  videoId: number;
  title: string;
  url: string;
  thumbUrl: string;
  durationText: string;
  durationSec: number;
}

/** A locally favourited video (account favourites live on the site). */
export interface LocalFavoriteItem {
  videoId: number;
  title: string;
  url: string;
  thumbUrl: string;
  addedAt: number;
}

/** Everything the local library file persists. */
export interface LibraryState {
  history: WatchHistoryEntry[];
  queue: QueueItem[];
  localFavorites: LocalFavoriteItem[];
  /** Video ids removed locally — pushed as removals before pulling on two-way sync so removals never resurrect. */
  pendingFavouriteRemovals?: number[];
  offline: OfflineVideoItem[];
  downloadTasks: DownloadTask[];
}

export type DownloadStatus =
  | 'queued'
  | 'downloading'
  | 'paused'
  | 'completed'
  | 'failed'
  | 'cancelled';

/** A download job as shown in the queue drawer (persisted across restarts). */
export interface DownloadTask {
  id: string;
  videoId: number;
  title: string;
  qualityLabel: string;
  url: string;
  pageUrl: string;
  thumbUrl: string;
  fileName: string;
  destPath: string;
  status: DownloadStatus;
  receivedBytes: number;
  totalBytes: number;
  speedBps: number;
  etaSeconds: number;
  error?: string;
  createdAt: number;
}

/** Renderer -> main request to enqueue one rendition download. */
export interface EnqueueDownloadRequest {
  videoId: number;
  title: string;
  qualityLabel: string;
  url: string;
  pageUrl: string;
  thumbUrl: string;
  durationSec: number;
  durationText: string;
  tags: string[];
  categories: string[];
  models: string[];
}

/** Live state of one download job (progress events + queue snapshots). */
export interface DownloadProgress {
  id: string;
  videoId: number;
  status: DownloadStatus;
  receivedBytes: number;
  totalBytes: number;
  speedBps: number;
  etaSeconds: number;
  error?: string;
}

/** A persisted download record (the offline library's source rows). */
export interface OfflineVideoItem {
  videoId: number;
  title: string;
  pageUrl: string;
  filePath: string;
  mediaUrl: string;
  posterPath?: string;
  posterUrl: string;
  qualityLabel: string;
  fileSizeBytes: number;
  durationSec: number;
  durationText: string;
  tags: string[];
  categories: string[];
  models: string[];
  downloadedAt: number;
}

/** Ask the stream proxy to buffer one rendition for playback. */
export interface PrepareStreamRequest {
  videoId: number;
  qualityLabel: string;
  streamUrl: string;
  pageUrl?: string;
}

// ── AdShield ──────────────────────────────────────────────────────────────

export interface AdBlockRecord {
  url: string;
  domain: string;
  reason: string;
  timestamp: number;
}

export interface AdShieldStats {
  enabled: boolean;
  engineReady: boolean;
  blockedRequests: number;
  blockedPopups: number;
  blockedNavigations: number;
  recentBlocked: AdBlockRecord[];
}

// ── Localisation ──────────────────────────────────────────────────────────

/**
 * Locales this app ships. The set is scoped to what the site behind the
 * app supports (rule34video.com is English-only today); the localisation
 * infrastructure is always present so locales can be added here — one
 * dictionary file per locale under `renderer/i18n/locales/` — if the
 * site ever grows them.
 */
export type SupportedLocale = 'en';

export const SUPPORTED_LOCALES: readonly SupportedLocale[] = ['en'];

/** Locales that read right-to-left (consulted once such a locale ships). */
const RTL_LOCALES: ReadonlySet<string> = new Set(['ar', 'he']);

export function isSupportedLocale(value: unknown): value is SupportedLocale {
  return typeof value === 'string' && (SUPPORTED_LOCALES as readonly string[]).includes(value);
}

export function isRtlLocale(locale: string): boolean {
  return RTL_LOCALES.has(locale);
}

// ── Settings ──────────────────────────────────────────────────────────────

export type ColorScheme = 'dark' | 'light' | 'system';
export type OfflinePlaybackMode = 'in-app' | 'system';
export type LogLevel = 'error' | 'warn' | 'info' | 'debug';

/**
 * Persisted app settings (LocalStore, JSON). Secrets never live here: the
 * PIN is a `safeStorage`/PBKDF2 artefact behind `privacyPinEnabled`, and
 * account credentials live in the encrypted vault.
 */
export interface AppSettings {
  colorScheme: ColorScheme;
  /** UI locale (see SupportedLocale); 'en' until the user picks another. */
  locale: SupportedLocale;
  downloadsDir: string;
  preferredQuality: string;
  /** Where downloaded/offline videos open when played: in-app player or OS default media viewer. */
  offlinePlaybackMode: OfflinePlaybackMode;
  autoplayNext: boolean;
  defaultLoop: boolean;
  defaultVolume: number;
  /** Playback speed multiplier (player range 0.25×–2×). */
  defaultSpeed: number;
  adshieldEnabled: boolean;
  /** Transcode unplayable renditions via the built-in FFmpeg libraries (opt-in). */
  ffmpegEnabled: boolean;
  sfwBlurThumbnails: boolean;
  privacyPinEnabled: boolean;
  bossKeyEnabled: boolean;
  maxConcurrentDownloads: number;
  /** Main-process log levels per mode; `null` = silent (production default). */
  devLogLevel: LogLevel | null;
  prodLogLevel: LogLevel | null;
  hardFilter: HardFilterSettings;
}

/** Two-tier API cache counters (memory + disk). */
export interface CacheStats {
  entries: number;
  bytes: number;
}

// ── App info ──────────────────────────────────────────────────────────────

/** One available app update reported by the Tauri updater check. */
export interface AppUpdateInfo {
  version: string;
  notes: string;
  date: string;
}

/** Anything the renderer can safely learn about the running build. */
export interface AppInfo {
  name: string;
  version: string;
  electron: string;
  chrome: string;
  node: string;
  /** `process.platform` as a plain string so this file stays isomorphic. */
  platform: string;
  /**
   * Who draws the window controls on this OS, decided by the platform
   * adapter (`'native'` = OS/WM-provided, `'custom'` = renderer-drawn).
   */
  windowControls: 'native' | 'custom';
  /** True in the packaged production build. */
  isPackaged: boolean;
}

// ── Narrowing helpers ─────────────────────────────────────────────────────

export function asString(value: unknown, fallback = ''): string {
  return typeof value === 'string' ? value : fallback;
}

export function asNumber(value: unknown, fallback = 0): number {
  return typeof value === 'number' && Number.isFinite(value) ? value : fallback;
}

export function asBoolean(value: unknown, fallback = false): boolean {
  return typeof value === 'boolean' ? value : fallback;
}

export function asArray<T>(value: unknown, guard: (item: unknown) => item is T): T[] {
  if (!Array.isArray(value)) return [];
  return value.filter(guard);
}

export function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}
