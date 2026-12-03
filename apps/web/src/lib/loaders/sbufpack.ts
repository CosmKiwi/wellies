// apps/web/src/lib/loaders/sbufpack.ts
import { parseSbufTile, type ParsedSbufTile, type TileSchemaDefinition } from './sbuf';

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
	public version = 1;
	public compression = 1;
	public minZoom = 0;
	public maxZoom = 16;
	public tileCount = 0;

	private dirView: DataView | null = null;
	private initPromise: Promise<void> | null = null;

	constructor(private readonly url: string) {}

	async init(): Promise<void> {
		if (this.initPromise) return this.initPromise;

		this.initPromise = (async () => {
			// 1. Fetch 32-byte header
			const hdrBuf = await this.fetchRange(0, 31);
			if (hdrBuf.byteLength < 32) {
				throw new Error(`Invalid .sbufpack header length: ${hdrBuf.byteLength}`);
			}

			const hdr = new DataView(hdrBuf);
			const magic = String.fromCharCode(...new Uint8Array(hdrBuf, 0, 4));
			if (magic !== 'SBPK') {
				throw new Error(`Invalid .sbufpack magic: ${magic}`);
			}

			this.version = hdr.getUint16(4, true);
			this.compression = hdr.getUint8(6);
			this.minZoom = hdr.getUint8(7);
			this.maxZoom = hdr.getUint8(8);
			this.tileCount = hdr.getUint32(12, true);

			const dirOffset = Number(hdr.getBigUint64(16, true));
			const dirLength = Number(hdr.getBigUint64(24, true));

			if (dirLength > 0) {
				// 2. Fetch sorted tile directory once and cache in memory
				const dirBuf = await this.fetchRange(dirOffset, dirOffset + dirLength - 1);
				this.dirView = new DataView(dirBuf);
			}
		})().catch((err) => {
			this.initPromise = null;
			throw err;
		});

		return this.initPromise;
	}

	public lookup(z: number, x: number, y: number): { offset: number; length: number } | null {
		if (!this.dirView || this.tileCount === 0) return null;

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
					length: this.dirView.getUint32(pos + 16, true)
				};
			}
			if (key < target) {
				lo = mid + 1;
			} else {
				hi = mid - 1;
			}
		}

		return null;
	}

	public hasTile(z: number, x: number, y: number): boolean {
		return this.lookup(z, x, y) !== null;
	}

	async getTile(
		z: number,
		x: number,
		y: number,
		schema?: TileSchemaDefinition,
		signal?: AbortSignal,
		extent = 4096
	): Promise<ParsedSbufTile | null> {
		const entry = this.lookup(z, x, y);
		if (!entry) return null;

		let buf = await this.fetchRange(entry.offset, entry.offset + entry.length - 1, signal);
		if (this.compression === 1) {
			const ds = new DecompressionStream('gzip');
			buf = await new Response(new Blob([buf]).stream().pipeThrough(ds)).arrayBuffer();
		}
		return parseSbufTile(buf, x, y, z, schema, extent);
	}

	private async fetchRange(start: number, end: number, signal?: AbortSignal): Promise<ArrayBuffer> {
		const res = await fetch(this.url, {
			headers: { Range: `bytes=${start}-${end}` },
			// Bypass Chromium's sparse HTTP disk cache, which fails concurrent Range requests
			// on large archives with net::ERR_CACHE_OPERATION_NOT_SUPPORTED.
			cache: 'no-store',
			signal
		});
		if (!res.ok && res.status !== 206) {
			throw new Error(`Range request failed (${res.status}) for ${this.url}`);
		}
		const buf = await res.arrayBuffer();
		// Defensive fallback if an upstream server ignores Range and returns 200 with full body
		if (res.status === 200 && buf.byteLength > end - start + 1) {
			return buf.slice(start, end + 1);
		}
		return buf;
	}
}
