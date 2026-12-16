# R34V Player

Ad-free desktop video client: catalog browsing and taxonomies, a built-in
video player with a stream proxy, hard filtering, and an offline MP4 library
for rule34video.com. Electron + React + TypeScript, packaged for
Windows/macOS/Linux by HELIX Origin.

> **18+ notice:** R34V Player is an independent, unofficial client for
> rule34video.com (an adult website). It is not affiliated with, endorsed by,
> or maintained by rule34video.com. Intended strictly for adults (18+) in
> jurisdictions where such content is legal.

## Status

Rebuild in progress (Phase 1a: foundation tooling + boot shell). Catalog,
player, downloads, and packaging land in later phases — see `ROADMAP.md`.

## Development

Requires Node.js 24+.

```bash
npm install
npx install-electron   # Electron 45 removed the postinstall binary download

npm run dev            # renderer dev server + Electron together
npm run build          # renderer + main/preload/shared (no packaging)
node scripts/check/typecheck.mjs
node scripts/check/lint.mjs
node scripts/build/all.mjs --dry-run   # full pipeline plan, changes nothing
npm run clean
```

## License

MIT — see `LICENSE`.
