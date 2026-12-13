---
title: "Getting Started"
description: "Supported platforms (Windows, macOS, Linux on Electron 36), first-launch steps, SFW blur, sign-in, and hard-filter setup."
slug: "user/getting-started"
category: "User"
weight: 1
---

## Supported Platforms

| Platform | Runtime | Packaging |
| --- | --- | --- |
| **Windows 10/11 (x64)** | Electron 36 | NSIS Setup (`asInvoker`) & Portable `.exe` |
| **macOS 12+** | Electron 36 | Hardened Runtime `.dmg` & `.zip` |
| **Linux** | Electron 36 | `.AppImage` & `.deb` |

> [!NOTE]
> R34V Player is desktop-only; there is no Android or iOS build.

## First Launch

1. Open **R34V Player** — the Discover feed loads immediately with **AdShield** active.
2. Click the **Eye** button in the top bar anytime to toggle **1-click SFW Thumbnail Blur**.
3. Open **Sign In** in the top right if you want to sync favourites, playlists, subscriptions, and account blacklists.
4. Visit **Hard Filters** in the sidebar to block tags, categories, artists, or duration ranges globally.

```mermaid
flowchart LR
    Launch["Launch R34V Player"] --> Discover["Discover feed loads<br/>(AdShield active)"]
    Discover --> Blur{"Eye button:<br/>SFW blur on?"}
    Blur --> Browse["Browse / search<br/>hard filters applied"]
    Browse --> SignIn{"Sign in?<br/>(optional)"}
    SignIn -->|Top-right Sign In| Sync["Favourites, playlists,<br/>subscriptions, blacklist sync"]
    SignIn -->|skip| Browse
    Sync --> Browse
    Browse --> Play["Open a video<br/>(progressive proxy stream)"]
```

## Next steps

- [Enhanced Video Player](/user/player-guide/) — quality switching, scrub previews, A-B loops, shortcuts.
- [Two-Layer Hard Filtering](/user/hard-filters/) — how exclusions are shaped and rendered.
- [Offline Library & Privacy](/user/downloads-and-privacy/) — downloads, SFW blur, Boss Key, PIN lock.
