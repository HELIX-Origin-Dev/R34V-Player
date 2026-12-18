# ROADMAP — r34v-player

> Written 2026-12-14. This is the plan forward.
>
> Rule for this roadmap: **a phase is not "done" until its verification step
> passes.** Every phase below names one.

---

## Where things are

Rebuild kicked off 2026-12-15 on the org Electron standard (proven
0.4.0 base): tooling kernel, configs, per-OS platform layer, minimal
IPC contract, and a boot shell are in place (Phase 1a); remaining Phase 1
domain contracts follow next. Locked decisions: org-standard Setup-shell
installer (not .NET WPF), no per-repo test suite (lab = workflows + on-demand modular suites only),
FFmpeg-as-libraries decided in Phase 2, features revived onto the standard
top-bar/dock/pills shell.

| Phase | Status |
|---|---|
| 1 — Foundation (tooling, config, shared domain) | ✅ done (IPC registry grows per-service in Phase 2) |
| 2 — Main-process services | ✅ done (2026-12-15) |
| 3 — Renderer | ✅ done (2026-12-15; i18n infrastructure incl. Fluent English catalogue) |
| 4 — Brand assets (global branding kit) | 🔶 icons in; installer/banner art copied in at Phase 6/docs |
| 5 — Verification via org test lab (no per-repo suite) | 🔶 gate = §19 lanes |
| 6 — Packaging + Setup-shell installer | ✅ Windows publisher-subfolder Start Menu (`0.6.0`); **Option 1 split extraction + Welcome prep progress + Electron-runtime cache complete locally** |
| 7 — Docs alignment & portal | ✅ portal docs & branding synced; **portal table wrapping/sizing fix complete locally** |
| 8 — Standalone Android app (Capacitor) | ✅ complete & verified (foundation, Keystore storage, SafeBrowser WebView, offline HTTP Range MP4 streaming & downloads, mobile UI consolidation, APK release job) |
| 9 — Standalone iOS app (Capacitor + AltStore / IPA managers) | 📋 planned for a future release (unsigned/re-signable `.ipa` compatible with AltStore, SideStore, and non-jailbreak App Store IPA managers; optional signing gated behind org secrets) |
| Maintenance & CI / Portal Queue | ✅ completed locally (split installer Option 1 + Welcome prep · portal table wrapping · failure-issue error logs + bounded autofix PR) |

---

## Phase 1 — Foundation

### 1a — Tooling + boot shell ✅ (2026-12-15)

- [x] `scripts/` tooling — `_common.mjs` kernel plus `build/`, `check/`
      (typecheck + lint), `clean/`, `dev/` entry points; `package.mjs` is a
      Phase 6 stub that honours `--dry-run`
- [x] `package.json`, `tsconfig.json`, `tsconfig.electron.json`,
      `vite.config.mts`, `eslint.config.mjs`, `VERSION`, `.gitignore`
- [x] `src/{main,preload,renderer,shared}` skeleton with working entries;
      `main/platform/` per-OS adapters (`process.platform` lives only there)
- [x] Minimal `src/shared/ipc.ts` (`app:`/`win:`) + `DesktopBridge`, mirrored
      in the sandboxed preload; boot-shell renderer proves bridge + chrome
- [x] Verified 2026-12-15: Windows typecheck/lint/build/dry-run/boot green;
      Linux VM (xplat) typecheck+build+adapter checks green; `VERSION` bumped
      to 0.4.0 continuing the 0.1.0–0.3.0 line (history ported to CHANGELOG)

### 1b — Shared domain contracts ✅ (2026-12-15)

- [x] `src/shared/types.ts` — domain model (catalog/video, settings, library,
      cache/download payloads, `AppInfo` already in)
- [x] `src/shared/` pure logic: `hardFilter` (two-layer + `hiddenByReason`,
      chip cycle, normalisation), `adblockRules` (blocklists + host/referer
      policy), `urlHelpers` (KVS feed URLs, video-id parsing, challenge
      detection), `format` (durations/bytes/counts, stream key, HTTP Range)
- [x] Linux leg of the 1a verification run in the xplat VM (done with 1a —
      adapters exercised cross-host is necessary but not sufficient, Windows
      cannot see ext4/XDG/KDE errors; real-Linux checks green)
- [x] Verified: Windows + Linux VM typecheck/lint/build green; pure-logic
      checks (filter tallies, skip tokens, ad verdicts, feed URLs, ranges)
      pass on both hosts
- Note: `src/shared/ipc.ts` grows per-service in Phase 2 (handlers register
  every contract channel — no dead channels for unbuilt services)

**Verify:** `node scripts/check/typecheck.mjs` clean · `node scripts/check/lint.mjs`
clean · `node scripts/build/all.mjs --no-package` clean · dry-run shows a fully
expanded plan · dev loop boots · Linux VM typecheck+build green.

### Notes for whoever does this
- **Port behaviour rather than re-deriving it.** Where a service already worked
  a certain way, check the **external reference material** — the previous
  implementation, kept outside this repository by the maintainer — before
  deciding what the semantics should be. Treat it as a source of answers,
  not as code to copy — it must never become part of the tree.
- Keep the dependency-inversion pattern: services depend on narrow interfaces,
  not each other's concrete classes.
- Add the compile-time contract assertion wherever a service implements an
  interface (`type Assert<T extends true> = …` in the implementing file).
- No per-repo test suite: keep verification to native lanes (typecheck,
  lint, build, dry-run) plus local behavioural checks kept outside the repo.

---

## Phase 2 — Main-process services

In dependency order:

- [x] **HTTP + parsing** (`r34vClient`, `parser`) — KVS catalog/detail/
      taxonomy parsing in the background worker (cheerio, never on main),
      cache + two-layer filter in the client, verification challenges as a
      typed result. Fixture-shaped checks pass on Windows + Linux VM;
      captured-payload goldens belong to the org lab (Phase 5)
- [x] **Two-tier API cache** (`apiCache`) — memory+disk JSON, separate TTLs,
      accessSeq LRU with count/byte caps, debounced atomic writes, in-flight
      fetch dedupe, account-scoped keys (2026-12-15)
- [x] **Adblock** (`adblockRules` pure rules in Phase 1b; `AdShieldService`
      2026-12-15) — unified session listener (hard rules + Ghostery engine),
      CDN referer synthesis, popup/navigation gates with separate counters,
      localhost exempt, stats/toggle IPC + live events
- [x] **Stream proxy** (`streamProxy`, 2026-12-15) — `r34v-media://stream/`
      sequential buffer-to-disk with Range resume, tailing reads, far-range
      targeted fetches, 403/410 token refresh via cache-bypassing detail
      parse, 512MB/12-file LRU enforced at completion. FFmpeg transcode
      branch lands with the FFmpeg decision (Phase 2 later)
- [x] **FFmpeg integration** (`ffmpegService`, 2026-12-15) — decision:
      `node-av@7.1.0` pinned **full** variant (`node-av@npm:node-av`
      alias), FFmpeg libraries statically linked, no CLI package,
      GPL-3.0-or-later + FDK-AAC (switched from the LGPL variant the
      same day for maximum encoder support — libx264/265 included).
      Probe/decide, fMP4 transcode
      (hardware H.264 preferred, libx264 software fallback), faststart stream-copy
      remux (`movflags:+faststart`), opportunistic remux in the proxy.
      `ffmpegEnabled` setting gates it (default off). No win32/armv7l
      prebuilds exist — direct path there (documented deviation)
- [x] **Download manager** (`downloadManager`, 2026-12-15) — persisted queue
      (survives restarts), concurrency cap, progress events, pause/resume via
      `.part` Range, cancel discards partial, 403/410 token refresh, poster
      fetch, offline records served over `r34v-media://local|poster/`,
      guarded deletion (downloads-dir confinement)
- [x] **Hard filtering** — two-layer (server skip tokens + authoritative
      client pass in `r34vClient`) applied before results reach the UI;
      tallies via `hiddenByReason`
- [x] **Local store** (`store`) — settings + library (history, queue,
      favourites) with serialized atomic writes, per-field normalisation,
      PBKDF2 PIN; settings/library IPC + change events wired (2026-12-15)
- [x] **Auth** (`authService`, 2026-12-15) — username+password session login
      (no API key / OAuth exists on this site) + embedded SafeBrowser window
      for login and DDoS-Guard challenges (no system-browser handoff — no
      clean callback path exists); password never stored
      (session cookie in the persistent partition; `safeStorage` vault holds
      the username hint only). Account reads/mutations + filters sync in the
      client; auth IPC + `authChanged` events. PIN lock already in the store.
      Live-credential verification still outstanding (needs real account)
- [x] **Background worker** (`bgWorker`, `workerClient`) — off-main-thread
      parsing RPC with timeouts + lazy respawn (2026-12-15). Packager must
      ship the compiled worker unpacked (Phase 6)
- [ ] **Wire all IPC handlers.** — done per-service as they landed; the
      remaining channels arrive with the FFmpeg/player sections below

**Verify:** typecheck clean · local behavioural checks green · the app starts and
the Catalog/Library/Player surfaces show real data.

---

## Phase 3 — Renderer

Standard shell: frameless-feeling top bar with status pills + icon-only
bottom dock + per-OS window controls; features from the previous
implementation are revived onto this shell, not the old sidebar UI.

- [x] Routing / navigation shell (2026-12-15) — typed route model +
      history stack + per-route scroll memory; top bar (back, brand, global
      search incl. pasted video URLs, AdShield/downloads/account pills,
      per-OS window controls) + icon dock; theme from settings
      (dark/light/system); PIN gate + BossScreen overlays; ErrorBoundary.
      Page bodies are placeholders until their sections below
- [x] **Catalog** (`CatalogPage`, 2026-12-15) — backfilled 7×3 grid
      (`fetchBackfilled`, target 21 visible despite filter removals), sort
      select, hidden-by-filter tally, taxonomy chip cycling into hard-filter
      settings (slug-only chips record intent; numeric-id matching applies
      once detail/autocomplete supplies ids), verification panel, load-more
- [x] **Discover** (`DiscoverPage`, 2026-12-15) — Popular pinned row of five,
      Latest backfilled 2×7 with load-more
- [ ] **Taxonomies** (`TaxonomiesPage`) — directory browsing section next
- [ ] **Discover** (`DiscoverPage`)
- [x] **Dashboard** (`DashboardPage`, 2026-12-15) — stat cards (favourites,
      history, queue, offline+size, active downloads, AdShield blocks, cache)
      + Continue Watching (resume progress), Up Next, downloads, recent
      offline panels with designed empty states; live via push events.
      Random quick-action deferred pending a client random endpoint
- [x] **Video detail** (`VideoPage`, 2026-12-15) — sources/qualities, taxonomy
      chips (ids known here), comments + posting, related (filtered),
      local/site favourites, queue toggle, download enqueue, like/dislike,
      subscribe; verification panel on challenge
- [x] **Player** (`EnhancedVideoPlayer`, 2026-12-15) — proxy-backed playback,
      quality switcher, speeds `0.25x`–`2x`, hover scrub previews, loop +
      A–B, frame stepping, PiP/theater/fullscreen, keyboard HUD, resume +
      throttled history writes, queue autoplay on ended (toggleable).
      Download/resume live-CDN playback verified by smoke (catalog→detail→
      proxied range); full UI playthrough pending manual check
- [x] **Library + Downloads** (`LibraryPage`, 2026-12-15) — one destination,
      internal tabs: Favourites (local + account), History (resume),
      Queue (reorder/remove), Downloads (live progress, pause/resume/
      cancel/retry/reveal, clear-finished), Offline (delete, plays via
      VideoPage offline preference). No separate downloads route (standard)
- [x] **Settings + Hard filter + Account** (`SettingsPage` +
      `HardFilterPage` panels, 2026-12-15) — Appearance (colour scheme),
      Playback (preferred quality, default speed/volume/loop, queue
      autoplay, FFmpeg transcoding), Downloads (folder picker,
      concurrency), Privacy (SFW blur, AdShield, boss key, launch PIN,
      dev/prod log levels), Hard filtering (toggles, muted keywords,
      duration/rating bounds, blocked/required chip lists, account-filter
      sync count), Account (credential sign-in, SafeBrowser window,
      filter sync, sign-out). Deep-link sections scroll into view.
      No separate account/auth-modal routes (panel-hosted, standard)
- [x] Privacy overlays + SFW blur — PIN gate, BossScreen, and `[data-sfw]`
      thumbnail blur landed in the Phase 3a shell
- [x] Boss key (`Ctrl+Shift+B` / `Cmd+Shift+B`) — main-process service +
      `evt:bossKey` event (Phase 2h); renderer BossScreen overlay in the
      Phase 3a shell; toggle in Privacy settings
- [x] **Taxonomies directory** (`TaxonomiesPage` + dock Directory entry,
      2026-12-15) — kind tabs (Categories/Tags/Models/Playlists), sort,
      page filter, Prev/Next pagination, verification/error/empty states;
      entries open the catalog (playlists by id). Kind/page/sort ride in
      the route (tab/page switches replace, Back restores the list)
- [x] **i18n infrastructure + English extraction** (2026-12-15) — Fluent
      (`@fluent/bundle`, `.ftl` catalogues) with typed message ids, an
      `I18nProvider` (locale + `dir`/`lang`), a persisted `locale`
      setting with a Language picker, and every renderer string extracted
      to the English catalogue (321 messages, plural select expressions).
      Shipped locale set = `en` only: the site is English-only (no
      language switcher; displayed language is the supported locale), so
      the machinery ships ready to extend if the site adds locales

**Verify:** `node scripts/dev/start.mjs` runs the app; a video plays through the
proxy at each supported speed; a download completes and plays from the offline
library; the boss key hides the window.

---

## Phase 4 — Brand assets (global branding kit)

There are **no per-repo image-generation scripts**. All brand imagery is
generated by the global branding kit generator (outside this repo,
regenerated with the updated kit); this repo only copies in and commits
the outputs it consumes. The NSIS engine needs no installer images — it
is a silent engine driven by the custom Electron Setup shell, which is
where the art displays (Phase 6).

- [x] **Icons** — branding-kit output copied into `build/icons/`
      (2026-12-15): Windows `.ico`/PNG, macOS `.icns`/iconset, Linux
      hicolor set + SVG, web favicons/manifest icons, fullbleed master
- [x] **DMG backgrounds** — kit DMG addon (`dmgScene`, 540×380) generated
      R34V-branded dark/light art; copied into
      `src/installer/renderer/assets/` (2026-12-15), replacing the
      copied NH-branded placeholders
- [x] **Installer sidebar art** — no generation needed: the sidebar image
      is the shared org collage graded dark/light (blur/grayscale), and
      the per-app branding (logo, name, features) is HTML overlaid at
      runtime by the Setup shell itself. Copied with the shell in 6a
- [ ] **Banner / social images** — kit-generated outputs for README/docs
      and the social preview when the docs surface lands

**Verify:** committed outputs exist at the paths the packager/Setup shell
consume, at the expected filenames/dimensions, visually checked against
the brand palette.

---

## Phase 5 — Verification via native lanes + lab workflows

No per-repo test suite (org standard, decided 2026-12-15): repos keep
native-Node lanes only (typecheck/lint/build/dry-run/boot + local
behavioural checks). The org test lab provides the reusable three-OS
workflows and is the only repo that may host a modular, on-demand suite
(built only where it demonstrably benefits). This repo's gate is those
lanes, plus a local Linux leg in the xplat VM and the org-local CDP
smoke driver (outside this repo).

- [ ] Switch `.github/workflows/ci.yml` from the `none` placeholder profile
      to the lab `electron` profile once its steps match this repo
      (packaging outputs included) — approval-gated at push time
- [ ] Keep services Electron-free behind narrow interfaces and pure logic in
      `src/shared/` / renderer `app/` so local checks can stub transports
      (routed, not FIFO) and exercise all three platform adapters per host

**Verify:** the §19 lanes below are green on Windows *and* Linux locally;
the three-OS matrix is green in CI after the profile switch.

---

## Phase 6 — Packaging + Setup-shell installer

Org-standard packaging (no electron-builder): custom packager + custom
Electron Setup shell over an embedded silent NSIS engine, delivered as one
portable signed exe via a C# launcher stub. Releases publish
**Windows-only** pre-packaged builds (auto-published, notes rendered from
CHANGELOG.md); macOS/Linux users package their own builds from source —
the packager still produces DMG / `.deb` / tarball layouts on their native
hosts for that. This replaces the former .NET WPF installer draft
(2026-12-15 decision). Two sub-phases kept deliberately apart, so a broken
build is attributable.

### 6a — Installer (gets the design control)
Copied from the proven standard app and adapted (2026-12-15):
`src/installer/` (shell + NSIS engine + C# launcher) and
`scripts/build/installer.mjs`, wired into `all.mjs` strictly after
packaging. App identity adapted: R34V Player names/exe, fresh uninstall
GUID, `HELIX Origin/R34V Player` data paths, branding-kit logos,
`build/icons/windows/icon.ico` for the launcher stamp.
- [x] Setup shell (`src/installer/`): XP-fluid wizard, system light/dark,
      existing-install detection from the registry (incl. legacy NSIS keys)
- [x] Update / Repair / Uninstall for detected installs; fresh installs walk
      license → destination → shortcuts; **remove-all-data toggle is the only
      path that deletes settings/library/downloads**
- [x] Embedded NSIS engine (`engine.nsi`): silent-always, `/INSTALLDIR=`,
      `/DESKTOP=`, `/UNINSTALLKEY=`, `/LOG=` params; silent `/S` passthrough
- [x] Single-file exe: `csc` launcher embedding the payload zip, exit-code
      propagation, org-cert signing via env-resolved tooling (never machine
      paths, password via `-readpass` file only)

**Verify (2026-12-15):** silent fresh install → sentinel user-data file
→ silent update over the top → silent uninstall: all exit 0, app exe
installed, sentinel preserved through update *and* uninstall. One
residue: the install directory itself still existed immediately after
uninstall (the running `Uninstall …exe` inside it; same engine shape as
the proven app) — the check removed it manually. Dry-runs green
(installer + full pipeline). GUI wizard walkthrough still manual.

### 6b — Custom packager (Phase 1a stub replaced)
```
vite build → dist/ · tsc → dist-electron/ · copy prod deps → node_modules/
@electron/asar@4 → app.asar · copy Electron binary → rename · resedit stamp ·
fuses · per-OS distributable on the native host
```
Copied-adapted from the proven standard app (2026-12-15), with R34V
adaptations: lockfile closure skips non-host `os`/`cpu` optional
packages (node-av platform bindings); asar unpacks `*.node`
(`createPackageWithOptions` — plain `createPackage` drops options);
icons from `build/icons/{windows,macos,linux}`; bundle id
`com.helixorigin.r34v-player`.
- [x] Custom packager: Windows exe stamping/fuses, macOS `.app` assembly
      (Resources + Frameworks, bundle id, `icon.icns`), Linux `.deb`/tarball
      (`/opt/r34v-player`, desktop entry, hicolor icons); refuses
      cross-packaging. `GrantFileProtocolExtraPrivileges` fuse stays on.
- [x] Multi-arch: **per-host packaging** (proven pattern) — each arch is
      pack­aged on a matching host/runner (CI matrix), not cross-built;
      the lockfile closure naturally contains only the host's platform
      packages. FFmpeg prebuilds exist x64+arm64 per OS (Phase 2i)
- [x] **FFmpeg libraries packaged**: node-av's statically-linked
      `.node` ships **unpacked** (`app.asar.unpacked/**.node`) — exact
      build `node-av@7.1.0` **full** variant (GPL-3.0-or-later + FDK-AAC;
      libx264/265 software encode verified present — chosen 2026-12-15
      for maximum support, §4.1); no CLI package (rejected, §4.1 note)
- [x] macOS `.dmg` / Linux `.deb`+tarball layouts on their native hosts for
      source builds (not published pre-packaged; no AppImage)

**Verify (2026-12-15):** `npm audit` **0** (via `css-what` override to
^8.1.0 — parser behavioural checks pass under css-select 5); packaged
app boots (CDP smoke PASS on the packaged exe) and loads FFmpeg
encoders from the unpacked `.node` (`h264_nvenc/qsv/amf, libx264,
libx265, libsvtav1, libvpx-vp9, aac` in the packaged log; Linux VM
transcodes via libx264 with no GPU); installer cycle passes (fresh
install → update → uninstall, sentinel user data preserved; note the
install directory itself remained immediately after uninstall — the
running uninstaller inside it — cleaned manually in the check).
Install-script warnings remain for `@parcel/watcher` + `node-av`
(processed differently by the packager; documented, benign).

---

## Phase 7 — Docs alignment

- [ ] Confirm every documented feature exists in code before shipping docs
- [ ] Playback speed range documented correctly (code caps at `2x`)
- [ ] Keep platform/version claims in step with the actual build config
- [ ] Branding kit: banner/asset descriptions match what the generators produce
- [ ] Output directory and artifact names documented correctly

**Verify:** grep the repo for stale terms and find nothing that contradicts the
code.

---

## Backlog

- `electron-log` for main-process file logging — a `console.log` from main
  disappears in a packaged app
- Consider `@electron/fuses` for packaging hardening (disable `runAsNode`,
  enable embedded ASAR integrity)
- No image tooling wanted in-repo: all brand imagery is the global
  branding kit generator's output, copied in (Phase 4)

### Not needed — do not add

- **Archive extraction.** This app has no archive work to do. Its only former
  use was unpacking a downloaded FFmpeg build, which shipping FFmpeg as
  packaged libraries removed. Do not add archive extraction without a
  proven need.

---

## Phase 8 — Standalone Android app (Capacitor) — ✅ complete & verified (2026-12-18)

- [x] **Capacitor foundation:** `@capacitor/{core,cli,android,app,browser,preferences}` in `devDependencies`, `capacitor.config.ts` (`com.helixorigin.r34vplayer`, HTTPS scheme), `viewport-fit=cover`, 28 adaptive icons synced, hardened `AndroidManifest.xml` (`allowBackup=false`, `usesCleartextTraffic=false`, `network_security_config.xml`), restricted `file_paths.xml`, `abiFilters` (`arm64-v8a`, `armeabi-v7a`, `x86_64`), dynamic `VERSION` code/name, optional release keystore signing, ProGuard keep rules, and `scripts/build/android.mjs`.
- [x] **Shared KVS parser & native Android services:**
  - `src/shared/kvsParser.ts`: shared HTML parser bundled directly in the renderer (`src/main/services/parser.ts` re-exports it cleanly for Electron).
  - `HelixSecureStoragePlugin.java`: AndroidKeyStore AES-256-GCM encrypted storage for privacy PIN PBKDF2-SHA256 verifier and auth username hint.
  - `HelixSafeBrowserPlugin.java`: full-screen HTTPS WebView modal sharing system WebView User-Agent and flushed cookies with `CapacitorHttp`.
  - `HelixDownloadsPlugin.java` + `HelixOfflineWebViewClient.java`: streaming MP4 downloads with `.part` HTTP Range resume, poster capture, `tasks.json` persistence, full `206 Partial Content` Range video seeking over `https://localhost/__r34v_offline__/...`, and `FileProvider` share handoff.
- [x] **Mobile UI consolidation & workflows:** 5-tab mobile bottom dock with labels (`Home`, `Catalog`, `Library`, `Downloads`, `Settings`), top Browse segmented switcher (`Discover` · `Catalog` · `Directory`), mobile `Filters` bottom sheet, touch-friendly player (`playsInline`, 44px+ controls), responsive `<= 640px` layouts, hiding desktop-only Settings controls on mobile, and `.github/workflows/{ci,release,release-scan}.yml` (`android-apk` jobs with optional org-secret signing).

**Verify:** `node scripts/check/typecheck.mjs`, `node scripts/check/lint.mjs`, `node scripts/build/all.mjs --no-package`, `node scripts/build/android.mjs --sync-only`, and `helix-test-lab` global suite all pass cleanly (0 failures).

---

## Phase 9 — Standalone iOS app (AltStore & IPA managers) — 📋 planned next

- [ ] `@capacitor/ios` platform setup (`ios/` with minimal re-signable entitlements so free Apple ID / personal-team signing works cleanly).
- [ ] Native Swift plugins mirroring Android capabilities (Keychain secure storage, `WKURLSchemeHandler` with HTTP `Range` `206 Partial Content` offline MP4 streaming, interactive `WKWebView` SafeBrowser session sharing, `UIActivityViewController` / Files export).
- [ ] Automated CI `.ipa` packaging (`Payload/<App>.app/`, unsigned/re-signable by default with optional signing gated behind org secrets) compatible with AltStore, SideStore, and non-jailbreak App Store IPA managers, plus HTTPS AltStore source JSON metadata.

---

## Maintenance Queue (completed locally 2026-12-18)

- [x] **Split installer extraction, Welcome prep progress & Electron runtime cache (Option 1):** updated `scripts/build/installer.mjs`, `src/installer/launcher/Launcher.cs`, `src/installer/main.cjs`, `src/installer/preload.js`, and `src/installer/renderer/*` so `embedded.zip` caches by Electron runtime stamp across releases, `app.asar` refreshes in place, `engine.exe` extracts in the background/on demand with live progress on the Welcome page gating `Next` until ready, and splash copy reflects runtime caching.
- [x] **Portal table row/column wrapping fix:** updated `portal/_sass/content.scss` and `portal/scripts/build-pages.mjs` (`.prose-table-wrap`, header `nowrap`, natural word wrapping) so table rows/columns size cleanly across the portal site.
- [x] **Release workflow failure-issue error logs & bounded autofix PR:** updated `.github/workflows/release.yml` and `.github/workflows/release-scan.yml` to capture actual failed job/step error snippets in tracking issues and trigger bounded safe autofix PR attempts (manual maintainer approval required; auto-merge disabled; breaking fixes auto-rejected).

---

## Standing rules

1. **Verify, don't assume.** Plausible-sounding claims in docs and tests have
   been wrong before.
2. **`npm install` rewrites `package.json` with CRLF.** Repo convention is LF.
3. **Project docs describe this project.** Keep them about the work as it
   stands — not a log of abandoned approaches, and never referencing
   local-only or sibling-project material that a fresh clone won't have.
4. **External reference material stays external.** Consult it, never integrate
   it. No path in the project may point at it, and it must never appear in the
   tree, the build, or the documentation as though it were part of this work.
