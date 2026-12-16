<p align="center">
  <picture>
    <source media="(prefers-color-scheme: dark)" srcset=".github/branding/banners/readme-banner-1280x320-dark.png" />
    <source media="(prefers-color-scheme: light)" srcset=".github/branding/banners/readme-banner-1280x320-light.png" />
    <img alt="R34V Player Banner" src=".github/branding/banners/readme-banner-1280x320-dark.png" width="100%" />
  </picture>
</p>

# R34V Player

<p>
  <a href="https://github.com/HELIX-Origin-Dev/r34v-player/actions/workflows/ci.yml"><img src="https://img.shields.io/github/actions/workflow/status/HELIX-Origin-Dev/r34v-player/ci.yml?branch=main&amp;label=CI&amp;style=plastic&amp;labelColor=090b12" alt="CI" height="22" /></a>
  <a href="https://r34v-player.helix-origin.club/"><img src="https://img.shields.io/github/actions/workflow/status/HELIX-Origin-Dev/r34v-player/pages.yml?branch=main&amp;label=Docs&amp;style=plastic&amp;labelColor=090b12" alt="Docs" height="22" /></a>
  <a href="https://github.com/HELIX-Origin-Dev/r34v-player/releases"><img src="https://img.shields.io/github/v/release/HELIX-Origin-Dev/r34v-player?display_name=tag&amp;label=Release&amp;style=plastic&amp;labelColor=090b12&amp;color=f43f5e" alt="Release" height="22" /></a>
  <a href="LICENSE"><img src="https://img.shields.io/badge/License-GPLv3-38bdf8?style=plastic&amp;labelColor=090b12" alt="License: GPLv3" height="22" /></a>
</p>

Ad-free desktop video client for rule34video.com — catalog browsing and
taxonomies, a built-in video player with a resilient stream proxy, hard
filtering, account sync, and an offline MP4 library, local-first and
quiet by design.

> **18+ notice:** R34V Player is an independent, unofficial client for
> rule34video.com (an adult website). It is not affiliated with, endorsed
> by, or maintained by rule34video.com. Intended strictly for adults (18+)
> in jurisdictions where such content is legal.

**Platforms:** Windows, macOS, and Linux (Electron + React + TypeScript).

- **Documentation:** [r34v-player.helix-origin.club](https://r34v-player.helix-origin.club/)
- **HELIX Origin Portal:** [www.helix-origin.club](https://www.helix-origin.club/)

## Features

- **Home surfaces** — Dashboard (resume playback, watch queue, active
  downloads, offline library at a glance), Discover, Catalog with the
  Browse filters bar (tags/categories/artists autocomplete, type groups,
  date/duration presets, quality and uploader filters), and the Directory
  for full tag/category/model/playlist listings.
- **Player** — enhanced HTML5 player over a local stream proxy
  (`r34v-media://stream/`) with Range-resume seeking, quality selection,
  playback speed (0.25x–2x), loop, PiP/theater/fullscreen, Watch Queue
  autoplay, and watch-history resume. Optional built-in FFmpeg
  transcoding (node-av, statically linked — no CLI binary, no downloads)
  plays formats Chromium cannot handle natively.
- **Library** — local + account favourites, history with resume
  positions, reorderable watch queue, live downloads (pause/resume/
  cancel/retry), and an offline library playable without a network.
- **Hard filtering & AdShield** — two-layer client-side filtering
  (tags, categories, models, keywords, duration/rating bounds) merged
  with account filter sync, plus session-wide ad/popunder blocking.
- **Account** — sign in with username + password in the embedded
  SafeBrowser window (password never stored); favourites, playlists,
  subscriptions, ratings, and comments sync through the session.
- **Privacy** — locked-down renderer (context isolation, sandbox,
  deny-all web permissions, navigation policy), optional launch PIN,
  boss key, and production logging that stays silent unless enabled.

## Installation

**Windows:** Download `R34V-Player-setup.exe` and run it — a single
portable installer (no other files needed). Fresh installs walk through
license, destination, and shortcuts. If R34V Player is already installed,
Setup detects it and offers **Update**, **Repair**, or **Uninstall**
(with an optional remove-all-files-and-data toggle); your settings,
library, and downloads are preserved unless you check that toggle.
Silent installs are supported (`R34V-Player-setup.exe /S /DIR="<install-dir>"`).

**macOS:** Open the `.dmg` and drag R34V Player to Applications
(unsigned build — Gatekeeper may warn on first launch).
**Linux:** Install the `.deb`, run the portable `.AppImage`, or extract
the tarball.

## Development

Requires Node.js 20+.

```
npm install
npx install-electron   # Electron binary (postinstall may be script-blocked)
npm run dev            # dev loop (Vite renderer + Electron)
node scripts/check/typecheck.mjs
node scripts/check/lint.mjs
npm run check:cdp      # local boot smoke over CDP (needs a display)
```

Builds and packaging are scripted under `scripts/build/`; the unpacked
app layout is produced per-OS (build on the target OS — no
cross-packaging). `npm run package` runs the full ordered pipeline —
app build → app package → Setup installer (Windows single-file exe;
DMG on macOS, `.deb`/AppImage/tarball on Linux). The version comes
from the root `VERSION` file throughout.

See [CONTRIBUTING.md](CONTRIBUTING.md) for architecture guidelines.

## License

GPL-3.0-or-later — see [LICENSE](LICENSE). R34V Player statically
links full FFmpeg (GPLv3, including libx264/libx265 and FDK-AAC) via
the node-av native addon, so the combined work is distributed under
the GPL; the corresponding FFmpeg/node-av sources remain available
from their upstream projects.
