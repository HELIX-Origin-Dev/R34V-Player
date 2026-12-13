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

## Filtering Controls

- **Tag / Category / Artist Pickers:** Search live via `/tags_json.php`, `/categories_json.php`, and `/models_json.php`, or click the `⊘` icon on any chip on a video page to block it in one click.
- **Account Blacklist Merge:** Automatically merges numeric IDs synced from `/my_filters.php` when signed in.
- **Keywords & Bounds:** Mute title keywords and enforce minimum/maximum duration (seconds) or minimum rating percentage.
