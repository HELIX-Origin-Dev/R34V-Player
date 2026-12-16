---
title: "User Guide"
description: "A tour of R34V Player: Dashboard, Discover, Catalog with the Browse filters bar, the taxonomies Directory, video pages, and the Library."
slug: "user/guide"
category: "User"
weight: 2
---

<p align="center">
  <picture>
    <source media="(prefers-color-scheme: dark)" srcset="/assets/img/readme-banner-1280x320-dark.png" />
    <source media="(prefers-color-scheme: light)" srcset="/assets/img/readme-banner-1280x320-light.png" />
    <img alt="R34V Player Banner" src="/assets/img/readme-banner-1280x320-dark.png" width="100%" />
  </picture>
</p>

## Page tour

```mermaid
flowchart LR
    Dash["Dashboard<br/>resume · queue · downloads"] --> Disc["Discover<br/>feeds & rails"]
    Disc --> Cat["Catalog<br/>grids + Browse filters"]
    Cat --> Detail["Video page<br/>player · actions · related"]
    Dir["Directory<br/>tags · categories · models · playlists"] --> Cat
    Detail --> Lib["Library<br/>favourites · history · queue · downloads · offline"]
    Detail --> Acc["Account<br/>SafeBrowser sign-in · sync"]
```

- **Dashboard** (home) — stat cards (history, queue, offline library size,
  active downloads, AdShield blocks, cache), Continue Watching with resume
  progress, Up Next from your queue, active/recent downloads, and recent
  offline videos. Everything is clickable through to playback or its section.
- **Discover** — curated rails into the Latest, Top Rated, and Most Popular
  feeds. Each rail opens the same Catalog grid.
- **Catalog** — the video grid for a feed, a search, or a taxonomy page
  (tag/category/model/playlist). The **Browse filters bar** under the header
  offers the site's own filter set as focused popovers — see
  [Hard Filtering](/user/hard-filters/) for the full parameter list.
  Sorting (newest, most viewed, top rated, longest, random) lives in the
  header dropdown. Scrolling pages load more without ragged gaps: results
  are backfilled so hard-filtered cards never leave holes.
- **Directory** — every tag, category, model, and playlist on the site,
  with kind tabs, sorting, per-page name filtering, and pagination.
  Categories/models show artwork cards plus a text "No image" section;
  tags are dense text rows. Clicking an entry opens its catalog.
- **Video page** — the player and everything around it: title, stats,
  tags/categories/models, description, download button, favourite /
  playlist / subscribe actions (signed in), comments, and related videos.
  See the [Player Guide](/user/player-guide/).
- **Library** — one destination with tabs: Favourites (local + account),
  History (with resume positions), Watch Queue (reorderable), Downloads
  (live queue), and Offline (downloaded videos, playable without network).
- **Settings** — Appearance (dark/light/system, language), Playback
  (quality, speed/volume/loop defaults, queue autoplay, transcoding),
  Downloads (folder, concurrency), Privacy (SFW blur, AdShield, boss key,
  launch PIN), Hard filtering, and Account.

## Navigation model

Navigation is history-based: opening a video and pressing Back (or the
shell's back button) returns to the *exact* catalog page you left — same
feed, filters, sort, page, and scroll position. The search box in the
top bar also accepts a pasted video URL and jumps straight to that video.

## Related

- [Player Guide](/user/player-guide/) — playback, streaming, quality, and downloads.
- [Hard Filtering](/user/hard-filters/) — muting content locally and via your account.
- [Account & Sign-in](/user/account/) — SafeBrowser login and sync.
