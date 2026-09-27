<!-- apps/web/src/lib/components/Map.svelte -->
<script lang="ts">
	import { Deck, FlyToInterpolator } from '@deck.gl/core';
	import { PathLayer, ScatterplotLayer } from '@deck.gl/layers';
	import { TileLayer } from '@deck.gl/geo-layers';
	import { DataFilterExtension, PathStyleExtension } from '@deck.gl/extensions';
	import maplibregl from 'maplibre-gl';
	import 'maplibre-gl/dist/maplibre-gl.css';
	import { parseSbufTile } from '$lib/loaders/sbuf';
	import { loadTileMetadata, type TileMetadataContext } from '$lib/loaders/tileMetadata';
	import { loadSpatialGridIndex, type SpatialGridIndex } from '$lib/loaders/spatialGrid';
	import MapTooltip from '$lib/components/MapTooltip.svelte';
	import { onMount } from 'svelte';

	let {
		selectedNetworks = new Set<number>(),
		activeSystems = new Set([1, 2, 3]),
		selectedHierarchies = new Set<number>(),
		selectedMaterialCategories = new Set<number>(),
		yearRange = [1870, 2026],
		showUnknown = true,
		showLeaks = true,
		colorMode = 'default',
		isLoading = false,
		taxonomy = null,
		jobStatusData
	}: {
		selectedNetworks?: Set<number>;
		activeSystems?: Set<number>;
		selectedHierarchies?: Set<number>;
		selectedMaterialCategories?: Set<number>;
		yearRange?: [number, number];
		showUnknown?: boolean;
		showLeaks?: boolean;
		colorMode?: string;
		isLoading?: boolean;
		taxonomy?: any;
		jobStatusData?: any;
	} = $props();

	let canvas: HTMLCanvasElement;
	let mapContainer: HTMLDivElement;

	let deck: Deck | null = null;
	let map: maplibregl.Map | null = null;

	let tileMeta = $state<TileMetadataContext | null>(null);
	let gridIndex = $state<SpatialGridIndex | null>(null);
	let isLocating = $state(false);

	let initialViewState = {
		longitude: 174.7762,
		latitude: -41.2865,
		zoom: 12,
		pitch: 0,
		bearing: 0
	};

	let currentZoom = $state(initialViewState.zoom);

	let tooltip = $state<{
		x: number;
		y: number;
		type: 'pipe' | 'leak';
		data: any;
	} | null>(null);

	onMount(async () => {
		try {
			const [meta, index] = await Promise.all([
				loadTileMetadata('new_zealand_water_pipes'),
				loadSpatialGridIndex('new_zealand_water_pipes')
			]);
			tileMeta = meta;
			gridIndex = index;
		} catch (err) {
			console.error('Failed to load tile metadata or spatial grid index:', err);
		}
	});

	// Default Fallback Color Theme: Infra Dark
	const DEFAULT_SYSTEM_COLORS: Record<number, [number, number, number, number]> = {
		1: [37, 99, 235, 240], // Potable: Cobalt Blue
		2: [168, 85, 247, 240], // Stormwater: Amethyst
		3: [249, 115, 22, 240] // Wastewater: Safety Orange
	};

	const MATERIAL_COLORS: Record<number, [number, number, number, number]> = {
		1: [249, 115, 22, 220],
		2: [245, 158, 11, 220],
		3: [168, 85, 247, 220],
		4: [148, 163, 184, 200],
		5: [59, 130, 246, 220],
		6: [113, 113, 122, 180]
	};

	function getAgeColor(yr: number): [number, number, number, number] {
		if (yr === 0) return [100, 116, 139, 140];
		if (yr < 1920) return [220, 38, 38, 230];
		if (yr < 1950) return [234, 88, 12, 230];
		if (yr < 1975) return [234, 179, 8, 230];
		if (yr < 2000) return [34, 197, 94, 230];
		return [6, 182, 212, 230];
	}

	// Dynamic Display Config Lookups from Compiled Union Metadata
	let displayConfig = $derived((tileMeta as any)?.display || null);

	let systemColorMap = $derived.by(() => {
		const map: Record<number, [number, number, number, number]> = { ...DEFAULT_SYSTEM_COLORS };
		if (displayConfig?.colors?.tiers) {
			for (const tier of displayConfig.colors.tiers) {
				map[tier.value] = tier.color;
			}
		}
		return map;
	});

	let hierarchyLodMap = $derived.by(() => {
		const map: Record<number, { minZoom: number; width: number; dashed: boolean }> = {
			1: { minZoom: 6, width: 3.5, dashed: false },
			2: { minZoom: 8, width: 2.2, dashed: false },
			3: { minZoom: 14, width: 1.4, dashed: true },
			4: { minZoom: 12, width: 2.0, dashed: false },
			5: { minZoom: 12, width: 2.8, dashed: false },
			6: { minZoom: 14, width: 1.2, dashed: false }
		};

		if (displayConfig?.lod_tiers) {
			for (const tier of displayConfig.lod_tiers) {
				map[tier.value] = {
					minZoom: tier.min_zoom ?? 13,
					width: tier.width ?? 2.0,
					dashed: tier.style === 'dashed'
				};
			}
		}
		return map;
	});

	let deckPropsConfig = $derived.by(() => {
		return {
			widthUnits: displayConfig?.deck_props?.widthUnits || 'pixels',
			widthMinPixels: displayConfig?.deck_props?.widthMinPixels ?? 1.2,
			capRounded: displayConfig?.deck_props?.capRounded ?? true,
			jointRounded: displayConfig?.deck_props?.jointRounded ?? true,
			highlightColor: displayConfig?.deck_props?.highlightColor || [255, 255, 255, 180]
		};
	});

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

	function onPointerMove(e: MouseEvent) {
		if (!deck || !canvas) return;

		const rect = canvas.getBoundingClientRect();
		const x = e.clientX - rect.left;
		const y = e.clientY - rect.top;

		const info = deck.pickObject({ x, y, radius: 4 });

		if (!info || info.index < 0 || !info.layer) {
			if (tooltip) tooltip = null;
			return;
		}

		if (info.layer.id === 'job_status' && jobStatusData) {
			const row = jobStatusData.table?.get(info.index);
			if (row) {
				tooltip = {
					x,
					y,
					type: 'leak',
					data: {
						status: row.status || 'Unknown',
						priority: row.priority || 'NORMAL',
						watertype: row.watertype || 'N/A'
					}
				};
				return;
			}
		}

		const sbuf = (info as any).tile?.data || (info.layer.props as any)?._sbuf;
		if (sbuf && typeof sbuf.getUint8 === 'function') {
			const idx = info.index;
			const sysId = sbuf.getUint8(idx, 'system_type');
			const netId = sbuf.getUint8(idx, 'network_id');
			const hierId = sbuf.getUint8(idx, 'network_hierarchy');
			const matCatId = sbuf.getUint8(idx, 'material_category');
			const matTypeId = sbuf.getUint8(idx, 'material_type');
			const matRaw =
				typeof sbuf.getString === 'function' ? sbuf.getString(idx, 'material_raw') : null;
			const assetId = typeof sbuf.getString === 'function' ? sbuf.getString(idx, 'asset_id') : null;

			const yr = sbuf.getUint16(idx, 'install_year');
			const diam = sbuf.getUint16(idx, 'diameter_mm');
			const lengthM = sbuf.getUint16(idx, 'length_m');
			const currentValue = sbuf.getUint32(idx, 'current_value');
			const replacementCost = sbuf.getUint32(idx, 'replacement_cost');
			const expectedLife = sbuf.getUint8(idx, 'expected_life');

			let remainingLife: number | null = null;
			if (yr > 0 && expectedLife > 0) {
				remainingLife = yr + expectedLife - 2026;
			}

			const sysName =
				taxonomy?.system_type?.[sysId]?.label ||
				(sysId === 1
					? 'Potable'
					: sysId === 2
						? 'Stormwater'
						: sysId === 3
							? 'Wastewater'
							: 'Pipe');
			const netName = taxonomy?.network_id?.[netId]?.label || 'Local Network';
			const hierName = taxonomy?.network_hierarchy?.[hierId]?.label || 'General Network';
			const matCatName = taxonomy?.material_category?.[matCatId]?.label || 'Unknown';
			const matTypeName = taxonomy?.material_type?.[matTypeId]?.label || null;

			tooltip = {
				x,
				y,
				type: 'pipe',
				data: {
					sysId,
					sysName,
					netName,
					hierName,
					matCatName,
					matTypeName,
					matRaw,
					yr,
					diam,
					lengthM,
					currentValue,
					replacementCost,
					expectedLife,
					remainingLife,
					assetId
				}
			};
			return;
		}

		tooltip = null;
	}

	function onPointerLeave() {
		tooltip = null;
	}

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
			onViewStateChange: ({ viewState }) => {
				currentZoom = viewState.zoom;
				tooltip = null;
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

	$effect(() => {
		if (!deck) return;

		const activeLayers = [];
		const activeZoom = Math.floor(currentZoom);

		if (tileMeta && gridIndex) {
			const meta = tileMeta;
			const idx = gridIndex;
			const sysColors = systemColorMap;
			const hierMap = hierarchyLodMap;
			const dp = deckPropsConfig;

			activeLayers.push(
				new TileLayer({
					id: 'tiles-nz-water-pipes',
					data: '/tiles/new_zealand_water_pipes/{z}/{x}/{y}.sbuf',
					minZoom: Math.min(6, idx.minZoom),
					maxZoom: idx.maxZoom,
					tileSize: 512,
					refinementStrategy: 'best-available',
					pickable: true,
					autoHighlight: true,

					extensions: [new DataFilterExtension({ filterSize: 2 })],
					filterRange: [
						[0.5, 1.5],
						[yearRange[0], yearRange[1]]
					],

					getTileData: async (tile) => {
						const { x, y, z } = tile.index;
						if (idx.hasTile && !idx.hasTile(z, x, y)) return null;

						if (!tile.url) return null;
						const res = await fetch(tile.url, { signal: tile.signal });
						if (!res.ok || res.status === 204) return null;
						const buf = await res.arrayBuffer();
						return parseSbufTile(buf, x, y, z, meta.schema, 4096);
					},

					renderSubLayers: (props: any) => {
						const { data } = props;
						if (!data) return null;

						const count = data.featureCount;

						const filterValues = new Float32Array(count * 2);
						const featureColors = new Uint8Array(count * 4);
						const featureWidths = new Float32Array(count);
						const featureDashPatterns = new Uint8Array(count * 2);

						for (let i = 0; i < count; i++) {
							const netId = data.getUint8(i, 'network_id');
							const sys = data.getUint8(i, 'system_type');
							const yr = data.getUint16(i, 'install_year');
							const matCat = data.getUint8(i, 'material_category');
							const hier = data.getUint8(i, 'network_hierarchy');

							// Hierarchy LOD lookup based on live viewport zoom
							const hierTier = hierMap[hier] ?? { minZoom: 13, width: 2.0, dashed: false };
							const passesZoomHierarchy = activeZoom >= hierTier.minZoom;

							const passesNetwork = selectedNetworks.size === 0 || selectedNetworks.has(netId);
							const passesSystem = activeSystems.has(sys);
							const passesHierarchy =
								selectedHierarchies.size === 0 || selectedHierarchies.has(hier);
							const passesMaterial =
								selectedMaterialCategories.size === 0 || selectedMaterialCategories.has(matCat);
							const passesUnknown = yr !== 0 || showUnknown;

							const isVisible =
								passesZoomHierarchy &&
								passesNetwork &&
								passesSystem &&
								passesHierarchy &&
								passesMaterial &&
								passesUnknown;

							filterValues[i * 2 + 0] = isVisible ? 1 : 0;
							filterValues[i * 2 + 1] = yr === 0 ? (yearRange[0] + yearRange[1]) / 2 : yr;

							// Color resolution: Material/Age override System colors
							let rgba: [number, number, number, number];
							if (colorMode === 'material') {
								rgba = MATERIAL_COLORS[matCat] || [148, 163, 184, 210];
							} else if (colorMode === 'age') {
								rgba = getAgeColor(yr);
							} else {
								rgba = sysColors[sys] || [59, 130, 246, 220];
							}

							featureColors[i * 4 + 0] = rgba[0];
							featureColors[i * 4 + 1] = rgba[1];
							featureColors[i * 4 + 2] = rgba[2];
							featureColors[i * 4 + 3] = rgba[3];

							// Stroke width & dash style
							featureWidths[i] = hierTier.width;
							if (hierTier.dashed) {
								featureDashPatterns[i * 2 + 0] = 3;
								featureDashPatterns[i * 2 + 1] = 3;
							} else {
								featureDashPatterns[i * 2 + 0] = 0;
								featureDashPatterns[i * 2 + 1] = 0;
							}
						}

						return new PathLayer(props, {
							id: `${props.id}-path`,
							_sbuf: data,
							data: {
								length: count,
								startIndices: data.startIndices,
								attributes: {
									getPath: { value: data.coordinates, size: 2 }
								}
							},
							getColor: (_: any, { index }: { index: number }) => [
								featureColors[index * 4 + 0],
								featureColors[index * 4 + 1],
								featureColors[index * 4 + 2],
								featureColors[index * 4 + 3]
							],
							getWidth: (_: any, { index }: { index: number }) => featureWidths[index],
							getDashArray: (_: any, { index }: { index: number }) => [
								featureDashPatterns[index * 2 + 0],
								featureDashPatterns[index * 2 + 1]
							],
							getFilterValue: (_: any, { index }: { index: number }) => [
								filterValues[index * 2 + 0],
								filterValues[index * 2 + 1]
							],

							widthUnits: dp.widthUnits,
							widthMinPixels: dp.widthMinPixels,
							capRounded: dp.capRounded,
							jointRounded: dp.jointRounded,
							pickable: true,
							autoHighlight: true,
							highlightColor: dp.highlightColor,

							dashJustified: true,
							extensions: [
								new DataFilterExtension({ filterSize: 2 }),
								new PathStyleExtension({ dash: true })
							],
							filterRange: [
								[0.5, 1.5],
								[yearRange[0], yearRange[1]]
							],

							updateTriggers: {
								getColor: [colorMode, Array.from(activeSystems).sort().join(','), sysColors],
								getWidth: [hierMap],
								getDashArray: [hierMap],
								getFilterValue: [
									activeZoom,
									Array.from(selectedNetworks).sort().join(','),
									Array.from(activeSystems).sort().join(','),
									Array.from(selectedHierarchies).sort().join(','),
									Array.from(selectedMaterialCategories).sort().join(','),
									showUnknown,
									hierMap
								]
							}
						} as any);
					},

					updateTriggers: {
						renderSubLayers: [
							activeZoom,
							Array.from(selectedNetworks).sort().join(','),
							Array.from(activeSystems).sort().join(','),
							Array.from(selectedHierarchies).sort().join(','),
							Array.from(selectedMaterialCategories).sort().join(','),
							showUnknown,
							colorMode,
							yearRange[0],
							yearRange[1],
							sysColors,
							hierMap,
							dp
						]
					}
				})
			);
		}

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
						if (!row) return [100, 116, 139, 150];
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

<div class="relative h-full w-full overflow-hidden bg-slate-900 select-none">
	<div bind:this={mapContainer} class="pointer-events-none absolute inset-0 h-full w-full"></div>

	<canvas
		bind:this={canvas}
		onmousemove={onPointerMove}
		onmouseleave={onPointerLeave}
		class="absolute inset-0 h-full w-full focus:outline-none"
	></canvas>

	{#if tooltip}
		<MapTooltip x={tooltip.x} y={tooltip.y} type={tooltip.type} data={tooltip.data} />
	{/if}

	<div
		class="absolute top-4 right-4 z-20 rounded-md border border-slate-800 bg-slate-950/80 px-3 py-1.5 text-[10px] font-bold tracking-widest text-slate-200 uppercase backdrop-blur-sm"
	>
		{#if !tileMeta || !gridIndex}
			<span class="animate-pulse text-orange-400">Loading Grid & Metadata...</span>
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
