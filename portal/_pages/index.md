---
title: "R34V Player Documentation"
description: "User and developer documentation for R34V Player — native Tauri v2 client for rule34video.com with an enhanced video player, two-layer hard filtering, tombstone-safe account sync, and an offline MP4 library."
permalink: /
layout: docs
book: docs
modal: false
hero:
  eyebrow: HELIX Origin • Documentation
  title: "R34V Player"
  lead: "R34V Player is a native cross-platform client built by HELIX Origin for rule34video.com — enhanced video playback, system-derived device theming, two-layer hard filtering, tombstone-safe account sync, and an offline MP4 library."
  actions:
    - label: "Getting Started"
      url: /user/getting-started/
      style: primary
    - label: GitHub Repository
      url: https://github.com/HELIX-Origin-Dev/R34V-Player
---

<p align="center">
  <picture>
    <source media="(prefers-color-scheme: dark)" srcset="/assets/img/readme-banner-1280x320-dark.png" />
    <source media="(prefers-color-scheme: light)" srcset="/assets/img/readme-banner-1280x320-light.png" />
    <img alt="R34V Player Banner" src="/assets/img/readme-banner-1280x320-dark.png" width="100%" />
  </picture>
</p>

**R34V Player** is a native Tauri v2 client built by **HELIX Origin** for browsing `rule34video.com` with true hard filters, a purpose-built video dashboard, an enhanced HTML5 player, tombstone-safe account sync, and offline MP4 downloads you can play without a network.

```mermaid
flowchart LR
    Browse["Discover · Catalog · Directory<br/>(feeds, tags, categories, models, playlists)"] --> Filters["Two-layer Hard Filters<br/>(server query + client filter)"]
    Filters --> Video["Video Page<br/>enhanced player · + Add to menu"]
    Video --> Library["In-Memory State + SQLite Worker<br/>history · queue · offline MP4"]
    Account["rule34video.com Account<br/>(username &amp; password)"] <-->|tombstone two-way sync| Library
```

> [!TIP]
> Hard filtering runs twice: search and browse parameters are shaped server-side, and every returned video is checked client-side against your blocked tags, muted keywords, and synced account rules before appearing in any grid.

## Core Capabilities

| Feature | Description |
| --- | --- |
| **System-Derived Device Theme** | Automatically follows your OS light/dark mode and accent color across Windows, macOS, Android, iOS, and Linux desktops (KDE, GNOME, XFCE, Cinnamon, MATE, and Wayland/X11 WMs). |
| **Consolidated 5-Page Shell** | Dashboard, Discover (with Discover, Catalog, and Directory sub-tabs), Library, Downloads, and Settings in a centered bottom dock with Back left and dynamic Pagination right. |
| **Enhanced Video Player** | Custom HTML5 player with quality switching, speed controls, frame stepping, A–B loop, resume-at-timestamp, Watch Queue autoplay, and a unified `+ Add to` menu. |
| **Two-Layer Hard Filtering** | Server-shaped queries plus client-side enforcement across every grid, with click-to-cycle tag chips (`filter` → `block` → `off`). |
| **Account & Tombstone Sync** | Direct username/password sign-in at the top of Settings with removal-tombstone two-way sync so deleted favourites never resurrect on resync. |
| **In-Memory + SQLite Worker** | Authoritative in-memory state and TTL API cache persisted asynchronously by a dedicated Rust SQLite worker thread so disk I/O never stalls the UI. |
| **Privacy & Offline Library** | Non-toggleable signed-out thumbnail blur with click-to-login redirect, launch PIN lock, boss key, and offline MP4 downloads playable without a network. |

## Status

See `CHANGELOG.md` for release history and `ROADMAP.md` for the current roadmap.

## Where to Start

- **New users:** Start with [Getting Started](/user/getting-started/) and the [User Guide](/user/guide/).
- **Contributors:** See [Architecture](/developer/architecture/) and [Build & Packaging](/developer/build-and-packaging/).
