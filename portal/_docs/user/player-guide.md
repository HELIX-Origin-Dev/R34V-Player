---
title: "Player Guide"
description: "How playback works in R34V Player: the stream proxy, quality and speed controls, queue autoplay, and what happens behind the scenes when a format needs transcoding."
slug: "user/player-guide"
category: "User"
weight: 3
---

<p align="center">
  <picture>
    <source media="(prefers-color-scheme: dark)" srcset="/assets/img/readme-banner-1280x320-dark.png" />
    <source media="(prefers-color-scheme: light)" srcset="/assets/img/readme-banner-1280x320-light.png" />
    <img alt="R34V Player Banner" src="/assets/img/readme-banner-1280x320-dark.png" width="100%" />
  </picture>
</p>

## Playback flow

```mermaid
flowchart LR
    Page["Video page"] --> Proxy["Local stream proxy<br/>r34v-media://stream/"]
    Proxy -->|H.264 + AAC/MP3| Direct["Direct playback<br/>Chromium native"]
    Proxy -->|other codecs, if enabled| FF["FFmpeg transcode<br/>fragmented MP4"]
    FF --> Direct
    Proxy -->|download| Disk["Downloads<br/>offline library"]
```

All playback goes through a local stream proxy: the app fetches the
video file sequentially to a bounded on-disk buffer (512 MB / 12 files,
LRU-evicted) and serves it to the player over a `Range`-capable local
protocol. That gives reliable seeking, resume, and recovery when the
CDN hiccups — including automatic token refresh if the upstream URL
expires mid-stream (HTTP 403/410).

## Formats and transcoding

Chromium plays H.264 + AAC/MP3 directly — the common case, zero
overhead. For anything else (HEVC, VP9/AV1, unusual audio), enable
**FFmpeg transcoding** in Settings → Playback: the app then transcodes
on the fly to fragmented MP4 using its built-in FFmpeg libraries
(statically linked via node-av — there is no external binary to
install and nothing is downloaded at runtime). H.264 encoding prefers
hardware (NVENC/QSV/AMF when present) and falls back to software
libx264, then libx265. Transcoding is **off by default**; when it is
off or unavailable, unsupported formats fall back to direct playback
attempts rather than failing hard. Completed downloads are also
faststart-remuxed when transcoding is enabled, for better seeking.

## Controls

- **Quality** — pick a stream variant when the page offers several;
  your preferred quality in Settings is the default.
- **Speed** — 0.25x–2x in fine steps; the default speed is a Settings
  preference and per-session changes don't overwrite it silently.
- **Loop, PiP, theatre, fullscreen** — standard player affordances;
  loop repeats the current video (or A–B segment where supported).
- **Resume** — positions are recorded to history as you watch;
  Dashboard's Continue Watching and the video page resume where you left.
- **Watch Queue** — add videos to the queue from any card or the video
  page; autoplay advances through it. Queue order is yours to rearrange
  in Library → Queue.

## Downloads

The download button on a video page queues the best available file
(poster included). Downloads run in the background with pause, resume,
cancel, and retry from Library → Downloads; they persist across
restarts. Finished downloads play from the Offline tab via the local
media protocol — no network needed. Deleting an offline video asks for
confirmation and only ever removes files inside your library folders.

## Related

- [Downloads, Offline Library & Privacy](/user/downloads-and-privacy/)
- [Developer: Architecture](/developer/architecture/) — proxy and transcoding internals.
