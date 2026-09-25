<!-- apps/web/src/lib/components/Map.svelte -->
<script lang="ts">
	import { Deck, FlyToInterpolator } from '@deck.gl/core';
	import { PathLayer, ScatterplotLayer } from '@deck.gl/layers';
	import { TileLayer } from '@deck.gl/geo-layers';
	import { DataFilterExtension } from '@deck.gl/extensions';
	import maplibregl from 'maplibre-gl';
	import 'maplibre-gl/dist/maplibre-gl.css';
	import { parseSbufTile } from '$lib/loaders/sbuf';
	import { loadTileMetadata, type TileMetadataContext } from '$lib/loaders/tileMetadata';
	import { onMount } from 'svelte';

	let {
		activeUtility = 'drinking',
		yearRange = [1870, 2026],
		showUnknown = true,
		showLeaks = true,
		colorMode = 'default',
		activeMaterialIds = new Set<number>(),
		isLoading = false,
		jobStatusData
	} = $props();

	let canvas: HTMLCanvasElement;
	let mapContainer: HTMLDivElement;

	// Keep these as standard variables - NOT $state - to prevent effect re-trigger deadlocks
	let deck: Deck | null = null;
	let map: maplibregl.Map | null = null;

	let tileMeta = $state<TileMetadataContext | null>(null);
	let isLocating = $state(false);

	onMount(async () => {
		try {
			tileMeta = await loadTileMetadata('new_zealand_water_pipes');
		} catch (err) {
			console.error('Failed to load tile metadata:', err);
		}
	});

	const UTILITY_COLORS: Record<string, [number, number, number, number]> = {
		waste: [249, 115, 22, 220],
		wastewater: [249, 115, 22, 220],
		drinking: [59, 130, 246, 220],
		potable: [59, 130, 246, 220],
		storm: [34, 197, 94, 220],
		stormwater: [34, 197, 94, 220]
	};

	const COLORS: Record<string, [number, number, number, number]> = {
		RED: [239, 68, 68, 200],
		PURPLE: [168, 85, 247, 200],
		YELLOW: [234, 179, 8, 200],
		BLUE: [59, 130, 246, 200],
		GRAY: [100, 116, 139, 150],
		GREEN: [34, 197, 94, 200],
		ORANGE: [249, 115, 22, 220],
		DARK_RED: [220, 38, 38, 220],
		UNKNOWN: [71, 85, 105, 150]
	};

	let initialViewState = {
		longitude: 174.7762,
		latitude: -41.2865,
		zoom: 12,
		pitch: 0,
		bearing: 0
	};

	function zoomToLocation() {
		if (!navigator.geolocation) return alert('Geolocation not supported');
		isLocating = true;

		navigator.geolocation.getCurrentPosition(
			(pos) => {
				isLocating = false;
				if (deck) {
					deck.setProps({
						initialViewState: {
							longitude: pos.coords.longitude,
							latitude: pos.coords.latitude,
							zoom: 17,
							transitionDuration: 2000,
							transitionInterpolator: new FlyToInterpolator()
						}
					});
				}
			},
			(err) => {
				isLocating = false;
				console.error('Location error:', err);
			},
			{ enableHighAccuracy: true }
		);
	}

	// 1. Initialize MapLibre & Deck.gl once
	$effect(() => {
		if (!canvas || !mapContainer || deck) return;

		map = new maplibregl.Map({
			container: mapContainer,
			style: 'https://basemaps.cartocdn.com/gl/dark-matter-gl-style/style.json',
			interactive: false,
			attributionControl: false,
			center: [initialViewState.longitude, initialViewState.latitude],
			zoom: initialViewState.zoom
		});

		deck = new Deck({
			canvas,
			initialViewState,
			controller: true,
			getTooltip: ({ index, layer }: any) => {
				if (index < 0 || !layer) return null;
				if (layer.id === 'job_status' && jobStatusData) {
					const row = jobStatusData.table?.get(index);
					return {
						html: `<div class="p-2 font-mono text-xs"><b class="text-red-400">ACTIVE LEAK</b><hr class="my-1 opacity-20"/>${row?.status || ''} | Priority: ${row?.priority || 'N/A'}</div>`,
						style: {
							backgroundColor: 'rgba(15, 23, 42, 0.95)',
							color: '#fff',
							borderRadius: '8px',
							border: '1px solid rgba(255,255,255,0.1)'
						}
					};
				}
				return null;
			},
			onViewStateChange: ({ viewState }) => {
				map?.jumpTo({
					center: [viewState.longitude, viewState.latitude],
					zoom: viewState.zoom,
					bearing: viewState.bearing,
					pitch: viewState.pitch
				});
			},
			layers: []
		});

		const resizeObserver = new ResizeObserver(() => map?.resize());
		resizeObserver.observe(mapContainer);

		return () => {
			resizeObserver.disconnect();
			deck?.finalize();
			map?.remove();
			deck = null;
			map = null;
		};
	});

	// 2. Reactively construct and update layers
	$effect(() => {
		if (!deck) return;

		const activeLayers = [];

		// Mount TileLayer once tile metadata is loaded
		if (tileMeta) {
			const targetSystemId = tileMeta.systemMap[activeUtility.toLowerCase()] ?? 1;
			const networkColor = UTILITY_COLORS[activeUtility.toLowerCase()] || [59, 130, 246, 220];
			const meta = tileMeta;

			activeLayers.push(
				new TileLayer({
					id: 'tiles-nz-water-pipes',
					data: '/tiles/new_zealand_water_pipes/{z}/{x}/{y}.sbuf',
					minZoom: 11,
					maxZoom: 16,
					tileSize: 512,
					refinementStrategy: 'best-available', // Prevents tiles from disappearing when zooming past z16

					getTileData: async (tile) => {
						const res = await fetch(tile.url, { signal: tile.signal });
						if (!res.ok) return null;
						const buf = await res.arrayBuffer();
						return parseSbufTile(buf, tile.index.x, tile.index.y, tile.index.z, meta.schema, 4096);
					},

					renderSubLayers: (props) => {
						const { data } = props;
						if (!data) return null;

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
									getPath: { value: data.coordinates, size: 2 }
								}
							},
							getFilterValue: (_: any, { index }: { index: number }) => [
								filterValues[index * 3 + 0],
								filterValues[index * 3 + 1],
								filterValues[index * 3 + 2]
							],
							getColor: networkColor,
							getWidth: 2.2,
							widthUnits: 'pixels',
							capRounded: true,
							jointRounded: true,
							pickable: true,
							autoHighlight: true,

							extensions: [new DataFilterExtension({ filterSize: 3 })],
							filterRange: [
								[0.5, 1.5],
								[yearRange[0], yearRange[1]],
								[0.5, 1.5]
							]
						});
					},

					updateTriggers: {
						renderSubLayers: [
							activeUtility,
							yearRange,
							showUnknown,
							activeMaterialIds,
							targetSystemId
						]
					}
				})
			);
		}

		// Layer 2: Job Status (Leaks)
		if (jobStatusData && showLeaks) {
			const typeMapping: Record<string, string> = {
				drinking: 'Potable Water',
				potable: 'Potable Water',
				waste: 'Waste Water',
				storm: 'Storm Water'
			};

			activeLayers.push(
				new ScatterplotLayer({
					id: 'job_status',
					data: jobStatusData,
					radiusUnits: 'meters',
					getRadius: 25,
					radiusMinPixels: 4,
					stroked: true,
					getLineColor: [255, 255, 255, 200],
					lineWidthMinPixels: 1,
					pickable: true,
					autoHighlight: true,

					getFillColor: (_: any, { index, target }: any) => {
						const row = jobStatusData.table.get(index);
						if (!row) return COLORS.GRAY;
						const p = (row.priority || '').toLowerCase();
						if (p === 'urgent') {
							target[0] = 220;
							target[1] = 38;
							target[2] = 38;
							target[3] = 220;
						} else if (p === 'high') {
							target[0] = 249;
							target[1] = 115;
							target[2] = 22;
							target[3] = 220;
						} else if (p === 'medium') {
							target[0] = 234;
							target[1] = 179;
							target[2] = 8;
							target[3] = 200;
						} else {
							target[0] = 100;
							target[1] = 116;
							target[2] = 139;
							target[3] = 150;
						}
						return target;
					},

					extensions: [new DataFilterExtension({ filterSize: 1 })],
					getFilterValue: (_: any, { index }: any) => {
						const row = jobStatusData.table.get(index);
						const expectedType = typeMapping[activeUtility];
						return row?.watertype === expectedType || row?.watertype === 'Not stated' ? 1 : 0;
					},
					filterRange: [1, 1],

					updateTriggers: {
						getFilterValue: [activeUtility]
					}
				})
			);
		}

		deck.setProps({ layers: activeLayers });
	});
</script>

<div class="relative h-full w-full overflow-hidden bg-slate-900">
	<div bind:this={mapContainer} class="absolute inset-0 h-full w-full"></div>

	<canvas bind:this={canvas} class="absolute inset-0 h-full w-full focus:outline-none"></canvas>

	<div
		class="absolute top-4 right-4 z-20 rounded-md border border-slate-800 bg-slate-950/80 px-3 py-1.5 text-[10px] font-bold tracking-widest text-slate-200 uppercase backdrop-blur-sm"
	>
		{#if !tileMeta}
			<span class="animate-pulse text-orange-400">Loading Metadata...</span>
		{:else if isLoading}
			<span class="animate-pulse text-blue-400">Loading Pipes...</span>
		{:else}
			<span class="text-emerald-400">Tiles Active</span>
		{/if}
	</div>

	<button
		onclick={zoomToLocation}
		class="absolute right-6 bottom-12 z-20 cursor-pointer rounded-full border border-slate-800 bg-slate-900/80 p-4 text-blue-400 shadow-2xl backdrop-blur-xl transition-all hover:text-white active:scale-95 sm:bottom-12 {isLocating
			? 'animate-pulse text-blue-500'
			: ''}"
		aria-label="Zoom to current location"
	>
		<svg
			xmlns="http://www.w3.org/2000/svg"
			width="24"
			height="24"
			viewBox="0 0 24 24"
			fill="none"
			stroke="currentColor"
			stroke-width="2.5"
			stroke-linecap="round"
			stroke-linejoin="round"
		>
			<circle cx="12" cy="12" r="3" />
			<path d="M20 12h2M2 12h2M12 2v2M12 20v2" />
		</svg>
	</button>
</div>
