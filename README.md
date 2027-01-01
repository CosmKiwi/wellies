<p align="center">
  <a href="https://wellies.app">
    <img src="https://wellies.app/images/gumboots_460.png" alt="Wellies Logo" width="180"/>
  </a>
</p>

# Wellies

View the live app here: <a href="https://wellies.app">https://wellies.app</a>

**Wellies** is an independent, open-source civil infrastructure platform for exploring and benchmarking municipal 3-waters networks (Potable, Stormwater, and Wastewater) across New Zealand using publicly available council GIS data.

---

## System Architecture

Wellies uses a zero-copy binary spatial pipeline paired with a client-side WebGL renderer and OLAP aggregate cube (see [ARCHITECTURE.md](./ARCHITECTURE.md) for the full technical design):

* **Frontend (`apps/web`)**: [Svelte 5](https://svelte.dev/) + [SvelteKit](https://kit.svelte.dev/) + [Tailwind CSS v4](https://tailwindcss.com/)
* **Rendering**: [Deck.gl 10](https://deck.gl/) (WebGPU by default with WebGL2 fallback; binary `PathLayer` / `TileLayer` / `BitmapLayer` / `ScatterplotLayer`) over [MapLibre GL JS](https://maplibre.org/) & LINZ Aerial Imagery
* **Address Search**: [`@cosmkiwi/nz-address-svelte`](https://github.com/CosmKiwi/nz-address) (`mode="edge"`, 0 KB client index download, `Ctrl/Cmd+K`)
* **Spatial Formats** (compiled by the companion **Kea** Polars/Bun ETL pipeline):
  * `.sbufpack` v1 — Single HTTP `Range`-request tile archive with sorted Morton-key directory and per-tile gzip
  * `.sbuf` v3 — 4-byte-aligned binary vector tiles with quantized `Int16` coordinates, fixed-stride attribute structs, and UTF-8 string table
  * `.sidx` — Morton-coded run-length-encoded spatial grid index for skipping empty tile lookups
  * `.sagg` — In-memory binary aggregate cube powering real-time KPIs, install-year histograms, Source Freshness, and national council benchmarking
* **Edge Proxy (`wellies-proxy`)**: Cloudflare Worker serving content-hashed R2 artifacts with HTTP `Range` (`206 Partial Content`), CORS, and immutable caching

---

## Getting Started

Ensure you have [Bun](https://bun.sh/) installed.

### 1. Install Dependencies

From the repository root:

```bash
bun install
```

### 2. Local Development

Run the Web App (`apps/web`):

```bash
bun dev
```

In development mode, the frontend loads `manifest.json` and spatial buffer artifacts from `apps/web/static/` (or from `VITE_DATA_HOST` if set).

Run the Cloudflare Worker Proxy (`wellies-proxy`):

```bash
bun run proxy:dev
```

### 3. Checks, Linting, Tests & Deployment

```bash
bun run check         # SvelteKit sync + svelte-check
bun run lint          # Prettier + ESLint in apps/web
bun run build         # Production build of apps/web
bun run preview       # Preview production build of apps/web
bun run proxy:test    # Vitest suite for wellies-proxy
bun run proxy:deploy  # Deploy wellies-proxy to Cloudflare Workers
```

---

## Data & Credits

* **Infrastructure Data**: Publicly available GIS datasets published by New Zealand municipal councils and water authorities (under CC BY 4.0, NZGOAL, or each authority's published open-data terms). All source data remains the property of the respective authority.
* **Address Search**: Contains data sourced from [Land Information New Zealand (LINZ)](https://data.linz.govt.nz/layer/123113-nz-addresses/) (NZ Addresses, Layer 123113), licensed under CC BY 4.0, Crown Copyright, powered by [`@cosmkiwi/nz-address`](https://github.com/CosmKiwi/nz-address).
* **Basemaps**: Aerial imagery © [Toitū Te Whenua Land Information New Zealand (LINZ)](https://basemaps.linz.govt.nz/) (CC BY 4.0); Dark vector basemap © [OpenStreetMap](https://www.openstreetmap.org/copyright) contributors, styled by [CARTO](https://carto.com/attributions).

## Disclaimer & Data Accuracy

* **Third-Party Tool**: Strictly independent and not affiliated with or endorsed by any municipal council or water authority.
* **Educational & Benchmarking Use Only**: Not suitable for engineering design, excavation, property development, or on-site decision-making.
* **No Liability**: Creators and maintainers are not liable for any loss, damage, or disruption arising from reliance on this data.

## License

MIT License — see [LICENSE](LICENSE) for details.

Copyright (c) 2026 @CosmKiwi
