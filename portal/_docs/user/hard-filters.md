---
title: "Hard Filtering"
description: "Two-layer hard filtering in R34V Player: Browse filters bar parameters, tag-chip cycles, local bounds, and account filter sync."
slug: "user/hard-filters"
category: "User"
weight: 6
---

<p align="center">
  <picture>
    <source media="(prefers-color-scheme: dark)" srcset="/assets/img/readme-banner-1280x320-dark.png" />
    <source media="(prefers-color-scheme: light)" srcset="/assets/img/readme-banner-1280x320-light.png" />
    <img alt="R34V Player Banner" src="/assets/img/readme-banner-1280x320-dark.png" width="100%" />
  </picture>
</p>

Hard filtering removes unwanted content **before it reaches the grid** across two layers:

```mermaid
flowchart LR
    Srv["Server exclusion<br/>temp_skip_items in the request"] --> Pool["Result pool"]
    Pool --> Chip["Tag-chip state<br/>required · blocked · off"]
    Chip --> Bounds["Local bounds<br/>keywords · duration · rating · lists"]
    Bounds --> Grid["Grid + hide tally<br/>hidden count & reasons"]
    Acc["Account filters<br/>(site sync)"] --> Srv
    Acc --> Bounds
```

1. **Server layer** — your blocked tags, categories, models, and uploaders are sent to `rule34video.com` as server-side exclusions (`temp_skip_items`), so muted content is excluded before cards are returned.
2. **Client layer** — every returned card is re-checked locally (muted title keywords, duration bounds, minimum rating, required tags, and blocked lists) before rendering. The catalog header reports how many items were hidden and why, while dynamic grid paging backfills clean rows without ragged gaps.

## Tag-Chip Cycle

Tags on video pages support a three-state cycle (**required → blocked → off**). Marking a tag **required** constrains matching results to include it; marking it **blocked** excludes matching videos locally and on subsequent server requests. Changes persist immediately in your local SQLite store.

## Browse Filters Bar

The Catalog view's **All filters** bar mirrors the site's filter toolbar using focused popovers. Active filters travel inside the route state so the **Back** button restores your exact filtered page:

| Control | Site parameter | Notes |
| --- | --- | --- |
| Tags / Categories / Artists | `tag_ids`, `category_ids`, `model_ids` | Live autocomplete from the site's `*_json.php` endpoints; multi-select chips |
| Type | `flag1` (+ `rd_flag1=1`) | Site content groups: `Straight`, `Gay`, `Futa`, `Music`, `Iwara` |
| Date added | `post_date_from` (+ custom `post_date_to`) | Presets `1`–`6` sent verbatim; custom ranges send ISO dates |
| Duration | `duration_from` / `duration_to` | Second ranges (under 1m, 1–5m, 5–20m, over 20m) |
| Quality | `is_hd` | `1` HD 720p+, `2` Full HD 1080p+, `3` 4K |
| Uploaders | `flag2` | `1` verified uploaders, `2` unverified |

Active filters appear as removable chips below the bar, and **Clear all** resets the current filter set in one click.

## Settings → Hard Filtering

- **Muted keywords** — hide videos whose titles match any listed term.
- **Bounds** — minimum duration, maximum duration, and minimum rating percentage.
- **Required & blocked lists** — inspect or remove required tags and blocked tags, categories, models, and uploaders.
- **Account sync** — while signed in, explicitly pull your site filter list (`/my_filters.php`) from **Settings → Account** to merge with your local rules.

## Related

- [User Guide](/user/guide/) — where the Catalog filters bar lives.
- [Account & Sign-in](/user/account/) — signing in to sync account filters.
