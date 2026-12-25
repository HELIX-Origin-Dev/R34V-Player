---
title: "Account & Sign-in"
description: "Signing in to rule34video.com directly from Settings in R34V Player, how signed-out blur lock works, and how removal-tombstone two-way sync keeps favourites consistent."
slug: "user/account"
category: "User"
weight: 4
---

<p align="center">
  <picture>
    <source media="(prefers-color-scheme: dark)" srcset="/assets/img/readme-banner-1280x320-dark.png" />
    <source media="(prefers-color-scheme: light)" srcset="/assets/img/readme-banner-1280x320-light.png" />
    <img alt="R34V Player Banner" src="/assets/img/readme-banner-1280x320-dark.png" width="100%" />
  </picture>
</p>

## Signing In

The **Account** card is pinned full-width at the very top of **Settings** so sign-in is always one click away:

1. Open **Settings** (or click anywhere on a page outside Settings while signed out — R34V Player automatically jumps straight to the Account sign-in card).
2. Enter your `rule34video.com` **Username** and **Password** and click **Sign in**.
3. R34V Player posts the login request directly over HTTPS to `rule34video.com`, verifies the active session cookie, and immediately discards your password.

Your **password is never written to disk or logged** — only the session cookie inside the app's private storage and your display username are kept.

## Signed-Out Blur Lock

While signed out, thumbnail blur is enforced automatically across the app with no hover reveal and no manual toggle. Clicking content cards or navigation areas outside Settings routes you directly to the **Account** card in Settings to sign in. Once authenticated, thumbnails unblur automatically across every page.

## Two-Way Sync (With Removal Tombstones)

| Direction | What | Behaviour |
| --- | --- | --- |
| App ↔ Site | Favourites | Two-way sync with **removal tombstones**: if you sync, remove a synced favourite locally, and resync without adding anything new, the removal is pushed to the site first and the removed item is never restored |
| Site → App | Account hard filters (`/my_filters.php`) | Explicit sync from **Settings → Account** merges your site filter lists into local hard filters |
| App → Site | Ratings, playlists, uploader subscriptions, comments | Sent as session-authenticated requests from the video page while signed in |

Local history, watch queue, and offline downloads stay on-device whether you are signed in or signed out.

## Signing Out

Click **Sign out** in **Settings → Account** to clear your active session cookie and return to signed-out mode (re-enabling thumbnail blur). Your local history, queue, settings, and downloaded files remain untouched.

## Verification Notices

If `rule34video.com` temporarily serves a bot-protection or rate-limit challenge, R34V Player shows a verification banner instead of an empty grid and lets you retry once the site clears the check. The app never attempts to solve or bypass anti-bot challenges programmatically.

## Related

- [Hard Filtering](/user/hard-filters/) — how synced filters combine with local rules.
- [Downloads, Offline Library & Privacy](/user/downloads-and-privacy/) — privacy controls and local data guarantees.
