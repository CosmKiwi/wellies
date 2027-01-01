# Roadmap — Wellies

Public roadmap for **Wellies** ([wellies.app](https://wellies.app)), an independent open-source civil infrastructure platform visualizing and benchmarking New Zealand's municipal 3-waters networks (Potable, Stormwater, and Wastewater).

---

## `v0.1.x` — Arrow PoC & Svelte 5 Foundation (Shipped)

- [x] Single-network Wellington 3-waters explorer over gzipped Apache Arrow IPC streams (`data.wellies.app`).
- [x] Deck.gl + MapLibre GL WebGL visualization with install-year dual-range filtering, material filters, and active leaks overlay.
- [x] Mobile sleep/wake WebGL context recovery and responsive floating HUD.
- [x] Svelte 5 Runes + SvelteKit + Tailwind CSS v4 refactor.

---

## `v0.2.x` — National Binary Pipeline & Interactive Analytics (Shipped)

Scaled Wellies to a national multi-council platform backed by zero-copy binary formats compiled by the companion **Kea** ETL pipeline:

- [x] `.sbufpack` v1 / `.sbuf` v3 / `.sidx` / `.sagg` HTTP `206 Range` zero-copy pipeline + Chromium sparse-cache workaround (`cache: 'no-store'`).
- [x] Hardened `wellies-proxy` Cloudflare Worker (`206 Partial Content`, `HEAD`, strict URL-parsed CORS allowlist, path-traversal `403`, method `405`, and Vitest `@cloudflare/vitest-pool-workers` test suite).
- [x] Click-to-pin 3-layer color-matched pipe glow, dimmed background, `@cosmkiwi/nz-address-svelte` (`mode="edge"`) address search & geolocation, and per-source Source Freshness modal with upstream pipeline health summary.
- [x] `@sveltejs/adapter-static` (`apps/web/build`) + GitHub Actions `ci.yml` & `v*`-tag `release.yml` direct upload to Cloudflare Workers & Pages.
- [x] CosmKiwi documentation & repo hygiene (`ROADMAP.md`, `AGENTS.md`, `THIRD_PARTY_NOTICES.md`, `apps/web/static/llms.txt`) and `apps/web` binary loader unit tests.
- [x] Interactive Analytics Explorer (`SpatialAggregateCube.groupBy()`, `@tanstack/charts` `1.6.1`, `@tanstack/svelte-table` v9, data-honest coverage % KPIs, Copy TSV / Export CSV).

---

## `v0.3.0` — Network Connectivity, Cohort Selection & `< 1 ms` Gravity Tracing (Shipped)

Client-side network topology exploration powered by **`@cosmkiwi/edge-spatial-wasm`** and 27 lazy-loadable per-partition **`.graph.bin`** CSR archives (0 bytes on initial load, max-2 LRU WASM cache):

- [x] 1-click **Connected Cohort Selection** across all systems (Potable, Stormwater, Wastewater) walking cleanly across degree-3 lateral tees with configurable `Same Material`, `Year Tol (Exact | ±2y | ±5y | Any)`, `Size (Exact | ±25 | ±50 | Any mm)`, and `Mains Only / + Laterals` filters + replacement cost estimates.
- [x] 1-click **`< 1 ms` Upstream / Downstream Gravity Trace** on directed Stormwater & Wastewater partitions with transparent orientation provenance badges (`Council Node IDs / Inverts` vs `Geometric Gravity Model`).
- [x] Collapsible, horizontally resizable right-hand **Pipe Inspector** (`300–720px` drag handle, `localStorage` width persistence, selectable/copyable Asset IDs, topological Connected Pipes tree with hover-to-highlight on map and click-to-expand inline detail cards).
- [x] **Dual-Screen Pop-Out Sync** (`/?popout=inspector`) via `BroadcastChannel` so the full-screen map runs on Monitor 1 while the Inspector & Connected Pipes tree stream live on Monitor 2.
- [x] `wellies-proxy` pre-gzipped `graphs/*.graph.bin` pass-through (`encodeBody: 'manual'`) with Vitest coverage and zoom-aware Deck.gl highlight rendering.

---

## `v0.3.2` — Deck.gl v10 WebGPU Renderer & LINZ Aerial Imagery (Current)

- [x] Upgraded `@deck.gl/*` to `^10.0.0` (WebGPU by default with automatic WebGL2 fallback, async picking via `pickObjectAsync`, analytic antialiasing on `PathLayer`, and `lodStrategy: 'coverage'` on `TileLayer`).
- [x] Added gated **Dark ↔ LINZ Aerial Satellite (CC BY 4.0)** basemap toggle rendered via Deck.gl `TileLayer` + `BitmapLayer` (`tintColor` / `desaturate` contrast boost, zero tile flicker) backed by cached `wellies-proxy` routes (`/basemaps/status` + `/basemaps/linz/aerial/{z}/{x}/{y}.webp`) with automatic activation once `LINZ_BASEMAPS_KEY` is provisioned.
- [x] Switched pipe rendering to fully opaque colors with opaque RGB selection dimming (eliminating overlapping cap/joint knots) and retired the legacy Apache Arrow active leaks loader (`data-pipeline.ts`).

---

## `v0.3.x` — Multi-Select, Lasso & Selection Export (Next)

- [ ] **Multi-Select & Lasso Tool:** `Ctrl+Click` (desktop) and long-press (mobile) multi-pipe selection, plus a freehand **Lasso** selection tool respecting active system, material, hierarchy, and install-year filters.
- [ ] **Unified Pipe Selection List:** Populate the Inspector selection list for **Upstream / Downstream traces**, **Multi-Select**, and **Lasso** (using windowed/paged `@tanstack/svelte-table` so 10,000+ pipe catchments stay 60 FPS).
- [ ] **Selection Export:** 1-click **Copy TSV** and **Export CSV** for any active cohort, trace, or custom selection directly from the Inspector.

---

## `v0.4.0` — Hydraulic Validation Layer, Automated Kea CI & Water NZ IMF v0.4

3-piece offline Hydraulic Validation layer compiled in **Kea** (zero extra browser cost) + national expansion:

- [ ] **LINZ DEM Elevation Sampling (CC BY 4.0):** Sample `(z_start, z_end)` per pipe in Kea to push the blind Tier-3 gravity solver from 87.4% → ~95%+ on councils without node IDs/inverts and provide an independent physical sanity check against GIS invert/digitising errors.
- [ ] **Pump Stations & Outfalls (Point Assets):** Snap municipal pump stations and outfalls onto `.graph.bin` to validate rising mains/siphons and anchor true downstream sinks.
- [ ] **Potable Shut Valves & PRVs (`edge_open`):** Drive `.graph.bin`'s built-in `edge_open` flags for **1-click `< 1 ms` Potable Burst Isolation** (identifying which valves to shut and which downstream pipes/properties lose supply).
- [ ] Move Wellies' NZ 3-waters `configs/` into automated periodic R2 refreshes via `@cosmkiwi/kea` CI and expand coverage toward 40+ NZ councils.
- [ ] Align schemas and analytics to **Water NZ IMF v0.4** (`WNZ-IMF-AIR` / `3WADS v4.0`) with 9-state Basis of Record provenance, 5-gate acceptance scorecard, and lazy-loaded `lineage_<hash>.json` inspection.
- [ ] Shareable deep-link URLs (viewport, filters, pinned pipe/address, Analytics slice) and zoom-to-network extents.

---

## `v0.5.0` — Phase 5a: Direct GPU `.sbuf` Upload & LINZ Topo

- [ ] Replace remaining MapLibre GL + CARTO/OSM (ODbL) Dark basemap dependency with native CC BY 4.0 **LINZ Topo / Vector Landbase** inside Deck.gl 10 (eliminating `maplibre-gl` from the client bundle).
- [ ] Direct GPU `.sbuf` v3 vertex-buffer uploads, eliminating intermediate JS typed-array expansion overhead.

---

## `v0.6.0+` — Phase 5b: Vector Landbase & Field Intelligence

- [ ] Native `z5–z19` LINZ vector landbase (roads, parcels, hydrography, and place labels).
- [ ] Optional crowdsourced geo-tagged leak status timelines and field verification workflows.
