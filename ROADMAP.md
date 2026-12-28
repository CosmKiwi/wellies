# Roadmap — Wellies

Public roadmap for **Wellies** ([wellies.app](https://wellies.app)), an independent open-source civil infrastructure platform visualizing and benchmarking New Zealand's municipal 3-waters networks (Potable, Stormwater, and Wastewater).

---

## `v0.1.x` — Arrow PoC & Svelte 5 Foundation (Shipped)

- [x] Single-network Wellington 3-waters explorer over gzipped Apache Arrow IPC streams (`data.wellies.app`).
- [x] Deck.gl + MapLibre GL WebGL visualization with install-year dual-range filtering, material filters, and active leaks overlay.
- [x] Mobile sleep/wake WebGL context recovery and responsive floating HUD.
- [x] Svelte 5 Runes + SvelteKit + Tailwind CSS v4 refactor.

---

## `v0.2.0` — National Binary Pipeline & Interactive Analytics (Current)

Scaling Wellies to a national multi-council platform (26 NZ councils, 2.84M+ pipes, 61,535 km) backed by zero-copy binary formats compiled by the companion **Kea** ETL pipeline:

- [x] `.sbufpack` v1 / `.sbuf` v3 / `.sidx` / `.sagg` HTTP `206 Range` zero-copy pipeline + Chromium sparse-cache workaround (`cache: 'no-store'`).
- [x] Hardened `wellies-proxy` Cloudflare Worker (`206 Partial Content`, `HEAD`, strict URL-parsed CORS allowlist, path-traversal `403`, method `405`, and Vitest `@cloudflare/vitest-pool-workers` test suite).
- [x] Click-to-pin 3-layer color-matched pipe glow, dimmed background (`opacity: 0.28`), map-anchored draggable tooltips, `@cosmkiwi/nz-address-svelte` (`mode="edge"`) address search & geolocation, and per-network Source Freshness modal.
- [x] `@sveltejs/adapter-static` (`apps/web/build`) + GitHub Actions `ci.yml` & `v*`-tag `release.yml` direct upload to Cloudflare Workers & Pages.
- [x] CosmKiwi documentation & repo hygiene (`ROADMAP.md`, `AGENTS.md`, `THIRD_PARTY_NOTICES.md`, `apps/web/static/llms.txt`) and silent legacy `job_status` degradation.
- [x] `apps/web` binary loader unit tests (`sbuf.ts`, `sbufpack.ts`, `spatialGrid.ts`, `sagg.ts`) wired into CI and release workflows.
- [x] Interactive Analytics Explorer (`SpatialAggregateCube.groupBy()`, `@tanstack/charts` `1.6.1`, `@tanstack/svelte-table` v9, data-honest coverage % KPIs, Copy TSV / Export CSV).

---

## `v0.3.0` — National Expansion, Automated Kea CI & Water NZ IMF v0.4

- [ ] Move Wellies' NZ 3-waters `configs/` into this repo and automate periodic R2 refreshes via a `wellies` GitHub Action running the published **`@cosmkiwi/kea`** CLI (`bunx @cosmkiwi/kea run --config wellies_r2_sync`, triggered on schedule by `cf-gh-cron`).
- [ ] Expand coverage from 26 → 40+ New Zealand councils via the `kea` Auto-Builder pipeline.
- [ ] Align schemas and analytics to **Water NZ Infrastructure Metadata Framework (IMF) v0.4** (`WNZ-IMF-AIR` / `3WADS v4.0`) with 9-state Basis of Record provenance, a 5-gate mandatory binary acceptance scorecard, and lazy-loaded **`lineage_<hash>.json`** provenance inspection (clickable upstream endpoint, layer, active filters, and per-field transformation lineage inside the Info / Source Freshness modal).
- [ ] Shareable deep-link URLs preserving viewport, selected network/filters, pinned pipe/address, and active Analytics slice.
- [ ] Zoom-to-network extents when selecting a council scope.

---

## `v0.4.0` — Phase 5a: `@cosmkiwi/spatial-gl` & LINZ Aerial/Topo

- [ ] Replace MapLibre GL + CARTO/OSM (ODbL) basemap with `@cosmkiwi/spatial-gl` and CC BY 4.0 **LINZ Aerial Imagery & Topo** `RasterLayer`.
- [ ] Direct GPU `.sbuf` v3 vertex-buffer uploads, eliminating intermediate JS typed-array expansion overhead.

---

## `v0.5.0+` — Phase 5b: Vector Landbase, Network Tracing & Field Intelligence

- [ ] Native `z5–z19` LINZ vector landbase (roads, parcels, hydrography, and place labels).
- [ ] Client-side `@cosmkiwi/edge-spatial-wasm` `.graph.bin` CSR upstream/downstream pipe tracing and valve isolation simulation.
- [ ] Optional crowdsourced geo-tagged leak status timelines and field verification workflows.
