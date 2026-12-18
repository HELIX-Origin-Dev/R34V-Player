---
title: "Getting Started"
description: "Install R34V Player on Windows, update or repair an existing installation, and uninstall cleanly — your settings and library are preserved unless you choose otherwise."
slug: "user/getting-started"
category: "User"
weight: 1
---

<p align="center">
  <picture>
    <source media="(prefers-color-scheme: dark)" srcset="/assets/img/readme-banner-1280x320-dark.png" />
    <source media="(prefers-color-scheme: light)" srcset="/assets/img/readme-banner-1280x320-light.png" />
    <img alt="R34V Player Banner" src="/assets/img/readme-banner-1280x320-dark.png" width="100%" />
  </picture>
</p>

## Requirements

- Windows 10 or later (64-bit)
- macOS and Linux builds are produced by the same pipeline (DMG / `.deb` + tarball) — see the repository releases for your platform
- **Android 8.0+ (API 26+):** standalone Capacitor APK (`r34v-player-android.apk`) with offline Range-streaming video playback and touch player controls

## Install (Windows)

Download `R34V-Player-setup.exe` and run it. The setup wizard walks you through:

1. **Welcome** — what will be installed, and where.
2. **License** — read and accept the GPL-3.0-or-later license to continue.
3. **Destination** — choose the install folder (per-user default under `%LOCALAPPDATA%\Programs\R34V Player`), or click **Browse…**.
4. **Additional tasks** — optionally create a desktop shortcut.
5. **Ready → Install** — progress is shown while files are installed, then **Finish** (optionally launching R34V Player).

## Update, repair, or uninstall

If R34V Player is already installed, Setup detects the existing version and shows a **Maintenance** page instead of the license screen, with three choices:

- **Update existing installation** — installs the new version in place over the old one, keeping the same folder and uninstall entry.
- **Repair existing installation** — reinstalls the same version in place (useful if an install was interrupted).
- **Uninstall existing installation** — removes the app. Tick **“Also remove all R34V Player files and data”** only if you also want your settings, library, and downloads deleted; otherwise they are kept.

> [!NOTE]
> Silent installs are supported too (`setup.exe /S`, with `/DIR=` and `/LOG=` options for automated deployments).

## First steps

- **Sign in (optional)** — Settings → Account opens the embedded SafeBrowser window; your password is never stored, only the session cookie kept by the app.
- **Browse** — Dashboard for resume/queue/downloads at a glance, Catalog with the filters bar (tags, categories, artists, type, date, duration, quality), and the Directory for the full tag/category/model listings.
- **Hard filtering** — Settings → Hard filtering mutes unwanted content client-side before it reaches the grid, and can sync with your account filters on the site.
- **Downloads** — queue videos from the player page; downloads land in the folder chosen in Settings and play from the offline library without a network.
- **Transcoding (optional)** — FFmpeg is built into the app; enabling it in Settings → Playback lets the player handle formats Chromium cannot play natively.

## Install (Android)

Download `r34v-player-android.apk` from GitHub Releases and sideload it on Android 8.0+. The standalone mobile app includes a 5-tab mobile bottom dock with top Catalog/Directory switching, bottom-sheet Catalog filters, hardware-backed AndroidKeyStore privacy PIN storage, resumable offline MP4 downloads with local HTTP `Range` (`206`) playback, and an isolated in-app browser session when interactive site login is needed.

More documentation pages are being rebuilt alongside the app — see the repository README for the current feature reference.
