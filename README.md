<p align="center">
  <picture>
    <source media="(prefers-color-scheme: dark)" srcset=".github/branding/banners/readme-banner-1280x320-dark.stamped.png" />
    <source media="(prefers-color-scheme: light)" srcset=".github/branding/banners/readme-banner-1280x320-light.stamped.png" />
    <img alt="R34V Player Banner" src=".github/branding/banners/readme-banner-1280x320-dark.stamped.png" width="100%" />
  </picture>
</p>

# R34V Player

<p>
  <a href="https://github.com/HELIX-Origin-Dev/R34V-Player/actions/workflows/ci.yml"><img src="https://img.shields.io/github/actions/workflow/status/HELIX-Origin-Dev/R34V-Player/ci.yml?branch=main&amp;label=CI&amp;style=plastic&amp;labelColor=090b12" alt="CI" height="22" /></a>
  <a href="https://r34v-player.helix-origin.club/"><img src="https://img.shields.io/github/actions/workflow/status/HELIX-Origin-Dev/R34V-Player/pages.yml?branch=main&amp;label=Docs&amp;style=plastic&amp;labelColor=090b12" alt="Docs" height="22" /></a>
  <a href="https://github.com/HELIX-Origin-Dev/R34V-Player/releases"><img src="https://img.shields.io/github/v/release/HELIX-Origin-Dev/R34V-Player?display_name=tag&amp;label=Release&amp;style=plastic&amp;labelColor=090b12&amp;color=38bdf8" alt="Release" height="22" /></a>
  <a href="LICENSE"><img src="https://img.shields.io/badge/License-MIT-38bdf8?style=plastic&amp;labelColor=090b12" alt="License: MIT" height="22" /></a>
</p>

Native cross-platform client for [rule34video.com](https://rule34video.com/), built on Tauri v2 native webviews and React — featuring a purpose-built video dashboard, dynamic catalog browsing and taxonomy directory, an enhanced HTML5 player, two-layer hard filtering, tombstone-safe account sync, and an offline MP4 library.

> **18+ notice:** R34V Player is an independent, unofficial client for rule34video.com (an adult website). It is not affiliated with, endorsed by, or maintained by rule34video.com. Intended strictly for adults (18+) in jurisdictions where such content is legal.

**Platforms:** Windows, macOS, Linux, Android, and iOS (Tauri v2 + Rust + React + TypeScript).

- **Documentation:** [r34v-player.helix-origin.club](https://r34v-player.helix-origin.club/)
- **HELIX Origin Portal:** [www.helix-origin.club](https://www.helix-origin.club/)

## Features

- **System-derived device theme** — automatically follows your OS color mode (light/dark across Windows, macOS, Android, iOS, and Linux desktops including KDE, GNOME, XFCE, Cinnamon, MATE, and Wayland/X11 WMs) and native OS accent color with dimmed light surfaces and `system-ui` typography.
- **Consolidated 5-page navigation** — Dashboard, Discover (with Discover, Catalog, and Directory sub-tabs), Library, Downloads, and Settings in a centered bottom dock, with the Back button on the bottom-left and dynamic pagination on the bottom-right.
- **Purpose-built Dashboard** — auto-cycling Popular spotlight hero, 5-card status bar, Continue Watching horizontal carousel, edge-aligned Favourites cover wall beside stacked Downloads and Up Next Queue panels, and a dynamic Latest rail.
- **Enhanced Video Player & `+ Add to` menu** — custom HTML5 player with quality picker, playback speed (`0.25x`–`2x`), frame stepping, A–B loop, PiP/theater/fullscreen, Watch Queue autoplay, resume-at-timestamp, and a unified `+ Add to` dropdown for Favourites and Watch Queue.
- **In-memory + SQLite background worker** — authoritative in-memory state and TTL API cache backed by a dedicated Rust SQLite worker thread (`taurifier-store.db`), keeping disk I/O and HTML parsing off the UI thread.
- **Account & two-way tombstone sync** — sign in directly with your rule34video.com username and password (top card in Settings); signed-out thumbnails stay blurred with click-to-login protection. Explicit sync merges account filters and favourites using removal tombstones so deleted items never resurrect on resync.
- **Offline MP4 library & privacy** — concurrent downloads with pause/resume/retry, offline playback without a network, optional launch PIN lock, boss key, and seasonal holiday icon sets (Halloween, Christmas, New Year).

## Installation

- **Windows:** Run the NSIS installer (`R34V-Player-setup.exe`) or MSI package. Re-running Setup on an existing installation detects it and offers **Update**, **Repair**, or **Uninstall**.
- **macOS:** Open the `.dmg` and drag **R34V Player** to Applications (macOS 15.0+, ad-hoc signed).
- **Linux:** Install the `.deb` or `.rpm` package, or run the portable `.AppImage`.
- **Android / iOS:** Install the `.apk` (or `.ipa` for external resigning) from GitHub Releases.

## Development

Requires Node.js 22+ and a Rust toolchain with Tauri v2 system prerequisites.

```bash
npm install
npm run typecheck
npm run build
npx tauri dev
```

Formatting Markdown files (unwrapping hard-wrapped prose):

```bash
npm run format:md
```

See [CONTRIBUTING.md](CONTRIBUTING.md) and the [Developer Documentation](https://r34v-player.helix-origin.club/developer/architecture/) for architecture and packaging details.

## License

MIT — see [LICENSE](LICENSE).
