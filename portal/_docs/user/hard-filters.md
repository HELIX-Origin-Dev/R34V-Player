---
title: "Two-Layer Hard Filtering"
description: "Unlike web overlays that grey out blocked items, R34V Player removes blocked videos completely from every feed, search result, and related-videos sidebar."
slug: "user/hard-filters"
category: "User"
weight: 3
---

Unlike web overlays that grey out blocked items, **R34V Player** removes blocked videos completely from every feed, search result, and related-videos sidebar.

## How the Two Layers Work

1. **Layer 1 — Server-Side Query Shaping:** Builds `temp_skip_items` parameters (`tag:<id>`, `category:<id>`, `model:<id>`, `uploader:<id>`) on catalog and search URLs so filtered items are skipped before pages even arrive.
2. **Layer 2 — Client Card Removal (`applyHardFilter`):** Inspects every `.item.thumb` card's `data-ft`, `data-fc`, `data-fm`, `data-fu`, title, duration, and rating—dropping matching items before rendering.

```mermaid
flowchart LR
    Rules["Your rules<br/>tags, categories, artists, keywords,<br/>duration + rating bounds, account blacklist"] --> L1["Layer 1 — server shaping<br/>temp_skip_items on catalog/search URLs"]
    L1 --> API["rule34video.com<br/>catalog + search results"]
    API --> L2["Layer 2 — applyHardFilter<br/>inspect data-ft/fc/fm/fu, duration, rating"]
    L2 -->|matches a rule| Hide["Removed before render<br/>(every feed + related sidebar)"]
    L2 -->|clean| Show["Rendered card"]
```

> [!IMPORTANT]
> Both layers apply everywhere — Discover, search results, **and** the Related Videos sidebar — and stay active offline against cached pages. Blocked items are removed, never greyed out or collapsed in place.

## Filtering Controls

- **Tag / Category / Artist Pickers:** Search live via `/tags_json.php`, `/categories_json.php`, and `/models_json.php`, or click the `⊘` icon on any chip on a video page to block it in one click.
- **Account Blacklist Merge:** Automatically merges numeric IDs synced from `/my_filters.php` when signed in.
- **Keywords & Bounds:** Mute title keywords and enforce minimum/maximum duration (seconds) or minimum rating percentage.
