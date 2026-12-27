import { describe, expect, test } from 'bun:test';
import { parseSpatialGridIndex } from './spatialGrid';

function morton2DRef(x: number, y: number): number {
	let res = 0;
	for (let i = 0; i < 16; i++) {
		res |= ((x >> i) & 1) << (2 * i);
		res |= ((y >> i) & 1) << (2 * i + 1);
	}
	return res >>> 0;
}

function buildSidxBuffer(opts: {
	macroZoom: number;
	minZoom: number;
	maxZoom: number;
	bbox: [number, number, number, number];
	parents: { px: number; py: number; runs: [number, number][] }[];
	extraUnalignedBytes?: number;
}): ArrayBuffer {
	const dirSize = opts.parents.length * 16;
	const runsOffsetStart = 32 + dirSize;
	const totalRunUints = opts.parents.reduce((sum, p) => sum + p.runs.length * 2, 0);
	const totalBytes = runsOffsetStart + totalRunUints * 4 + (opts.extraUnalignedBytes ?? 0);

	const buf = new ArrayBuffer(totalBytes);
	const view = new DataView(buf);
	const bytes = new Uint8Array(buf);

	// 32-byte SIDX header
	bytes.set([0x53, 0x49, 0x44, 0x58], 0); // "SIDX"
	view.setUint16(4, 1, true); // version
	view.setUint8(6, opts.macroZoom);
	view.setUint8(7, opts.minZoom);
	view.setUint8(8, opts.maxZoom);
	view.setUint16(10, opts.parents.length, true);
	view.setFloat32(12, opts.bbox[0], true);
	view.setFloat32(16, opts.bbox[1], true);
	view.setFloat32(20, opts.bbox[2], true);
	view.setFloat32(24, opts.bbox[3], true);

	let dirCursor = 32;
	let runsCursor = runsOffsetStart;
	for (const p of opts.parents) {
		view.setUint16(dirCursor, p.px, true);
		view.setUint16(dirCursor + 2, p.py, true);
		view.setUint32(dirCursor + 4, p.runs.length, true);
		view.setUint32(dirCursor + 8, runsCursor, true);
		dirCursor += 16;

		for (const [start, len] of p.runs) {
			view.setUint32(runsCursor, start >>> 0, true);
			view.setUint32(runsCursor + 4, len >>> 0, true);
			runsCursor += 8;
		}
	}

	return buf;
}

describe('parseSpatialGridIndex (.sidx)', () => {
	test('decodes header, bbox, and RLE runs accurately', () => {
		const macroZoom = 8;
		const px = 252;
		const py = 160;
		// At z = 10 (shift = 2): localX = 1, localY = 2 -> morton = morton2DRef(1, 2)
		const shift10 = 10 - macroZoom;
		const x10 = (px << shift10) + 1;
		const y10 = (py << shift10) + 2;
		const id10 = ((shift10 << 28) | morton2DRef(1, 2)) >>> 0;

		const buf = buildSidxBuffer({
			macroZoom,
			minZoom: 8,
			maxZoom: 16,
			bbox: [166.0, -47.0, 179.0, -34.0],
			parents: [{ px, py, runs: [[id10, 2]] }]
		});

		const grid = parseSpatialGridIndex(buf);
		expect(grid.macroZoom).toBe(8);
		expect(grid.minZoom).toBe(8);
		expect(grid.maxZoom).toBe(16);
		expect(grid.bbox.minX).toBeCloseTo(166.0, 3);
		expect(grid.bbox.maxY).toBeCloseTo(-34.0, 3);

		expect(grid.hasTile(10, x10, y10)).toBe(true);
		expect(grid.hasTile(10, x10 + 1, y10 + 1)).toBe(false);
		expect(grid.hasTile(7, x10 >> 3, y10 >> 3)).toBe(false); // below minZoom
		expect(grid.hasTile(17, x10 << 7, y10 << 7)).toBe(false); // above maxZoom
	});

	test('handles unsigned 32-bit Morton keys when z - macroZoom >= 8 (bit 31 set) and unaligned trailing bytes', () => {
		const macroZoom = 8;
		const z = 16; // shift = 8 -> (8 << 28) sets bit 31 (0x80000000)!
		const shift = z - macroZoom;
		const px = 252;
		const py = 160;
		const localX = 13;
		const localY = 27;
		const x = (px << shift) + localX;
		const y = (py << shift) + localY;
		const idHighBit = ((shift << 28) | morton2DRef(localX, localY)) >>> 0;

		expect(idHighBit).toBeGreaterThan(0x7fffffff); // verifies unsigned high-bit path

		const buf = buildSidxBuffer({
			macroZoom,
			minZoom: 8,
			maxZoom: 16,
			bbox: [166.0, -47.0, 179.0, -34.0],
			parents: [{ px, py, runs: [[idHighBit, 1]] }],
			extraUnalignedBytes: 3 // tests 4-byte Uint32Array alignment guard
		});

		const grid = parseSpatialGridIndex(buf);
		expect(grid.hasTile(z, x, y)).toBe(true);
		expect(grid.hasTile(z, x + 1, y)).toBe(false);
	});

	test('rejects invalid SIDX magic or truncated buffer', () => {
		expect(() => parseSpatialGridIndex(new ArrayBuffer(16))).toThrow(/too small/i);
		const bad = new ArrayBuffer(32);
		new Uint8Array(bad).set([0x42, 0x41, 0x44, 0x30], 0);
		expect(() => parseSpatialGridIndex(bad)).toThrow(/Invalid grid index magic/);
	});
});
