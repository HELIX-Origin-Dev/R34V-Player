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

## Synced Features

- **Account Page:** Browse your **Favourites**, **Playlists**, **Subscriptions**, and **History**.
- **Video Actions:** Like/Dislike (`rate`), toggle **Favourite**, add/remove from any **Playlist**, subscribe to artists/uploaders, and post comments.
- **Account Filter Sync:** Automatically pulls `/my_filters.php` exclusions into the Hard-Filter engine.
