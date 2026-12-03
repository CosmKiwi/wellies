// apps/web/src/lib/loaders/sbuf.ts

export interface ColumnDefinition {
	type: string;
	offset: number;
	size: number;
}

export interface TileSchemaDefinition {
	version?: number;
	stride: number;
	columns: Record<string, ColumnDefinition>;
}

export interface ParsedSbufTile {
	version: number;
	geomType: number;
	featureCount: number;
	vertexCount: number;
	totalIndices: number;
	stride: number;
	startIndices: Uint32Array;
	rawCoords: Int16Array;
	coordinates: Float64Array;
	indices: Uint32Array;
	attributes: Uint8Array;
	stringTable: Uint8Array;
	getUint8: (featureIndex: number, colName: string) => number;
	getUint16: (featureIndex: number, colName: string) => number;
	getUint32: (featureIndex: number, colName: string) => number;
	getBigUint64: (featureIndex: number, colName: string) => bigint;
	getBigInt64: (featureIndex: number, colName: string) => bigint;
	getBoolean: (featureIndex: number, colName: string) => boolean;
	getString: (featureIndex: number, colName: string) => string | null;
}

const textDecoder = new TextDecoder('utf-8');

function tileToBBox(x: number, y: number, z: number) {
	const worldTiles = Math.pow(2, z);
	const minLng = (x / worldTiles) * 360 - 180;
	const maxLng = ((x + 1) / worldTiles) * 360 - 180;

	const nTop = Math.PI - (2 * Math.PI * y) / worldTiles;
	const maxLat = (180 / Math.PI) * Math.atan(0.5 * (Math.exp(nTop) - Math.exp(-nTop)));

	const nBot = Math.PI - (2 * Math.PI * (y + 1)) / worldTiles;
	const minLat = (180 / Math.PI) * Math.atan(0.5 * (Math.exp(nBot) - Math.exp(-nBot)));

	return { minLng, maxLng, minLat, maxLat };
}

export function parseSbufTile(
	buffer: ArrayBuffer,
	x: number,
	y: number,
	z: number,
	schema?: TileSchemaDefinition,
	extent = 4096
): ParsedSbufTile {
	if (buffer.byteLength < 24) {
		throw new Error(`SBUF buffer too small (${buffer.byteLength} bytes)`);
	}

	const view = new DataView(buffer);
	const magic = String.fromCharCode(
		view.getUint8(0),
		view.getUint8(1),
		view.getUint8(2),
		view.getUint8(3)
	);
	if (magic !== 'SBUF') {
		throw new Error(`Invalid tile format: ${magic}`);
	}

	const version = view.getUint16(4, true);
	if (version !== 3) {
		throw new Error(`Expected .sbuf v3, got v${version}`);
	}

	const geomType = view.getUint8(6);
	const featureCount = view.getUint32(8, true);
	const vertexCount = view.getUint32(12, true);
	const totalIndices = view.getUint32(16, true);
	const stride = view.getUint16(20, true) || schema?.stride || 44;

	// All sections after the 24-byte header are 4-byte aligned (zero-copy views)
	let offset = 24;

	const startIndices = new Uint32Array(buffer, offset, featureCount);
	offset += featureCount * 4;

	const rawCoords = new Int16Array(buffer, offset, vertexCount * 2);
	offset += vertexCount * 4;

	const indices = new Uint32Array(buffer, offset, totalIndices);
	offset += totalIndices * 4;

	const attrBytes = featureCount * stride;
	const attributes = new Uint8Array(buffer, offset, attrBytes);
	const attrView = new DataView(buffer, offset, attrBytes);
	offset += attrBytes;

	const stringTable = new Uint8Array(buffer, offset);

	// Dequantize Int16 tile-space coords (0..extent) to [lng, lat]
	const { minLng, maxLng, minLat, maxLat } = tileToBBox(x, y, z);
	const lngSpan = maxLng - minLng;
	const latSpan = maxLat - minLat;

	const coordinates = new Float64Array(vertexCount * 2);
	for (let i = 0; i < vertexCount; i++) {
		const qX = rawCoords[i * 2];
		const qY = rawCoords[i * 2 + 1];

		coordinates[i * 2] = minLng + (qX / extent) * lngSpan;
		coordinates[i * 2 + 1] = maxLat - (qY / extent) * latSpan;
	}

	const columns = schema?.columns || {};

	function readStringAt(relativeOffset: number): string | null {
		if (relativeOffset === 0xffffffff || relativeOffset >= stringTable.byteLength) {
			return null;
		}

		let end = relativeOffset;
		while (end < stringTable.byteLength && stringTable[end] !== 0) {
			end++;
		}

		if (end === relativeOffset) return null;
		return textDecoder.decode(stringTable.subarray(relativeOffset, end));
	}

	return {
		version,
		geomType,
		featureCount,
		vertexCount,
		totalIndices,
		stride,
		startIndices,
		rawCoords,
		coordinates,
		indices,
		attributes,
		stringTable,
		getUint8: (i: number, col: string) => {
			const def = columns[col];
			return def ? attrView.getUint8(i * stride + def.offset) : 0;
		},
		getUint16: (i: number, col: string) => {
			const def = columns[col];
			return def ? attrView.getUint16(i * stride + def.offset, true) : 0;
		},
		getUint32: (i: number, col: string) => {
			const def = columns[col];
			return def ? attrView.getUint32(i * stride + def.offset, true) : 0;
		},
		getBigUint64: (i: number, col: string) => {
			const def = columns[col];
			return def ? attrView.getBigUint64(i * stride + def.offset, true) : 0n;
		},
		getBigInt64: (i: number, col: string) => {
			const def = columns[col];
			return def ? attrView.getBigInt64(i * stride + def.offset, true) : 0n;
		},
		getBoolean: (i: number, col: string) => {
			const def = columns[col];
			return def ? attrView.getUint8(i * stride + def.offset) !== 0 : false;
		},
		getString: (i: number, col: string) => {
			const def = columns[col];
			if (!def) return null;
			const strOffset = attrView.getUint32(i * stride + def.offset, true);
			return readStringAt(strOffset);
		}
	};
}
