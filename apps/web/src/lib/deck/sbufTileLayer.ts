// apps/web/src/lib/deck/sbufTileLayer.ts
import { TileLayer } from '@deck.gl/geo-layers';
import { PathLayer } from '@deck.gl/layers';
import { DataFilterExtension } from '@deck.gl/extensions';
import { parseSbufTile, type TileSchemaDefinition } from '$lib/loaders/sbuf';

export interface TileLayerFilterOptions {
	targetSystemId: number;
	yearRange: [number, number];
	showUnknown: boolean;
	activeMaterialIds: Set<number>;
	color: [number, number, number, number];
}

export function createNewZealandWaterPipeLayer(
	schema: TileSchemaDefinition,
	filters: TileLayerFilterOptions
) {
	return new TileLayer({
		id: 'nz-water-pipes-sbuf',
		data: '/tiles/new_zealand_water_pipes/{z}/{x}/{y}.sbuf',
		minZoom: 11,
		maxZoom: 16,
		tileSize: 512,

		getTileData: async (tile) => {
			if (!tile.url) return null;
			const res = await fetch(tile.url, { signal: tile.signal });
			if (!res.ok) return null;
			const buf = await res.arrayBuffer();
			return parseSbufTile(buf, tile.index.x, tile.index.y, tile.index.z, schema);
		},

		renderSubLayers: (props) => {
			const { data } = props;
			if (!data) return null;

			const { targetSystemId, yearRange, showUnknown, activeMaterialIds } = filters;

			// Construct 3-channel filter buffer for WebGL GPU filtering:
			// Channel 0: System match (1 or 0)
			// Channel 1: Year (or mapped for unknown)
			// Channel 2: Material category match (1 or 0)
			const filterValues = new Float32Array(data.featureCount * 3);

			for (let i = 0; i < data.featureCount; i++) {
				const sys = data.getUint8(i, 'system_type');
				const yr = data.getUint16(i, 'install_year');
				const matCat = data.getUint8(i, 'material_category');

				filterValues[i * 3 + 0] = sys === targetSystemId ? 1 : 0;
				filterValues[i * 3 + 1] = yr === 0 ? (showUnknown ? yearRange[0] : -1) : yr;
				filterValues[i * 3 + 2] =
					activeMaterialIds.size === 0 || activeMaterialIds.has(matCat) ? 1 : 0;
			}

			return new PathLayer({
				...props,
				id: `${props.id}-path`,
				data: {
					length: data.featureCount,
					startIndices: data.startIndices,
					attributes: {
						getPath: { value: data.coordinates, size: 2 },
						getFilterValue: { value: filterValues, size: 3 }
					}
				},
				getColor: filters.color,
				getWidth: 2.2,
				widthUnits: 'pixels',
				capRounded: true,
				jointRounded: true,
				pickable: true,
				autoHighlight: true,

				extensions: [new DataFilterExtension({ filterSize: 3 })],
				filterRange: [
					[1, 1],
					[yearRange[0], yearRange[1]],
					[1, 1]
				]
			});
		},

		updateTriggers: {
			renderSubLayers: [
				filters.targetSystemId,
				filters.yearRange,
				filters.showUnknown,
				filters.activeMaterialIds,
				filters.color
			]
		}
	});
}
