# English message catalogue — the source of truth for message ids and copy.
# One file per locale; the registry in ../index.ts is the only place that
# knows them all. Variables are passed without the $ at call sites
# (t('key', { count: 3 })), plurals are Fluent select expressions fed by
# $count, and every locale implements the plural categories its language
# has (Intl.PluralRules via Fluent).

# Shared
common-loading = Loading…
common-retry = Retry
common-bridgeUnavailable = Bridge unavailable
common-viewAll = View all
common-loadMore = Load more
common-previous = Previous
common-next = Next

# Shell (App.tsx)
shell-back = Back
shell-home = R34V Player home
shell-brand = R34V Player
shell-searchPlaceholder = Search or paste a video URL…
shell-searchLabel = Search or paste a video URL
shell-primaryNav = Primary
shell-nav-dashboard = Dashboard
shell-nav-discover = Discover
shell-nav-catalog = Catalog
shell-nav-directory = Directory
shell-nav-library = Library
shell-nav-settings = Settings
shell-adshieldTitle = AdShield { $state } — { $count } blocked
shell-adshieldStateOn = on
shell-adshieldStateOff = off
shell-adshieldLabel = AdShield status — open Settings
shell-downloadsActive =
    { $count ->
        [one] { $count } active download
       *[other] { $count } active downloads
    }
shell-downloadsLabel = Active downloads — open Library
shell-signIn = Sign in

# Window controls
window-controls = Window controls
window-minimize = Minimize
window-maximize = Maximize
window-close = Close

# Error boundary / verification
error-title = Something went wrong
error-reload = Reload app
verification-title = Browser verification required
verification-body =
    The site is asking for a browser check before serving content.
    Complete it in the built-in browser window, then retry.
verification-action = Open verification window

# PIN lock
pin-title = PIN lock
pin-heading = R34V Player
pin-enter = Enter PIN
pin-unlock = Unlock
pin-incorrect = Incorrect PIN
pin-failed = Verification failed — try again.

# Tag chip
chip-requiredTag = required
chip-blockedTag = blocked
chip-requiredSuffix = {" "}(required)
chip-blockedSuffix = {" "}(blocked)
chip-changeHint = { $label }{ $suffix } — click to change

# Video card
card-watched = Watched

# Dashboard
dashboard-title = Dashboard
dashboard-subtitle = Your library, queue, and downloads at a glance.
dashboard-heroLabel = Continue watching featured
dashboard-continueKicker = Continue watching
dashboard-resume = Resume
dashboard-ofDuration = { $position } of { $duration }
dashboard-timeLeft = {" · "}{ $time } left
dashboard-statFavourites = Local favourites
dashboard-statHistory = Watch history
dashboard-statQueue = Watch queue
dashboard-statOffline = Offline downloads
dashboard-statActiveDownloads = Active downloads
dashboard-statAdshieldBlocks = AdShield blocks
dashboard-statAdshieldReady = Engine ready
dashboard-statAdshieldOff = AdShield off
dashboard-statCache = API cache
dashboard-continueTitle = Continue Watching
dashboard-continueLabel = Continue watching
dashboard-continueEmpty = Videos you watch will collect here — pick up right where you left off.
dashboard-upNextTitle = Up Next
dashboard-upNextLabel = Up next
dashboard-upNextEmpty = Queue videos to watch them back to back.
dashboard-downloadsTitle = Downloads
dashboard-downloadsLabel = Downloads
dashboard-downloadsEmpty = No downloads yet — grab a video from its page.
dashboard-offlineTitle = Recent Offline
dashboard-offlineLabel = Recent offline
dashboard-offlineEmpty = Completed downloads play offline from here.
dashboard-downloadDone = Done · { $size }
dashboard-downloadProgress = { $status } · { $pct }%

# Discover
discover-title = Discover
discover-popular = Popular
discover-latest = Latest
discover-popularEmpty = Nothing popular to show right now.
discover-latestEmpty = No latest videos to show right now.

# Catalog
catalog-feedHome = Home
catalog-feedLatest = Latest Updates
catalog-feedTopRated = Top Rated
catalog-feedMostPopular = Most Popular
catalog-feedSearch = Search
catalog-searchTitle = Search: { $query }
catalog-sortBy = Sort by
catalog-sortDefault = Default order
catalog-sortNewest = Newest first
catalog-sortRating = Top rated
catalog-sortViewed = Most viewed
catalog-sortCommented = Most commented
catalog-sortFavourited = Most favourited
catalog-sortDuration = Longest
catalog-hiddenByFilters =
    { $count ->
        [one] { $count } hidden by your filters
       *[other] { $count } hidden by your filters
    }
catalog-empty = Nothing here yet.

# Browse filters bar
browse-filters = All filters
browse-tags = Tags
browse-categories = Categories
browse-artists = Artists
browse-type = Type
browse-dateAdded = Date added
browse-duration = Duration
browse-qualityUploaders = Quality, uploaders
browse-quality = Quality
browse-uploaders = Uploaders
browse-clearAll = Clear all
browse-searchKind = Type to search…
browse-removeFilter = Remove { $label }
browse-anyTime = Any time
browse-past24h = Past 24 hours
browse-past2d = Past 2 days
browse-pastWeek = Past week
browse-pastMonth = Past month
browse-past3m = Past 3 months
browse-pastYear = Past year
browse-anyDuration = Any
browse-under1m = Under 1 min
browse-1to5m = 1-5 min
browse-5to20m = 5-20 min
browse-over20m = Over 20 min
browse-durationCustom = Custom range (minutes)
browse-durationMin = Min (min)
browse-durationMax = Max (min)
browse-durationApply = Apply
browse-durationAtLeast = ≥ { $min }
browse-durationAtMost = ≤ { $max }
browse-durationRange = { $min }–{ $max }
browse-qualityAny = Any quality
browse-hd720 = HD 720p+
browse-fhd1080 = Full HD 1080p+
browse-4k = 4K
browse-uploadersAny = All uploaders
browse-verified = Verified uploaders
browse-unverified = Unverified uploaders
browse-groupStraight = Straight
browse-groupGay = Gay
browse-groupFuta = Futa
browse-groupMusic = Music
browse-groupIwara = Iwara

# Taxonomies (Directory)
directory-title = Directory
directory-kindsLabel = Directory kind
directory-kindCategories = Categories
directory-kindTags = Tags
directory-kindModels = Models
directory-kindPlaylists = Playlists
directory-filterPlaceholder = Filter this page…
directory-filterLabel = Filter this page by name
directory-sortLabel = Sort directory
directory-pagerLabel = Directory pages
directory-pageLabel = Page { $page }
directory-emptyPage = Nothing on this page — this is likely the end of the list.
directory-emptyKind = No entries found here yet.
directory-emptyFilter = No entries on this page match the filter.
directory-noImage = No image
directory-videos =
    { $count ->
        [one] { $count } video
       *[other] { $count } videos
    }

# Video page
video-loading = Loading video…
video-notFound = Video not found.
video-votes =
    { $count ->
        [one] {" "}({ $count } vote)
       *[other] {" "}({ $count } votes)
    }
video-views = { $views } views
video-addTo = Add to
video-favourite = Favourite
video-favouriteTitle = Local favourite
video-siteFavourite = Site fav
video-siteFavouriteTitle = Site favourite
video-queue = Queue
video-queueTitle = Watch queue
video-download = Download
video-downloadTitle = Download this quality
video-offlineCopy = Offline copy ({ $quality })
video-loadOnline = Load online details
video-like = Like
video-dislike = Dislike
video-subscribed = Subscribed
video-subscribe = Subscribe
video-byline = by
video-browse = Browse { $name }
video-comments = Comments
video-commentsCount = Comments ({ $count })
video-commentPlaceholder = Write a comment…
video-commentLabel = Write a comment
video-post = Post
video-signInToComment = Sign in to comment.
video-noComments = No comments yet.
video-you = You
video-now = now
video-watchQueueHeading = Watch queue ({ $count })
video-watchQueueLabel = Watch queue
video-removeFromQueue = Remove { $title } from queue
video-related = Related
video-relatedLabel = Related videos
video-groupCategories = Categories
video-groupModels = Models
video-groupTags = Tags

# Player
player-noSources = No playable sources reported for this video.
player-label = Video player: { $title }
player-failed = Playback failed for this rendition.
player-buffering = Buffering…
player-preparing = Preparing stream…
player-seek = Seek
player-play = Play
player-pause = Pause
player-previousFrame = Previous frame
player-previousFrameTitle = Previous frame (,)
player-nextFrame = Next frame
player-nextFrameTitle = Next frame (.)
player-quality = Quality
player-speed = Playback speed
player-loop = Loop
player-clearAbLoop = Clear A–B loop
player-abLoopRange = A–B loop { $a }–{ $b } (click to clear)
player-abStartSet = A set at { $a } — click again for B
player-setAbLoop = Set A–B loop points
player-setAbLoopTitle = Set A–B loop (press twice: A then B)
player-mute = Mute
player-unmute = Unmute
player-volume = Volume
player-pip = Picture in picture
player-theater = Theater mode
player-theaterTitle = Theater mode (T)
player-fullscreen = Fullscreen
player-fullscreenTitle = Fullscreen (F)

# Library
library-title = Library
library-sectionsLabel = Library sections
library-tabFavourites = Favourites
library-tabHistory = History
library-tabQueue = Queue
library-tabDownloads = Downloads
library-tabOffline = Offline
library-onDevice = On this device
library-noLocalFavourites = No local favourites yet — tap the heart on a video.
library-removeFavourite = Remove { $title } from favourites
library-removeFavouriteTitle = Remove favourite
library-onAccount = On your account
library-signInForFavourites = Sign in to see site favourites here.
library-noSiteFavourites = No site favourites on the first page.
library-watchHistory = Watch history
library-clearHistory = Clear history
library-historyEmpty = Videos you watch will collect here with resume positions.
library-ofDuration = { $position } of { $duration }
library-watchQueue = Watch queue
library-queueEmpty = Add videos with the Queue button on their page.
library-moveUp = Move { $title } up
library-moveDown = Move { $title } down
library-removeFromQueue = Remove { $title } from queue
library-downloads = Downloads
library-clearFinished = Clear finished
library-noDownloads = No downloads yet.
downloads-statActive = Active
downloads-statSpeed = Live speed
downloads-statCompleted = Completed
downloads-statStorage = Offline storage
downloads-statFailed = Failed
downloads-filterAll = All ({ $count })
downloads-filterActive = Active ({ $count })
downloads-filterCompleted = Completed ({ $count })
downloads-filterFailed = Failed ({ $count })
downloads-pauseAll = Pause all
downloads-resumeAll = Resume all
downloads-retryFailed = Retry failed
downloads-filterEmpty = No downloads in this view.
library-offlineLibrary = Offline library
library-offlineEmpty = Completed downloads play offline from here.
library-downloadSpeed = {" · "}{ $speed }/s
library-downloadEta = {" · "}{ $pct }% · ETA { $eta }
library-downloadError = {" · "}{ $error }
library-pauseDownload = Pause download
library-resumeDownload = Resume download
library-retryDownload = Retry download
library-cancelDownload = Cancel download
library-revealFile = Reveal file in folder
library-playInApp = Play in app
library-openSystemPlayer = Open in system player
library-deleteOffline = Delete offline copy of { $title }
library-deleteOfflineTitle = Delete offline copy

# Settings
settings-title = Settings
settings-bridgeError = Bridge unavailable — settings need the desktop app.
settings-loadFailed = Could not load settings.
settings-loading = Loading settings…
settings-appearance = Appearance
settings-colourScheme = Colour scheme
settings-colourSchemeHint = System follows your OS light/dark setting.
settings-schemeDark = Dark
settings-schemeLight = Light
settings-schemeSystem = System
settings-language = Language
settings-languageHint = Interface language (more appear here if the site adds them).
settings-playback = Playback
settings-preferredQuality = Preferred quality
settings-preferredQualityHint = Used when opening a video (for example 720p).
settings-defaultSpeed = Default speed
settings-defaultSpeedLabel = Default playback speed
settings-defaultVolume = Default volume
settings-loopByDefault = Loop by default
settings-autoplayNext = Autoplay queue next
settings-autoplayNextHint = Play the next queued video when one ends.
settings-ffmpeg = FFmpeg transcoding
settings-ffmpegHint = Built-in libraries transcode codecs Chromium cannot play; direct playback otherwise.
settings-offlinePlayback = Downloaded video playback
settings-offlinePlaybackHint = Choose whether playing a downloaded video opens in-app or in your system media player.
settings-offlineInApp = In-app player
settings-offlineSystem = System media player
settings-downloads = Downloads
settings-downloadFolder = Download folder
settings-browse = Browse
settings-concurrent = Simultaneous downloads
settings-concurrentHint = 1–8 at a time.
settings-privacy = Privacy
settings-sfwBlur = SFW blur
settings-sfwBlurHint = Blur thumbnails until hovered.
settings-adshield = AdShield
settings-adshieldHint = Block ads, popunders, and trackers.
settings-bossKey = Boss key
settings-bossKeyHint = Ctrl+Shift+B (Cmd+Shift+B on macOS) instantly hides all windows.
settings-devLogging = Debug logging (development)
settings-devLoggingHint = Log file in the per-OS logs directory.
settings-devLoggingLabel = Debug logging in development
settings-prodLogging = Debug logging (production)
settings-prodLoggingHint = Off by default; enable only when reporting a bug.
settings-prodLoggingLabel = Debug logging in production
settings-logOff = Off (silent)
settings-logError = Errors only
settings-logWarn = Warnings +
settings-logInfo = Info +
settings-logDebug = Debug (verbose)
settings-account = Account

# Settings: PIN
pinPanel-label = Launch PIN
pinPanel-hintSet = A PIN is set — entering a new one replaces it.
pinPanel-hintUnset = Optional lock on launch (stored as a salted hash, never the PIN itself).
pinPanel-newPlaceholder = New PIN
pinPanel-newLabel = New PIN
pinPanel-confirmPlaceholder = Confirm
pinPanel-confirmLabel = Confirm new PIN
pinPanel-change = Change PIN
pinPanel-set = Set PIN
pinPanel-currentPlaceholder = Current PIN
pinPanel-currentLabel = Current PIN to remove
pinPanel-remove = Remove PIN
pinPanel-mismatch = PINs do not match.
pinPanel-saved = PIN saved.
pinPanel-tooShort = PIN must be at least 4 characters.
pinPanel-saveFailed = Could not save the PIN.
pinPanel-currentIncorrect = Current PIN is incorrect.
pinPanel-removed = PIN removed.
pinPanel-removeFailed = Could not remove the PIN.

# Settings: account
account-verificationNote = The site is asking for a browser verification. Open the browser window to complete it.
account-syncFilters = Sync site filters
account-openWindow = Open browser window
account-signOut = Sign out
account-signInNote =
    Sign in with your site username and password. The password is never stored —
    only the session cookie in the app's private storage.
account-verificationRequired = Browser verification is required before sign-in can complete.
account-username = Username
account-password = Password
account-signIn = Sign in
account-signInWindow = Sign in with browser window
account-filtersSynced =
    { $count ->
        [one] Synced site filters: { $count } blocked entry.
       *[other] Synced site filters: { $count } blocked entries.
    }
account-notSignedIn = Not signed in on the site right now.
account-syncFailed = Filter sync failed — try again.
account-signedInAs = Signed in as

# Hard filtering
hardFilter-title = Hard filtering
hardFilter-enabled = Hard filtering
hardFilter-enabledHint = Hide matching videos everywhere. Off shows everything.
hardFilter-sync = Sync account filters
hardFilter-syncHint = Merge your site filters (my_filters.php) when signed in.
hardFilter-accountMerged =
    { $count ->
        [one] Effective blocked set includes { $count } additional account filter from your site account.
       *[other] Effective blocked set includes { $count } additional account filters from your site account.
    }
hardFilter-keywords = Muted title keywords
hardFilter-keywordsHint = Comma-separated; videos whose title contains any are hidden.
hardFilter-keywordsPlaceholder = word, another word
hardFilter-minDuration = Minimum duration (seconds)
hardFilter-minDurationHint = 0 = no minimum. Unknown durations are never hidden.
hardFilter-minDurationLabel = Minimum duration in seconds
hardFilter-maxDuration = Maximum duration (seconds)
hardFilter-maxDurationHint = 0 = no maximum.
hardFilter-maxDurationLabel = Maximum duration in seconds
hardFilter-minRating = Minimum rating (%)
hardFilter-minRatingHint = 0 = no minimum. Unvoted videos are never hidden.
hardFilter-minRatingLabel = Minimum rating percent
hardFilter-blockedTags = Blocked tags
hardFilter-requiredTags = Required tags
hardFilter-blockedCategories = Blocked categories
hardFilter-blockedModels = Blocked models
hardFilter-blockedUploaders = Blocked uploaders
hardFilter-noneYet = None yet — block or require tags from a video page.
hardFilter-noneBlocked = None blocked.
hardFilter-removeChip = Remove { $label }
hardFilter-removeUploader = Remove uploader { $id }
hardFilter-manageHint = Manage these lists by clicking tags on a video page: click cycles required → blocked → off.
