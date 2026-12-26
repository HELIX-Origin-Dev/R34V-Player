# Changelog

All notable changes to **R34V Player** will be documented in this file.

The format is based on [Keep a Changelog](https://keepachangelog.com/en/1.1.0/), and this project adheres to [Semantic Versioning](https://semver.org/spec/v2.0.0.html).

## [Unreleased]

## [0.8.1] - 2026-12-26

### Removed

- **Holiday icon switching:** removed seasonal holiday icon switching code, hooks, bundled assets, and the unused `chrono` dependency across all platforms (`postinst.sh` keeps cleanup of legacy holiday shadow `.desktop` files).

### Fixed

- **Linux Wayland window icon:** stopped stripping spaces in `set_gtk_program_name` so GTK `prgname` matches the packaged `R34V Player.desktop` entry on Wayland.
- **Packaged app icon:** updated `scripts/build-app.mjs` to use the existing `src-tauri/icons/icon.png` instead of missing `src-tauri/icons/source.png` so builds no longer fall back to the builder default icon.

## [0.8.0] - 2026-12-25

### Added

- **Tauri v2 rebuild (desktop & mobile):** replaced the Electron shell with a native Tauri v2 + React 19 application backed by a dedicated Rust SQLite worker thread (`taurifier-store.db`), an in-memory TTL API cache, native WebView playback, and per-OS Rust platform modules (`windows`, `macos`, `linux`, `mobile`).
- **System-derived device theme & all-Linux-DE color mode:** automatically follows OS light/dark mode and accent color across Windows (`UISettings`), macOS (`AppleInterfaceStyle`), Android/iOS, and Linux desktops (`GTK_THEME`, XDG Desktop Portal `org.freedesktop.appearance`, GNOME/Budgie `gsettings`, KDE `kdeglobals`, XFCE `xfconf-query`, Cinnamon/MATE, and GTK 3/4 `settings.ini`).
- **Purpose-built video Dashboard & consolidated 5-page dock:** redesigned home screen with an auto-cycling Popular spotlight hero, 5-card live status bar, Continue Watching carousel, edge-aligned Favourites wall beside stacked Downloads and Up Next Queue panels, and Latest rail inside a 5-page dock (**Dashboard**, **Discover** [Discover/Catalog/Directory], **Library**, **Downloads**, **Settings**) with bottom-bar Back and dynamic portaled Pagination.
- **Halloween seasonal icons (Oct 1–31):** added the Halloween icon variant across all 5 platforms alongside Christmas (Dec 1–25) and New Year (Dec 31 + Jan 1), plus a regenerated stamped branding kit and refreshed documentation portal.

### Changed

- **Settings & authentication:** pinned the username/password **Account** sign-in card full-width at the top of Settings, arranged remaining settings cards in a gapless balanced two-column masonry layout, removed external browser-window login, replaced separate Favourite/Site-fav/Queue buttons with a unified `+ Add to` popover menu, and enforced non-toggleable signed-out thumbnail blur with click-to-login redirection.
- **Two-way sync with removal tombstones:** deleting a synced favourite and resyncing pushes the removal to `rule34video.com` first and never resurrects the removed item.

### Fixed

- **Linux holiday-shadow auto-removal & multi-distro categories:** added `src-tauri/linux/postinst.sh` (wired to deb/rpm `postInstallScript`), `--clear-holiday-icon`, and `$XDG_DATA_DIRS` system-entry refresh with symlink safety and atomic writes so stale user-shadow `.desktop` files are cleared automatically across Linux distros and flavors.
- **Linux desktop menu categories:** updated the `.desktop` template, AppStream metainfo, and fallback desktop entry to declare `Categories=Network;AudioVideo;Video;` so R34V Player appears under both **Internet** and **Multimedia** instead of Lost & Found on FreeDesktop/KDE menus.
- **Taxonomy autocomplete & numeric tag parsing:** updated `suggestTaxonomy` and `parseTaxonomyList` for current `rule34video.com` responses and added CDN capability wildcards so video posters and streams load reliably in native WebViews.

## [0.7.0] - 2026-12-18

### Added

- **Dual-Phase API Engine (`BrowserAPIEngine` + `R34vFeedEngine`):** introduced an event-driven, zero-polling hidden Chromium browser-session background service (`src/main/services/browserApiEngine.ts`, `images: false`, persistent `persist:r34v` session, genuine desktop Chrome UA, disposed on quit) coupled to a main-process local filter and deterministic disjoint ID-slot engine (`src/main/services/r34vFeedEngine.ts`, `api:feedPage`) backed by extended in-memory + persistent disk cache TTLs (`PersistentCache`).
- **Offline playback mode setting, Min/Max duration filter, & live rating controls:** added `offlinePlaybackMode` (`in-app` vs `system` player) in Settings, optional Min/Max duration inputs + custom chip in `BrowseFilters`, green ThumbsUp / red ThumbsDown rating buttons wired to the live KVS async vote endpoint, and a download management/statistics overhaul in `DownloadsPage.tsx`.

### Changed

- **Strict 4×8 desktop / 1×8 mobile grid & flush edge-to-edge cards (`CatalogPage.tsx`, `DiscoverPage.tsx`, `VideoCard.module.scss`):** replaced "Load more" with route-persisted disjoint pagination across **4 rows × 8 cols (32 slots)** on desktop (1×8 Popular rail; single-column max-8 mobile), restored Modern-XP card panels, removed `<button>` default padding (`padding: 0; align-items: stretch;`), and locked `object-fit: cover` inside `16:9` viewports.
- **Strict packaging icon checks (`scripts/build/package.mjs`):** packaging now fails fast if required platform icons (`windows/icon.ico`, `macos/icon.icns`, Linux AppImage icon, or `build/icons/`) are missing.

### Fixed

- **Video playback & stream proxy (`src/main/index.ts`, `streamProxy.ts`, `EnhancedVideoPlayer.tsx`, `VideoPage.tsx`):** fixed `r34v-media://` standard-scheme routing (`url.hostname` for `stream`/`local`/`poster`), allowed `fullscreen` permission, hardened Windows `.part` rename handling, fixed A–B loop first-click freeze and Retry reload, and prioritized offline downloads with 0 API calls.
- **Window/taskbar icon & Windows AUMID (`src/main/services/appIcon.ts`, `src/main/index.ts`, `scripts/_iconStamp.mjs`):** added shared `appIcon.ts` passing native `.ico` paths to `win.setIcon()` at creation and `ready-to-show`, added `app.setAppUserModelId('com.helixorigin.r34vplayer')`, restricted runtime fallback strictly to the packaged app executable (never framework `electron.exe`), and stamped dev Electron binaries during `dev`/`cdp-smoke` runs.

## [0.6.1] - 2026-12-18

### Changed

- **Split installer resources & Welcome prep progress (`scripts/build/installer.mjs`, `Launcher.cs`, `main.cjs`):** separated setup payload into `embedded.zip` (Electron runtime cached by `runtimeStamp`), standalone `app.asar` (refreshed in place by `appStamp`), and standalone `engine.exe` (`--extract-engine` with progress reporting), updated splash wording, and added Welcome-page engine-prep progress gating `Next` until ready (`/S` waits automatically).
- **Portal & release workflow alignment:** updated shared `portal/_sass/content.scss`, `portal/scripts/build-pages.mjs` (`ASSET_VERSION = '20261218a'`), and `.github/workflows/release*.yml` with failing-step error-log extraction and bounded autofix PR chaining.

## [0.6.0] - 2026-12-18

### Added

- **Standalone Android app (Capacitor):** builds standalone universal Android APKs via `@capacitor/android` (`com.helixorigin.r34vplayer`) sharing `src/shared/kvsParser.ts` with desktop, adding `HelixSecureStoragePlugin` (AndroidKeyStore AES-256-GCM + salted PBKDF2-SHA256 PIN), `HelixSafeBrowserPlugin` (isolated interactive session), `HelixDownloadsPlugin` + `HelixOfflineWebViewClient` (resumable `.part` downloads and HTTP `Range` `206 Partial Content` local MP4 playback), 5-tab mobile navigation with top Catalog/Directory switcher and bottom-sheet `BrowseFilters`, and automated APK build/attach jobs in `release.yml` and `release-scan.yml` (release signing gated behind `ANDROID_KEYSTORE_*` org secrets).

### Changed

- **Start Menu shortcuts:** Windows Setup installs the Start Menu shortcut under the publisher folder (`HELIX Origin\R34V Player.lnk`) instead of a standalone per-app folder, and cleans up legacy per-app Start Menu shortcuts on upgrade and uninstall.

## [0.5.3] - 2026-12-18

### Fixed

- **Title-bar icon refreshed:** `src/renderer/assets/app-icon.png` was the pre-regeneration mark — re-copied from the current branding kit (256px dark) so the title bar shows the new play/filmstrip artwork.
- **MirrorImage final-failure placeholder + hover previews:** after the fallback source fails too, a transparent pixel is swapped in instead of the broken-image glyph; the seek-bar hover preview now renders through MirrorImage (failed frames degrade cleanly instead of flashing a broken glyph).
- **Bounded quit flush:** pending store/cache writes now settle (max 3s) before exit instead of racing process shutdown; background writers can never hang the quit.
- **Installer first launch:** the single-file setup stub now shows a splash while the one-time payload extraction runs and keeps the extraction cache under `%LOCALAPPDATA%\HELIX-Origin\` instead of `%TEMP%` (survives temp cleanup, so repeat launches stay instant).

## [0.5.2] - 2026-12-18

### Changed

- **Branding icons regenerated (org raster standard):** new purpose-fit video-player app icon across the full branding kit (masters, favicons, banners, social cards, platform icon bundles); `build/icons/` refreshed as an exact mirror of `branding/icons/`.

## [0.5.1] - 2026-12-17

### Fixed

- **Packager sign logline:** the `--sign` step no longer warns "code signing is not wired yet" — it now correctly reports that the app binary is unsigned by design and installer signing runs in the installer step (log-only; no behavior change).

### Changed

- **Release workflow is now notes-only:** it creates the release with template-rendered notes and pre-appended packaging slots; it no longer searches CI packaging artifacts or builds assets in the release flow.
- **Standalone packaging workflow:** `packaging-build.yml` (daily check + manual dispatch with explicit tag) builds Windows/Linux/macOS assets in per-platform matrix legs with stagger slots, attaches them to the latest release, and fills only its own notes slots. Versions and shipped assets are unchanged by this rework.
- **CI is validation-only:** branch/PR CI runs the lab quality gate; the lab test suite never packages or consumes macOS runners (its electron-package profile is retired).
- **macOS x64 packaging fix:** ad-hoc codesigning now seals bare Mach-O helper binaries (e.g. Electron Framework's `app_shim_loader`, unsigned upstream on x64 builds) deepest-first before their frameworks — `codesign` previously rejected the framework with "code object is not signed at all". Packaging caches are also arch-scoped so x64/arm64 legs can never poison each other.

## [0.5.0] - 2026-12-17

### Fixed

- **Installer engine (NSIS plugins, org standard):** LockedList gate — an update or uninstall attempted while R34V Player is running now aborts before any file is touched, with the locking instance named in the install log (previously files could be half-overwritten). WinShell shortcut stamping is wired in and activates automatically when the app sets an explicit runtime AppUserModelId (none today — shortcuts stay unstamped rather than carrying a mismatched ID).
- **Shell standardization (org standard §6):** titlebar is now the standard 44px (`$titlebar-height` token, was 36px) and custom window-control buttons are the standard 38×28px (were 32×24px). The bottom bar already matched the standard metrics (53px, 44×36px buttons, 20px icons) and is unchanged.
- **Faster startup:** auth vault/session restore no longer blocks window creation — the window paints after the store load alone and the signed-in state lands via the existing auth-changed broadcast.
- **Dashboard discovery rails:** Popular (row of five) and Latest (ten) rails under the local panels, using the same backfilled catalog feeds as Discover (hard filter respected), each linking to its full catalog surface. Verification or fetch failure simply omits the rails.
- **Minimal titlebar (org standard §6):** the titlebar no longer carries a search form or status pills (AdShield, active downloads, account/sign-in). Search (including pasted video URLs) lives on the Catalog page, which gained its own search field; AdShield and account live in Settings; downloads in Library.
- **Modern-XP visual alignment (org standard):** primary/secondary buttons adopt the installer's gradient + deep-border + inset-bevel treatment (new `$color-accent-deep` token); the Setup wizard gains the sidebar/content bevel separator, 44px topbar row, and standard 38×28px captions.
- **Modern-XP completion (apps + installer):** the full sunken-bevel/flat-plastic system now covers every element — solid darker content ground, engraved panels/buttons/bar keys (no bubbled raised keys), gloss color-blend on hover/fills, 4px key/input radii, red gloss close key, sunken inputs/progress, soft-filled dock glyphs, Tahoma UI + Trebuchet headings — in the app and the Setup installer alike, per the org palette now locked in helix-standards.
- **Release asset filenames are version-free:** Linux tarball/AppImage/deb (and macOS DMG) no longer embed the version in their filenames — like the Setup exe, the version lives in the tag and release title (internal package metadata still carries it).
- **All-arch releases:** packaging now produces arm64 assets alongside x64 on Windows and Linux (arm64 7-Zip pins where bundled; aarch64 AppImage tooling; `-arm64` Setup suffix on Windows).
- **Downloads is its own destination:** the Library downloads tab graduated to a standalone Downloads page (dock item + route) holding the live queue (progress/speed/ETA, pause/resume/retry/cancel/reveal) and clear-finished. Library keeps Favourites/History/Queue/Offline.

## [0.4.0] - 2026-12-16

Ground-up rebuild of R34V Player on the HELIX Electron standard (Windows/macOS/Linux): custom packager (no electron-builder), org-standard Setup installer (custom shell + NSIS engine), Browse filters bar, Fluent localisation infrastructure, and full native packaging on all three OSes — Windows installer, macOS DMG, Linux deb/AppImage/tarball.

### Changed

- **Licence: MIT → GPL-3.0-or-later.** The app statically links full FFmpeg (GPLv3-or-later including libx264/libx265 and FDK-AAC) via the node-av native addon (maximum codec/encoder support, no runtime downloads), so the combined work is now distributed under the GPLv3. Corresponding FFmpeg/node-av sources remain available from their upstream projects.

### Added
- **Foundation (rebuild Phase 1a):** modular `scripts/` tooling over a shared kernel (build/check/dev/clean entry points, `--dry-run` everywhere), `VERSION` as the version source of truth, both TypeScript projects (renderer + Electron main/preload/shared), Vite and ESLint configs, the per-OS platform adapter layer (`windows`/`macos`/`linux` — the only place `process.platform` appears), app-directory/logger/window-sizing/navigation services, a minimal `app:`/`win:` IPC contract with the preload bridge, and a boot-shell renderer proving the bridge and per-OS window chrome.
- **Shared domain contracts (rebuild Phase 1b):** the KVS domain model (catalog/video, taxonomies, hard-filter settings, account, library, downloads, AdShield stats, app settings) plus pure logic — two-layer hard filtering with per-reason hide tallies and account-filter merge, AdShield domain/path/host rules with CDN referer policy, KVS feed-URL shaping and video-id parsing, and duration/byte/Range formatting helpers.
- **Local store (rebuild Phase 2a):** settings and library (watch history, watch queue, local favourites) persisted as pretty JSON with serialized atomic writes and per-field normalisation (hand-editable files degrade safely), plus a PBKDF2 privacy PIN whose material never reaches the renderer. Settings/library IPC with live change events.
- **Catalog client + parser (rebuild Phase 2c):** KVS catalog/detail/ taxonomy fetching with a two-tier cache and two-layer hard filtering, HTML parsing in a background worker (never on the main thread), account-scoped cache keys, and DDoS-Guard verification challenges surfaced as typed results instead of dead grids.
- **AdShield (rebuild Phase 2d):** session-wide request interception — curated hard rules plus the EasyList/EasyPrivacy engine loaded in the background, CDN referer synthesis, popunder/navigation blocking with per-kind counters, and a persisted on/off toggle surfaced in live stats.
- **Auth (rebuild Phase 2e):** username+password sign-in against a persistent session (the password is never stored; only a username hint in the encrypted vault), an embedded SafeBrowser window for sign-in and browser-verification challenges, account-filter sync, and account actions (favourites, playlists, ratings, subscriptions, comments) through the catalog client.
- **Stream proxy (rebuild Phase 2f):** progressive buffer-to-disk playback over a local media protocol — resilient sequential fetching with range resume, tailing reads, far-seek targeted chunks, automatic token refresh on expired rendition URLs, and a capped on-disk cache.
- **Download manager (rebuild Phase 2g):** offline MP4 downloads with a persistent queue that survives restarts — concurrency caps, live progress, pause/resume from partial files, cancel/retry/clear, and an offline library playable locally without network.
- **Discover & Catalog (rebuild Phase 3c):** backfilled fixed grids that stay full despite hard-filter removals (Popular row of five, Latest rows of seven, Catalog 7×3 with load-more), sort controls, hover video previews, taxonomy filter/block chips, and a verification panel for browser-challenge responses.
- **Video detail & player (rebuild Phase 3d):** enhanced player over the stream proxy (quality switcher, 0.25×–2× speeds, hover scrub previews, loop/A–B, frame stepping, PiP/theater/fullscreen, keyboard shortcuts, resume + history), plus detail actions — favourites, watch queue with autoplay, downloads, ratings, subscriptions, comments, and taxonomy chips carrying real ids.
- **Boss key (rebuild Phase 2h):** a global hotkey (`Ctrl/Cmd+Shift+B`, opt-in in settings) that instantly hides/shows all windows, with the renderer overlay sync event to follow in the shell rebuild.
- **FFmpeg libraries (rebuild Phase 2i):** built-in FFmpeg via the full `node-av` bindings (libraries only, nothing to install at runtime) — stream probing with a conservative playability decision, fragmented-MP4 transcoding for codecs Chromium cannot play (hardware H.264 where available, libx264 software fallback otherwise), and lossless faststart remux.
- **Renderer shell (rebuild Phase 3a):** the standard app shell — top bar with back/global search/status pills and per-OS window controls, icon dock, typed routing with per-route scroll restoration, persisted dark/light/system theme, PIN lock and boss-key overlays.
- **Dashboard (rebuild Phase 3b, redesigned Phase 3e):** media-player home screen — hero resume banner, clickable stat cards, and purpose-sized panels (large Continue Watching tiles with play overlay + progress, compact Up Next/Downloads rows, recent offline covers) on a 6-column grid with fixed slot heights.
- **Library (rebuild Phase 3e):** one destination with internal tabs — local + account favourites, history with resume positions, reorderable watch queue, live downloads with pause/resume/cancel/retry, and the offline library (deletable, playable without network).
- **Settings (rebuild Phase 3f):** full settings surface — appearance (colour scheme incl. system), playback (preferred quality, default speed/volume/loop, queue autoplay, FFmpeg transcoding), downloads (folder picker, concurrency), privacy (SFW blur, AdShield, boss key, launch PIN with change/remove, per-environment log levels), hard filtering (muted keywords, duration/rating bounds, blocked/required tag/category/model/uploader lists with site-filter sync), and account (sign-in, browser window, filter sync, sign-out). Passwords are never stored.
- **Directory (rebuild Phase 3g):** browse the site's categories, tags, models, and playlists from one page — kind tabs, sorting, per-page name filter, and pagination — with each entry opening its catalog.
- **Localisation infrastructure (rebuild Phase 3h):** every interface string now runs through a Fluent message catalogue (321 English messages, typed ids, plural handling) behind a persisted language setting. English is the only shipped locale — matching the site, which is English-only today — with the machinery ready for more locales if the site ever adds them.
- **Browse filters bar (catalog):** an All filters toolbar on catalog pages — Tags, Categories, and Artists autocomplete multi-selects (live site suggestions), Type/source groups (Straight, Gay, Futa, Music, Iwara), Date added and Duration presets, and Quality/uploaders filters — with active-filter chips, one-click removal, and clear-all. Filter state rides the catalog route, so Back restores the exact filtered page.

> History below is ported verbatim from the pre-rebuild changelog so the
> project's release history (0.1.0–0.3.0) is preserved in this repository.

## [0.3.0] - 2026-12-12

### Added
- **Dashboard (new home page):** Stat cards for watch history, Watch Queue, offline library (with total size), active downloads, AdShield blocks, and API cache entries/size; panels for Continue Watching (with resume progress), Up Next, active/recent downloads, and recent offline videos — all clickable through to playback or their sections. Discover remains one click away in the sidebar. The sidebar is consolidated with the dashboard's arrival: Browse is now Dashboard / Discover / Catalog (Top Rated and Most Popular remain reachable from Discover rows), and Categories/Tags/Artists collapse into a single Directory entry with in-page kind tabs.

## [0.2.0] - 2026-12-12

> **Breaking change:** the Android/Capacitor companion app has been removed; R34V Player is now desktop-only (Windows, macOS, Linux via Electron).

### Added
- **Back Navigation Restoration:** Opening a video and pressing Back now returns to the exact catalog/taxonomy/account page, sort order, and scroll position the user left, instead of resetting to page 1. Each history entry carries its own UI state.
- **Two-Tier API Cache:** Parsed catalog, video detail, taxonomy, and account results are cached in memory and persisted to disk (`PersistentCache`, per-resource memory/disk TTLs, LRU eviction, debounced atomic writes) in the Electron main process, keyed by request URL plus user/filter scope. Cache hits skip both network fetches and background-worker parsing; in-flight requests are deduplicated, verification responses are never cached, and mutations/filter changes invalidate the cache.
- **Optional FFmpeg Support:** Settings now detects a system FFmpeg (PATH or WinGet/Gyan install) or downloads an official build (BtbN GitHub releases with SHA-256 asset-digest verification on Windows/Linux, Evermeet on macOS) into the app cache. When enabled, streams Chromium cannot play (HEVC, VP9/AV1, AC-3 audio, …) are transcoded to fragmented MP4 by `StreamProxyService`, and completed downloads are faststart-remuxed for better seeking. All paths fall back to direct streaming when FFmpeg is unavailable, disabled, or fails.

### Removed
- **Android/Capacitor Companion:** Removed the unsupported Capacitor Android companion entirely (`android/`, Capacitor bridge/deps/scripts, Android CI/release jobs, and related docs). R34V Player is now desktop-only (Windows, macOS, Linux via Electron).

## [0.1.2] - 2026-12-11

### Fixed
- **Icon border gradient blend:** the app icon border now uses the org-standard full-frame gradient brush (`Rectangle(40, 40, 944, 944)` at 45°, cyan `#38BDF8` → indigo `#818CF8` at 52% → crimson `#F43F5E`) shared with the other HELIX apps, instead of a shorter point-to-point vector that tiled/wrapped and produced magenta/cyan discontinuities at the corners. Regenerated all icon sizes/containers, installer art, social cards, and banners from the corrected master, and `generate-icons.mjs` now also syncs the Android launcher mipmaps so they cannot drift from the desktop icon.

## [0.1.1] - 2026-12-10

### Fixed
- **Packaged Background Worker Resolution (`app.asar.unpacked`):** Bundled `electron/workers/bgWorker.ts` into a self-contained CommonJS file (`dist-electron/electron/workers/bgWorker.js`) via `esbuild` and scoped `asarUnpack` strictly to `bgWorker.js` so packaged installs resolve `shared/*` and `cheerio` without `Cannot find module '../../shared/hardFilter'`.
- **Non-Blocking Startup & Worker Offload (`cheerio` + EasyList + Cookies):** Split `shared/urlHelpers.ts` out from `shared/r34vParser.ts` and moved `parseLoginForm` into `bgWorker.js` so `cheerio` never loads on the Electron main thread, moved EasyList (`@ghostery/adblocker`) loading and third-party URL matching into `bgWorker.js`, deferred store hydration (`store.startHydration()`), Chromium `persist:r34v` partition setup (`auth.initBackground()`), and EasyList loading until after `createMainWindow()` and `did-finish-load`, replaced async cookie IPC lookups inside `webRequest.onBeforeSendHeaders` with an in-memory cached cookie snapshot, removed sync `fs.existsSync` from `workerClient.ts`, and added 20s fetch timeouts plus 30s worker RPC timeouts.
- **Launch PIN Persistence & Error Feedback:** Flushed Launch PIN updates immediately to disk (`store.setPrivacyPin`) and added loading/error feedback in the `SettingsPage` PIN form.
- **CSP, Navigation & Resilience Hardening:** Moved `'unsafe-inline'` / localhost dev CSP rules to a dev-only Vite plugin so production builds enforce strict `script-src 'self'`, restricted `file://` navigation strictly to the app's own `dist/index.html`, required `https://` in `isAllowedNavigationUrl`, added a React `ErrorBoundary` and bootstrap fallback UI, switched `AppContext` startup hydration to `Promise.allSettled`, fixed stale catalog race conditions in `useCatalog`, and fixed `StreamProxyService.enforceLruCap` file-count tracking.

## [0.1.0] - 2026-12-09

### Added
- **Cross-Platform App Architecture:** Built Electron 36 desktop (`Windows`, `macOS`, `Linux`) and Capacitor 9 Android companion (`Android 8+`) with React 19, Vite 6, TypeScript 5.8, and Modular SCSS.
- **Non-Blocking UI & Worker Engine:** Offloaded Cheerio DOM parsing, hard-filter evaluation, salted PBKDF2 PIN cryptography, and owned offline file deletion onto dedicated `worker_threads` (`electron/workers/bgWorker.ts`) with in-memory startup and async state persistence.
- **Built-In AdShield & CDN Header Guard:** Integrated `@ghostery/adblocker-electron` (disk-cached EasyList + EasyPrivacy) with curated VAST/popunder domain rules, popup blocking, and automatic `Referer` / `User-Agent` CDN injection on desktop and Android (`R34VNativePlugin`).
- **Progressive Stream Proxy (`r34v-media://stream/`):** Single sequential upstream buffer-to-disk streaming with HTTP `Range` recovery, automatic `403`/`410` `flashvars` token refresh, tailing `ReadableStream` seeking, and bounded LRU cache cleanup (`512 MB` / `12` files).
- **Enhanced Video Player:** Added quality switching (`360p`–`2160p`), hover timeline thumbnail previews, Loop + A-B segment loop markers, playback speed (`0.25x`–`2x`), frame-by-frame stepping, Picture-in-Picture, Theater Mode, Fullscreen Mode, keyboard shortcuts, Watch Queue autoplay, and watch history resume.
- **Two-Layer Hard Filtering:** Server-side `temp_skip_items` query exclusion combined with strict pre-render client removal across tags, categories, artists, title keywords, duration bounds, and minimum rating—plus account `/my_filters.php` sync.
- **Account Sync & Offline Library:** Direct credential login and ad-blocked Safe Browser Sign-In (`SafeAuthActivity` on Android), favorites, playlists, subscriptions, ratings, comments, concurrent `.mp4` download manager, and local Range-streaming Offline Library.
- **Privacy Suite:** One-click SFW thumbnail blur toggle, Global Boss Key (`Ctrl/Cmd+Shift+B`), and salted PBKDF2 Launch PIN lock.
- **Windows Maintenance Installer & Multi-OS Packaging:** Custom NSIS Update, Repair / Reinstall, and Uninstall maintenance dialog (`build/installer/installer.nsh`) preserving user data alongside macOS DMG/ZIP, Linux AppImage/DEB, Android APK workflows, branding kit, and mdBook documentation.

[Unreleased]: https://github.com/HELIX-Origin-Dev/r34v-player/compare/v0.4.0...HEAD [0.4.0]: https://github.com/HELIX-Origin-Dev/r34v-player/compare/v0.3.0...v0.4.0 [0.3.0]: https://github.com/HELIX-Origin-Dev/r34v-player/compare/v0.2.0...v0.3.0 [0.2.0]: https://github.com/HELIX-Origin-Dev/r34v-player/compare/v0.1.2...v0.2.0 [0.1.2]: https://github.com/HELIX-Origin-Dev/r34v-player/compare/v0.1.1...v0.1.2 [0.1.1]: https://github.com/HELIX-Origin-Dev/r34v-player/compare/v0.1.0...v0.1.1 [0.1.0]: https://github.com/HELIX-Origin-Dev/r34v-player/releases/tag/v0.1.0
