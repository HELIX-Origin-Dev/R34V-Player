---
title: "Building & Checking"
description: "Dev loop, the native check lanes, CDP boot smoke, Linux VM verification, and how the lab CI gate fits together."
slug: "developer/building-and-testing"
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

Every packaging-affecting change also runs on real Linux in the test
VM (`D:\VMs\linux-dev\vm.mjs`): start → wait → run the lane → stop.
The VM caught, among other things, the glibc/musl dependency-closure
bug and exercises deb/AppImage/tarball production end-to-end. macOS
cannot be virtualized locally (Apple licensing) — its proof is the
CI/release macOS legs.

## CI (org test lab)

`.github/workflows/ci.yml` is a thin caller into the lab's reusable
`test-matrix.yml`. Branch/PR pushes run `profile: electron`
(validation only: install → global suite → typecheck → lint on
Windows/macOS/Linux), path-scoped to `src/**`, `scripts/**`, and
root config files — docs/portal-only pushes skip app CI entirely.
Packaging is dispatched, not triggered: when a `v*` tag is pushed,
the release workflow passes the tag to `ci.yml` as its dispatch
ref, and that tag-ref dispatch runs `profile: electron-package`
(the full gate plus build, packaging, and the signed Windows
installer), uploading per-OS artifacts. The release workflow
reuses those artifacts by SHA (probe job) and only builds itself
when no dispatched CI run produced artifacts for the release
commit — packaging happens exactly once, at release scope. The lab must be pushed **before**
app repos, since their workflows consume `test-matrix@main`.

## Related

- [Build & Packaging](/developer/build-and-packaging/)
- [Architecture](/developer/architecture/)
