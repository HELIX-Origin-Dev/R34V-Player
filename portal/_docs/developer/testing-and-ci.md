---
title: "Testing & CI"
description: "Local verification commands, Rust compiler checks, documentation formatting, and how the CI and release workflows fit together."
slug: "developer/testing-and-ci"
category: "Developer"
weight: 4
---

Verification combines fast native checks in this repository with the organization's shared CI matrix (`profile: tauri`) and cross-platform visual verification.

## Local Verification Lanes

| Lane | Command | What it proves |
| --- | --- | --- |
| TypeScript check | `npm run typecheck` | Renderer and shared domain TypeScript compile with zero errors |
| Frontend build | `node scripts/build-frontend.mjs` | Vite production bundle builds cleanly and updates the content hash |
| Rust check | `cd src-tauri && RUSTFLAGS="-D warnings" cargo check` | Rust backend, SQLite `CacheWorker`, and platform modules compile with zero warnings |
| Markdown format | `npm run format:md` | All documentation prose is cleanly unwrapped without altering YAML front matter, tables, or code fences |
| Portal build | `node portal/scripts/build-pages.mjs` | Documentation portal compiles cleanly with valid front matter and assets |
| Native bundle | `node scripts/build-app.mjs` | Tauri v2 packages a working native binary/installer for the host OS |

Run only the checks whose inputs changed: markdown-only edits need `npm run format:md` and a portal check; frontend edits need `npm run typecheck` and `node scripts/build-frontend.mjs`; Rust edits need `cargo check` with `-D warnings`.

## Headless Cross-Platform Verification

Before tagging a release, built bundles are booted in headless Linux environments (`Xvfb`) and cross-platform visual runners to verify real-window rendering (system dark/light theme compliance, signed-out blur lock, click-to-login redirect, and Settings layout) with zero host GUI popups.

## CI & Release Workflows

- **Pull Request & Branch CI (`.github/workflows/ci.yml`):** Path-scoped caller into the shared `test-matrix.yml` workflow with `profile: tauri` (validation-only on Windows and Linux: install, org audit suite, TypeScript check, and frontend build). Docs-only pushes skip app CI, and superseded runs on the same ref cancel automatically.
- **Documentation Portal (`.github/workflows/pages.yml`):** Builds and deploys `portal/` to `r34v-player.helix-origin.club` via GitHub Pages whenever docs or portal assets change.
- **Release Packaging (`.github/workflows/release.yml` & `release-scan.yml`):** Tag pushes (`v*` for stable releases or `vX.Y.Z-rc.N` for GitHub pre-releases) verify TypeScript and build the frontend once, render release notes from `CHANGELOG.md`, publish the release with per-platform asset slots, and run native per-platform Tauri packaging jobs (Windows `x64`/`arm64`, Linux `x64`/`arm64`, macOS `x64`/`arm64`, Android, iOS) that attach canonical version-free assets as each leg completes. Manual `workflow_dispatch` supports platform-scoped updates (`platforms=windows|linux|macos`), and `release-scan.yml` backfills any missing platform legs on schedule.
- **Repository Automation:** Includes `codeql.yml`, `format-fix.yml`, `labeler.yml`, `label-sync.yml`, `triage.yml`, `stale.yml`, `announce-to-hub.yml`, and Dependabot auto-merge/issue/release workflows.

## Related

- [Build & Packaging](/developer/build-and-packaging/)
- [Architecture](/developer/architecture/)
