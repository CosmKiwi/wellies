<!-- apps/wellies/src/lib/components/PipeLayer.svelte -->
<script lang="ts">
	import { TileLayer } from '@deck.gl/geo-layers';
	import { PathLayer } from '@deck.gl/layers';
	import { parseSbuf } from '$lib/loaders/sbufLoader';

	let { deckInstance, active = true } = $props();

	$effect(() => {
		if (!deckInstance) return;

		if (!active) {
			deckInstance.setProps({ layers: [] });
			return;
		}

		const tileLayer = new TileLayer({
			id: 'nz-water-pipes-sbuf',
			data: '/tiles/new_zealand_water_pipes/{z}/{x}/{y}.sbuf',
			minZoom: 11,
			maxZoom: 16,
			tileSize: 512,

			getTileData: async (tile) => {
				const { signal } = tile;
				const res = await fetch(tile.url, { signal });
				if (!res.ok) return null;

				const arrayBuffer = await res.arrayBuffer();
				return parseSbuf(arrayBuffer, { x: tile.index.x, y: tile.index.y, z: tile.index.z });
			},

			renderSubLayers: (props) => {
				const { data } = props;
				if (!data) return null;

				return new PathLayer({
					...props,
					id: `${props.id}-paths`,
					data: {
						length: data.featureCount,
						startIndices: data.startIndices,
						attributes: {
							getPath: { value: data.coordinates, size: 2 }
						}
					},
					getColor: [59, 130, 246], // Neutral water blue for combined network
					getWidth: 2,
					widthUnits: 'pixels',
					capRounded: true,
					jointRounded: true,
					pickable: true
				});
			}
		});

		deckInstance.setProps({
			layers: [tileLayer]
		});
	});
</script>
