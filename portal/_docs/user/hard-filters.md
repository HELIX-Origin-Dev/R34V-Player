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

Hard filtering removes content **before it reaches the grid** — twice:

```mermaid
flowchart LR
    Srv["Server exclusion<br/>temp_skip_items in the request"] --> Pool["Result pool"]
    Pool --> Chip["Tag-chip state<br/>filter / block per item"]
    Chip --> Bounds["Local bounds<br/>keywords · duration · rating · lists"]
    Bounds --> Grid["Grid + hide tally<br/>hidden count & reasons"]
    Acc["Account filters<br/>(site sync)"] --> Srv
    Acc --> Bounds
```

1. **Server layer** — your blocked tags/categories/models/uploaders are
   sent to the site as exclusions (`temp_skip_items`), so muted content
   is never fetched in the first place.
2. **Client layer** — every returned card is re-checked locally
   (keywords, duration bounds, minimum rating, per-item chip state)
   before rendering. The catalog header tallies what was hidden and
   why; grids backfill so filtering never leaves ragged holes.

## Tag-chip cycle

Cards carry a three-state tag chip (**off → filter → block**). The
desktop equivalent of the site's plus/minus: *filter* excludes the tag
from future fetches, *block* hides matching cards locally even if they
arrive. Chip changes take effect immediately and persist.

## Browse filters bar

The Catalog page's **All filters** bar mirrors the site's own filter
toolbar as focused popovers. Filters ride the catalog route, so Back
restores the exact filtered page you left:

| Control | Site parameter | Notes |
| --- | --- | --- |
| Tags / Categories / Artists | `tag_ids`, `category_ids`, `model_ids` | Live autocomplete from the site's `*_json.php` endpoints; multi-select chips |
| Type | `flag1` (+ `rd_flag1=1`) | Group ids: 2109 Straight, 192 Gay, 15 Futa, 4747 Music, 1821 Iwara |
| Date added | `post_date_from` (+ custom `post_date_to`) | Presets are codes `1`–`6` sent verbatim; custom ranges send ISO dates |
| Duration | `duration_from` / `duration_to` | Second ranges (under 1m, 1–5m, 5–20m, over 20m) |
| Quality | `is_hd` | `1` HD 720p+, `2` Full HD 1080p+, `3` 4K |
| Uploaders | `flag2` | `1` verified uploaders, `2` unverified |

Active filters appear as removable chips under the bar; **Clear all**
resets the whole set. Note the slug-only taxonomy chips from cards
record intent immediately, but only numeric ids (from autocomplete or
video pages) can match server-side.

## Settings → Hard filtering

- **Muted keywords** in titles.
- **Bounds** — minimum duration, maximum duration, minimum rating.
- **Blocked lists** — tags, categories, models, uploaders by name or id.
- **Account sync** — when signed in, your site filter list
  (`/my_filters.php`) merges with the local lists; sync is explicit
  (Settings → Account → Sync filters), never silent background traffic.

## Related

- [User Guide](/user/guide/) — where the filters bar lives in the Catalog.
- [Account & Sign-in](/user/account/) — signing in to sync.
