---
title: "Getting Started"
description: "Install R34V Player on Windows, macOS, Linux, Android, or iOS, sign in with your account, and get started with browsing, hard filtering, and offline downloads."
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

## Requirements & Downloads

R34V Player is a native **Tauri v2** application published for desktop and mobile from [GitHub Releases](https://github.com/HELIX-Origin-Dev/r34v-player/releases):

| Platform | Package | Notes |
| --- | --- | --- |
| Windows 10/11 (`x64` / `arm64`) | `r34v-player-windows-<arch>-setup.exe` / `.msi` | Signed NSIS setup and MSI installers; uses built-in WebView2 |
| macOS (`x64` / `arm64`) | `r34v-player-macos-<arch>.dmg` | Drag to Applications; ad-hoc signed (right-click → Open on first launch) |
| Linux (`x64` / `arm64`) | `.deb` / `.rpm` / `.AppImage` | Native WebKitGTK; respects XDG Portal, KDE, GNOME, XFCE, Cinnamon, MATE, and GTK themes |
| Android 8.0+ | `r34v-player-android.apk` / `.aab` | Standalone signed APK/AAB |
| iOS | `r34v-player-ios.ipa` | Unsigned IPA for sideloading via AltStore / SideStore |

## Installing

- **Windows:** Download `r34v-player-windows-<arch>-setup.exe` (or `.msi`) and run the installer. Updating in place preserves your settings, SQLite cache, library, and downloaded videos.
- **macOS:** Open the `.dmg`, drag **R34V Player** into `Applications`, and on first launch right-click → **Open** to approve the ad-hoc signed bundle.
- **Linux:** Install the `.deb` (`sudo apt install ./r34v-player-linux-x64.deb`), `.rpm` (`sudo dnf install ./r34v-player-linux-x64.rpm`), or mark the `.AppImage` executable and run it directly.
- **Android / iOS:** Sideload the `.apk` on Android 8.0+ or install the `.ipa` with AltStore / SideStore on iOS.

## First Steps

- **Sign in at the top of Settings:** Open **Settings** (or click any blurred card while signed out to jump straight to the **Account** card at the top of Settings) and enter your `rule34video.com` username and password. Signing in unlocks thumbnails and enables two-way favourites sync, site ratings, playlists, subscriptions, and comments.
- **Explore the 5-page dock:** Switch between **Dashboard**, **Discover** (with Discover, Catalog, and Directory sub-tabs), **Library**, **Downloads**, and **Settings** from the centered bottom dock. The **Back** button sits on the left and page controls appear on the right whenever a grid spans multiple pages.
- **Configure hard filtering:** Open **Settings → Hard filtering** or click tag chips on any video page (`required → blocked → off`) to exclude unwanted content before it reaches the grid.
- **Save videos offline:** Queue MP4 downloads from any video page and play them anytime from **Library → Offline** without network access.

## Related

- [User Guide](/user/guide/) — tour of the 5-page workspace and dashboard widgets.
- [Account & Sign-in](/user/account/) — username/password sign-in and two-way sync.
- [Downloads, Offline Library & Privacy](/user/downloads-and-privacy/) — offline MP4 downloads, signed-out blur lock, launch PIN, and boss key.
