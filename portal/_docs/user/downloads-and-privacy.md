---
title: "Offline Library & Privacy"
description: "Click Download on any video page and pick your preferred quality ( 2160p – 360p ) with displayed file sizes."
slug: "user/downloads-and-privacy"
category: "User"
weight: 5
---

## Offline MP4 Downloads

Click **Download** on any video page and pick your preferred quality (`2160p`–`360p`) with displayed file sizes.

- Downloads stream concurrently to your configured local folder (default `%LOCALAPPDATA%\R34V Player\Downloads` on Windows) and play offline with full seeking via `r34v-media://local/<videoId>`.

```mermaid
flowchart LR
    Detail["Video page"] --> Pick["Pick quality<br/>2160p–360p (sizes shown)"]
    Pick --> Stream["Concurrent download<br/>to configured local folder"]
    Stream --> Done{"Complete?"}
    Done -->|yes| Local["Offline playback<br/>r34v-media://local/videoId<br/>(full seeking)"]
    Done -->|later| Partial["Resume from<br/>local folder"]
```

## Privacy Suite

| Control | What it does |
| --- | --- |
| **1-Click SFW Thumbnail Blur** | Instantly blurs thumbnails across cards, queue items, and offline library entries (Eye button) |
| **Global Boss Key** | `Ctrl+Shift+B` / `Cmd+Shift+B` — hides the window and shows a neutral diagnostics screen |
| **Salted PBKDF2 Launch PIN** | 120,000-iteration PBKDF2-SHA256 startup lock, verified in a background worker so launch never stutters |

- **1-Click SFW Thumbnail Blur:** Instantly blurs thumbnails across cards, queue items, and offline library entries.
- **Global Boss Key (`Ctrl+Shift+B` / `Cmd+Shift+B`):** Hides the desktop window and activates a neutral diagnostics screen.
- **Salted PBKDF2 Launch PIN:** Protects app startup with 120,000-iteration PBKDF2-SHA256 verification (computed in a background worker thread).
