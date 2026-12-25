---
title: "Player Guide"
description: "How playback works in R34V Player: native WebView HTML5 playback, quality and speed controls, the unified + Add to menu, watch queue autoplay, and offline MP4 playback."
slug: "user/player-guide"
category: "User"
weight: 3
---

<p align="center">
  <picture>
    <source media="(prefers-color-scheme: dark)" srcset="/assets/img/readme-banner-1280x320-dark.png" />
    <source media="(prefers-color-scheme: light)" srcset="/assets/img/readme-banner-1280x320-light.png" />
    <img alt="R34V Player Banner" src="/assets/img/readme-banner-1280x320-dark.png" width="100%" />
  </picture>
</p>

## Playback Flow

```mermaid
flowchart LR
    Page["Video page"] --> Src{"Offline copy<br/>available?"}
    Src -->|Yes| Asset["Local MP4 via Tauri asset protocol"]
    Src -->|No| Stream["Direct HTTPS MP4 stream<br/>resolved from video metadata"]
    Asset --> Player["Native WebView HTML5 player"]
    Stream --> Player
```

R34V Player resolves direct MP4 stream variants from the video page and plays them through the platform's native HTML5 video engine (WebView2, WKWebView, WebKitGTK, or Android WebView). If you have already downloaded the video to your offline library, playback automatically switches to the local MP4 file via Tauri's asset protocol with zero network traffic.

## Controls & Actions

- **Quality selector** — switch between available stream resolutions (e.g. `1080p`, `720p`, `480p`) directly from the player toolbar; your preferred quality in **Settings → Playback** is chosen automatically when available.
- **Speed, volume, loop & fullscreen** — fine playback speed steps (`0.25x`–`2x`), volume/mute persistence, single-video loop toggle, picture-in-picture, theatre mode, and fullscreen.
- **Resume tracking** — playback progress is saved to your local SQLite-backed history as you watch, powering the Dashboard's **Continue Watching** carousel and automatic resume when reopening a video.
- **Unified `+ Add to` menu** — click **`+ Add to`** on the video action bar to toggle **Favourites** or **Watch Queue** from one clean popover menu. When signed in, toggling Favourites also syncs with your `rule34video.com` account.
- **Watch Queue autoplay** — queue videos from the **`+ Add to`** menu or video cards; with queue autoplay enabled in Settings, playback advances seamlessly to the next queued video. Reorder or clear queued items in **Library → Watch Queue**.
- **Interactive tag chips** — click any tag chip below the player to cycle it through **required → blocked → off**, updating your hard-filter rules immediately.

## Downloads & Offline Playback

Click **Download** on any video page to queue the best available MP4 stream (with poster artwork) in the background download manager. Track progress, pause/resume, cancel, or retry jobs on the **Downloads** page. Completed files appear in **Library → Offline** and play directly from disk without a network connection. Deleting an offline file always prompts for confirmation and only removes files inside your configured download directory.

## Related

- [Downloads, Offline Library & Privacy](/user/downloads-and-privacy/)
- [Developer: Architecture](/developer/architecture/) — Tauri v2 bridge, SQLite cache worker, and parser internals.
