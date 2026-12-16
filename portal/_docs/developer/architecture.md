---
title: "Architecture"
description: "How R34V Player is put together: Electron main services behind typed IPC contracts, a background parsing worker, shared domain logic, the React renderer, and per-OS platform adapters."
slug: "developer/architecture"
category: "Developer"
weight: 1
---

## Overview

R34V Player follows the standard HELIX desktop shape: an Electron
**main process** owning all privileged work, a React **renderer**
owning presentation, and **shared** pure domain logic both sides can
exercise without Electron.

```mermaid
flowchart LR
    UI["Renderer<br/>React + typed router"] -->|window.desktop IPC| IPC["Main: ipcHandlers"]
    IPC --> Svc["Main services<br/>client · auth · proxy · downloads · AdShield · ffmpeg"]
    Svc --> Worker["BG worker<br/>Cheerio parsing"]
    Svc --> Shared["Shared domain<br/>filters · urls · format · contracts"]
    Svc --> Proto["r34v-media:// protocols<br/>stream · local · poster"]
    Plat["Platform adapters<br/>windows · macos · linux"] --> Svc
    Plat --> UI
```

## Main process (`src/main/`)

- **Catalog client** (`r34vClient.ts`) — feed/detail/taxonomy fetching
  over a two-tier cache (memory + disk, per-resource TTLs, in-flight
  dedupe, account-scoped keys, verification responses never cached),
  taxonomy autocomplete (`*_json.php`), and session-authenticated
  account actions. HTML parsing is delegated to the worker; the client
  never parses on the main thread.
- **Parser worker** (`workers/bgWorker.ts` + `workerClient.ts`) —
  fresh Cheerio parse per call (catalog, detail, taxonomies, account
  pages) over `worker_threads`, with the parser itself stateless.
- **Stream proxy** (`streamProxy.ts`) — serves playback via
  `r34v-media://stream/` (sequential buffer-to-disk, Range resume,
  tailing reads, targeted far-range fetches, 403/410 token refresh via
  the client), `r34v-media://local/` for the offline library, and
  `r34v-media://poster/` for download posters. Buffer cache is bounded
  (512 MB / 12 files, LRU at completion).
- **Download manager** (`downloadManager.ts`) — persisted queue
  (pause/resume/cancel/retry/remove/clear-finished), poster fetching,
  guarded deletes (library folders only).
- **AdShield** (`adblocker.ts`) — one unified session listener:
  Ghostery engine (EasyList/EasyPrivacy) plus a curated hard-rules
  floor, CDN referer synthesis, popup/navigation gates, RSS stats over IPC.
- **Auth** (`authService.ts`) — username+password form login against a
  persistent `persist:r34v` session partition (password never stored;
  username hint only, in the async `safeStorage` vault), the embedded
  SafeBrowser window for sign-in/challenges, account-filter sync, and
  favourites/playlists/rate/subscribe/comment actions.
- **FFmpeg** (`ffmpegService.ts`) — lazy `node-av` binding (full GPL
  build, statically linked N-API prebuilds), probe with alias
  normalization, per-decision playback routing (`decidePlayback`:
  direct only for H.264+AAC/MP3), fragmented-MP4 transcode with
  hardware-encoder preference and libx264 fallback, faststart remux
  for downloads. Gated by the `ffmpegEnabled` setting (default off);
  every failure path falls back to direct playback. No CLI binary, no
  runtime downloads, no PATH dependence.
- **LocalStore** (`store.ts`) — serialized atomic JSON persistence for
  settings + library with per-field normalization (hand-edited files
  degrade safely); PBKDF2-SHA256 (120k) PIN whose material never
  reaches the renderer.
- **IPC** (`ipcHandlers.ts`) — every channel in `src/shared/ipc.ts`
  registered; custom errors don't survive serialization, so typed
  codes (e.g. `VERIFICATION_REQUIRED`) cross the bridge instead.
- **Platform adapters** (`platform/{windows,macos,linux}.ts`) — all
  OS-specific behavior (data/log/cache dirs, window chrome, boss key)
  behind `getPlatform()`. Nothing else branches on `process.platform`
  (the lab global suite enforces this): the one deliberate exception
  is *reporting* the raw platform string in app-info IPC.

## Shared domain (`src/shared/`)

Pure, Electron-free logic: domain contracts (`types.ts` — catalog,
taxonomies, hard-filter settings, account, library, downloads), the
**hard-filter engine** (`hardFilter.ts` — two-layer rules with
first-match hide reasons and account merge), feed URL shaping
(`urlHelpers.ts` — including the Browse-filter parameters and the
mandatory `rd_flag1=1` companion), AdShield rules
(`adblockRules.ts`), and formatting helpers (`format.ts`).

## Renderer (`src/renderer/`)

Hash-free typed routing (`app/route.ts`): a route carries everything
its page needs to rebuild itself, so Back restores the exact page
(feed, filters, sort, page, scroll via `scrollMemory`). Pages:
Dashboard, Discover, Catalog (with the Browse filters bar), Video
detail + player, Library (five tabs), Settings (fixed-frame panels),
Taxonomies Directory. Styling is CSS custom-property tokens
(`styles/_tokens.scss`) with persisted dark/light/system preference
and fluid rem layout. Icons are Lucide; branding imagery comes from
the branding kit.

## Security invariants

- Renderer: `contextIsolation`, `sandbox`, no `nodeIntegration`,
  deny-all web permissions by default, navigation policy, strict CSP.
  The preload bridge (`window.desktop`) is fully typed from
  `shared/ipc.ts`.
- Credentials via OS-native `safeStorage` (async APIs); PINs as salted
  PBKDF2 hashes. Test credentials for CDP lanes live only in local env
  files, never in hosted CI secrets (org GitHub secrets are for
  signing/automation only).
- The installer never touches user data on install/update/repair;
  uninstall deletes data only on explicit confirmation.

## Related

- [Build & Packaging](/developer/build-and-packaging/) — pipeline, packager, installer.
- [Building & Checking](/developer/building-and-testing/) — lanes and CI.
