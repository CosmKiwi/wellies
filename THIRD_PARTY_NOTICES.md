# Third-Party Notices — Wellies

This repository (**Wellies**) is licensed under the **MIT License** ([LICENSE](./LICENSE)).

It incorporates or consumes the following third-party open data and open-source software:

---

## Data Sources

1. **New Zealand Municipal Council & Water Authority Open GIS Data**
   - **Sources:** Publicly published 3-waters (Potable, Stormwater, Wastewater) GIS datasets from New Zealand city and district councils and water authorities (including Auckland/Watercare, Wellington Water, Christchurch, Hamilton, Dunedin, Tauranga, Ashburton, Invercargill, Napier, New Plymouth, Palmerston North, Rotorua, Timaru, Waimakariri, Waitaki, and additional councils as onboarded via Kea).
   - **License:** [CC BY 4.0](https://creativecommons.org/licenses/by/4.0/), New Zealand Government Open Access and Licensing (NZGOAL), or each authority's published open-data terms. All source data remains the property of the respective authority; contact us via GitHub to update attribution or request removal.
   - **Usage:** Normalized and compiled offline by the companion **Kea** ETL pipeline into `.sbufpack` / `.sbuf` v3 vector tiles, `.sidx` spatial indexes, and `.sagg` aggregate cubes.

2. **Land Information New Zealand (LINZ) — NZ Street Addresses**
   - **Source:** [LINZ Data Service — NZ Addresses (Layer 123113)](https://data.linz.govt.nz/layer/123113-nz-addresses/), accessed via [`@cosmkiwi/nz-address-svelte`](https://github.com/CosmKiwi/nz-address) (`mode="edge"`).
   - **License:** [CC BY 4.0](https://creativecommons.org/licenses/by/4.0/), Crown Copyright reserved.
   - **Usage:** Address autocomplete and coordinate lookup for map navigation.

3. **Land Information New Zealand (LINZ) — NZ Aerial Imagery Basemaps**
   - **Source:** [LINZ Basemaps Aerial Imagery](https://basemaps.linz.govt.nz/) (`WebMercatorQuad` tiles).
   - **License:** [CC BY 4.0](https://creativecommons.org/licenses/by/4.0/), Crown Copyright reserved.
   - **Usage:** Optional Aerial satellite basemap layer rendered via Deck.gl `TileLayer` + `BitmapLayer` and cached via `wellies-proxy`.

4. **OpenStreetMap & CARTO Dark Matter Basemap (Temporary until Phase 5b)**
   - **Sources:** © [OpenStreetMap](https://www.openstreetmap.org/copyright) contributors; basemap styling by [CARTO](https://carto.com/attributions).
   - **License:** Open Data Commons Open Database License ([ODbL](https://opendatacommons.org/licenses/odbl/)) for OpenStreetMap data; CARTO basemap attribution terms.
   - **Usage:** Background vector basemap rendered via MapLibre GL JS (planned for replacement in Phase 5a with CC BY 4.0 LINZ Aerial/Topo imagery via `@cosmkiwi/spatial-gl`).

---

## Key Open-Source Dependencies

- **Svelte 5 & SvelteKit** (`svelte`, `@sveltejs/kit`, `@sveltejs/adapter-static`) — MIT License.
- **Deck.gl 10** (`@deck.gl/core`, `@deck.gl/layers`, `@deck.gl/geo-layers`, `@deck.gl/extensions`) — MIT License.
- **MapLibre GL JS** (`maplibre-gl`) — BSD-3-Clause License.
- **Tailwind CSS v4 & Lucide Icons** (`tailwindcss`, `@lucide/svelte`, `bits-ui`) — MIT / ISC Licenses.
- **`@cosmkiwi/nz-address-svelte`** — MIT License.
- **Apache Arrow JS** (`apache-arrow`, legacy active leaks loader) — Apache-2.0 License.
- **Inter Variable Font** (`@fontsource-variable/inter`) — SIL Open Font License 1.1.
- **Cloudflare Wrangler & Vitest** (`wrangler`, `vitest`, `@cloudflare/vitest-pool-workers`) — MIT / Apache-2.0 Licenses.
