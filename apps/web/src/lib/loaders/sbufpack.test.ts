import { afterEach, describe, expect, test } from 'bun:test';
import { encodeTileKey, SbufPackClient } from './sbufpack';

const originalFetch = globalThis.fetch;

afterEach(() => {
	globalThis.fetch = originalFetch;
});

function buildMinimalSbufV3(val: number): Uint8Array {
	const buf = new ArrayBuffer(24 + 4 + 4 + 4);
	const view = new DataView(buf);
	new Uint8Array(buf).set([0x53, 0x42, 0x55, 0x46], 0); // "SBUF"
	view.setUint16(4, 3, true); // v3
	view.setUint8(6, 1); // Point
	view.setUint32(8, 1, true); // featureCount
	view.setUint32(12, 1, true); // vertexCount
	view.setUint32(16, 0, true); // totalIndices
	view.setUint16(20, 4, true); // stride
	view.setUint32(24, 0, true); // startIndices[0]
	view.setInt16(28, 2048, true); // x
	view.setInt16(30, 2048, true); // y
	view.setUint32(32, val, true); // attribute uint32 at offset 0
	return new Uint8Array(buf);
}

async function gzipBytes(data: Uint8Array): Promise<Uint8Array> {
	const cs = new CompressionStream('gzip');
	const stream = new Blob([data as BlobPart]).stream().pipeThrough(cs);
	return new Uint8Array(await new Response(stream).arrayBuffer());
}

function buildSbufPackArchive(
	entries: { z: number; x: number; y: number; payload: Uint8Array }[],
	compression: 0 | 1
): Uint8Array {
	const sorted = [...entries]
		.map((e) => ({ ...e, key: encodeTileKey(e.z, e.x, e.y) }))
		.sort((a, b) => (a.key < b.key ? -1 : a.key > b.key ? 1 : 0));

	const dirOffset = 32;
	const dirLength = sorted.length * 20;
	let payloadCursor = dirOffset + dirLength;

	const totalPayloadBytes = sorted.reduce((sum, e) => sum + e.payload.byteLength, 0);
	const archive = new Uint8Array(payloadCursor + totalPayloadBytes);
	const view = new DataView(archive.buffer);

	// 32-byte SBPK v1 header
	archive.set([0x53, 0x42, 0x50, 0x4b], 0); // "SBPK"
	view.setUint16(4, 1, true); // version
	view.setUint8(6, compression);
	view.setUint8(7, 8); // minZoom
	view.setUint8(8, 16); // maxZoom
	view.setUint32(12, sorted.length, true);
	view.setBigUint64(16, BigInt(dirOffset), true);
	view.setBigUint64(24, BigInt(dirLength), true);

	for (let i = 0; i < sorted.length; i++) {
		const item = sorted[i];
		const dirPos = dirOffset + i * 20;
		view.setBigUint64(dirPos, item.key, true);
		view.setBigUint64(dirPos + 8, BigInt(payloadCursor), true);
		view.setUint32(dirPos + 16, item.payload.byteLength, true);
		archive.set(item.payload, payloadCursor);
		payloadCursor += item.payload.byteLength;
	}

	return archive;
}

function mockRangeFetch(
	archive: Uint8Array,
	seenRequests: { range: string | null; cache?: string }[]
) {
	globalThis.fetch = (async (_input: RequestInfo | URL, init?: RequestInit) => {
		const headers = new Headers(init?.headers);
		const rangeHeader = headers.get('Range');
		seenRequests.push({ range: rangeHeader, cache: init?.cache });

		if (rangeHeader) {
			const match = /^bytes=(\d+)-(\d+)$/.exec(rangeHeader);
			if (match) {
				const start = Number(match[1]);
				const end = Number(match[2]);
				const slice = archive.slice(start, end + 1);
				return new Response(slice, {
					status: 206,
					headers: {
						'Content-Range': `bytes ${start}-${end}/${archive.byteLength}`,
						'Content-Length': String(slice.byteLength)
					}
				});
			}
		}
		return new Response(archive.slice(), { status: 200 });
	}) as typeof fetch;
}

describe('SbufPackClient (.sbufpack v1)', () => {
	test('encodeTileKey interleaves x/y into lower 56 bits and places z in upper 8 bits', () => {
		const k0 = encodeTileKey(0, 0, 0);
		expect(k0).toBe(0n);

		const k1 = encodeTileKey(12, 1, 0);
		expect(k1 >> 56n).toBe(12n);
		expect(k1 & 0x3n).toBe(1n); // x bit 0 -> bit 0

		const k2 = encodeTileKey(12, 0, 1);
		expect(k2 >> 56n).toBe(12n);
		expect(k2 & 0x3n).toBe(2n); // y bit 0 -> bit 1

		// Ordering by zoom first
		expect(encodeTileKey(10, 999, 999) < encodeTileKey(11, 0, 0)).toBe(true);
	});

	test('init() parses header & directory, binary-searches tiles, and decompresses gzipped .sbuf v3 slices', async () => {
		const tileA = await gzipBytes(buildMinimalSbufV3(101));
		const tileB = await gzipBytes(buildMinimalSbufV3(202));
		const archive = buildSbufPackArchive(
			[
				{ z: 12, x: 4035, y: 2567, payload: tileA },
				{ z: 14, x: 16140, y: 10268, payload: tileB }
			],
			1
		);

		const seen: { range: string | null; cache?: string }[] = [];
		mockRangeFetch(archive, seen);

		const client = new SbufPackClient('https://data.wellies.app/tiles_test.sbufpack');
		await client.init();

		expect(client.version).toBe(1);
		expect(client.compression).toBe(1);
		expect(client.minZoom).toBe(8);
		expect(client.maxZoom).toBe(16);
		expect(client.tileCount).toBe(2);

		expect(client.hasTile(12, 4035, 2567)).toBe(true);
		expect(client.hasTile(14, 16140, 10268)).toBe(true);
		expect(client.hasTile(12, 1, 1)).toBe(false);

		const schema = { stride: 4, columns: { val: { type: 'uint32', offset: 0, size: 4 } } };
		const parsedA = await client.getTile(12, 4035, 2567, schema);
		const parsedB = await client.getTile(14, 16140, 10268, schema);
		const missing = await client.getTile(12, 1, 1, schema);

		expect(parsedA?.getUint32(0, 'val')).toBe(101);
		expect(parsedB?.getUint32(0, 'val')).toBe(202);
		expect(missing).toBeNull();

		// Verify cache: 'no-store' invariant (Chromium sparse-cache workaround)
		expect(seen.length).toBe(4); // header + dir + 2 tile fetches
		for (const req of seen) {
			expect(req.cache).toBe('no-store');
			expect(req.range).toMatch(/^bytes=\d+-\d+$/);
		}
	});

	test('rejects invalid SBPK magic', async () => {
		const bad = new Uint8Array(64);
		bad.set([0x4e, 0x4f, 0x50, 0x45], 0);
		mockRangeFetch(bad, []);

		const client = new SbufPackClient('https://data.wellies.app/bad.sbufpack');
		await expect(client.init()).rejects.toThrow(/Invalid \.sbufpack magic/);
	});
});
