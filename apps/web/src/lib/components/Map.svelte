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
		selectedNetwork = null,
		activeSystems = new Set([1, 2, 3]), // 1 = Potable, 2 = Stormwater, 3 = Wastewater
		selectedHierarchy = null,
		selectedMaterialCategories = new Set<number>(),
		yearRange = [1870, 2026],
		showUnknown = true,
		showLeaks = true,
		colorMode = 'default',
		isLoading = false,
		jobStatusData
	}: {
		selectedNetwork?: number | null;
		activeSystems?: Set<number>;
		selectedHierarchy?: number | null;
		selectedMaterialCategories?: Set<number>;
		yearRange?: [number, number];
		showUnknown?: boolean;
		showLeaks?: boolean;
		colorMode?: string;
		isLoading?: boolean;
		jobStatusData?: any;
	} = $props();

	let canvas: HTMLCanvasElement;
	let mapContainer: HTMLDivElement;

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

	// System Colors (Default view)
	const SYSTEM_COLORS: Record<number, [number, number, number, number]> = {
		1: [59, 130, 246, 230], // Drinking: Blue
		2: [16, 185, 129, 230], // Storm: Emerald
		3: [168, 85, 247, 230] // Waste: Purple
	};

	// Material Category Colors (Matches ControlPanel styling)
	const MATERIAL_COLORS: Record<number, [number, number, number, number]> = {
		1: [249, 115, 22, 230], // Ceramic / Clay: Orange
		2: [245, 158, 11, 230], // Concrete: Amber
		3: [168, 85, 247, 230], // Metal: Purple
		4: [148, 163, 184, 210], // Other: Slate
		5: [59, 130, 246, 230], // Plastic: Blue
		6: [113, 113, 122, 180] // Unknown: Zinc
	};

	const COLORS: Record<string, [number, number, number, number]> = {
		RED: [239, 68, 68, 200],
		PURPLE: [168, 85, 247, 200],
		YELLOW: [234, 179, 8, 200],
		BLUE: [59, 130, 246, 200],
		GRAY: [100, 116, 139, 150]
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

	// Initialize MapLibre & Deck.gl once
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

	// Reactively construct and update layers
	$effect(() => {
		if (!deck) return;

		const activeLayers = [];

		if (tileMeta) {
			const meta = tileMeta;

			activeLayers.push(
				new TileLayer({
					id: 'tiles-nz-water-pipes',
					data: '/tiles/new_zealand_water_pipes/{z}/{x}/{y}.sbuf',
					minZoom: 11,
					maxZoom: 16,
					tileSize: 512,
					refinementStrategy: 'best-available',

					getTileData: async (tile) => {
						const res = await fetch(tile.url, { signal: tile.signal });
						if (!res.ok) return null;
						const buf = await res.arrayBuffer();
						return parseSbufTile(buf, tile.index.x, tile.index.y, tile.index.z, meta.schema, 4096);
					},

					renderSubLayers: (props) => {
						const { data } = props;
						if (!data) return null;

						const count = data.featureCount;

						// 2-channel DataFilter: [isVisible (0 or 1), install_year]
						const filterValues = new Float32Array(count * 2);
						// Feature-level RGBA colors: 4 bytes per feature
						const featureColors = new Uint8Array(count * 4);

						for (let i = 0; i < count; i++) {
							const netId = data.getUint8(i, 'network_id');
							const sys = data.getUint8(i, 'system_type');
							const yr = data.getUint16(i, 'install_year');
							const matCat = data.getUint8(i, 'material_category');
							const hier = data.getUint8(i, 'network_hierarchy');

							// 1. Strict Visibility Evaluation
							const passesNetwork = selectedNetwork == null || netId === selectedNetwork;
							const passesSystem = activeSystems.has(sys);
							const passesHierarchy = selectedHierarchy == null || hier === selectedHierarchy;
							const passesMaterial =
								selectedMaterialCategories.size === 0 || selectedMaterialCategories.has(matCat);

							const isYearUnknown = yr === 0;
							const passesYear = isYearUnknown
								? showUnknown
								: yr >= yearRange[0] && yr <= yearRange[1];

							const isVisible =
								passesNetwork && passesSystem && passesHierarchy && passesMaterial && passesYear;

							filterValues[i * 2 + 0] = isVisible ? 1 : 0;
							filterValues[i * 2 + 1] = yr;

							// 2. Palette Color Mapping
							let rgba: [number, number, number, number] = [59, 130, 246, 230];

							if (colorMode === 'material') {
								rgba = MATERIAL_COLORS[matCat] || [148, 163, 184, 210];
							} else if (colorMode === 'age') {
								if (yr === 0) {
									rgba = [100, 116, 139, 150];
								} else {
									const t = Math.max(0, Math.min(1, (yr - 1880) / (2026 - 1880)));
									rgba = [
										Math.round((1 - t) * 239 + t * 6),
										Math.round((1 - t) * 68 + t * 182),
										Math.round((1 - t) * 68 + t * 212),
										230
									];
								}
							} else {
								// Default: System Type (Drinking: Blue, Storm: Emerald, Waste: Purple)
								rgba = SYSTEM_COLORS[sys] || [59, 130, 246, 230];
							}

							featureColors[i * 4 + 0] = rgba[0];
							featureColors[i * 4 + 1] = rgba[1];
							featureColors[i * 4 + 2] = rgba[2];
							featureColors[i * 4 + 3] = rgba[3];
						}

						return new PathLayer({
							...props,
							id: `${props.id}-path`,
							data: {
								length: count,
								startIndices: data.startIndices,
								attributes: {
									getPath: { value: data.coordinates, size: 2 }
								}
							},
							// Function accessor automatically broadcasts the feature color to all its vertices
							getColor: (_: any, { index }: { index: number }) => [
								featureColors[index * 4 + 0],
								featureColors[index * 4 + 1],
								featureColors[index * 4 + 2],
								featureColors[index * 4 + 3]
							],
							getFilterValue: (_: any, { index }: { index: number }) => [
								filterValues[index * 2 + 0],
								filterValues[index * 2 + 1]
							],
							getWidth: 2.5,
							widthUnits: 'pixels',
							widthMinPixels: 1.2,
							capRounded: true,
							jointRounded: true,
							pickable: true,
							autoHighlight: true,

							extensions: [new DataFilterExtension({ filterSize: 2 })],
							filterRange: [
								[0.5, 1.5], // isVisible: must be 1
								[-Infinity, Infinity]
							],

							updateTriggers: {
								getColor: [colorMode, Array.from(activeSystems).sort().join(',')],
								getFilterValue: [
									selectedNetwork,
									Array.from(activeSystems).sort().join(','),
									selectedHierarchy,
									Array.from(selectedMaterialCategories).sort().join(','),
									yearRange[0],
									yearRange[1],
									showUnknown
								]
							}
						});
					},

					updateTriggers: {
						renderSubLayers: [
							selectedNetwork,
							Array.from(activeSystems).sort().join(','),
							selectedHierarchy,
							Array.from(selectedMaterialCategories).sort().join(','),
							yearRange[0],
							yearRange[1],
							showUnknown,
							colorMode
						]
					}
				})
			);
		}

		// Layer 2: Job Status (Active Leaks)
		if (jobStatusData && showLeaks) {
			const activeSystemNames = new Set<string>();
			if (activeSystems.has(1)) activeSystemNames.add('Potable Water');
			if (activeSystems.has(2)) activeSystemNames.add('Storm Water');
			if (activeSystems.has(3)) activeSystemNames.add('Waste Water');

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
						return activeSystemNames.has(row?.watertype) || row?.watertype === 'Not stated' ? 1 : 0;
					},
					filterRange: [1, 1],

					updateTriggers: {
						getFilterValue: [Array.from(activeSystems).sort().join(',')]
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
