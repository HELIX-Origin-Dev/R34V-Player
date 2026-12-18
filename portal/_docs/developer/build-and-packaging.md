---
title: "Build & Packaging"
description: "The build pipeline, custom packager, Setup installer (shell + NSIS engine + launcher), per-OS outputs, signing, and the dry-run rules."
slug: "developer/build-and-packaging"
category: "Developer"
weight: 2
---

## Pipeline

```mermaid
flowchart LR
    Dev["npm run dev"] --> Vite["Vite renderer"]
    Vite --> Tsc["tsc main/preload/shared"]
    Tsc --> Pkg["package.mjs<br/>asar + Electron runtime"]
    Pkg --> Pay["build/app/payload/"]
    Pay --> Inst["installer.mjs<br/>Windows Setup exe"]
    Pay --> Dmg["DMG (macOS)"]
    Pay --> Deb["deb + AppImage + tarball (Linux)"]
```

`scripts/build/all.mjs` sequences renderer → Electron compile →
package → installer. The installer step runs **strictly after**
packaging (it embeds the payload) and only on Windows hosts.
`--no-package` stops after compile; `--no-installer` skips the Setup
build. Every entry point honours `--dry-run`: it prints the plan and
changes nothing.

## Custom packager (`scripts/build/package.mjs`)

No electron-builder (its tree pulls deprecated transitive chains).
Instead: stage `dist/` + `dist-electron/` + the production dependency
closure resolved from the lockfile (skipping non-host `os`/`cpu`/`libc`
optionals — e.g. node-av's per-OS/musl variants) → `@electron/asar`
with `*.node` unpacked (native addons must remain dlopen-able) → copy
the Electron runtime from `node_modules/electron/dist` → rename →
stamp Windows metadata (resedit) → flip hardened fuses. macOS bundles
are ad-hoc signed inside-out per component (the fuses deep re-sign
fails on current macOS codesign). Cross-packaging is refused: build
on the target OS, or `--target=dir` for the host unpacked layout.

Outputs per OS (in `build/app/`):

| OS | Artifacts |
| --- | --- |
| Windows | unpacked payload (embedded by the Setup installer) |
| macOS | `R34V-Player-<version>-macos-<arch>.dmg` (unsigned) |
| Linux | `r34v-player_<version>_<arch>.deb`, `r34v-player-<version>-x86_64.AppImage`, `r34v-player-<version>-linux-<arch>.tar.gz` |
| Android | `r34v-player-android.apk` via `scripts/build/android.mjs --apk` (`@capacitor/android` universal APK; release signing gated behind `ANDROID_KEYSTORE_*` org secrets) |

The Linux AppImage is staged AppDir → `appimagetool` (resolved via
`APPIMAGETOOL` env, local `build/tools/` cache, then latest-release /
continuous download), warn-and-skip when the tool or icon is
unavailable — mirroring the deb step's tolerance.

## Setup installer (`src/installer/` + `scripts/build/installer.mjs`)

Three pieces, one portable exe (~300 MB unsigned verification builds):

1. **Setup shell** (Electron, `src/installer/renderer/`) — frameless
   wizard with custom caption buttons, detection (registry + residue
   exe fallback), Maintenance (update/repair/uninstall) flow, and
   standardized copy (`{APP_NAME}` substitution; unknown detected
   version reads “unknown version”, never `null`).
2. **NSIS engine** (`nsis/engine.nsi`) — silent install engine
   embedded in the payload. Install dir travels via
   `HELIX_INSTALLDIR`/`HELIX_INSTALL_LOG` env vars (NSIS `GetOptions`
   silently drops quoted paths with spaces). Engine dry-run
   (`HELIX_INSTALL_DRYRUN=1`) resolves + logs the target, exits 0, and
   mutates nothing — verification always uses dry-run mode, never a
   real install to a scratch dir (zero-mutation rule).
3. **C# launcher & split extraction** — embeds three split resources (`embedded.zip` Electron runtime keyed by `runtimeStamp`, `app.asar` installer UI keyed by `appStamp`, and `engine.exe` keyed by `engineStamp`), caches the Electron runtime under `%LOCALAPPDATA%\HELIX-Origin\R34V Player Setup\runtime-<runtimeStamp>\` across app updates on the same Electron version, refreshes `app.asar` in place, launches the Setup window immediately, unpacks `engine.exe` with live progress shown on the Welcome page (gating `Next` until ready), and passes silent-mode flags (`/S`, `/DIR=`, `/LOG=`) through to the engine via the same env transport. A module-scope argv check disables hardware acceleration before app-ready in silent mode (calling it later hangs).

Signing (`--sign`): osslsigncode with the repo-local gitignored
`signing/certs/` copy (CI uses the org secret instead). The app
binary itself is packaged unsigned; the Setup exe is the signed
artifact. CI signing reuses one long-lived org certificate across
releases so Authenticode/SmartScreen reputation accumulates.

## Dry-run rules

- `--dry-run` (or `HELIX_DRY_RUN=1`) on any script prints the plan
  and spawns nothing.
- Installer verification = engine dry-run log + zero filesystem
  changes. Temp-target real installs are **not** verification.

## Related

- [Architecture](/developer/architecture/)
- [Testing & CI](/developer/testing-and-ci/)
