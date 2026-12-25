---
title: "User Guide"
description: "A tour of R34V Player's 5-page workspace: Dashboard, Discover (Discover / Catalog / Directory), Library, Downloads, Settings, and Video pages."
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

## Workspace Tour

R34V Player organizes everything into a compact **5-page bottom dock** (**Dashboard**, **Discover**, **Library**, **Downloads**, **Settings**) with a native desktop window frame, a left-aligned **Back** button, and right-aligned pagination controls that appear automatically whenever a grid exceeds one page.

```mermaid
flowchart LR
    Dash["Dashboard<br/>hero · stats · resume · wall · queue · latest"] --> Disc["Discover<br/>Discover · Catalog · Directory"]
    Disc --> Detail["Video page<br/>player · + Add to · download · related"]
    Detail --> Lib["Library<br/>favourites · history · queue · offline"]
    Detail --> Dl["Downloads<br/>active queue · progress · controls"]
    Set["Settings<br/>Account login · Appearance · Playback · Privacy · Filters"]
```

- **Dashboard** — purpose-built asymmetric video home screen: an auto-cycling **Popular** spotlight hero banner, a 5-card live status strip (Library, History, Watch Queue, Downloads, Cache), a **Continue Watching** carousel with resume progress bars, an edge-aligned split pairing your **Favourites** wall beside stacked **Downloads** and **Up Next Queue** cards, and a **Latest** preview rail.
- **Discover** — unified browsing hub with three inline sub-tabs:
  - **Discover:** curated rails for Latest, Top Rated, and Most Popular feeds.
  - **Catalog:** dynamic multi-column video grid for feeds, searches, and taxonomies with the **Browse filters bar** (tags, categories, artists, type, date, duration, quality, uploaders) and sorting dropdown. Hard-filtered cards are excluded cleanly without leaving ragged gaps.
  - **Directory:** full tag, category, model, and playlist listings with kind tabs, sorting, per-page filtering, and bottom-bar pagination.
- **Video page** — enhanced HTML5 player plus title, metadata, interactive tag chips, **Download** button, unified **`+ Add to`** popover menu (Favourites and Watch Queue), ratings, playlists, uploader subscribe, comments, and related videos. See the [Player Guide](/user/player-guide/).
- **Library** — tabs for **Favourites** (local + two-way account sync), **History** (with resume positions), **Watch Queue** (reorderable), and **Offline** (downloaded videos playable without network).
- **Downloads** — dedicated live download manager with active/queued/completed progress bars, pause/resume/cancel/retry controls, and clear-finished cleanup.
- **Settings** — full-width **Account** sign-in card pinned at the top, followed by a gapless balanced two-column masonry layout for **Appearance**, **Playback**, **Downloads**, **Privacy**, **Hard filtering**, and **About / Updates**.

## Navigation & Adaptive Layout

- **History-based navigation:** Opening a video and clicking the bottom-left **Back** button returns to the exact feed, search query, active filters, sort order, page, and scroll position you left.
- **Direct URL jump:** Pasting any `rule34video.com` video URL into the search input opens that video directly in-app.
- **Dynamic grids & pagination:** Every grid measures available viewport width automatically (`useGridColumns`) so cards fill the window cleanly on any screen size, moving Prev/Next pagination into the bottom bar's right slot whenever items exceed one page.
- **System-derived theming:** Colors, accents, and light/dark appearance follow your operating system automatically across Windows, macOS, and Linux (XDG Desktop Portal, KDE, GNOME, XFCE, Cinnamon, MATE, and GTK).

## Related

- [Player Guide](/user/player-guide/) — playback controls, `+ Add to` menu, queue autoplay, and downloads.
- [Hard Filtering](/user/hard-filters/) — two-layer filtering and the Browse filters bar.
- [Account & Sign-in](/user/account/) — direct username/password sign-in and two-way sync.
