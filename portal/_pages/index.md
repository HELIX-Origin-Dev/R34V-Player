---
title: "R34V Player Documentation"
description: "User and developer documentation for R34V Player — ad-free desktop & Android video client, progressive streamer, two-layer hard-filtering browser, account sync, and offline library for rule34video.com."
permalink: /
layout: docs
book: docs
modal: false
hero:
  eyebrow: HELIX Origin • Documentation
  title: "R34V Player"
  lead: "R34V Player is an ad-free cross-platform desktop client for rule34video.com — progressive streaming, two-layer hard filtering, account sync, and an offline MP4 library."
  actions:
    - label: "Getting Started"
      url: /user/getting-started/
      style: primary
    - label: GitHub Repository
      url: https://github.com/HELIX-Origin-Dev/r34v-player
---

<p class="hx-badges">
  <a href="https://github.com/HELIX-Origin-Dev/r34v-player/actions/workflows/ci.yml"><img src="https://img.shields.io/github/actions/workflow/status/HELIX-Origin-Dev/r34v-player/ci.yml?branch=main&amp;label=CI&amp;style=plastic&amp;labelColor=090b12" alt="CI" height="22" /></a>
  <a href="https://r34v-player.helix-origin.club/"><img src="https://img.shields.io/github/actions/workflow/status/HELIX-Origin-Dev/r34v-player/pages.yml?branch=main&amp;label=Docs&amp;style=plastic&amp;labelColor=090b12" alt="Docs" height="22" /></a>
  <a href="https://github.com/HELIX-Origin-Dev/r34v-player/releases"><img src="https://img.shields.io/github/v/release/HELIX-Origin-Dev/r34v-player?display_name=tag&amp;label=Release&amp;style=plastic&amp;labelColor=090b12&amp;color=f43f5e" alt="Release" height="22" /></a>
  <a href="https://github.com/HELIX-Origin-Dev/r34v-player/blob/main/LICENSE"><img src="https://img.shields.io/badge/License-MIT-38bdf8?style=plastic&amp;labelColor=090b12" alt="License: MIT" height="22" /></a>
</p>

Welcome to the official documentation for **R34V Player**, an ad-free cross-platform desktop (**Windows**, **macOS**, **Linux**) client for **[rule34video.com](https://rule34video.com/)** built by **HELIX Origin**.

```mermaid
flowchart LR
    Browse["Browse Discover / search"] --> Filter["Two-layer hard filtering<br/>server skip-items + client card removal"]
    Filter --> Detail["Video detail<br/>quality picker, related, queue"]
    Detail --> Stream["Progressive proxy stream<br/>r34v-media://stream/ (single sequential buffer)"]
    Stream --> Player["Enhanced player<br/>scrub previews, A-B loop, PiP, theater"]
    Detail -->|Download| Offline["Offline MP4 library<br/>r34v-media://local/ playback"]
    Account["Optional account<br/>(persist:r34v session)"] -.->|favourites, filters, ratings| Browse
```

> [!TIP]
> Everything from the web player is replaced, not emulated: no VAST pre-rolls or popunders (AdShield), instant buffered scrubbing via the progressive proxy, and playback that resumes where you left off. Start with [Getting Started](/user/getting-started/) and [Enhanced Video Player](/user/player-guide/).

## Highlights

- **Built-In AdShield:** Blocks first-party VAST pre-rolls, banner/popunder scripts, third-party adult ad networks (`@ghostery/adblocker-electron` EasyList + EasyPrivacy), and hard-denies popups.
- **Instant Navigation & Two-Tier Cache:** Catalog, video detail, taxonomy, and account pages are cached in memory and persisted to disk with per-resource TTLs/scoping; Back from a video restores the exact list page, sort, and scroll position.
- **Optional FFmpeg:** Detects a system FFmpeg or downloads an official build from Settings; used to transcode streams Chromium cannot play and faststart-remux downloads, with graceful fallback to direct streaming.
- **Progressive Stream Proxy (`r34v-media://stream/`):** Eliminates upstream CDN Range-request stalls by opening a single sequential `persist:r34v` buffer-to-disk stream with `Range` resume, automatic token refresh, and instant buffered scrubbing.
- **Enhanced Video Player:** Quality switcher (`2160p`–`360p`), hover timeline thumbnail previews, Loop + A-B segment loop, playback speed (`0.25x`–`2x`), frame-by-frame stepping, PiP, Theater mode, Fullscreen mode, Watch Queue autoplay, and watch history resume.
- **Two-Layer Hard Filtering:** Combines server-side `temp_skip_items` exclusions with strict local card removal across tags, categories, artists, keywords, duration bounds, and minimum rating—merged with your synced account filters.
- **Account Sync & Privacy Suite:** Favourites, playlists, subscriptions, ratings, comments, 1-click SFW blur, Boss Key, and salted PBKDF2 Launch PIN lock.
