---
title: "Account & Sync"
description: "R34V Player integrates directly with your rule34video.com account using an isolated persistent browser session ( persist:r34v )."
slug: "user/account-and-sync"
category: "User"
weight: 4
---

R34V Player integrates directly with your **rule34video.com** account using an isolated persistent browser session (`persist:r34v`).

## Sign-In Methods

1. **Direct Credentials Login:** Submits the site's CSRF-protected `/login/` form over HTTPS.
2. **Safe Browser Sign-In / DDoS-Guard Check:** Opens an ad-blocked, popup-killed modal window so you can pass interactive captcha or DDoS-Guard browser checks when requested.

```mermaid
sequenceDiagram
    participant U as User
    participant A as AuthService
    participant S as rule34video.com
    alt Direct credentials
        U->>A: Submit login form
        A->>S: POST /login/ (CSRF-protected, HTTPS)
    else Safe Browser sign-in
        U->>A: Choose Safe Browser Sign-In
        A->>S: Ad-blocked modal window opens
        U->>S: Pass captcha / DDoS-Guard check
    end
    S-->>A: Session cookies (persist:r34v partition)
    A-->>U: Signed in — account pages + sync enabled
    Note over A,S: Favourites, filters, ratings, comments via session
```

## Synced Features

| Feature | What syncs | Notes |
| --- | --- | --- |
| Account page | Favourites, Playlists, Subscriptions, History | Browsed inside the app |
| Video actions | Like/Dislike (`rate`), Favourite, Playlist add/remove, artist/uploader subscriptions, comments | Same gates as the site |
| Filter sync | Numeric exclusions from `/my_filters.php` | Merged into the hard-filter engine (see [Two-Layer Hard Filtering](/user/hard-filters/)) |

- **Account Page:** Browse your **Favourites**, **Playlists**, **Subscriptions**, and **History**.
- **Video Actions:** Like/Dislike (`rate`), toggle **Favourite**, add/remove from any **Playlist**, subscribe to artists/uploaders, and post comments.
- **Account Filter Sync:** Automatically pulls `/my_filters.php` exclusions into the Hard-Filter engine.
