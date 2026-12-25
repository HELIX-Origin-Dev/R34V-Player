---
title: "Downloads, Offline Library & Privacy"
description: "Background MP4 downloads, offline playback, non-toggleable signed-out blur lock, launch PIN, and boss key — everything that keeps your library local and private."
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

Queue any video from its video page using the **Download** button. Downloads run asynchronously in the background so playback and browsing never stutter. Open the **Downloads** tab in the bottom dock to monitor live transfer progress, pause/resume, cancel, retry failed items, or clear finished entries. Queue state persists across restarts in the local SQLite database. Save location and concurrency live in **Settings → Downloads**.

## Offline Library

Finished downloads are stored in your configured download directory alongside their poster image and appear in **Library → Offline**. Offline videos play directly from disk via Tauri's asset protocol with no network dependency and no expiring stream URLs. Deleting an offline entry always asks for confirmation and restricts deletion strictly to your configured library folder.

## Privacy Controls

- **Signed-out blur lock (automatic)** — thumbnails stay blurred whenever you are signed out (no hover reveal, no toggle to bypass it), and clicking outside Settings redirects straight to the Account sign-in card. Signing in unblurs thumbnails automatically.
- **Launch PIN** — optional 4+ digit PIN stored as a salted PBKDF2-SHA256 hash (the plaintext PIN is never persisted). Set, change, or remove it under **Settings → Privacy**; when enabled, the app stays locked at launch until the PIN is entered.
- **Boss key** — optional global shortcut (`Ctrl+Shift+B` on Windows/Linux, `Cmd+Shift+B` on macOS) that instantly hides the window behind a neutral decoy view and restores it on the next press. Gated by the Privacy setting so it never fires unexpectedly.

## What Never Leaves the Device

Your library, watch history, queue, hard-filter rules, API cache, settings, and offline MP4 files live strictly on-device inside the per-OS application data directory (`SQLite` database backed by a dedicated Rust worker thread). R34V Player sends no telemetry and contacts only `rule34video.com` (and its media hosts) for catalog browsing, playback, downloads, and explicit account actions.

## Related

- [Player Guide](/user/player-guide/) — how offline files integrate with playback.
- [Account & Sign-in](/user/account/) — direct login and two-way sync.
