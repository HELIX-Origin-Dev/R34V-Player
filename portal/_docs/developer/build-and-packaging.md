---
title: "Build & Packaging"
description: "Building R34V Player locally and in CI with Vite, Rust/Cargo, and Tauri v2 across Windows, macOS, Linux, Android, and iOS."
slug: "developer/build-and-packaging"
category: "Developer"
weight: 2
---

## Pipeline

```mermaid
flowchart LR
    TS["npm run typecheck"] --> FE["node scripts/build-frontend.mjs<br/>Vite dist/ + content hash"]
    FE --> App["node scripts/build-app.mjs<br/>Tauri v2 bundle"]
    App --> Win["Windows<br/>NSIS setup.exe + MSI"]
    App --> Mac["macOS<br/>DMG (x64 & arm64)"]
    App --> Lin["Linux<br/>deb · rpm · AppImage"]
    App --> Mob["Mobile<br/>Android APK/AAB · iOS IPA"]
```

## Prerequisites

- **Node.js LTS** and `npm`
- **Rust stable toolchain** (`rustup`) with target triples for your platform
- **Linux system headers** (Debian/Ubuntu): `libwebkit2gtk-4.1-dev`, `libgtk-3-dev`, `libayatana-appindicator3-dev`, `librsvg2-dev`, `patchelf`, `rpm`
- **Windows:** MSVC Build Tools + WebView2 runtime + NSIS (for installer bundles)
- **macOS:** Xcode Command Line Tools (and Xcode for iOS builds)

## Local Commands

```bash
npm install
npm run typecheck                  # TypeScript check (tsc --noEmit)
node scripts/build-frontend.mjs    # Hash-gated Vite production build into dist/
npm run dev                        # Vite dev server
npm run tauri dev                  # Live Tauri desktop dev window
node scripts/build-app.mjs         # Build native Tauri v2 bundles for the host OS
```

`scripts/build-frontend.mjs` computes a content hash over `src/`, `index.html`, `package.json`, and `vite.config.mts` so unchanged frontends reuse `dist/` without redundant rebuilds (CI shares the built `dist/` across packaging runners via `frontend-dist-<hash>`).

## Per-OS Release Artifacts

Release workflows normalize bundle outputs to version-free canonical filenames so direct download links stay stable across updates:

| Platform | Canonical Artifacts |
| --- | --- |
| Windows (`x64`, `arm64`) | `r34v-player-windows-<arch>-setup.exe`, `r34v-player-windows-<arch>.msi` |
| macOS (`x64`, `arm64`) | `r34v-player-macos-<arch>.dmg` (ad-hoc signed) |
| Linux (`x64`, `arm64`) | `r34v-player-linux-<arch>.deb`, `r34v-player-linux-<arch>.rpm`, `r34v-player-linux-<arch>.AppImage` |
| Android | `r34v-player-android.apk`, `r34v-player-android.aab` |
| iOS | `r34v-player-ios.ipa` (unsigned for AltStore / SideStore resigning) |

## Signing & Holiday Icons

- **Windows code signing:** CI runs inner binary signing via `scripts/sign-windows.ps1` and outer Authenticode signing via `osslsigncode` using the org certificate secrets (`WINDOWS_CERTIFICATE`, `WINDOWS_CERTIFICATE_PASSWORD`, `WINDOWS_CODESIGN_CERT_THUMBPRINT`). Local builds package unsigned by default.
- **Tauri updater signing:** Release bundles sign updater payloads when `TAURI_SIGNING_PRIVATE_KEY` is present in CI.
- **Holiday icon variants:** Base icons plus seasonal variants (**Halloween** Oct 1–31, **Christmas** Dec 1–26, **New Year** Dec 27–Jan 7) live under `src-tauri/icons/holiday/` across Windows, macOS, Linux hicolor, Android mipmaps, and iOS appiconsets.

## Related

- [Architecture](/developer/architecture/)
- [Testing & CI](/developer/testing-and-ci/)
