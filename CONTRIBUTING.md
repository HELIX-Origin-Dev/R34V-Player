# Contributing to R34V Player

Thank you for contributing to **R34V Player** by **HELIX Origin**.

## Architecture Guidelines

- Keep shared domain contracts, hard-filter rules, URL builders, and formatting helpers pure and framework-free inside `src/shared/`.
- Use **Modular SCSS** (`*.module.scss`) backed by the system-derived device design tokens in `src/renderer/styles/_tokens.scss` and global spacing utilities in `src/renderer/styles/global.scss`. Never hardcode platform color palettes or fixed card column counts; derive colors from OS/system keywords and size grids dynamically with `useGridColumns`.
- Keep all OS-specific Rust behavior isolated in cfg-gated per-OS modules under `src-tauri/src/platform/` (`windows.rs`, `macos.rs`, `linux.rs`, `mobile.rs`) rather than scattering `#[cfg(...)]` branches through shared Rust files.
- Keep all UI strings localized through the Project Fluent catalogues in `src/renderer/i18n/locales/` (`en.ftl` is canonical; `en.ts` is the typed `MessageKey` union). English is the only shipped locale — matching the site — while preserving full locale-ready formatting.
- Never block the UI thread: authoritative state stays in memory and persists asynchronously through the dedicated Rust SQLite `CacheWorker` thread (`src-tauri/src/store.rs`), and bulk work yields back to the event loop.
- Maintain Tauri v2 least-privilege capabilities (`src-tauri/capabilities/`). Never store account passwords or plaintext PINs on disk: passwords are submitted only during sign-in and discarded, and launch PINs are stored as salted PBKDF2-SHA256 hashes.

## Local Checks

```bash
npm run typecheck
node scripts/build-frontend.mjs
npm run format:md
cd src-tauri && RUSTFLAGS="-D warnings" cargo check
```

Keep markdown prose unwrapped (single-line paragraphs and list items) by running `npm run format:md` before opening a pull request. Verify runtime changes against a built binary on your target platform as well as Linux.
