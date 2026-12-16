# Contributing to R34V Player

Thank you for contributing to **R34V Player** by **HELIX Origin**.

## Architecture Guidelines

- Keep business logic modular and shared between Electron Main and Renderer inside `src/shared/`.
- Use **Modular SCSS** (`*.module.scss`) with shared design tokens in `src/renderer/styles/_tokens.scss`.
- OS-specific behavior lives in the per-OS adapters under `src/main/platform/` (`windows.ts`, `macos.ts`, `linux.ts`) — nothing else branches on `process.platform`; it calls `getPlatform()`. Names that travel between machines use `portableFileName`; local artifacts use the per-OS rule.
- Keep all UI strings localized through the Fluent catalogues in `src/renderer/i18n/locales/` (`en.ftl` is canonical; `en.ts` is the typed key set). English is the only shipped locale — matching the site — but the machinery must stay locale-ready (plurals via `Intl.PluralRules` forms, never English-shaped strings copied around).
- Maintain Electron security defaults (`contextIsolation: true`, `sandbox: true`, `nodeIntegration: false`, strict CSP, `setWindowOpenHandler -> deny`).
- Parsing runs in the background worker (`src/main/workers/bgWorker.ts`) — never on the main thread. Downloads and streaming go through the `r34v-media://` protocols, never direct renderer fetches.
- Secrets never go in plaintext files: use Electron `safeStorage` (OS-backed) or encrypted storage. A credential in a plain config is a bug, not a shortcut.

## Local Checks

```bash
node scripts/check/typecheck.mjs
node scripts/check/lint.mjs
npm run build
npm run check:cdp   # boot smoke over CDP (needs a display)
```

Every verification run includes the Linux run (test VM) — a green Windows result alone is half the gate. See the org standards for the full verification rules.
