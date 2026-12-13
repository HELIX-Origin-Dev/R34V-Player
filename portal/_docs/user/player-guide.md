---
title: "Enhanced Video Player"
description: "R34V Player replaces the site's ad-heavy web player with a custom hardware-accelerated <video player backed on desktop by StreamProxyService ( r34v-media://stream/ )."
slug: "user/player-guide"
category: "User"
weight: 2
---

R34V Player replaces the site's ad-heavy web player with a custom hardware-accelerated `<video>` player backed on desktop by `StreamProxyService` (`r34v-media://stream/`).

## Features

- **Quality Switcher:** Switch between `2160p`, `1080p`, `720p`, `480p`, and `360p` while preserving playback timestamp and play/pause state.
- **Timeline Scrub Previews:** Hover anywhere along the scrub bar to preview frames from `timeline_screens_url`.
- **A-B Segment Loop:** Mark start (`A`) and end (`B`) timestamps to loop any segment continuously.
- **Frame Stepping & Speed:** Step `±1/30s` frame-by-frame or adjust speed from `0.25x` to `2x`.
- **Theater & Fullscreen Modes:** Expand across the full window (hiding navigation and moving Related Videos below) or enter true fullscreen.
- **Watch Queue & Resume:** Add videos from any card or detail page to auto-advance through your queue, with automatic watch position saving.

```mermaid
sequenceDiagram
    participant U as User
    participant P as Player UI
    participant Proxy as StreamProxyService
    participant CDN as boomio-cdn.com
    U->>P: Open video / switch quality
    P->>Proxy: r34v-media://stream/ (single sequential connection)
    Proxy->>CDN: Fetch with Range resume + token refresh
    CDN-->>Proxy: Stream chunks (buffer-to-disk)
    Proxy-->>P: Local 206 Partial Content reads
    U->>P: Seek / scrub (hover previews from timeline_screens_url)
    P->>Proxy: Range request from buffered position
    U->>P: End of video
    P->>P: Auto-advance Watch Queue (if enabled)
```

> [!TIP]
> Switching quality preserves your playback timestamp and play/pause state, and hover anywhere on the scrub bar previews frames before you commit to the seek — scrubbing is instant because the proxy serves reads from its local buffer.

## Keyboard Shortcuts

| Key | Action |
| --- | --- |
| `Space` / `K` | Play / Pause |
| `←` / `→` | Seek `-5s` / `+5s` |
| `J` / `L` | Seek `-10s` / `+10s` |
| `,` / `.` | Step `-1` / `+1` frame |
| `↑` / `↓` | Volume `+5%` / `-5%` |
| `M` | Mute / Unmute |
| `R` | Toggle Loop |
| `[` / `]` | Set A-B Loop `A` / `B` |
| `T` | Toggle Theater Mode |
| `F` | Toggle Fullscreen |
| `P` | Toggle Picture-in-Picture |
| `N` | Next in Watch Queue |
