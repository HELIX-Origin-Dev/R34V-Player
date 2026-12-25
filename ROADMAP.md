# 🗺️ R34V Player — Project Roadmap

Native cross-platform client for `rule34video.com`, built on Tauri v2 (Rust backend + native platform webviews) and React + TypeScript.

## 📊 Status At A Glance

| Area | Current State | Notes |
| --- | --- | --- |
| Release Status | `v0.8.0-rc.3` (preparing) | Includes Linux Internet+Multimedia desktop categories; promotes to `v0.8.0` |
| Runtime & Persistence | ✅ Live | Tauri v2 + dedicated Rust `CacheWorker` SQLite thread (`taurifier-store.db`) |
| Site Integration | ✅ Live | Live-verified KVS catalog/detail/taxonomy parser, `flag1` groups (incl. `Iwara`), direct auth |
| Theme & UI | ✅ Live | Cross-OS device theme (incl. multi-DE Linux), 5-page dock, gapless Settings masonry |
| Privacy & Sync | ✅ Live | Non-toggleable signed-out blur + click-to-login, `+ Add to` menu, removal-tombstone sync |
| Downloads & Icons | ✅ Live | Streamed MP4 downloads, offline playback, Up Next queue, holiday icon sets, portal docs |

## 🧱 Application Architecture

```mermaid
flowchart LR
  UI["React Client (Dashboard / Browse / Watch / Library / Settings)"] --> Bridge["Tauri Bridge"]
  Bridge --> Worker["Rust CacheWorker & SQLite Store"]
  Bridge --> KVS["rule34video.com KVS Parser & Auth"]
  Bridge --> DL["Streamed MP4 Downloader"]
  DL --> Play["Offline Asset-Protocol Playback & Queue"]
```

## ✅ Current State

- **Core Runtime & Site Integration:**
  - Dedicated Rust `CacheWorker` background thread managing `taurifier-store.db` with capability-scoped HTTP, FS, updater, and notification plugins.
  - Live-verified KVS catalog, detail, taxonomy, autocomplete suggest endpoints, `flag1` content groups (`Straight`, `Gay`, `Futa`, `Music`, `Iwara`), and direct username/password auth.
- **UI, Device Theme & Privacy:**
  - System-derived palette and accent across Windows, macOS, Linux (KDE/GNOME/XFCE/Cinnamon/MATE/Wayland/X11), Android, and iOS.
  - Purpose-built video Dashboard, consolidated 5-page dock with bottom-bar Back + Pagination, gapless Settings masonry with Account first, launch PIN, boss key, and non-toggleable signed-out blur redirecting clicks to login.
- **Sync, Downloads & Automation:**
  - Unified `+ Add to` menu and removal-tombstone two-way sync so removed synced items never resurrect on resync.
  - Streamed MP4 downloader with pause/resume/retry, offline playback, resume-at-timestamp history, Up Next queue, holiday icon sets, portal docs, and hourly staggered `pre-release.yml` (`:17`) + `release.yml` (`:47`) with bounded `SHA256SUMS.txt` retry loops.

## 🚀 Planned Milestones & Features

| Milestone | Status | Scope |
| --- | --- | --- |
| `v0.8.0` Promotion | Preparing | Complete `v0.8.0-rc.3` and let hourly `release.yml` promote it to stable `v0.8.0` |
| Custom Local Collections | Planned | Extend `+ Add to` with user-created playlists/collections |
| Follows & Notifications | Planned | Follow uploaders/models with background checks and in-app bell popout |
| LAN / QR Send-To-Device | Planned | Optional tokenized local-network transfer for downloaded videos |

- **Release & Core Growth:**
  - Promote `v0.8.0-rc.3` to stable `v0.8.0` via the hourly `release.yml` promotion run once all platform assets verify cleanly.
  - Add user-defined local collections alongside Favourites and Watch Queue inside the unified `+ Add to` menu.
  - Add Follows with background update checks and an in-app notifications popout, plus optional LAN/QR device hand-off for offline videos.
