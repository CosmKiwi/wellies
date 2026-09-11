// apps/web/src/lib/loaders/sbuf.ts
export function parseSbufTile(buffer: ArrayBuffer, x: number, y: number, z: number, extent = 4096) {
	const view = new DataView(buffer);

	const magic = String.fromCharCode(
		view.getUint8(0),
		view.getUint8(1),
		view.getUint8(2),
		view.getUint8(3)
	);
	if (magic !== 'SBUF') throw new Error(`Invalid tile format: ${magic}`);

	const featureCount = view.getUint32(6, true);
	const vertexCount = view.getUint32(10, true);

	let offset = 16;
	// Direct typed view over buffer without slicing/allocating new memory
	const startIndices = new Uint32Array(buffer, offset, featureCount);
	offset += featureCount * 4;

	// Read as Int16Array (matching signed buffer margins from exporter)
	const rawCoords = new Int16Array(buffer, offset, vertexCount * 2);

	const numTiles = 1 << z;
	const coordinates = new Float64Array(vertexCount * 2);

	for (let i = 0; i < vertexCount; i++) {
		const qX = rawCoords[i * 2];
		const qY = rawCoords[i * 2 + 1];

		// True Web Mercator Unproject
		const worldX = (x + qX / extent) / numTiles;
		coordinates[i * 2] = worldX * 360 - 180;

		const worldY = (y + qY / extent) / numTiles;
		const n = Math.PI - 2 * Math.PI * worldY;
		coordinates[i * 2 + 1] = (180 / Math.PI) * Math.atan(0.5 * (Math.exp(n) - Math.exp(-n)));
	}

	return {
		featureCount,
		startIndices,
		coordinates
	};
}
