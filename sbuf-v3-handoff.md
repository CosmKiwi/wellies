# `.sbuf` v3 & `.sbufpack` v1 — Wellies Integration Guide

This document summarizes all binary format and delivery changes from `.sbuf` v2 (loose `z/x/y.sbuf` files) to **`.sbuf` v3** + **`.sbufpack` v1** (single Range-request tile archive + content-hashed sidecars).

---

## 1. What Changed from `.sbuf` v2 → v3

| Change | v2 (Old) | v3 (New) |
| :--- | :--- | :--- |
| **Header size** | `16` bytes | **`24` bytes** (8-byte aligned) |
| **Header fields** | `magic(4), version(2), featureCount(4), totalVertices(4), stride(2)` | Adds `geomType(1)`, `flags(1)`, `totalIndices(4)`, `reserved(2)` — see table below |
| **Polygon indices section** | None | `Uint32Array[totalIndices]` inserted between `coords` and `attributes` (`0` bytes for lines/points) |
| **Attribute alignment & stride** | Unaligned, arbitrary stride | Columns naturally aligned (up to 4B) and `stride` padded to a **4-byte multiple** (WebGL2/WebGPU ready). Always read column `offset` and `stride` from `schema_<hash>.json` |
| **New supported attribute types** | `uint8..float64`, `string_offset` | Adds `uint64` (8B, `BigUint64`), `int64` (8B), `boolean` (1B), `string` (4B pool offset), `date`/`datetime` (8B epoch ms `BigInt64`) |
| **Clipped multi-segment lines** | Flattened into 1 feature (caused straight-line artifacts) | Exploded into separate features with their own `startIndices` entry & duplicated attributes |
| **Point geometry** | Buggy (`0, 0`) | Fixed: `coords` holds `[x, y]` per point; `geomType === 1` |
| **Tile delivery** | Loose `z/x/y.sbuf` files | Single **`tiles_<hash>.sbufpack`** file fetched via HTTP `Range` requests, with **per-tile gzip** |
| **Sidecar filenames** | Unhashed (`schema.json`, `taxonomy.json`, `aggregates.sagg`, `grid.sidx`) | **Content-hashed** (`schema_<hash>.json`, `taxonomy_<hash>.json`, `aggregates_<hash>.sagg` + `.json`, `grid_<hash>.sidx`) listed in `manifest.json` → `artifacts` |

---

## 2. `manifest.json` Changes

Each tile entry in `manifest.json` now includes an `artifacts` map with the exact content-hashed relative paths:

```json
{
  "manifest_updated": "2026-12-02T11:04:53Z",
  "files": [
    {
      "network": "default",
      "asset": "new_zealand_water_pipes",
      "path": "tiles/new_zealand_water_pipes",
      "hash": "f5d6b239",
      "bbox": { "minX": 168.25, "minY": -46.61, "maxX": 176.92, "maxY": -36.11 },
      "is_tile_directory": true,
      "artifacts": {
        "archive": "tiles/new_zealand_water_pipes/tiles_f5d6b239.sbufpack",
        "schema": "tiles/new_zealand_water_pipes/schema_94f5763f.json",
        "taxonomy": "tiles/new_zealand_water_pipes/taxonomy_73d3b8a4.json",
        "aggregates": "tiles/new_zealand_water_pipes/aggregates_5c3f68e6.sagg",
        "aggregates_meta": "tiles/new_zealand_water_pipes/aggregates_5c3f68e6.json",
        "grid": "tiles/new_zealand_water_pipes/grid_7af8af9f.sidx"
      }
    }
  ]
}
```

> [!NOTE]
> All content-hashed artifacts are served with `Cache-Control: public, max-age=31536000, immutable`. Only `manifest.json` revalidates. Ensure `wellies-proxy` forwards `Range` request headers and exposes `Content-Range`, `Accept-Ranges`, and `Content-Length` in CORS headers.

---

## 3. Binary Layout: `.sbuf` v3 (Single Tile Payload)

### Header (24 bytes, little-endian)

| Offset | Size | Type | Field | Notes |
| :--- | :--- | :--- | :--- | :--- |
| `0` | 4 | ASCII | `magic` | `"SBUF"` |
| `4` | 2 | `uint16LE` | `version` | `3` |
| `6` | 1 | `uint8` | `geomType` | `0`=Mixed, `1`=Point, `2`=Line, `3`=Polygon |
| `7` | 1 | `uint8` | `flags` | Reserved (`0`) |
| `8` | 4 | `uint32LE` | `featureCount` | Number of features in tile |
| `12` | 4 | `uint32LE` | `totalVertices` | Total `(x, y)` `Int16` vertex pairs |
| `16` | 4 | `uint32LE` | `totalIndices` | `0` for points/lines; triangle index count for polygons |
| `20` | 2 | `uint16LE` | `stride` | Attribute struct bytes per feature (`stride % 4 === 0`) |
| `22` | 2 | `uint16LE` | `reserved` | `0` |

### Sections (immediately after byte 24 — all 4-byte aligned)

1. **`startIndices`**: `Uint32Array[featureCount]` (`featureCount * 4` bytes)
   - Vertex start index for Points/Lines; index start offset for Polygons.
2. **`coords`**: `Int16Array[totalVertices * 2]` (`totalVertices * 4` bytes)
   - Interleaved `[x0, y0, x1, y1, ...]` in tile extent space (`0..4096`).
3. **`indices`**: `Uint32Array[totalIndices]` (`totalIndices * 4` bytes)
   - Empty (`0` bytes) when `totalIndices === 0`.
4. **`attributes`**: `Uint8Array[featureCount * stride]`
   - Fixed-stride structs. Use `schema_<hash>.json` (`columns[name].offset`, `columns[name].type`) to read fields.
   - `uint64` is now properly written as 8 bytes (`view.getBigUint64(base + offset, true)`).
   - `string_offset` / `string` is a `uint32LE` byte offset into `stringTable` (`0xffffffff` = null/empty).
5. **`stringTable`**: remaining bytes to EOF — null-terminated (`\0`) UTF-8 strings.

---

## 4. Binary Layout: `.sbufpack` v1 (Range-Request Tile Archive)

The outer `.sbufpack` file is served **uncompressed** (`Content-Type: application/octet-stream`, no `Content-Encoding`), while each individual tile slice inside is independently gzip-compressed (`compression === 1`).

### Header (32 bytes, little-endian)

| Offset | Size | Type | Field | Notes |
| :--- | :--- | :--- | :--- | :--- |
| `0` | 4 | ASCII | `magic` | `"SBPK"` |
| `4` | 2 | `uint16LE` | `version` | `1` |
| `6` | 1 | `uint8` | `compression` | `0` = none, `1` = gzip per tile |
| `7` | 1 | `uint8` | `minZoom` | Minimum zoom in archive |
| `8` | 1 | `uint8` | `maxZoom` | Maximum zoom in archive |
| `9` | 3 | `uint8[3]` | `reserved` | `0` |
| `12` | 4 | `uint32LE` | `tileCount` | Number of entries in directory |
| `16` | 8 | `uint64LE` | `dirOffset` | Byte offset of directory (`32`) |
| `24` | 8 | `uint64LE` | `dirLength` | `tileCount * 20` |

### Directory (`tileCount * 20` bytes, sorted ascending by `tileKey`)

Each 20-byte entry:
- `+0` (`uint64LE`): `tileKey = (BigInt(z & 0xff) << 56n) | morton2D56(x, y)`
- `+8` (`uint64LE`): `byteOffset` (absolute offset in `.sbufpack`)
- `+16` (`uint32LE`): `byteLength` (compressed slice length in bytes)

---

## 5. Drop-In Browser Reader (TypeScript)

```ts
// --- Morton key & .sbufpack Range client ---
export function encodeTileKey(z: number, x: number, y: number): bigint {
  let morton = 0n;
  const ux = BigInt(x >>> 0);
  const uy = BigInt(y >>> 0);
  for (let i = 0n; i < 28n; i++) {
    morton |= ((ux >> i) & 1n) << (2n * i);
    morton |= ((uy >> i) & 1n) << (2n * i + 1n);
  }
  return (BigInt(z & 0xff) << 56n) | morton;
}

export class SbufPackClient {
  private compression = 1;
  private tileCount = 0;
  private dirView!: DataView;

  constructor(private readonly url: string) {}

  async init(): Promise<void> {
    // 1. Fetch 32-byte header
    const hdrBuf = await this.fetchRange(0, 31);
    const hdr = new DataView(hdrBuf);
    const magic = String.fromCharCode(...new Uint8Array(hdrBuf, 0, 4));
    if (magic !== "SBPK") throw new Error(`Invalid .sbufpack magic: ${magic}`);

    this.compression = hdr.getUint8(6);
    this.tileCount = hdr.getUint32(12, true);
    const dirOffset = Number(hdr.getBigUint64(16, true));
    const dirLength = Number(hdr.getBigUint64(24, true));

    if (dirLength > 0) {
      // 2. Fetch sorted tile directory once and cache in memory
      const dirBuf = await this.fetchRange(dirOffset, dirOffset + dirLength - 1);
      this.dirView = new DataView(dirBuf);
    }
  }

  private lookup(z: number, x: number, y: number): { offset: number; length: number } | null {
    const target = encodeTileKey(z, x, y);
    let lo = 0;
    let hi = this.tileCount - 1;
    while (lo <= hi) {
      const mid = (lo + hi) >>> 1;
      const pos = mid * 20;
      const key = this.dirView.getBigUint64(pos, true);
      if (key === target) {
        return {
          offset: Number(this.dirView.getBigUint64(pos + 8, true)),
          length: this.dirView.getUint32(pos + 16, true),
        };
      }
      if (key < target) lo = mid + 1;
      else hi = mid - 1;
    }
    return null;
  }

  async getTile(z: number, x: number, y: number): Promise<ParsedSbufV3 | null> {
    const entry = this.lookup(z, x, y);
    if (!entry) return null;

    let buf = await this.fetchRange(entry.offset, entry.offset + entry.length - 1);
    if (this.compression === 1) {
      const ds = new DecompressionStream("gzip");
      buf = await new Response(new Blob([buf]).stream().pipeThrough(ds)).arrayBuffer();
    }
    return parseSbufV3(buf);
  }

  private async fetchRange(start: number, end: number): Promise<ArrayBuffer> {
    const res = await fetch(this.url, {
      headers: { Range: `bytes=${start}-${end}` },
    });
    if (!res.ok && res.status !== 206) {
      throw new Error(`Range request failed (${res.status}) for ${this.url}`);
    }
    return res.arrayBuffer();
  }
}

// --- Zero-copy .sbuf v3 decoder ---
export interface ParsedSbufV3 {
  version: number;
  geomType: number;
  featureCount: number;
  totalVertices: number;
  totalIndices: number;
  stride: number;
  startIndices: Uint32Array;
  coords: Int16Array;
  indices: Uint32Array;
  attributes: Uint8Array;
  stringTable: Uint8Array;
}

export function parseSbufV3(buf: ArrayBuffer): ParsedSbufV3 {
  const view = new DataView(buf);
  const version = view.getUint16(4, true);
  if (version !== 3) throw new Error(`Expected .sbuf v3, got v${version}`);

  const geomType = view.getUint8(6);
  const featureCount = view.getUint32(8, true);
  const totalVertices = view.getUint32(12, true);
  const totalIndices = view.getUint32(16, true);
  const stride = view.getUint16(20, true);

  let offset = 24;
  const startIndices = new Uint32Array(buf, offset, featureCount);
  offset += featureCount * 4;

  const coords = new Int16Array(buf, offset, totalVertices * 2);
  offset += totalVertices * 4;

  const indices = new Uint32Array(buf, offset, totalIndices);
  offset += totalIndices * 4;

  const attrBytes = featureCount * stride;
  const attributes = new Uint8Array(buf, offset, attrBytes);
  offset += attrBytes;

  const stringTable = new Uint8Array(buf, offset);

  return {
    version,
    geomType,
    featureCount,
    totalVertices,
    totalIndices,
    stride,
    startIndices,
    coords,
    indices,
    attributes,
    stringTable,
  };
}
```
