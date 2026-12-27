# Wellies Architecture

**Wellies** is a client-side geospatial web platform for exploring and benchmarking New Zealand municipal 3-waters infrastructure (Potable, Stormwater, and Wastewater) across 26 council networks. It pairs a zero-copy binary spatial tile & OLAP pipeline (compiled by the companion **Kea** ETL tool) with a Svelte 5 + Deck.gl 9 + MapLibre GL frontend and a Cloudflare Worker R2 edge proxy.

---

## 1. High-Level System Overview

```mermaid
flowchart LR
    Kea["Kea ETL Pipeline (Polars / Bun)"] -->|"Publishes content-hashed artifacts + manifest.json"| R2["Cloudflare R2 (wellies-assets)"]
    R2 -->|"R2Bucket.get (Range / Head)"| Proxy["wellies-proxy (Cloudflare Worker)"]
    Proxy -->|"HTTP 206 Range + CORS + immutable cache"| Web["apps/web (SvelteKit 5 SPA)"]
    CARTO["CARTO Dark Matter Basemap"] -->|"Vector tiles"| Web
    NZAddr["@cosmkiwi/nz-address Edge Worker"] -->|"mode='edge' address search"| Web
```

### Core Design Principles
* **Zero backend database for spatial queries:** All map geometry, attributes, tile existence checks, and national analytics are served from static, content-hashed binary files via HTTP `Range` requests and queried directly in the browser.
* **Immutable caching with atomic manifest swaps:** Every binary and JSON sidecar filename contains a content hash (`_<hash>`). Clients fetch `manifest.json` (`no-cache`) once on startup to resolve the current artifact URLs, while all hashed artifacts are cached `public, max-age=31536000, immutable`.
* **GPU-first rendering:** MapLibre renders only the non-interactive basemap; Deck.gl owns the camera, picking, and WebGL rendering using pre-expanded per-vertex typed arrays and GPU-side `DataFilterExtension` filtering.

---

## 2. Repository & Workspace Layout

Wellies is a **Bun workspace monorepo** (`package.json` → `workspaces: ["apps/*", "wellies-proxy"]`):

```text
wellies/
├── package.json                    # Root Bun workspace & delegated scripts
├── ARCHITECTURE.md                 # This document
├── README.md
├── apps/
│   └── web/                        # Svelte 5 + SvelteKit SPA (ssr = false)
│       ├── src/
│       │   ├── app.html            # HTML shell, SEO/OG meta tags, favicon
│       │   ├── routes/
│       │   │   ├── +layout.svelte  # Inter Variable font + Tailwind v4 CSS
│       │   │   ├── +page.ts        # ssr = false
│       │   │   └── +page.svelte    # Root state, HUD, Map/Analytics views, top-level modals
│       │   └── lib/
│       │       ├── constants.ts    # Shared MIN_INSTALL_YEAR / CURRENT_YEAR / MAX_INSTALL_YEAR
│       │       ├── data-pipeline.ts# Legacy Apache Arrow IPC loader (active leaks / job_status)
│       │       ├── loaders/
│       │       │   ├── manifest.ts     # manifest.json loader & dev/prod host resolution
│       │       │   ├── sbufpack.ts     # .sbufpack v1 HTTP 206 Range archive client
│       │       │   ├── sbuf.ts         # .sbuf v3 zero-copy binary tile decoder
│       │       │   ├── spatialGrid.ts  # .sidx Morton-coded RLE spatial tile index
│       │       │   ├── tileMetadata.ts # schema_<hash>.json + taxonomy_<hash>.json loader
│       │       │   └── sagg.ts         # .sagg in-memory OLAP aggregate cube
│       │       └── components/
│       │           ├── Map.svelte              # Deck.gl + MapLibre viewport, selection, glow, pins
│       │           ├── MapTooltip.svelte       # Hover/pinned pipe & leak tooltip (draggable header)
│       │           ├── ControlPanel.svelte     # Map filters, histogram scrubber, mobile actions
│       │           ├── DualRangeSlider.svelte  # Install-year dual range control
│       │           ├── AddressSearchModal.svelte # Full-screen NZ address search overlay
│       │           ├── DisclaimerModal.svelte  # About, credits, per-network Source Freshness table
│       │           └── analytics/
│       │               ├── AnalyticsView.svelte     # National KPIs + system filter dashboard
│       │               ├── DecadeDecayChart.svelte  # Installation volume by decade
│       │               ├── MaterialBarChart.svelte  # Network length share by material
│       │               └── BenchmarkTable.svelte    # Council-by-council scale & remaining life
│       └── static/
│           ├── images/gumboots_460.png
│           ├── manifest.json                   # Gitignored local dev manifest
│           └── new_zealand_water_pipes/        # Gitignored local dev binary artifacts
└── wellies-proxy/                  # Cloudflare Worker R2 edge proxy
    ├── src/index.ts                # Range (206), HEAD, CORS, path traversal & method guards
    ├── test/index.spec.ts          # Vitest + @cloudflare/vitest-pool-workers suite
    └── wrangler.jsonc              # R2 binding (WELLIES_BUCKET → wellies-assets)
```

---

## 3. Data Pipeline & Binary Formats

### 3.1 Manifest & Host Resolution (`loaders/manifest.ts`)
* **Development (`import.meta.env.DEV`):** Defaults to same-origin (`""`), loading `/manifest.json` and hashed artifacts from `apps/web/static/` (overridable via `VITE_DATA_HOST`).
* **Production:** Defaults to `https://data.wellies.app` (served by `wellies-proxy`).
* `loadTileManifest()` deduplicates concurrent startup calls with a shared in-flight `Promise`. Each asset entry in `manifest.json` provides exact content-hashed paths under `artifacts`: `archive`, `schema`, `taxonomy`, `aggregates`, `aggregates_meta`, and `grid`.

### 3.2 Tile Archive — `.sbufpack` v1 (`loaders/sbufpack.ts`)
All vector tiles for a dataset are packed into a single uncompressed archive (`tiles_<hash>.sbufpack`) containing independently gzip-compressed `.sbuf` v3 slices:
* **Header (32 bytes, little-endian):** Magic `"SBPK"`, version (`1`), compression (`1` = per-tile gzip), `minZoom`, `maxZoom`, `tileCount`, `dirOffset`, `dirLength`.
* **Directory (`tileCount × 20` bytes):** Sorted ascending by 64-bit `tileKey = (BigInt(z & 0xff) << 56n) | morton2D56(x, y)`, followed by `uint64LE byteOffset` and `uint32LE byteLength`.
* **Runtime Fetching:**
  1. `init()` makes two HTTP `Range` requests (bytes `0-31` for the header, then `dirOffset..dirOffset+dirLength-1` for the directory) and caches the directory in memory.
  2. `getTile(z, x, y)` binary-searches the directory in `O(log N)`, fetches the exact byte slice via `Range: bytes=start-end` with `AbortSignal` support, and decompresses it via `DecompressionStream('gzip')`.
  3. **Chromium Cache Workaround:** `fetchRange()` passes `cache: 'no-store'` to bypass Chromium's sparse HTTP disk cache, which otherwise fails concurrent `Range` requests on large (>100 MB) files with `net::ERR_CACHE_OPERATION_NOT_SUPPORTED`. Deck.gl's `TileLayer` LRU cache and Cloudflare's edge cache still handle caching cleanly.

### 3.3 Vector Tiles — `.sbuf` v3 (`loaders/sbuf.ts`)
Each decompressed tile payload uses a 4-byte-aligned binary layout decoded with zero-copy typed array views (`Uint32Array`, `Int16Array`, `Uint8Array`, `DataView`):
* **Header (24 bytes):** Magic `"SBUF"`, `version` (`3`), `geomType` (`0`=Mixed, `1`=Point, `2`=Line, `3`=Polygon), `flags`, `featureCount`, `totalVertices`, `totalIndices`, 4-byte-aligned `stride`.
* **Sections:** `startIndices` → `rawCoords` (`Int16` in `0..4096` tile extent space, dequantized to `Float64Array` `[lng, lat]`) → `indices` (polygon triangulation, `0` bytes for lines/points) → fixed-stride `attributes` → null-terminated UTF-8 `stringTable`.
* **Schema-Driven Accessors:** `getUint8`, `getUint16`, `getUint32`, `getBigUint64`, `getBigInt64`, `getBoolean`, and `getString` resolve field byte offsets dynamically from `schema_<hash>.json`.

### 3.4 Spatial Grid Index — `.sidx` (`loaders/spatialGrid.ts`)
A compact Morton-coded run-length-encoded directory (`SIDX`) queried before tile fetches (`idx.hasTile(z, x, y)`) using unsigned 32-bit Morton keys (`>>> 0`) so empty ocean/rural tiles return `null` immediately without network traffic.

### 3.5 Client-Side OLAP Cube — `.sagg` (`loaders/sagg.ts`)
`aggregates_<hash>.sagg` + `aggregates_<hash>.json` (~345 KB, ~13.3k rows, 26-byte stride) stores pre-aggregated pipe metrics grouped by `(network_id, system_type, network_hierarchy, material_category, install_year)`:
* **Metrics per row:** `asset_count`, `asset_length_m`, `expected_life` (sum), `earliest_install_date` (`YYYYMMDD`), `latest_install_date` (`YYYYMMDD`).
* **Single-Pass Multi-Select Queries:** `SpatialAggregateCube.query()` accepts `Set<number>` for all dimensions (`networkIds`, `systemTypes`, `networkHierarchies`, `materialCategories`) plus `yearRange` and `includeUnknown`.
* **Histogram Decoupling:** The install-year histogram is accumulated across all matching dimensional rows *before* applying `yearRange`, keeping the full distribution visible behind the slider's `clip-path` highlight while KPI totals reflect the active year range.
* **Source Freshness:** `getNetworkSystemFreshness()` scans the cube in one pass to compute per-network, per-system latest install dates (with defensive bounds checks against bogus future GIS dates and fallback to `install_year`).

### 3.6 Legacy Active Leaks Stream (`data-pipeline.ts`)
Active leaks (`job_status`) are still loaded from `https://data.wellies.app` as a gzipped Apache Arrow IPC point stream (`DecompressionStream('gzip')` + `apache-arrow` `tableFromIPC`, supporting multi-chunk vectors and deduplicated manifest fetches) and rendered in a `ScatterplotLayer`. This is isolated to `data-pipeline.ts` so it can be migrated to `.sbuf` v3 point tiles or removed cleanly in the future.

---

## 4. Frontend Architecture (`apps/web`)

### 4.1 State Management (`routes/+page.svelte`)
* Built in **Svelte 5 Runes mode** (`ssr = false`).
* `+page.svelte` is the single source of truth for filters (`SvelteSet<number>` for `selectedNetworks`, `activeSystems`, `selectedHierarchies`, `selectedMaterialCategories`; `$state` for `yearRange`, `showUnknown`, `showLeaks`, `colorMode`), active view (`map` | `analytics`), and modals.
* **Throttled Slider Propagation:** `yearRange` updates the `ControlPanel` KPIs and histogram immediately, while `mapYearRange` is throttled via `requestAnimationFrame` before flowing into `<Map>`.
* **Persistent WebGL Viewport:** `<Map>` stays mounted (`hidden` via CSS when switching to Analytics) so the WebGL context and loaded tile cache are never torn down.
* **Top-Level Modal Stacking:** `AddressSearchModal` and `DisclaimerModal` mount at the root of `+page.svelte` at `z-[100]`, outside `<Map>`'s `z-0` stacking context, so overlays always render above `ControlPanel` (`z-[20]`) and the view switcher HUD (`z-40`).

### 4.2 WebGL Rendering & Performance (`components/Map.svelte`)
* **Camera Sync:** MapLibre GL (`dark-matter-gl-style`) runs with `interactive: false`. Deck.gl owns all mouse/touch gestures (`controller: true`, `touchAction: 'none'`, `touch-none` on `<canvas>`) and syncs MapLibre via `map.jumpTo(...)` in `onViewStateChange`.
* **Schema-Driven Display & LOD:** `tileMeta.display` (hoisted from `schema_<hash>.json`) drives system colors, per-hierarchy `min_zoom` cutoffs, stroke widths, dash patterns, and Deck.gl `PathLayer` props (`widthUnits`, `widthMinPixels`, `capRounded`, `jointRounded`, `highlightColor`).
* **Per-Tile Cached Binary Attributes:** `buildOrUpdateTileAttributes()` expands per-feature attributes into per-vertex typed arrays (`vertexColors`, `vertexWidths`, `vertexDashes`, `vertexFilters`) cached in a `WeakMap<ParsedSbufTile, TileAttributeCache>` keyed independently by `colorKey`, `hierKey`, and `filterKey`:
  * Passed directly in `PathLayer`'s `data.attributes` (zero per-feature JS accessor closures).
  * Dragging `yearRange` skips all color/width/dash rebuilds and only updates unknown-year vertices if `showUnknown` is enabled on tiles containing `yr === 0`.
* **Smooth Fly-To Animations:** `activeZoom` is tracked as an integer and paused during `interactionState.inTransition` (updating once on `onInteractionStateChange` when the fly-to lands), paired with `debounceTime: 80` on `TileLayer` to avoid mid-flight tile/buffer thrashing.

### 4.3 Interactive Inspection, Selection & Tooltips (`Map.svelte`, `MapTooltip.svelte`)
* **Throttled Picking:** `onPointerMove` coalesces pointer coordinates via `requestAnimationFrame` before calling `deck.pickObject({ x, y, radius: 6 })`. Tile data is resolved via `info.tile?.data ?? layerTileMap[info.layer.id]` (keyed by layer ID to survive Deck.gl layer reconciliation).
* **Hover vs. Click-to-Pin:**
  * Hovering previews the pipe/leak tooltip and switches the cursor to `pointer`.
  * Clicking/tapping (`Deck.onClick`, distinguishing clean taps from drags) pins the tooltip and renders a **3-layer color-matched glow** (`selected-pipe-glow-outer`, `selected-pipe-glow-inner`, `selected-pipe-core`) while dimming the background `TileLayer` to `opacity: 0.28` (a single GPU uniform).
  * Pinned tooltips store their clicked `[lng, lat]` anchor and reproject via `map.project(anchorCoord)` on pan/zoom so they track the map at a fixed screen size, and support mouse/touch dragging by their header via Pointer Capture (`setPointerCapture`).

### 4.4 Analytics & Address Search
* **Analytics (`components/analytics/`):** `AnalyticsView` queries `SpatialAggregateCube` reactively by `activeSystems` to drive KPI cards, `DecadeDecayChart`, `MaterialBarChart`, and `BenchmarkTable`.
* **NZ Address Search & Geolocation (`AddressSearchModal.svelte`, `Map.svelte`):** Wraps `@cosmkiwi/nz-address-svelte` in `mode="edge"` (0 KB client index download, backed by the `@cosmkiwi/nz-address` Cloudflare Worker). Accessible via the bottom-right Search button on desktop, `Ctrl/Cmd+K`, or the compact Search/Locate buttons integrated into `ControlPanel`'s always-visible mobile header (`sm:hidden`). Selecting an address flies to `zoom: 17` and drops a dismissible address marker (`selected-address-halo` + `selected-address-pin`). Browser geolocation uses `{ enableHighAccuracy: true, timeout: 10000, maximumAge: 60000 }` with a 5-second dismissible error toast if location is denied or times out.

---

## 5. Edge Asset Proxy (`wellies-proxy`)

`wellies-proxy` is a Cloudflare Worker bound to the `wellies-assets` R2 bucket (`WELLIES_BUCKET`):

* **HTTP `Range` Support:** Forwards `Range` headers directly to `env.WELLIES_BUCKET.get(objectName, { range: request.headers })`, resolves byte ranges (offset/length and suffix), and returns **`206 Partial Content`** with `Content-Range`, `Accept-Ranges: bytes`, `Content-Length`, and `ETag` (or `416 Range Not Satisfiable` on invalid ranges).
* **Method & Path Hardening:** Supports `GET`, `HEAD` (via `R2Bucket.head`), and `OPTIONS`; rejects other methods with `405 Method Not Allowed`; blocks path traversal (`..`, `/.`, leading `.`) with `403 Forbidden`; redirects non-localhost HTTP to HTTPS (`301`).
* **CORS Policy:** Parses `Origin` with `new URL(origin)` to allow only `https://wellies.app`, `https://wellies.pages.dev`, `https://*.wellies.pages.dev`, and `http://localhost` / `http://127.0.0.1`. Allows `Range` in preflight and exposes `Content-Range, Accept-Ranges, Content-Length, ETag` on responses.
* **Cache Policy:** `manifest.json` is served with `no-cache, no-store, must-revalidate`; all content-hashed artifacts are served with `public, max-age=31536000, immutable`.
* **Testing:** Automated Vitest suite (`wellies-proxy/test/index.spec.ts`) using `@cloudflare/vitest-pool-workers` covering root health, OPTIONS preflight, CORS spoofing rejection, path traversal (`403`), method rejection (`405`), and R2 byte-range slicing (`206`).

---

## 6. Development, Verification & Deployment

### Root Workspace Commands
```bash
bun install           # Install dependencies across apps/web and wellies-proxy
bun dev               # Start apps/web Vite dev server (loads local static/manifest.json)
bun run check         # SvelteKit sync + svelte-check
bun run lint          # Prettier check + ESLint in apps/web
bun run build         # Production build of apps/web
bun run proxy:dev     # Local Wrangler dev server for wellies-proxy
bun run proxy:test    # Run wellies-proxy Vitest suite
bun run proxy:deploy  # Deploy wellies-proxy to Cloudflare Workers
```

### Deployment Order & CI/CD
* **Continuous Integration (`.github/workflows/ci.yml`):** Runs `bun install --frozen-lockfile`, `bun run check`, `bun run lint`, `bun run test`, `bun run proxy:test`, and `bun run build` on pushes to `dev`/`main` and pull requests (never deploys).
* **Tag-Based Release (`.github/workflows/release.yml`):** Triggered by pushing a `v*` tag (or manual `workflow_dispatch`, which defaults to `dry_run: true`). Runs the full verification suite, builds `apps/web` as a deterministic static SPA (`@sveltejs/adapter-static` → `apps/web/build`), deploys `wellies-proxy` to Cloudflare Workers (`bun run proxy:deploy`), and uploads `apps/web/build` directly to Cloudflare Pages (`wrangler pages deploy`).
* **Data Publishing:** Compiled `.sbufpack`, `.sidx`, `.sagg`, `schema_<hash>.json`, `taxonomy_<hash>.json`, and `manifest.json` are published independently from Kea to R2 (`wellies-assets`).
