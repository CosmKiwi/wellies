// apps/web/src/lib/deck/sbufTileLayer.ts
import { TileLayer } from '@deck.gl/geo-layers';
import { PathLayer } from '@deck.gl/layers';

/** Web Mercator tile bounding box converter */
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

export function parseSbufTile(buffer: ArrayBuffer, x: number, y: number, z: number, extent = 4096) {
	const view = new DataView(buffer);

	// Header verification
	const magic = String.fromCharCode(
		view.getUint8(0),
		view.getUint8(1),
		view.getUint8(2),
		view.getUint8(3)
	);
	if (magic !== 'SBUF') throw new Error(`Expected SBUF tile, got ${magic}`);

	const featureCount = view.getUint32(6, true);
	const vertexCount = view.getUint32(10, true);

	let offset = 16;
	const startIndices = new Uint32Array(buffer.slice(offset, offset + featureCount * 4));
	offset += featureCount * 4;

	// Int16Array preserves negative buffer overflows across tile boundaries
	const rawCoords = new Int16Array(buffer.slice(offset, offset + vertexCount * 2 * 2));

	// Project quantized coordinates into WGS84 coordinates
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

	return {
		featureCount,
		startIndices,
		coordinates
	};
}

export function createNewZealandWaterPipeLayer() {
	return new TileLayer({
		id: 'nz-water-pipes-sbuf',
		data: '/tiles/new_zealand_water_pipes/{z}/{x}/{y}.sbuf',
		minZoom: 11,
		maxZoom: 16,
		tileSize: 512,

		getTileData: async (tile) => {
			const res = await fetch(tile.url, { signal: tile.signal });
			if (!res.ok) return null;
			const buf = await res.arrayBuffer();
			return parseSbufTile(buf, tile.index.x, tile.index.y, tile.index.z);
		},

		renderSubLayers: (props) => {
			const { data } = props;
			if (!data) return null;

			return new PathLayer({
				...props,
				id: `${props.id}-path`,
				data: {
					length: data.featureCount,
					startIndices: data.startIndices,
					attributes: {
						getPath: { value: data.coordinates, size: 2 }
					}
				},
				getColor: [59, 130, 246], // Deep Sky Blue (combined network)
				getWidth: 2,
				widthUnits: 'pixels',
				capRounded: true,
				jointRounded: true,
				pickable: true
			});
		}
	});
}
