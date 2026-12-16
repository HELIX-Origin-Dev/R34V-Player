---
title: "Account & Sign-in"
description: "Signing in to rule34video.com from R34V Player via the embedded SafeBrowser window, what syncs, and what never leaves the device."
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

## Signing in (SafeBrowser)

There is no credential form to fill in inside the app. Sign-in happens
in the **embedded SafeBrowser window** — a real browser window owned
by the app, confined to the site (and challenge hosts):

1. Settings → Account → **Sign in** (or the Sign in button in the top bar).
2. The SafeBrowser window opens on rule34video.com. Log in as you would
   in any browser; solve any verification challenge in place.
3. Close/navigate on — the app detects the session and you're signed in.

Why a window instead of a form? The site sits behind bot protection
that form posts cannot reliably pass, and a browser window handles
challenges the way a human would. Your **password is never entered
into, seen by, or stored by R34V Player** — only the resulting session
cookie (in the app's persistent session partition) and an optional
username hint (OS-encrypted via `safeStorage`) are kept.

## What syncs

| Direction | What | Trigger |
| --- | --- | --- |
| Site → app | Your site filter list (`/my_filters.php`) merged into local hard-filter lists | Settings → Account → Sync filters (explicit) |
| App → site | Favourite toggles, playlist add/remove, subscribe/unsubscribe, ratings, comments | Performed on the video page while signed in (session-authenticated requests) |
| Site → app | Account favourites/playlists/history tabs in Library | Library tabs load them when signed in |

Local favourites, history, and queue work signed-out and stay on-device;
signing in merges account views alongside them rather than replacing them.

## Signing out

Settings → Account → Sign out clears the session partition and account
state. Local library, downloads, and settings are untouched.

## Verification challenges

If the site serves a DDoS-Guard-style challenge during browsing, the
app surfaces a verification panel instead of an empty grid. Use
**Open verification window** — the same SafeBrowser window — complete
the challenge there, and browsing resumes. The app never tries to
solve challenges programmatically.

## Related

- [Hard Filtering](/user/hard-filters/) — what the synced filter list does.
- [Downloads, Offline Library & Privacy](/user/downloads-and-privacy/)
