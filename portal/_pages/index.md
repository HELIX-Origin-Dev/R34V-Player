---
title: "R34V Player Documentation"
description: "User and developer documentation for R34V Player — desktop client with an enhanced video player, stream proxy, hard filtering, account sync, and offline MP4 library for rule34video.com."
permalink: /
layout: docs
book: docs
modal: false
hero:
  eyebrow: HELIX Origin • Documentation
  title: "R34V Player"
  lead: "R34V Player is a clean desktop client built by HELIX Origin for rule34video.com — enhanced video playback, two-layer hard filtering, account sync, and an offline MP4 library, on Windows, macOS, and Linux."
  actions:
    - label: "Getting Started"
      url: /user/getting-started/
      style: primary
    - label: GitHub Repository
      url: https://github.com/HELIX-Origin-Dev/r34v-player
---

<p align="center">
  <picture>
    <source media="(prefers-color-scheme: dark)" srcset="/assets/img/readme-banner-1280x320-dark.png" />
    <source media="(prefers-color-scheme: light)" srcset="/assets/img/readme-banner-1280x320-light.png" />
    <img alt="R34V Player Banner" src="/assets/img/readme-banner-1280x320-dark.png" width="100%" />
  </picture>
</p>

**R34V Player** is a desktop client built by **HELIX Origin** for browsing rule34video.com with true hard filters, an enhanced player with a resilient stream proxy, account sync (favourites, playlists, subscriptions), and offline downloads you can play without a network.

```mermaid
flowchart LR
    Browse["Discover · Catalog · Directory<br/>(feeds, tags, categories, models, playlists)"] --> Filters["Two-layer Hard Filters<br/>(server query + client filter)"]
    Filters --> Video["Video Page<br/>enhanced player · stream proxy"]
    Video --> Library["Library &amp; Offline MP4<br/>history · queue · downloads"]
    Account["rule34video Account<br/>(SafeBrowser sign-in)"] <-->|union-merge &amp; sync| Library
```

> [!TIP]
> Hard filtering runs twice: search/browse parameters are shaped server-side, and every returned video is checked client-side against your blocked tags, muted keywords, and account rules before appearing in any grid.

## Core Capabilities

| Feature | Description |
| --- | --- |
| **Browse & Directory** | Discover rails, paged Catalog grids with the Browse filters bar (tags, categories, artists, type, date, duration, quality), and full Taxonomy Directory views. |
| **Enhanced Player & Stream Proxy** | Custom HTML5 player with keyboard shortcuts, resume-at-timestamp, Up Next queue, and a local stream proxy with mirror/range recovery. |
| **Two-Layer Hard Filtering** | Server-shaped queries plus client-side enforcement across every grid, with click-to-cycle tag chips (`filter` → `block` → `off`). |
| **Account Sync** | SafeBrowser sign-in with encrypted credential/session storage and sync for favourites, playlists, and subscriptions. |
| **Offline Downloads & Library** | Managed MP4 download queue with concurrency/speed controls, playback history, Up Next queue, and full offline library playback. |
| **Privacy** | AdShield request blocking, SFW hover-to-unblur thumbnails, boss key (`Ctrl/Cmd+Shift+B`), and optional launch PIN lock. |
| **Cross-Platform** | Windows and Linux packaged builds plus macOS source builds from one codebase with per-OS platform adapters and dark/light/system themes. |

## Status

See the repository `CHANGELOG.md` for release history and `ROADMAP.md` for the plan and design record.

## Where to Start

- **New users:** Start with [Getting Started](/user/getting-started/) and the [User Guide](/user/guide/).
- **Contributors:** See [Architecture](/developer/architecture/) and [Build & Packaging](/developer/build-and-packaging/).
