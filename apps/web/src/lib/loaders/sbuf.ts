// apps/web/src/lib/loaders/sbuf.ts

export interface TileSchemaDefinition {
	stride: number;
	columns: Record<
		string,
		{
			type: string;
			offset: number;
			size: number;
		}
	>;
}

export interface ParsedSbufTile {
	featureCount: number;
	vertexCount: number;
	startIndices: Uint32Array;
	coordinates: Float64Array;
	getUint8: (featureIndex: number, colName: string) => number;
	getUint16: (featureIndex: number, colName: string) => number;
	getUint32: (featureIndex: number, colName: string) => number;
	getString: (featureIndex: number, colName: string) => string | null;
}

function tileToBBox(x: number, y: number, z: number) {
	const n = Math.PI - (2 * Math.PI * y) / Math.pow(2, z);
	const minLng = (x / Math.pow(2, z)) * 360 - 180;
	const maxLng = ((x + 1) / Math.pow(2, z)) * 360 - 180;
	const maxLat =
		(180 / Math.PI) *
		Math.atan(
			0.5 *
				(Math.exp(Math.PI - (2 * Math.PI * y) / Math.pow(2, z)) -
					Math.exp(-Math.PI + (2 * Math.PI * y) / Math.pow(2, z)))
		);
	const minLat =
		(180 / Math.PI) *
		Math.atan(
			0.5 *
				(Math.exp(Math.PI - (2 * Math.PI * (y + 1)) / Math.pow(2, z)) -
					Math.exp(-Math.PI + (2 * Math.PI * (y + 1)) / Math.pow(2, z)))
		);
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
	const view = new DataView(buffer);
	const bytes = new Uint8Array(buffer);
	const textDecoder = new TextDecoder('utf-8');

	const magic = String.fromCharCode(
		view.getUint8(0),
		view.getUint8(1),
		view.getUint8(2),
		view.getUint8(3)
	);
	if (magic !== 'SBUF') throw new Error(`Invalid tile format: ${magic}`);

	const featureCount = view.getUint32(6, true);
	const vertexCount = view.getUint32(10, true);
	const stride = view.getUint16(14, true) || schema?.stride || 31;

	let offset = 16;

	// Start Indices Table
	const startIndices = new Uint32Array(buffer.slice(offset, offset + featureCount * 4));
	offset += featureCount * 4;

	// Raw Coordinates
	const rawCoords = new Int16Array(buffer.slice(offset, offset + vertexCount * 2 * 2));
	offset += vertexCount * 2 * 2;

	// Properties Offset
	const propertiesOffset = offset;

	// String Table Offset
	const stringTableOffset = propertiesOffset + featureCount * stride;

	// Coordinates to Lng/Lat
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
		if (relativeOffset === 0xffffffff || relativeOffset >= buffer.byteLength - stringTableOffset) {
			return null;
		}

		const absStart = stringTableOffset + relativeOffset;
		if (absStart >= buffer.byteLength) return null;

		let end = absStart;
		while (end < buffer.byteLength && bytes[end] !== 0) {
			end++;
		}

		if (end === absStart) return null;
		return textDecoder.decode(bytes.subarray(absStart, end));
	}

	return {
		featureCount,
		vertexCount,
		startIndices,
		coordinates,
		getUint8: (i: number, col: string) => {
			const def = columns[col];
			return def ? view.getUint8(propertiesOffset + i * stride + def.offset) : 0;
		},
		getUint16: (i: number, col: string) => {
			const def = columns[col];
			return def ? view.getUint16(propertiesOffset + i * stride + def.offset, true) : 0;
		},
		getUint32: (i: number, col: string) => {
			const def = columns[col];
			return def ? view.getUint32(propertiesOffset + i * stride + def.offset, true) : 0;
		},
		getString: (i: number, col: string) => {
			const def = columns[col];
			if (!def) return null;
			const strOffset = view.getUint32(propertiesOffset + i * stride + def.offset, true);
			return readStringAt(strOffset);
		}
	};
}
