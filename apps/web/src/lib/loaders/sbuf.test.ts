import { describe, expect, test } from 'bun:test';
import { parseSbufTile, type TileSchemaDefinition } from './sbuf';

function buildSbufV3Buffer(opts: {
	geomType?: number;
	startIndices: number[];
	coords: number[]; // interleaved Int16 [x0, y0, ...]
	indices?: number[];
	stride: number;
	writeAttributes?: (view: DataView, featureIndex: number, baseOffset: number) => void;
	stringTable?: Uint8Array;
}): ArrayBuffer {
	const featureCount = opts.startIndices.length;
	const vertexCount = opts.coords.length / 2;
	const indices = opts.indices ?? [];
	const strBytes = opts.stringTable ?? new Uint8Array(0);

	const totalSize =
		24 +
		featureCount * 4 +
		vertexCount * 4 +
		indices.length * 4 +
		featureCount * opts.stride +
		strBytes.byteLength;

	const buf = new ArrayBuffer(totalSize);
	const view = new DataView(buf);
	const bytes = new Uint8Array(buf);

	// 24-byte SBUF v3 header
	bytes.set([0x53, 0x42, 0x55, 0x46], 0); // "SBUF"
	view.setUint16(4, 3, true); // version = 3
	view.setUint8(6, opts.geomType ?? 2); // Line
	view.setUint8(7, 0); // flags
	view.setUint32(8, featureCount, true);
	view.setUint32(12, vertexCount, true);
	view.setUint32(16, indices.length, true);
	view.setUint16(20, opts.stride, true);
	view.setUint16(22, 0, true); // reserved

	let offset = 24;
	for (let i = 0; i < featureCount; i++) {
		view.setUint32(offset + i * 4, opts.startIndices[i], true);
	}
	offset += featureCount * 4;

	for (let i = 0; i < opts.coords.length; i++) {
		view.setInt16(offset + i * 2, opts.coords[i], true);
	}
	offset += vertexCount * 4;

	for (let i = 0; i < indices.length; i++) {
		view.setUint32(offset + i * 4, indices[i], true);
	}
	offset += indices.length * 4;

	if (opts.writeAttributes) {
		for (let i = 0; i < featureCount; i++) {
			opts.writeAttributes(view, i, offset + i * opts.stride);
		}
	}
	offset += featureCount * opts.stride;

	bytes.set(strBytes, offset);
	return buf;
}

describe('parseSbufTile (.sbuf v3)', () => {
	test('rejects buffers smaller than 24 bytes, bad magic, or non-v3 versions', () => {
		expect(() => parseSbufTile(new ArrayBuffer(12), 0, 0, 0)).toThrow(/too small/i);

		const badMagic = new ArrayBuffer(24);
		new Uint8Array(badMagic).set([0x42, 0x41, 0x44, 0x21], 0);
		expect(() => parseSbufTile(badMagic, 0, 0, 0)).toThrow(/Invalid tile format/);

		const v2Buf = new ArrayBuffer(24);
		new Uint8Array(v2Buf).set([0x53, 0x42, 0x55, 0x46], 0);
		new DataView(v2Buf).setUint16(4, 2, true);
		expect(() => parseSbufTile(v2Buf, 0, 0, 0)).toThrow(/Expected \.sbuf v3/);
	});

	test('decodes geometry, dequantizes Int16 coords to WGS84, and reads all schema attribute types', () => {
		const encoder = new TextEncoder();
		const s1 = encoder.encode('Pōneke-01\0');
		const s2 = encoder.encode('PVC-U\0');
		const stringTable = new Uint8Array(s1.byteLength + s2.byteLength);
		stringTable.set(s1, 0);
		stringTable.set(s2, s1.byteLength);

		const schema: TileSchemaDefinition = {
			version: 3,
			stride: 32,
			columns: {
				global_id: { type: 'uint64', offset: 0, size: 8 },
				timestamp_ms: { type: 'int64', offset: 8, size: 8 },
				asset_id: { type: 'string_offset', offset: 16, size: 4 },
				length_m: { type: 'uint32', offset: 20, size: 4 },
				install_year: { type: 'uint16', offset: 24, size: 2 },
				system_type: { type: 'uint8', offset: 26, size: 1 },
				is_active: { type: 'boolean', offset: 27, size: 1 }
			}
		};

		const buf = buildSbufV3Buffer({
			geomType: 2,
			startIndices: [0, 2],
			coords: [0, 0, 4096, 4096, 2048, 2048],
			stride: 32,
			stringTable,
			writeAttributes: (view, i, base) => {
				if (i === 0) {
					view.setBigUint64(base + 0, 9007199254740995n, true);
					view.setBigInt64(base + 8, -123456789000n, true);
					view.setUint32(base + 16, 0, true); // "Pōneke-01"
					view.setUint32(base + 20, 145, true);
					view.setUint16(base + 24, 1998, true);
					view.setUint8(base + 26, 1);
					view.setUint8(base + 27, 1);
				} else {
					view.setBigUint64(base + 0, 42n, true);
					view.setBigInt64(base + 8, 1700000000000n, true);
					view.setUint32(base + 16, 0xffffffff, true); // null sentinel
					view.setUint32(base + 20, 32, true);
					view.setUint16(base + 24, 2024, true);
					view.setUint8(base + 26, 3);
					view.setUint8(base + 27, 0);
				}
			}
		});

		const tile = parseSbufTile(buf, 0, 0, 0, schema);

		expect(tile.version).toBe(3);
		expect(tile.geomType).toBe(2);
		expect(tile.featureCount).toBe(2);
		expect(tile.vertexCount).toBe(3);
		expect(tile.totalIndices).toBe(0);
		expect(tile.stride).toBe(32);

		// At z=0, x=0, y=0: (0,0) -> (-180, ~85.0511), (4096,4096) -> (180, ~-85.0511), (2048,2048) -> (0, 0)
		expect(tile.coordinates[0]).toBeCloseTo(-180, 5);
		expect(tile.coordinates[1]).toBeCloseTo(85.0511287, 4);
		expect(tile.coordinates[2]).toBeCloseTo(180, 5);
		expect(tile.coordinates[3]).toBeCloseTo(-85.0511287, 4);
		expect(tile.coordinates[4]).toBeCloseTo(0, 5);
		expect(tile.coordinates[5]).toBeCloseTo(0, 5);

		// Feature 0 attributes
		expect(tile.getBigUint64(0, 'global_id')).toBe(9007199254740995n);
		expect(tile.getBigInt64(0, 'timestamp_ms')).toBe(-123456789000n);
		expect(tile.getString(0, 'asset_id')).toBe('Pōneke-01');
		expect(tile.getUint32(0, 'length_m')).toBe(145);
		expect(tile.getUint16(0, 'install_year')).toBe(1998);
		expect(tile.getUint8(0, 'system_type')).toBe(1);
		expect(tile.getBoolean(0, 'is_active')).toBe(true);

		// Feature 1 attributes & null string sentinel
		expect(tile.getString(1, 'asset_id')).toBeNull();
		expect(tile.getBoolean(1, 'is_active')).toBe(false);
		expect(tile.getUint8(1, 'missing_col')).toBe(0);
		expect(tile.getString(1, 'missing_col')).toBeNull();
	});

	test('preserves polygon triangulation indices section between coords and attributes', () => {
		const schema: TileSchemaDefinition = {
			stride: 4,
			columns: {
				zone_id: { type: 'uint32', offset: 0, size: 4 }
			}
		};

		const buf = buildSbufV3Buffer({
			geomType: 3,
			startIndices: [0],
			coords: [0, 0, 4096, 0, 4096, 4096],
			indices: [0, 1, 2],
			stride: 4,
			writeAttributes: (view, _i, base) => {
				view.setUint32(base, 777, true);
			}
		});

		const tile = parseSbufTile(buf, 1, 1, 2, schema);
		expect(tile.geomType).toBe(3);
		expect(tile.totalIndices).toBe(3);
		expect(Array.from(tile.indices)).toEqual([0, 1, 2]);
		expect(tile.getUint32(0, 'zone_id')).toBe(777);
	});
});
