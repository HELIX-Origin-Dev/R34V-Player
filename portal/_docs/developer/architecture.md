---
title: "Architecture & Security"
description: "Electron architecture: React UI behind a contextBridge, background workers, progressive stream proxy, two-tier cache, and the security baselines (isolation, CSP, verified FFmpeg downloads)."
slug: "developer/architecture"
category: "Developer"
weight: 6
---

## System Overview

```mermaid
flowchart LR
  UI["React 19 + Modular SCSS UI"] --> Bridge{"window.r34v"}
  Bridge --> Preload["Electron Preload (contextBridge)"]
  Preload --> Main["Electron Main Process"]
  Main --> Cache["PersistentCache (memory + disk)"]
  Main --> Worker["worker_threads (bgWorker)"]
  Main --> Proxy["StreamProxyService (r34v-media://stream)"]
  Main --> AdShield["AdShieldService (EasyList + Custom)"]
  Main --> Auth["AuthService (persist:r34v + safeStorage)"]
  Main --> FFmpeg["FFmpegService (optional probe/transcode/remux)"]
  Proxy --> Site["rule34video.com & boomio-cdn.com"]
  Auth --> Site
  Cache --> Worker
  Proxy --> FFmpeg
```

## Non-Blocking & Background Worker Design

- **Instant In-Memory Startup:** `LocalStore` initializes defaults in memory and loads/persists JSON asynchronously; `BrowserWindow` is created immediately without blocking on disk or network I/O.
- **Dedicated `worker_threads` (`bgWorker.ts`):** Offloads Cheerio HTML parsing + hard-filtering, PBKDF2-SHA256 PIN hashing/verification, and owned offline file deletion off the Electron main event loop.
- **Progressive Buffer-to-Disk Streaming (`StreamProxyService`):** Opens a single sequential upstream connection per video/quality (avoiding `boomio-cdn.com` multi-connection Range stalls) and serves local `206 Partial Content` reads from a live tailing `ReadableStream`.
- **Two-Tier API Cache (`PersistentCache` + `R34VClient`):** Parsed catalog/detail/taxonomy/account results are cached in memory (per-resource TTLs) and persisted to the standard cache dir, keyed by request URL plus a hash of user id + hard-filter/account-filter state. Misses fetch and parse in `bgWorker`; hits skip both. Verification-challenge responses are never cached, and mutations (rate/favourite/comment/subscribe, filter changes) clear the cache. In-flight requests are deduplicated.
- **Optional FFmpeg (`FfmpegService`):** Detects a managed download, WinGet/Gyan install, or PATH binary. When enabled, `StreamProxyService` probes remote streams and transcodes codecs Chromium cannot play (HEVC, VP9/AV1, AC-3, …) to fragmented MP4 (playable while encoding), and faststart-remuxes completed direct downloads on replay. Any FFmpeg failure falls back to the direct streaming path.

## Playback request lifecycle

```mermaid
sequenceDiagram
    participant UI as React UI
    participant Pre as Preload (window.r34v)
    participant Main as Electron Main
    participant Proxy as StreamProxyService
    participant CDN as boomio-cdn.com
    UI->>Pre: play(videoId, quality)
    Pre->>Main: bridge call
    Main->>Proxy: open stream (single sequential connection)
    Proxy->>CDN: GET media (Range resume, token refresh)
    CDN-->>Proxy: chunks
    Proxy->>Proxy: buffer-to-disk + local 206 reads
    Proxy-->>Main: r34v-media://stream/ URL
    Main-->>UI: playable local stream
    Note over Proxy: FFmpeg probe: unplayable codec →<br/>transcode to fragmented MP4 in flight
```

> [!WARNING]
> Verification-challenge responses are **never cached**, and any account mutation (rate, favourite, comment, subscribe, filter change) clears affected cache entries — caching a Cloudflare/DDoS-Guard page or serving stale account state is treated as a correctness bug, not a performance trade-off.

## Security Baselines

- **Electron:** `contextIsolation: true`, `sandbox: true`, `nodeIntegration: false`, strict CSP, `setWindowOpenHandler -> deny`, and `setPermissionRequestHandler` allowing only `'fullscreen'` on `mainWindow`.
- **Managed FFmpeg download:** Official BtbN GitHub release assets are SHA-256 verified against the release asset digest when available (Evermeet macOS builds have no stable published digest and are fetched over HTTPS from the official origin, then self-checked with `ffmpeg -version`). Extraction uses the system `tar` with an explicit destination directory, and all commands run shell-free (`spawn` with argument arrays).
