# R34V Player — Roadmap

R34V Player is a native cross-platform client for `rule34video.com`, built on Tauri v2 (Rust backend + native platform webviews) and React + TypeScript.

## Current State (`0.8.0`)

| Area | Status |
| --- | --- |
| **Core Tauri v2 runtime & SQLite worker** | ✅ Complete — dedicated Rust `CacheWorker` background thread (`taurifier-store.db`), native webview security, capability-scoped HTTP/FS/updater/notification plugins |
| **Site integration (`rule34video.com`)** | ✅ Complete — live-verified KVS catalog/detail/taxonomy parser, `flag1` content groups (`Straight`, `Gay`, `Futa`, `Music`, `Iwara`), autocomplete suggest endpoints, and direct account auth |
| **UI & Device Theme** | ✅ Complete — system-derived palette and accent across Windows, macOS, Linux (KDE/GNOME/XFCE/Cinnamon/MATE/Wayland/X11), Android, and iOS; consolidated 5-page dock; bottom-bar Back + Pagination; purpose-built video Dashboard; gapless Settings masonry with Account first |
| **Auth, Privacy & Two-Way Sync** | ✅ Complete — username/password sign-in, non-toggleable signed-out thumbnail blur + click-to-login gate, launch PIN, boss key, unified `+ Add to` menu, and removal-tombstone two-way sync |
| **Offline Downloads & Playback** | ✅ Complete — streamed MP4 downloader with pause/resume/retry, offline asset-protocol playback, resume-at-timestamp history, and Up Next queue |
| **Branding, Holiday Icons & Portal** | ✅ Complete — stamped branding kit, Halloween/Christmas/New Year icon sets across all 5 platforms, portal docs, and CI/release workflows |

## Next Milestones

- [ ] **Initial `v0.8.0` multi-platform release** — verify full CI matrix (Windows x64/arm64, Linux x64/arm64, macOS x64/arm64, Android, iOS), publish `v0.8.0-rc.1`, and promote to `v0.8.0`.
- [ ] **Custom local collections** — extend the unified `+ Add to` menu with user-created playlists/collections alongside Favourites and Watch Queue.
- [ ] **Follows & background update notifications** — follow uploaders/models with background checks and an in-app notifications popout.
- [ ] **LAN / QR send-to-device** — optional tokenized local-network file hand-off for downloaded videos.
