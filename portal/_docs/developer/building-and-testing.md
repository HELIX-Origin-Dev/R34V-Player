---
title: "Building & Testing"
description: "Node.js 20+ ( npm ) - Windows 10/11, macOS 12+, or Linux for Electron desktop"
slug: "developer/building-and-testing"
category: "Developer"
weight: 7
---

## Prerequisites

- Node.js `20+` (`npm`)
- Windows 10/11, macOS 12+, or Linux for Electron desktop

## Commands

```bash
npm install
npm run setup::electron         # Ensure/extract Electron binary
npm run dev::start              # Build Electron + launch Vite (:5175) & Electron --dev

npm run check::type             # Type-check renderer & Electron TypeScript
npm run test::unit              # Run parser, hard-filter, stream-range & adblock tests
npm run check::live             # Read-only smoke test against rule34video.com
npm run build::all              # Compile dist-electron/ + bundle dist/

npm run assets::icons           # Regenerate icons, web favicons & brand logos
npm run assets::installer       # Regenerate NSIS & macOS DMG installer artwork
npm run assets::social          # Regenerate GitHub social cards & README banners

npm run build::package::win     # Package Windows NSIS + Portable
npm run build::package::mac     # Package macOS DMG + ZIP
npm run build::package::linux   # Package Linux AppImage + DEB
```

```mermaid
flowchart LR
    Wrapper["OS wrapper<br/>package-win / mac / linux"] --> Runner["_runner.mjs"]
    Runner --> Type["check::type"]
    Type --> Build["build::all<br/>(dist-electron + dist)"]
    Build --> Pack["Package per-OS<br/>installers"]
    Pack --> Log["Full log under logs/"]
    Type -.->|failure| Stop["Stop before packaging"]
    Build -.->|failure| Stop
```

## One-Step Release Packaging Wrappers

Each OS wrapper runs `scripts/release/_runner.mjs` (typecheck -> full build -> packaging) with live progress output and writes a full log under `logs/`:

- **Windows (CMD / PowerShell):**
  - `scripts\release\package-win.bat` (optional argument: path to `.env` or certificate folder containing `*.pfx`)
  - `scripts\release\package-win.ps1` (optional `-SigningEnv <path>` or `HELIX_SIGNING_ENV_FILE`)
- **macOS / Linux (`bash`):**
  - `./scripts/release/package-mac.sh`
  - `./scripts/release/package-linux.sh`
