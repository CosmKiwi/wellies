# AGENTS.md — Wellies

Operational guide and architectural invariants for coding agents working in this repository.

---

## Repository Map

```text
wellies/
├── package.json                       # Root Bun workspace ("apps/*", "wellies-proxy") & delegated scripts
├── ARCHITECTURE.md                    # System architecture & binary wire layouts
├── ROADMAP.md                         # Release milestones (v0.1.x → v0.5.0+)
├── THIRD_PARTY_NOTICES.md             # Open-data & open-source attributions
├── .github/workflows/
│   ├── ci.yml                         # Runs check, lint, proxy:test, build on pushes/PRs (never deploys)
│   └── release.yml                    # Tag-triggered (v*) verify + deploy wellies-proxy & apps/web
├── apps/
│   └── web/                           # Svelte 5 + SvelteKit static SPA (ssr = false)
│       ├── svelte.config.js           # @sveltejs/adapter-static -> apps/web/build (fallback: index.html)
│       ├── src/
│       │   ├── app.html               # HTML shell, SEO/OG meta tags, favicon
│       │   ├── routes/                # +layout.svelte, +page.ts (ssr = false), +page.svelte
│       │   └── lib/
│       │       ├── constants.ts       # MIN_INSTALL_YEAR / CURRENT_YEAR / MAX_INSTALL_YEAR
│       │       ├── data-pipeline.ts   # Legacy Apache Arrow loader (active leaks / job_status)
│       │       ├── loaders/           # manifest.ts, sbufpack.ts, sbuf.ts, spatialGrid.ts, tileMetadata.ts, sagg.ts
│       │       └── components/        # Map, MapTooltip, ControlPanel, DualRangeSlider, AddressSearchModal, DisclaimerModal, analytics/*
│       └── static/
│           ├── llms.txt               # Machine-readable summary served at https://wellies.app/llms.txt
│           ├── images/gumboots_460.png
│           ├── manifest.json          # Gitignored local dev manifest
│           └── new_zealand_water_pipes/ # Gitignored local dev binary artifacts (never commit)
└── wellies-proxy/                     # Cloudflare Worker R2 edge proxy (https://data.wellies.app)
    ├── src/index.ts                   # HTTP 206 Range, HEAD, CORS, path-traversal & method guards
    ├── test/index.spec.ts             # Vitest + @cloudflare/vitest-pool-workers suite
    └── wrangler.jsonc                 # R2 binding (WELLIES_BUCKET -> wellies-assets)
```

---

## Core Architectural Invariants (Do Not Break)

1. **Zero Backend Spatial Database — Content-Hashed Immutable Artifacts:**
   All pipe geometry, attributes, tile existence checks, and national aggregates are compiled offline by **Kea** into content-hashed files referenced by `manifest.json`. Only `manifest.json` revalidates (`no-cache`); all `_<hash>` artifacts are served `public, max-age=31536000, immutable`.
2. **Binary Wire Contracts (`apps/web/src/lib/loaders/`):**
   - **`.sbufpack` v1 (`sbufpack.ts`):** 32-byte little-endian `SBPK` header + sorted 20-byte Morton-key directory (`tileKey = (BigInt(z & 0xff) << 56n) | morton2D56(x, y)`), fetched via HTTP `206 Range` requests with per-tile gzip (`DecompressionStream('gzip')`). Keep `cache: 'no-store'` on `fetchRange()` to avoid Chromium's `net::ERR_CACHE_OPERATION_NOT_SUPPORTED` sparse-cache failure on large (>100 MB) Range archives.
   - **`.sbuf` v3 (`sbuf.ts`):** 24-byte little-endian `SBUF` header, 4-byte-aligned sections (`startIndices`, `coords` as `Int16` in `0..4096`, `indices`, `attributes`, UTF-8 `stringTable`). Always decode via zero-copy typed array views and `schema_<hash>.json` column offsets.
   - **`.sidx` (`spatialGrid.ts`):** Unsigned 32-bit Morton keys (`>>> 0`) with 4-byte alignment guards.
   - **`.sagg` (`sagg.ts`):** Single-pass in-memory OLAP cube (`network_id`, `system_type`, `network_hierarchy`, `material_category`, `install_year`); histogram accumulation happens *before* `yearRange` filtering so the full install distribution stays visible behind the slider.
3. **Never Commit Local Spatial Artifacts:**
   `apps/web/static/manifest.json` and `apps/web/static/new_zealand_water_pipes/` (including `*.sbufpack`, `*.sbuf`, `*.sagg`, `*.sidx`) are gitignored and can exceed GitHub's 100 MB limit. Keep them out of Git.
4. **Svelte 5 Runes & Deck.gl Performance (`Map.svelte`):**
   - MapLibre renders the non-interactive basemap only; Deck.gl owns gestures (`touchAction: 'none'`, `touch-none` on `<canvas>`), picking, and WebGL layers.
   - Pass pre-expanded per-vertex typed arrays directly in `PathLayer` `data.attributes` (cached per tile in a `WeakMap`) rather than per-feature JS accessors.
   - Keep `activeZoom` as an integer paused during `interactionState.inTransition` so `FlyToInterpolator` stays smooth.
   - Mount top-level modals (`AddressSearchModal`, `DisclaimerModal`) at `z-[100]` in `+page.svelte`, outside `<Map>`'s `z-0` stacking context.
5. **Proxy Security (`wellies-proxy/src/index.ts`):**
   Validate CORS `Origin` via `new URL(origin)` (protocol + hostname), reject non-`GET`/`HEAD`/`OPTIONS` with `405`, block path traversal (`..`, `/.`, leading `.`) with `403`, and expose `Content-Range, Accept-Ranges, Content-Length, ETag`.
6. **Silent Legacy Leaks Degradation (`data-pipeline.ts`):**
   `job_status` is a legacy Apache Arrow stream; if omitted from `manifest.json` or unavailable, `fetchUtilityData()` must return `null` cleanly with zero UI errors.

---

## Development & Verification Commands

Run from the repository root (`c:\Dev\wellies`):

```bash
bun install           # Install workspace dependencies (apps/web + wellies-proxy)
bun dev               # Start apps/web Vite dev server (loads apps/web/static/manifest.json)
bun run check         # SvelteKit sync + svelte-check (must be 0 errors, 0 warnings)
bun run lint          # Prettier check + ESLint in apps/web
bun run test          # Bun unit tests for apps/web binary loaders
bun run build         # Static SPA build -> apps/web/build/
bun run proxy:dev     # Local Wrangler dev server for wellies-proxy
bun run proxy:test    # Vitest suite for wellies-proxy (Cloudflare Workers pool)
bun run proxy:deploy  # Deploy wellies-proxy to Cloudflare Workers
```

---

## Release Process (`dev` → `master` + `v*` Tag)

1. Develop and verify on `dev`:
   ```bash
   bun run check && bun run lint && bun run test && bun run proxy:test && bun run build
   ```
2. Merge `dev` → `master` (Cloudflare Pages automatic Git deploys are disabled so merging to `master` never touches live `wellies.app`).
3. Create and push a version tag `vX.Y.Z` (or publish a GitHub Release targeting `master`):
   - Triggers `.github/workflows/release.yml` to verify, build `apps/web/build`, deploy `wellies-proxy`, and upload `apps/web/build` directly to Cloudflare Pages (`CF_PAGES_PROJECT`).
4. Post-release smoke check:
   - `https://wellies.app/` (map loads, address search works, Analytics & Info modal render)
   - `https://wellies.app/llms.txt`
   - `https://data.wellies.app/manifest.json` (CORS + `no-cache`)
