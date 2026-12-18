---
title: "Testing & CI"
description: "Dev loop, the native check lanes, CDP boot smoke, Linux VM verification, and how the lab CI gate fits together."
slug: "developer/testing-and-ci"
category: "Developer"
weight: 4
---

There is deliberately **no per-repo test suite** in this repo. Verification
is the native lanes below plus the org test lab's global gate in CI;
the lab is the only repo that may host a modular test suite.

## Dev loop

```bash
npm install
npx install-electron        # Electron binary (postinstall may be script-blocked)
npm run dev                 # Vite renderer + Electron together
npm run build               # renderer + main/preload/shared, no packaging
npm run package             # full pipeline incl. installer (Windows)
npm run clean
```

## Check lanes

| Lane | Command | What it proves |
| --- | --- | --- |
| Typecheck | `node scripts/check/typecheck.mjs` | renderer + Electron TS projects clean |
| Lint | `node scripts/check/lint.mjs` | ESLint clean over `src`, `scripts` (`--max-warnings=0`) |
| Build | `node scripts/build/all.mjs --no-package` | Vite + tsc bundles assemble |
| CDP smoke | `npm run check:cdp` | built app boots isolated, dock/routes/settings/directory/filters render (local only — needs a display) |
| Global suite | lab gate (CI) | org standards: root files, YAML validity, secret scan, stale-lane refs, `process.platform` discipline, webPreferences posture, `hub.json` validity, PowerShell checks |

All lanes honour `--dry-run` where meaningful (plan only, zero mutation).

## CDP smoke (`scripts/check/cdp-smoke.mjs`)

Launches the built entry (or `--exe` a packaged build) with
`--remote-debugging-port` and an isolated temp profile
(`R34V_DATA_ROOT`), drives the renderer over CDP, asserts the
dashboard/dock/library/settings/directory surfaces and the Browse
filters popover, screenshots to `build/cdp-smoke.png`, kills the tree,
and deletes the profile. Local-only by design (display + optional
network); CI proves the same surfaces via build lanes instead.

## Linux verification (VM)

Every packaging-affecting change also runs on real Linux in a headless
Linux VM: start → wait → run the lane → stop.
The VM caught, among other things, the glibc/musl dependency-closure
bug and exercises deb/AppImage/tarball production end-to-end. macOS
cannot be virtualized locally (Apple licensing) — macOS remains a
supported source-build target (`npm run package` on macOS).

## CI (org test lab)

`.github/workflows/ci.yml` is a thin caller into the org test lab's
reusable `test-matrix.yml` with `profile: electron` (validation-only on
Windows and Linux: install → global suite → typecheck → lint),
path-scoped to `src/**`, `scripts/**`, and root config files —
docs/portal-only pushes skip app CI entirely, and branch/PR CI never
builds or packages.

Release packaging runs in the publish-first combined
`.github/workflows/release.yml` workflow: pushing a `v*` tag publishes
the GitHub release immediately with changelog-rendered notes and preset
platform slots, then parallel per-platform packaging jobs (Windows +
Linux, x64 + arm64) build and attach version-free assets as each
platform completes, backed by the schedule-only hourly
`.github/workflows/release-scan.yml` to backfill any absent legs.

## Related

- [Build & Packaging](/developer/build-and-packaging/)
- [Architecture](/developer/architecture/)
