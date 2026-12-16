---
title: "Downloads, Offline Library & Privacy"
description: "The download manager, offline playback, launch PIN, boss key, SFW blur, and AdShield — everything that keeps your library local and your usage private."
slug: "user/downloads-and-privacy"
category: "User"
weight: 5
---

<p align="center">
  <picture>
    <source media="(prefers-color-scheme: dark)" srcset="/assets/img/readme-banner-1280x320-dark.png" />
    <source media="(prefers-color-scheme: light)" srcset="/assets/img/readme-banner-1280x320-light.png" />
    <img alt="R34V Player Banner" src="/assets/img/readme-banner-1280x320-dark.png" width="100%" />
  </picture>
</p>

## Downloads

Queue any video from its page (**Download** button). Downloads run
through the local stream path — sequential fetching with Range resume —
so paused or interrupted downloads continue where they stopped instead
of restarting. Library → Downloads shows the live queue with
pause/resume/cancel/retry/remove and clear-finished; the queue persists
across restarts. Concurrency and the save folder are Settings →
Downloads preferences.

## Offline library

Finished downloads land in your library folder with their poster and
play from Library → Offline via the local media protocol — no network,
no expiry. The Dashboard's offline card shows total size. Deleting an
offline video asks first and is path-guarded: the app only ever
removes files inside your designated library folders.

## Privacy controls (Settings → Privacy)

- **Launch PIN** — optional 4+ digit PIN (PBKDF2-hashed; the PIN itself
  is never stored). Set, change, or remove it under Privacy; the app
  starts locked until the correct PIN is entered.
- **Boss key** — fixed shortcut `Ctrl/Cmd+Shift+B` instantly hides all
  windows behind a decoy screen; the same key brings the app back.
  Gated by the Privacy setting so it never fires unexpectedly.
- **SFW blur** — thumbnails blur until hovered, for shoulder-surfing
  safety on shared screens.
- **AdShield** — session-wide blocking of ad/popunder requests with a
  curated hard-rules floor plus the EasyList/EasyPrivacy engine. The
  top-bar shield pill shows live block counts; toggling is one click
  in Settings → Privacy. CDN media requests get synthesized referers
  so legitimate streams keep working while trackers don't.

## What never leaves the device

Library, history, queue, settings, downloaded files, and the session
cookie live in per-OS application data directories. Nothing is uploaded
anywhere by the app itself; the only network traffic is to
rule34video.com (catalog, media, your account actions) — and, when you
enable it, syncing your own filter list. Production logging is silent
unless you enable debug logging for a bug report.

## Related

- [Player Guide](/user/player-guide/) — how downloads relate to playback.
- [Account & Sign-in](/user/account/)
