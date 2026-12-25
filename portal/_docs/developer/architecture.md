---
title: "Architecture"
description: "How R34V Player is architected: Tauri v2 Rust backend with a dedicated SQLite CacheWorker thread, per-OS platform modules, in-memory TTL API cache, shared domain logic, and the React 19 UI."
slug: "developer/architecture"
category: "Developer"
weight: 1
---

## Overview

R34V Player is a **Tauri v2 + React 19 + TypeScript** application backed by a thin **Rust** host (`src-tauri/`) and a pure framework-free **shared domain layer** (`src/shared/`).

```mermaid
flowchart LR
    UI["React 19 UI<br/>5-page dock · dynamic grids · Fluent i18n"] --> Bridge["tauriBridge.ts<br/>in-memory TTL cache · kvsParser · sync"]
    Bridge -->|Tauri invoke| Rust["Rust Backend (src-tauri/)<br/>HTTP · Downloads · Auth · System theme"]
    Rust --> SQLite["CacheWorker Thread<br/>SQLite WAL persistence (store.rs)"]
    Rust --> Plat["Platform Modules<br/>windows · macos · linux · mobile"]
    Bridge --> Shared["Shared Domain (src/shared/)<br/>types · hardFilter · urlHelpers · format"]
```

## Rust Host (`src-tauri/src/`)

- **SQLite persistence worker (`store.rs`)** — owns a dedicated background `CacheWorker` thread backed by SQLite in WAL mode. All writes (settings, library, watch history, queue, downloads, and cached API entries) are serialized off the main/UI thread so disk I/O never stalls rendering or input.
- **Cross-OS system theme & accent detection (`store.rs`)** — exposes `system_colors` and `system_accent` commands so the UI follows the user's real OS theme and accent color: WinRT `UISettings` on Windows, `AppleInterfaceStyle` / `AppleAccentColor` on macOS, and a full Linux detection chain covering `GTK_THEME`, XDG Desktop Portal (`org.freedesktop.appearance`), KDE `kdeglobals`, GNOME/Budgie `gsettings`, XFCE `xfconf-query`, Cinnamon/MATE `gsettings`, and GTK 3/4 `settings.ini`.
- **Per-OS platform modules (`platform/{windows,macos,linux,mobile}.rs`)** — isolates native window chrome, app data paths, holiday icon variant selection (Halloween Oct 1–31, Christmas Dec 1–26, New Year Dec 27–Jan 7), and desktop/mobile integrations behind cfg-gated modules.
- **Plugins & capabilities (`capabilities/`)** — least-privilege Tauri v2 permissions for `plugin-http`, `plugin-fs`, `plugin-dialog`, `plugin-opener`, `plugin-global-shortcut`, `plugin-notification`, and `plugin-updater`.

## Data Bridge & Background Caching (`src/renderer/bridge/`)

- **`tauriBridge.ts`** — keeps authoritative app state in memory, hydrates from the Rust SQLite `CacheWorker`, and runs a two-tier API cache (`apiCacheMem` + SQLite `apiCacheIndex`) with per-resource TTLs (`5m` feeds, `15m` video details, `30m` taxonomies), in-flight request deduplication, stale-while-revalidate refresh, LRU eviction, and `yieldTurn()` event-loop yields.
- **`kvsParser.ts`** — parses `rule34video.com` KVS HTML pages, taxonomy JSON endpoints (`*_json.php`), stream quality metadata, comments, playlists, and account pages into typed domain objects.
- **Two-way account sync (`pendingFavouriteRemovals`)** — tracks local removals of synced favourites as tombstones, pushes pending removals to `rule34video.com` before pulling remote favourites, clears tombstones only upon confirmation, and skips tombstoned IDs during merges so removed items never reappear.

## Shared Domain (`src/shared/`)

Pure TypeScript modules usable without Tauri or DOM APIs: domain contracts (`types.ts`), the two-layer hard-filter engine (`hardFilter.ts`), feed/filter URL builders (`urlHelpers.ts`), and formatting helpers (`format.ts`).

## Renderer (`src/renderer/`)

- **Typed history router (`app/route.ts`)** — routes encode the active page, feed, filters, sort order, and page number so the bottom-left `BackButton` restores the exact previous view and scroll offset.
- **5-page shell (`App.tsx`)** — native desktop window frame, bottom bar with `BackButton` (left), 5-page dock (**Dashboard**, **Discover**, **Library**, **Downloads**, **Settings** — centered), and `#pagination-slot` (`PaginationPortal` — right).
- **System-derived styling (`styles/_tokens.scss`, `styles/global.scss`)** — uses CSS `color-scheme`, system color keywords (`Canvas`, `CanvasText`, `AccentColor`) paired with `color-mix()` derivations, uniform button/spacing tokens, and `useGridColumns` dynamic grid sizing.

## Security Invariants

- Passwords are never stored or logged; only session cookies in private app storage and display usernames are persisted.
- Launch PINs are stored as salted PBKDF2-SHA256 hashes.
- Signed-out thumbnail blur is enforced non-toggleably via `data-signed-out` with click-capture redirection to Settings → Account.

## Related

- [Build & Packaging](/developer/build-and-packaging/) — Tauri v2 frontend build, bundle targets, and signing.
- [Testing & CI](/developer/testing-and-ci/) — check lanes and CI workflows.
