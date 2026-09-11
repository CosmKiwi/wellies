// apps/wellies/src/lib/loaders/sbufLoader.ts
export interface ParsedSbufTile {
	featureCount: number;
	vertexCount: number;
	startIndices: Uint32Array;
	/** Flat array of [lng, lat, lng, lat, ...] */
	coordinates: Float64Array;
	/** Map feature index to properties or typed attribute view */
	properties: Array<Record<string, any>>;
}

/** Tile boundary helper in WGS84 */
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

export function parseSbuf(
	buffer: ArrayBuffer,
	tileCoord: { x: number; y: number; z: number },
	extent = 4096
): ParsedSbufTile {
	const view = new DataView(buffer);

	// 1. Verify Magic Header
	const magic = String.fromCharCode(
		view.getUint8(0),
		view.getUint8(1),
		view.getUint8(2),
		view.getUint8(3)
	);
	if (magic !== 'SBUF') {
		throw new Error(`Invalid magic header: expected 'SBUF', received '${magic}'`);
	}

	const version = view.getUint16(4, true);
	const featureCount = view.getUint32(6, true);
	const vertexCount = view.getUint32(10, true);

	let offset = 16;

	// 2. Read Path Start Indices (Uint32)
	const startIndices = new Uint32Array(buffer, offset, featureCount);
	offset += featureCount * 4;

	// 3. Read Quantized Coordinates as Signed Int16 to preserve buffer margin offsets (e.g. -64)
	const rawCoords = new Int16Array(buffer, offset, vertexCount * 2);
	offset += vertexCount * 2 * 2;

	// 4. Project Quantized to World Coordinates [lng, lat]
	const { minLng, maxLng, minLat, maxLat } = tileToBBox(tileCoord.x, tileCoord.y, tileCoord.z);
	const lngSpan = maxLng - minLng;
	const latSpan = maxLat - minLat;

	const coordinates = new Float64Array(vertexCount * 2);
	for (let i = 0; i < vertexCount; i++) {
		const qX = rawCoords[i * 2];
		const qY = rawCoords[i * 2 + 1];

		coordinates[i * 2] = minLng + (qX / extent) * lngSpan;
		coordinates[i * 2 + 1] = maxLat - (qY / extent) * latSpan; // Slippy Y is inverted
	}

	return {
		featureCount,
		vertexCount,
		startIndices,
		coordinates,
		properties: [] // Ready for your fixed-stride struct & string heap unpack
	};
}
