<!-- apps/web/src/lib/components/Map.svelte -->
<script lang="ts">
	import { Deck, FlyToInterpolator, type Layer, type PickingInfo } from '@deck.gl/core';
	import { BitmapLayer, PathLayer, ScatterplotLayer } from '@deck.gl/layers';
	import { TileLayer } from '@deck.gl/geo-layers';
	import {
		DataFilterExtension,
		PathStyleExtension,
		type DataFilterExtensionProps,
		type PathStyleExtensionProps
	} from '@deck.gl/extensions';
	import maplibregl from 'maplibre-gl';
	import 'maplibre-gl/dist/maplibre-gl.css';
	import { CURRENT_YEAR, MAX_INSTALL_YEAR, MIN_INSTALL_YEAR } from '$lib/constants';
	import type { UtilityBinaryData } from '$lib/data-pipeline';
	import {
		getAssetManifestEntry,
		resolveArtifactUrl,
		type WelliesManifest
	} from '$lib/loaders/manifest';
	import { findPartitionGraphEntry, PartitionGraphCache } from '$lib/loaders/graphLoader';
	import {
		indexLoadedTileSegments,
		runCohortSelection,
		runGravityTrace,
		type ActiveNetworkHighlight,
		type CohortOptions
	} from '$lib/loaders/cohortTrace';
	import type { ParsedSbufTile } from '$lib/loaders/sbuf';
	import { SbufPackClient } from '$lib/loaders/sbufpack';
	import {
		loadTileMetadata,
		type TileMetadataContext,
		type TileTaxonomy
	} from '$lib/loaders/tileMetadata';
	import { loadSpatialGridIndex, type SpatialGridIndex } from '$lib/loaders/spatialGrid';
	import type { BasemapStyle } from '$lib/loaders/basemaps';
	import type { ResolvedAddress } from '@cosmkiwi/nz-address-svelte';
	import { Search, MapPin, X, Moon, Satellite } from '@lucide/svelte';
	import MapTooltip, {
		type LeakTooltipData,
		type PipeTooltipData
	} from '$lib/components/MapTooltip.svelte';
	import InspectorPanel from '$lib/components/InspectorPanel.svelte';
	import {
		buildInspectorSnapshot,
		createInspectorSyncChannel,
		type InspectorSyncMessage
	} from '$lib/inspector-sync';
	import { onDestroy, onMount } from 'svelte';

	interface SelectedPipeHighlight {
		path: [number, number][];
		sysId: number;
		matCatId: number;
		yr: number;
		hierId: number;
	}

	type TooltipState =
		| { key: string; x: number; y: number; type: 'leak'; data: LeakTooltipData }
		| {
				key: string;
				x: number;
				y: number;
				type: 'pipe';
				data: PipeTooltipData;
				highlight?: SelectedPipeHighlight;
		  };

	type PinnedTooltipState = TooltipState & {
		anchorCoord: [number, number];
		offsetX: number;
		offsetY: number;
	};

	interface TilePickingInfo extends PickingInfo {
		tile?: { data?: ParsedSbufTile | null };
	}

	interface HierarchyLod {
		minZoom: number;
		width: number;
		dashed: boolean;
	}

	interface TileAttributeCache {
		colorKey: string;
		vertexColors: Uint8Array;
		hierKey: string;
		vertexWidths: Float32Array;
		vertexDashes: Float32Array;
		filterKey: string;
		unknownMidYear: number;
		hasUnknown: boolean;
		vertexFilters: Float32Array;
	}

	interface LeakRow {
		status?: string;
		priority?: string;
		watertype?: string;
	}

	let {
		selectedNetworks = new Set<number>(),
		activeSystems = new Set([1, 2, 3]),
		selectedHierarchies = new Set<number>(),
		selectedMaterialCategories = new Set<number>(),
		yearRange = [MIN_INSTALL_YEAR, MAX_INSTALL_YEAR],
		showUnknown = true,
		showLeaks = true,
		colorMode = 'default',
		taxonomy = null,
		tileManifest = null,
		jobStatusData = null,
		selectedAddress = null,
		basemap = $bindable<BasemapStyle>('dark'),
		linzAerialUrl = null,
		gpuBackend = $bindable<string | null>(null),
		isLocating = $bindable(false),
		isInspectorOpen = $bindable(false),
		hasInspectorSelection = $bindable(false),
		onOpenSearch,
		onClearAddress
	}: {
		selectedNetworks?: Set<number>;
		activeSystems?: Set<number>;
		selectedHierarchies?: Set<number>;
		selectedMaterialCategories?: Set<number>;
		yearRange?: [number, number];
		showUnknown?: boolean;
		showLeaks?: boolean;
		colorMode?: string;
		taxonomy?: TileTaxonomy | null;
		tileManifest?: WelliesManifest | null;
		jobStatusData?: UtilityBinaryData | null;
		selectedAddress?: ResolvedAddress | null;
		basemap?: BasemapStyle;
		linzAerialUrl?: string | null;
		gpuBackend?: string | null;
		isLocating?: boolean;
		isInspectorOpen?: boolean;
		hasInspectorSelection?: boolean;
		onOpenSearch?: () => void;
		onClearAddress?: () => void;
	} = $props();

	let canvas: HTMLCanvasElement;
	let mapContainer: HTMLDivElement;

	let deck: Deck | null = null;
	let map: maplibregl.Map | null = null;

	let tileMeta = $state<TileMetadataContext | null>(null);
	let gridIndex = $state<SpatialGridIndex | null>(null);
	let packClient = $state<SbufPackClient | null>(null);
	let locationError = $state<string | null>(null);
	let locationErrorTimer: ReturnType<typeof setTimeout> | null = null;

	const tileCache = new WeakMap<ParsedSbufTile, TileAttributeCache>();
	const layerTileMap: Record<string, { tile: ParsedSbufTile; z: number }> = {};
	const sublayerToTileKey: Record<string, string> = {};
	const graphCache = new PartitionGraphCache({ maxEntries: 2 });

	let activeHighlight = $state<ActiveNetworkHighlight | null>(null);
	let hoveredCohortSegmentId = $state<number | null>(null);
	let cohortOptions = $state<CohortOptions>({
		sameMaterial: true,
		yearTolerance: 2,
		diameterTolerance: 'any',
		includeLaterals: false
	});
	let isLoadingGraph = $state(false);
	let graphError = $state<string | null>(null);
	let tileLoadVersion = $state(0);
	let inspectorWidth = $state(368);
	let isInspectorResizing = $state(false);
	let syncChannel: BroadcastChannel | null = null;
	let isPopoutOpen = $state(false);

	onDestroy(() => {
		graphCache.clear();
		syncChannel?.close();
		syncChannel = null;
	});

	export function clearNetworkHighlight() {
		activeHighlight = null;
		hoveredCohortSegmentId = null;
		graphError = null;
		pinnedTooltip = null;
	}

	$effect(() => {
		hasInspectorSelection = pinnedTooltip?.type === 'pipe' || activeHighlight !== null;
	});

	let pinnedGraphEntry = $derived.by(() => {
		if (!pinnedTooltip || pinnedTooltip.type !== 'pipe') return null;
		return findPartitionGraphEntry(
			tileManifest,
			pinnedTooltip.data.netId,
			pinnedTooltip.data.sysId
		);
	});

	async function executeCohortSelection(opts: CohortOptions = cohortOptions) {
		if (!pinnedTooltip || pinnedTooltip.type !== 'pipe') return;
		const pipe = pinnedTooltip.data;
		const entry = findPartitionGraphEntry(tileManifest, pipe.netId, pipe.sysId);
		if (!entry || pipe.segmentId <= 0) return;

		isLoadingGraph = true;
		graphError = null;
		try {
			const loaded = await graphCache.getOrLoad(entry);
			// Sort highest-zoom tiles first so sharpest attributes win when indexing
			const sortedTiles = Object.values(layerTileMap)
				.sort((a, b) => b.z - a.z)
				.map((e) => e.tile);
			const segMap = indexLoadedTileSegments(sortedTiles, pipe.netId, pipe.sysId);
			activeHighlight = runCohortSelection(loaded, pipe.segmentId, segMap, opts, {
				segmentId: pipe.segmentId,
				assetId: pipe.assetId,
				materialType: pipe.matTypeId,
				materialCategory: pipe.matCatId,
				materialRaw: pipe.matRaw,
				installYear: pipe.yr,
				networkHierarchy: pipe.hierId,
				diameterMm: pipe.diam,
				lengthM: pipe.lengthM,
				expectedLife: pipe.expectedLife,
				replacementCost: pipe.replacementCost,
				currentValue: pipe.currentValue,
				featureCount: 1
			});
		} catch (err) {
			graphError = err instanceof Error ? err.message : 'Failed to load network graph.';
		} finally {
			isLoadingGraph = false;
		}
	}

	async function executeGravityTrace(direction: 'upstream' | 'downstream') {
		if (!pinnedTooltip || pinnedTooltip.type !== 'pipe') return;
		const pipe = pinnedTooltip.data;
		const entry = findPartitionGraphEntry(tileManifest, pipe.netId, pipe.sysId);
		if (!entry || !entry.directed || pipe.segmentId <= 0) return;

		isLoadingGraph = true;
		graphError = null;
		try {
			const loaded = await graphCache.getOrLoad(entry);
			activeHighlight = runGravityTrace(loaded, pipe.segmentId, direction);
		} catch (err) {
			graphError = err instanceof Error ? err.message : 'Failed to run gravity trace.';
		} finally {
			isLoadingGraph = false;
		}
	}

	function handleChangeCohortOptions(next: CohortOptions) {
		cohortOptions = next;
		if (activeHighlight?.mode === 'cohort') {
			void executeCohortSelection(next);
		}
	}

	function broadcastInspectorState() {
		if (!syncChannel) return;
		const payload = buildInspectorSnapshot({
			pipe: pinnedTooltip?.type === 'pipe' ? pinnedTooltip.data : null,
			highlight: activeHighlight,
			taxonomy,
			hasPartitionGraph: pinnedGraphEntry !== null,
			isDirectedGraph: pinnedGraphEntry?.directed ?? false,
			isLoadingGraph,
			graphError,
			cohortOptions
		});
		syncChannel.postMessage({ type: 'state', payload } satisfies InspectorSyncMessage);
	}

	function handlePopOutInspector() {
		const url = `${window.location.origin}${window.location.pathname}?popout=inspector`;
		const popout = window.open(url, 'wellies-inspector', 'width=440,height=860');
		if (popout) {
			isPopoutOpen = true;
			isInspectorOpen = false;
			popout.focus();
		}
	}

	$effect(() => {
		// Track all inspector state dependencies and push live updates to any popped-out window
		void pinnedTooltip;
		void activeHighlight;
		void taxonomy;
		void pinnedGraphEntry;
		void isLoadingGraph;
		void graphError;
		void cohortOptions;
		broadcastInspectorState();
	});

	let initialViewState = {
		longitude: 174.7762,
		latitude: -41.2865,
		zoom: 12,
		pitch: 0,
		bearing: 0
	};

	let activeZoom = $state(Math.floor(initialViewState.zoom));
	let hoverTooltip = $state<TooltipState | null>(null);
	let pinnedTooltip = $state<PinnedTooltipState | null>(null);
	let isHoveringFeature = $state(false);

	let pickRafId: number | null = null;
	let pendingPointer: { x: number; y: number } | null = null;
	let pickSeq = 0;

	onMount(async () => {
		syncChannel = createInspectorSyncChannel();
		if (syncChannel) {
			syncChannel.onmessage = (event: MessageEvent<InspectorSyncMessage>) => {
				const msg = event.data;
				if (!msg || typeof msg !== 'object') return;
				switch (msg.type) {
					case 'request_state':
						isPopoutOpen = true;
						broadcastInspectorState();
						break;
					case 'select_cohort':
						void executeCohortSelection();
						break;
					case 'trace_upstream':
						void executeGravityTrace('upstream');
						break;
					case 'trace_downstream':
						void executeGravityTrace('downstream');
						break;
					case 'change_cohort_options':
						handleChangeCohortOptions(msg.options);
						break;
					case 'hover_segment':
						hoveredCohortSegmentId = msg.segmentId;
						break;
					case 'clear_selection':
						clearNetworkHighlight();
						break;
					case 'popout_closed':
						isPopoutOpen = false;
						hoveredCohortSegmentId = null;
						break;
				}
			};
		}

		try {
			const entry = await getAssetManifestEntry('new_zealand_water_pipes');
			const pack = new SbufPackClient(resolveArtifactUrl(entry.artifacts.archive));
			const [meta, index] = await Promise.all([
				loadTileMetadata('new_zealand_water_pipes'),
				loadSpatialGridIndex('new_zealand_water_pipes'),
				pack.init()
			]);
			tileMeta = meta;
			gridIndex = index;
			packClient = pack;
		} catch (err) {
			console.error('Failed to load tile metadata, spatial grid index, or sbufpack archive:', err);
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

	let displayConfig = $derived(tileMeta?.display ?? null);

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
		const map: Record<number, HierarchyLod> = {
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
			widthUnits: (displayConfig?.deck_props?.widthUnits || 'pixels') as
				'meters' | 'common' | 'pixels',
			widthMinPixels: displayConfig?.deck_props?.widthMinPixels ?? 1.2,
			capRounded: displayConfig?.deck_props?.capRounded ?? true,
			jointRounded: displayConfig?.deck_props?.jointRounded ?? true,
			highlightColor: displayConfig?.deck_props?.highlightColor || [255, 255, 255, 180]
		};
	});

	function buildOrUpdateTileAttributes(
		data: ParsedSbufTile,
		opts: {
			activeZoom: number;
			colorMode: string;
			colorKey: string;
			hierKey: string;
			filterKey: string;
			unknownMidYear: number;
			showUnknown: boolean;
			isAerial: boolean;
			sysColors: Record<number, [number, number, number, number]>;
			hierMap: Record<number, HierarchyLod>;
		}
	): TileAttributeCache {
		const count = data.featureCount;
		const vCount = data.vertexCount;
		const starts = data.startIndices;

		let cache = tileCache.get(data);
		if (!cache) {
			cache = {
				colorKey: '',
				vertexColors: new Uint8Array(vCount * 4),
				hierKey: '',
				vertexWidths: new Float32Array(vCount),
				vertexDashes: new Float32Array(vCount * 2),
				filterKey: '',
				unknownMidYear: NaN,
				hasUnknown: false,
				vertexFilters: new Float32Array(vCount * 2)
			};
			tileCache.set(data, cache);
		}

		// 1. Rebuild per-vertex colors only when colorMode / palette changes
		if (cache.colorKey !== opts.colorKey) {
			const colors = new Uint8Array(vCount * 4);
			for (let i = 0; i < count; i++) {
				const vStart = starts[i];
				const vEnd = i + 1 < count ? starts[i + 1] : vCount;

				let rgba: [number, number, number, number];
				if (opts.colorMode === 'material') {
					const matCat = data.getUint8(i, 'material_category');
					rgba = MATERIAL_COLORS[matCat] || [148, 163, 184, 210];
				} else if (opts.colorMode === 'age') {
					const yr = data.getUint16(i, 'install_year');
					rgba = getAgeColor(yr);
				} else {
					const sys = data.getUint8(i, 'system_type');
					rgba = opts.sysColors[sys] || [59, 130, 246, 220];
				}

				const alpha = opts.isAerial ? 255 : rgba[3];
				for (let v = vStart; v < vEnd; v++) {
					const idx = v * 4;
					colors[idx] = rgba[0];
					colors[idx + 1] = rgba[1];
					colors[idx + 2] = rgba[2];
					colors[idx + 3] = alpha;
				}
			}
			cache.vertexColors = colors;
			cache.colorKey = opts.colorKey;
		}

		// 2. Rebuild per-vertex widths & dashes only when hierarchy LOD config changes
		if (cache.hierKey !== opts.hierKey) {
			const widths = new Float32Array(vCount);
			const dashes = new Float32Array(vCount * 2);
			for (let i = 0; i < count; i++) {
				const vStart = starts[i];
				const vEnd = i + 1 < count ? starts[i + 1] : vCount;
				const hier = data.getUint8(i, 'network_hierarchy');
				const hierTier = opts.hierMap[hier] ?? { minZoom: 13, width: 2.0, dashed: false };
				const dashLen = hierTier.dashed ? 3 : 0;

				for (let v = vStart; v < vEnd; v++) {
					widths[v] = hierTier.width;
					dashes[v * 2] = dashLen;
					dashes[v * 2 + 1] = dashLen;
				}
			}
			cache.vertexWidths = widths;
			cache.vertexDashes = dashes;
			cache.hierKey = opts.hierKey;
		}

		// 3. Rebuild per-vertex filter values when dimensional filters change,
		//    or refresh unknown-year vertices if showUnknown is active and yearRange moved
		const needsFullFilter = cache.filterKey !== opts.filterKey;
		const needsUnknownRefresh =
			!needsFullFilter &&
			opts.showUnknown &&
			cache.hasUnknown &&
			cache.unknownMidYear !== opts.unknownMidYear;

		if (needsFullFilter) {
			const filters = new Float32Array(vCount * 2);
			let hasUnknown = false;

			for (let i = 0; i < count; i++) {
				const vStart = starts[i];
				const vEnd = i + 1 < count ? starts[i + 1] : vCount;

				const netId = data.getUint8(i, 'network_id');
				const sys = data.getUint8(i, 'system_type');
				const yr = data.getUint16(i, 'install_year');
				const matCat = data.getUint8(i, 'material_category');
				const hier = data.getUint8(i, 'network_hierarchy');

				if (yr === 0) hasUnknown = true;

				const hierTier = opts.hierMap[hier] ?? { minZoom: 13, width: 2.0, dashed: false };
				const isVisible =
					opts.activeZoom >= hierTier.minZoom &&
					(selectedNetworks.size === 0 || selectedNetworks.has(netId)) &&
					activeSystems.has(sys) &&
					(selectedHierarchies.size === 0 || selectedHierarchies.has(hier)) &&
					(selectedMaterialCategories.size === 0 || selectedMaterialCategories.has(matCat)) &&
					(yr !== 0 || opts.showUnknown);

				const ch0 = isVisible ? 1 : 0;
				const ch1 = yr === 0 ? opts.unknownMidYear : yr;

				for (let v = vStart; v < vEnd; v++) {
					filters[v * 2] = ch0;
					filters[v * 2 + 1] = ch1;
				}
			}

			cache.vertexFilters = filters;
			cache.hasUnknown = hasUnknown;
			cache.filterKey = opts.filterKey;
			cache.unknownMidYear = opts.unknownMidYear;
		} else if (needsUnknownRefresh) {
			const filters = new Float32Array(cache.vertexFilters);
			for (let i = 0; i < count; i++) {
				if (data.getUint16(i, 'install_year') !== 0) continue;
				const vStart = starts[i];
				const vEnd = i + 1 < count ? starts[i + 1] : vCount;
				for (let v = vStart; v < vEnd; v++) {
					filters[v * 2 + 1] = opts.unknownMidYear;
				}
			}
			cache.vertexFilters = filters;
			cache.unknownMidYear = opts.unknownMidYear;
		}

		return cache;
	}

	// Fly smoothly to newly selected NZ address
	$effect(() => {
		const addr = selectedAddress;
		if (!addr || !deck) return;
		pinnedTooltip = null;
		hoverTooltip = null;
		deck.setProps({
			initialViewState: {
				longitude: addr.lon,
				latitude: addr.lat,
				zoom: 17,
				pitch: 0,
				bearing: 0,
				transitionDuration: 1200,
				transitionInterpolator: new FlyToInterpolator()
			}
		});
	});

	function showLocationError(message: string) {
		locationError = message;
		if (locationErrorTimer) clearTimeout(locationErrorTimer);
		locationErrorTimer = setTimeout(() => {
			locationError = null;
			locationErrorTimer = null;
		}, 5000);
	}

	export function zoomToLocation() {
		if (!navigator.geolocation) {
			showLocationError('Geolocation is not supported in this browser.');
			return;
		}
		isLocating = true;
		locationError = null;

		navigator.geolocation.getCurrentPosition(
			(pos) => {
				isLocating = false;
				if (deck) {
					deck.setProps({
						initialViewState: {
							longitude: pos.coords.longitude,
							latitude: pos.coords.latitude,
							zoom: 17,
							transitionDuration: 1200,
							transitionInterpolator: new FlyToInterpolator()
						}
					});
				}
			},
			(err) => {
				isLocating = false;
				console.error('Location error:', err);
				if (err.code === 1) {
					showLocationError('Location permission denied.');
				} else if (err.code === 3) {
					showLocationError('Location request timed out. Check OS/network location settings.');
				} else {
					showLocationError('Unable to determine your location.');
				}
			},
			{ enableHighAccuracy: true, timeout: 10000, maximumAge: 60000 }
		);
	}

	function buildTooltipFromPick(
		info: TilePickingInfo | null,
		x: number,
		y: number
	): TooltipState | null {
		if (!info || info.index < 0 || !info.layer) {
			return null;
		}

		const featureKey = `${info.layer.id}:${info.index}`;

		if (info.layer.id === 'job_status' && jobStatusData) {
			const row = jobStatusData.table?.get(info.index) as LeakRow | null | undefined;
			if (row) {
				return {
					key: featureKey,
					x,
					y,
					type: 'leak',
					data: {
						status: row.status || 'Unknown',
						priority: row.priority || 'NORMAL',
						watertype: row.watertype || 'N/A'
					}
				};
			}
		}

		const tileKey = sublayerToTileKey[info.layer.id];
		const sbuf = info.tile?.data ?? (tileKey ? layerTileMap[tileKey]?.tile : undefined);
		if (sbuf) {
			const idx = info.index;
			const sysId = sbuf.getUint8(idx, 'system_type');
			const netId = sbuf.getUint8(idx, 'network_id');
			const hierId = sbuf.getUint8(idx, 'network_hierarchy');
			const matCatId = sbuf.getUint8(idx, 'material_category');
			const matTypeId = sbuf.getUint8(idx, 'material_type');
			const matRaw = sbuf.getString(idx, 'material_raw');
			const assetId = sbuf.getString(idx, 'asset_id');

			const yr = sbuf.getUint16(idx, 'install_year');
			const diam = sbuf.getUint16(idx, 'diameter_mm');
			const lengthM = sbuf.getUint16(idx, 'length_m');
			const currentValue = sbuf.getUint32(idx, 'current_value');
			const replacementCost = sbuf.getUint32(idx, 'replacement_cost');
			const expectedLife = sbuf.getUint8(idx, 'expected_life');
			const segmentId = sbuf.getUint32(idx, 'segment_id');

			let remainingLife: number | null = null;
			if (yr > 0 && expectedLife > 0) {
				remainingLife = yr + expectedLife - CURRENT_YEAR;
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

			const vStart = sbuf.startIndices[idx];
			const vEnd = idx + 1 < sbuf.featureCount ? sbuf.startIndices[idx + 1] : sbuf.vertexCount;
			const path: [number, number][] = [];
			for (let v = vStart; v < vEnd; v++) {
				path.push([sbuf.coordinates[v * 2], sbuf.coordinates[v * 2 + 1]]);
			}

			return {
				key: featureKey,
				x,
				y,
				type: 'pipe',
				data: {
					sysId,
					netId,
					hierId,
					matCatId,
					matTypeId,
					segmentId,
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
				},
				highlight: {
					path,
					sysId,
					matCatId,
					yr,
					hierId
				}
			};
		}

		return null;
	}

	async function runPick(x: number, y: number) {
		if (!deck) return;
		const seq = ++pickSeq;

		try {
			const info = (await deck.pickObjectAsync({ x, y, radius: 6 })) as TilePickingInfo | null;
			if (seq !== pickSeq) return;
			const next = buildTooltipFromPick(info, x, y);
			isHoveringFeature = next !== null;
			if (!pinnedTooltip) {
				hoverTooltip = next;
			}
		} catch {
			// Ignore transient pick errors during device init or teardown
		}
	}

	function handleDeckClick(info: PickingInfo) {
		const picked = buildTooltipFromPick(info as TilePickingInfo, info.x, info.y);
		if (!picked) {
			pinnedTooltip = null;
			hoverTooltip = null;
			activeHighlight = null;
			graphError = null;
			return;
		}

		// Toggle off if clicking the currently pinned feature
		if (pinnedTooltip && pinnedTooltip.key === picked.key) {
			pinnedTooltip = null;
			activeHighlight = null;
			graphError = null;
			return;
		}

		// Switching to a different feature clears any previous cohort/trace
		activeHighlight = null;
		graphError = null;

		// Resolve map-space anchor coordinate so the tooltip pans with the map
		let anchorCoord: [number, number];
		if (info.coordinate && info.coordinate.length >= 2) {
			anchorCoord = [info.coordinate[0], info.coordinate[1]];
		} else if (map) {
			const lngLat = map.unproject([info.x, info.y]);
			anchorCoord = [lngLat.lng, lngLat.lat];
		} else {
			anchorCoord = [initialViewState.longitude, initialViewState.latitude];
		}

		const initialOffsetX =
			typeof window !== 'undefined' && info.x + 340 > window.innerWidth ? -320 : 16;
		const initialOffsetY =
			typeof window !== 'undefined' && info.y + 280 > window.innerHeight ? -260 : 16;

		pinnedTooltip = {
			...picked,
			anchorCoord,
			offsetX: initialOffsetX,
			offsetY: initialOffsetY,
			x: info.x + initialOffsetX,
			y: info.y + initialOffsetY
		};
		hoverTooltip = null;
		if (picked.type === 'pipe' && !isPopoutOpen) {
			isInspectorOpen = true;
		}
	}

	function handleTooltipDrag(dx: number, dy: number) {
		if (!pinnedTooltip) return;
		pinnedTooltip = {
			...pinnedTooltip,
			offsetX: pinnedTooltip.offsetX + dx,
			offsetY: pinnedTooltip.offsetY + dy,
			x: pinnedTooltip.x + dx,
			y: pinnedTooltip.y + dy
		};
	}

	function syncPinnedTooltipPosition() {
		if (!pinnedTooltip || !map) return;
		const projected = map.project(pinnedTooltip.anchorCoord);
		pinnedTooltip = {
			...pinnedTooltip,
			x: projected.x + pinnedTooltip.offsetX,
			y: projected.y + pinnedTooltip.offsetY
		};
	}

	function onPointerMove(e: MouseEvent) {
		if (!deck || !canvas) return;

		const rect = canvas.getBoundingClientRect();
		pendingPointer = { x: e.clientX - rect.left, y: e.clientY - rect.top };

		if (pickRafId === null) {
			pickRafId = requestAnimationFrame(() => {
				pickRafId = null;
				if (pendingPointer) {
					void runPick(pendingPointer.x, pendingPointer.y);
					pendingPointer = null;
				}
			});
		}
	}

	function onPointerLeave() {
		pickSeq += 1;
		pendingPointer = null;
		if (pickRafId !== null) {
			cancelAnimationFrame(pickRafId);
			pickRafId = null;
		}
		isHoveringFeature = false;
		hoverTooltip = null;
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

		const forceWebGL =
			typeof window !== 'undefined' &&
			new URLSearchParams(window.location.search).get('renderer') === 'webgl';

		deck = new Deck({
			canvas,
			...(forceWebGL ? { deviceProps: { type: 'webgl' as const } } : {}),
			onDeviceInitialized: (device) => {
				gpuBackend = device.type;
			},
			initialViewState,
			controller: true,
			touchAction: 'none',
			pickingRadius: 6,
			getCursor: ({ isDragging, isHovering }) =>
				isDragging ? 'grabbing' : isHovering || isHoveringFeature ? 'pointer' : 'grab',
			onClick: handleDeckClick,
			onViewStateChange: ({ viewState, interactionState }) => {
				if (!interactionState?.inTransition) {
					const nextZoom = Math.floor(viewState.zoom);
					if (nextZoom !== activeZoom) {
						activeZoom = nextZoom;
					}
				}
				hoverTooltip = null;
				map?.jumpTo({
					center: [viewState.longitude, viewState.latitude],
					zoom: viewState.zoom,
					bearing: viewState.bearing,
					pitch: viewState.pitch
				});
				syncPinnedTooltipPosition();
			},
			onInteractionStateChange: (interactionState) => {
				if (!interactionState.inTransition && map) {
					const nextZoom = Math.floor(map.getZoom());
					if (nextZoom !== activeZoom) {
						activeZoom = nextZoom;
					}
				}
			},
			layers: []
		});

		const resizeObserver = new ResizeObserver(() => map?.resize());
		resizeObserver.observe(mapContainer);

		return () => {
			if (pickRafId !== null) {
				cancelAnimationFrame(pickRafId);
				pickRafId = null;
			}
			resizeObserver.disconnect();
			deck?.finalize();
			map?.remove();
			deck = null;
			map = null;
		};
	});

	$effect(() => {
		if (!deck) return;

		const activeLayers: Layer[] = [];
		const currentActiveZoom = activeZoom;
		const isAerial = basemap === 'aerial' && Boolean(linzAerialUrl);

		if (isAerial && linzAerialUrl) {
			activeLayers.push(
				new TileLayer<ImageBitmap>({
					id: 'basemap-linz-aerial',
					data: linzAerialUrl,
					minZoom: 0,
					maxZoom: 21,
					tileSize: 256,
					extent: [165, -48, 179.5, -34],
					lodStrategy: 'coverage',
					refinementStrategy: 'best-available',
					pickable: false,
					renderSubLayers: (props) => {
						const { data, ...restProps } = props;
						if (!data) return null;
						const [[west, south], [east, north]] = props.tile.boundingBox;
						return new BitmapLayer(restProps, {
							id: `${props.id}-bitmap`,
							data: undefined,
							image: data,
							bounds: [west, south, east, north],
							opacity: 0.82
						});
					}
				})
			);
		}

		if (tileMeta && gridIndex && packClient) {
			const meta = tileMeta;
			const idx = gridIndex;
			const pack = packClient;
			const sysColors = systemColorMap;
			const hierMap = hierarchyLodMap;
			const dp = deckPropsConfig;

			const netKey = Array.from(selectedNetworks).sort().join(',');
			const sysKey = Array.from(activeSystems).sort().join(',');
			const hierSelKey = Array.from(selectedHierarchies).sort().join(',');
			const matKey = Array.from(selectedMaterialCategories).sort().join(',');

			const colorKey = `${colorMode}|${isAerial ? 'aerial' : 'dark'}|${JSON.stringify(sysColors)}`;
			const hierKey = JSON.stringify(hierMap);
			const filterKey = `${currentActiveZoom}|${netKey}|${sysKey}|${hierSelKey}|${matKey}|${showUnknown}|${hierKey}`;
			const unknownMidYear = (yearRange[0] + yearRange[1]) / 2;

			const hasSelectedPipe = Boolean(
				(pinnedTooltip?.type === 'pipe' && pinnedTooltip.highlight?.path.length) ||
				activeHighlight !== null
			);
			const pipeLayerOpacity = activeHighlight ? 0.22 : hasSelectedPipe ? 0.28 : 1;

			activeLayers.push(
				new TileLayer<ParsedSbufTile | null>({
					id: 'tiles-nz-water-pipes',
					minZoom: pack.minZoom,
					maxZoom: pack.maxZoom,
					tileSize: 512,
					debounceTime: 80,
					opacity: pipeLayerOpacity,
					lodStrategy: 'coverage',
					refinementStrategy: 'best-available',
					pickable: true,
					autoHighlight: true,

					getTileData: async (tile) => {
						const { x, y, z } = tile.index;
						if (idx.hasTile && !idx.hasTile(z, x, y)) return null;
						const parsed = await pack.getTile(z, x, y, meta.schema, tile.signal, 4096);
						if (parsed) {
							// Register tile BEFORE incrementing tileLoadVersion so cohort/trace
							// overlays immediately see newly arrived tiles without waiting for pan/zoom
							layerTileMap[`${z}/${x}/${y}`] = { tile: parsed, z };
							tileLoadVersion += 1;
						}
						return parsed;
					},

					onTileUnload: (tile) => {
						const { x, y, z } = tile.index;
						delete layerTileMap[`${z}/${x}/${y}`];
						delete sublayerToTileKey[`${tile.id}-path`];
					},

					renderSubLayers: (props) => {
						const { data, ...restProps } = props;
						if (!data) return null;

						const attrs = buildOrUpdateTileAttributes(data, {
							activeZoom: currentActiveZoom,
							colorMode,
							colorKey,
							hierKey,
							filterKey,
							unknownMidYear,
							showUnknown,
							isAerial,
							sysColors,
							hierMap
						});

						const layerData = {
							length: data.featureCount,
							startIndices: data.startIndices,
							attributes: {
								getPath: { value: data.coordinates, size: 2 },
								getColor: { value: attrs.vertexColors, size: 4 },
								getWidth: { value: attrs.vertexWidths, size: 1 },
								getDashArray: { value: attrs.vertexDashes, size: 2 },
								getFilterValue: { value: attrs.vertexFilters, size: 2 }
							}
						};

						const pathLayer = new PathLayer<
							unknown,
							DataFilterExtensionProps & PathStyleExtensionProps
						>(restProps, {
							id: `${props.id}-path`,
							data: layerData,
							widthUnits: dp.widthUnits,
							widthScale: isAerial ? 1.25 : 1,
							widthMinPixels: isAerial ? Math.max(dp.widthMinPixels, 1.8) : dp.widthMinPixels,
							capRounded: dp.capRounded,
							jointRounded: dp.jointRounded,
							antialiasing: true,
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
							]
						});

						const { x, y, z } = props.tile.index;
						const tileKey = `${z}/${x}/${y}`;
						layerTileMap[tileKey] = { tile: data, z };
						sublayerToTileKey[pathLayer.id] = tileKey;
						return pathLayer;
					},

					updateTriggers: {
						renderSubLayers: [
							colorKey,
							hierKey,
							filterKey,
							yearRange[0],
							yearRange[1],
							dp,
							pipeLayerOpacity,
							isAerial
						]
					}
				})
			);

			// Highlight overlay for active Connected Cohort or Upstream/Downstream Gravity Trace
			if (activeHighlight && activeHighlight.matchedSegmentIds.size > 0) {
				void tileLoadVersion;
				const matched = activeHighlight.matchedSegmentIds;
				const loadedEntries = Object.values(layerTileMap);
				const targetZ = Math.max(pack.minZoom, Math.min(currentActiveZoom, pack.maxZoom));

				const isBetterZoom = (candZ: number, prevZ: number | undefined): boolean => {
					if (prevZ === undefined) return true;
					const candOk = candZ <= targetZ;
					const prevOk = prevZ <= targetZ;
					if (candOk !== prevOk) return candOk;
					return candOk ? candZ > prevZ : candZ < prevZ;
				};

				// Track the best loaded zoom level per segment_id (preferring highest z <= targetZ)
				// so coarse tiles never ghost alongside crisp tiles and stale zoomed-in cache entries
				// never mask current-zoom tiles after zooming out.
				const bestZBySegment: Record<number, number> = {};
				const seenForZoom = new WeakSet<ParsedSbufTile>();
				for (const entry of loadedEntries) {
					if (seenForZoom.has(entry.tile)) continue;
					seenForZoom.add(entry.tile);
					for (let i = 0; i < entry.tile.featureCount; i++) {
						const segId = entry.tile.getUint32(i, 'segment_id');
						if (!matched.has(segId)) continue;
						if (isBetterZoom(entry.z, bestZBySegment[segId])) {
							bestZBySegment[segId] = entry.z;
						}
					}
				}

				const tracePaths: { path: [number, number][] }[] = [];
				const seenTiles = new WeakSet<ParsedSbufTile>();

				for (const entry of loadedEntries) {
					const tile = entry.tile;
					if (seenTiles.has(tile)) continue;
					seenTiles.add(tile);
					for (let i = 0; i < tile.featureCount; i++) {
						const segId = tile.getUint32(i, 'segment_id');
						if (!matched.has(segId)) continue;
						if (bestZBySegment[segId] !== entry.z) continue;
						const vStart = tile.startIndices[i];
						const vEnd = i + 1 < tile.featureCount ? tile.startIndices[i + 1] : tile.vertexCount;
						const path: [number, number][] = [];
						for (let v = vStart; v < vEnd; v++) {
							path.push([tile.coordinates[v * 2], tile.coordinates[v * 2 + 1]]);
						}
						if (path.length >= 2) tracePaths.push({ path });
					}
				}

				if (tracePaths.length > 0) {
					const [tr, tg, tb]: [number, number, number] =
						activeHighlight.mode === 'upstream'
							? [56, 189, 248] // sky-400
							: activeHighlight.mode === 'downstream'
								? [251, 191, 36] // amber-400
								: [52, 211, 153]; // emerald-400

					activeLayers.push(
						new PathLayer<{ path: [number, number][] }>({
							id: 'network-trace-glow-outer',
							data: tracePaths,
							getPath: (d) => d.path,
							getColor: [tr, tg, tb, 48],
							getWidth: 7,
							widthUnits: 'pixels',
							capRounded: false,
							jointRounded: true,
							antialiasing: true,
							pickable: false
						}),
						new PathLayer<{ path: [number, number][] }>({
							id: 'network-trace-core',
							data: tracePaths,
							getPath: (d) => d.path,
							getColor: [tr, tg, tb, 255],
							getWidth: 3,
							widthUnits: 'pixels',
							capRounded: true,
							jointRounded: true,
							antialiasing: true,
							pickable: false
						})
					);
				}

				// Highlight hovered pipe row from the Connected Pipes tree
				if (hoveredCohortSegmentId !== null) {
					const targetSeg = hoveredCohortSegmentId;
					const bestZ = bestZBySegment[targetSeg];
					if (bestZ !== undefined) {
						const hoverPaths: { path: [number, number][] }[] = [];
						const seenHoverTiles = new WeakSet<ParsedSbufTile>();
						for (const entry of loadedEntries) {
							if (entry.z !== bestZ) continue;
							const tile = entry.tile;
							if (seenHoverTiles.has(tile)) continue;
							seenHoverTiles.add(tile);
							for (let i = 0; i < tile.featureCount; i++) {
								if (tile.getUint32(i, 'segment_id') !== targetSeg) continue;
								const vStart = tile.startIndices[i];
								const vEnd =
									i + 1 < tile.featureCount ? tile.startIndices[i + 1] : tile.vertexCount;
								const path: [number, number][] = [];
								for (let v = vStart; v < vEnd; v++) {
									path.push([tile.coordinates[v * 2], tile.coordinates[v * 2 + 1]]);
								}
								if (path.length >= 2) hoverPaths.push({ path });
							}
						}

						if (hoverPaths.length > 0) {
							activeLayers.push(
								new PathLayer<{ path: [number, number][] }>({
									id: 'hovered-cohort-pipe-glow',
									data: hoverPaths,
									getPath: (d) => d.path,
									getColor: [56, 189, 248, 120],
									getWidth: 12,
									widthUnits: 'pixels',
									capRounded: false,
									jointRounded: true,
									antialiasing: true,
									pickable: false
								}),
								new PathLayer<{ path: [number, number][] }>({
									id: 'hovered-cohort-pipe-core',
									data: hoverPaths,
									getPath: (d) => d.path,
									getColor: [255, 255, 255, 255],
									getWidth: 4.5,
									widthUnits: 'pixels',
									capRounded: true,
									jointRounded: true,
									antialiasing: true,
									pickable: false
								})
							);
						}
					}
				}
			}

			// Multi-stop neon glow for the selected (pinned) pipe in its active color
			if (pinnedTooltip?.type === 'pipe' && pinnedTooltip.highlight?.path.length) {
				const h = pinnedTooltip.highlight;
				let rgba: [number, number, number, number];
				if (colorMode === 'material') {
					rgba = MATERIAL_COLORS[h.matCatId] || [148, 163, 184, 210];
				} else if (colorMode === 'age') {
					rgba = getAgeColor(h.yr);
				} else {
					rgba = sysColors[h.sysId] || [59, 130, 246, 220];
				}
				const [r, g, b] = rgba;
				const baseWidth = hierMap[h.hierId]?.width ?? 2.2;
				const glowData = [{ path: h.path }];

				activeLayers.push(
					new PathLayer<{ path: [number, number][] }>({
						id: 'selected-pipe-glow-outer',
						data: glowData,
						getPath: (d) => d.path,
						getColor: [r, g, b, 55],
						getWidth: baseWidth + 14,
						widthUnits: 'pixels',
						capRounded: true,
						jointRounded: true,
						antialiasing: true,
						pickable: false
					}),
					new PathLayer<{ path: [number, number][] }>({
						id: 'selected-pipe-glow-inner',
						data: glowData,
						getPath: (d) => d.path,
						getColor: [r, g, b, 130],
						getWidth: baseWidth + 7,
						widthUnits: 'pixels',
						capRounded: true,
						jointRounded: true,
						antialiasing: true,
						pickable: false
					}),
					new PathLayer<{ path: [number, number][] }>({
						id: 'selected-pipe-core',
						data: glowData,
						getPath: (d) => d.path,
						getColor: [Math.min(255, r + 95), Math.min(255, g + 95), Math.min(255, b + 95), 255],
						getWidth: baseWidth + 1.5,
						widthUnits: 'pixels',
						capRounded: true,
						jointRounded: true,
						antialiasing: true,
						pickable: false
					})
				);
			}
		}

		if (jobStatusData && showLeaks) {
			const leaks = jobStatusData;
			const activeSystemNames: Record<string, boolean> = {
				'Potable Water': activeSystems.has(1),
				'Storm Water': activeSystems.has(2),
				'Waste Water': activeSystems.has(3)
			};

			activeLayers.push(
				new ScatterplotLayer({
					id: 'job_status',
					data: leaks,
					radiusUnits: 'meters',
					getRadius: 25,
					radiusMinPixels: 4,
					stroked: true,
					getLineColor: [255, 255, 255, 200],
					lineWidthMinPixels: 1,
					pickable: true,
					autoHighlight: true,

					getFillColor: (_object, { index, target }) => {
						const row = leaks.table.get(index) as LeakRow | null | undefined;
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
						return target as [number, number, number, number];
					},

					extensions: [new DataFilterExtension({ filterSize: 1 })],
					getFilterValue: (_object: unknown, { index }: { index: number }) => {
						const row = leaks.table.get(index) as LeakRow | null | undefined;
						const wt = row?.watertype ?? '';
						return activeSystemNames[wt] || wt === 'Not stated' ? 1 : 0;
					},
					filterRange: [1, 1],

					updateTriggers: {
						getFilterValue: [Array.from(activeSystems).sort().join(',')]
					}
				})
			);
		}

		if (selectedAddress) {
			const pinData = [
				{ position: [selectedAddress.lon, selectedAddress.lat] as [number, number] }
			];
			activeLayers.push(
				new ScatterplotLayer<{ position: [number, number] }>({
					id: 'selected-address-halo',
					data: pinData,
					getPosition: (d) => d.position,
					radiusUnits: 'pixels',
					getRadius: 16,
					getFillColor: [59, 130, 246, 65],
					stroked: true,
					getLineColor: [96, 165, 250, 180],
					lineWidthMinPixels: 1.5,
					pickable: false
				}),
				new ScatterplotLayer<{ position: [number, number] }>({
					id: 'selected-address-pin',
					data: pinData,
					getPosition: (d) => d.position,
					radiusUnits: 'pixels',
					getRadius: 6,
					getFillColor: [56, 189, 248, 255],
					stroked: true,
					getLineColor: [255, 255, 255, 255],
					lineWidthMinPixels: 2,
					pickable: false
				})
			);
		}

		deck.setProps({ layers: activeLayers });
	});
</script>

<svelte:window
	onkeydown={(e) => {
		if (e.key === 'Escape') {
			pinnedTooltip = null;
			hoverTooltip = null;
		}
	}}
/>

<div class="relative h-full w-full overflow-hidden bg-slate-950 select-none">
	<div
		bind:this={mapContainer}
		class="pointer-events-none absolute inset-0 h-full w-full transition-opacity duration-200 {basemap ===
			'aerial' && linzAerialUrl
			? 'opacity-0'
			: 'opacity-100'}"
	></div>

	<canvas
		bind:this={canvas}
		onmousemove={onPointerMove}
		onmouseleave={onPointerLeave}
		class="absolute inset-0 h-full w-full touch-none focus:outline-none"
		style="cursor: {isHoveringFeature ? 'pointer' : ''};"
	></canvas>

	{#if hoverTooltip}
		{#if hoverTooltip.type === 'leak'}
			<MapTooltip
				x={hoverTooltip.x}
				y={hoverTooltip.y}
				type="leak"
				data={hoverTooltip.data}
				pinned={false}
			/>
		{:else}
			<MapTooltip
				x={hoverTooltip.x}
				y={hoverTooltip.y}
				type="pipe"
				data={hoverTooltip.data}
				pinned={false}
			/>
		{/if}
	{:else if pinnedTooltip?.type === 'leak'}
		<MapTooltip
			x={pinnedTooltip.x}
			y={pinnedTooltip.y}
			type="leak"
			data={pinnedTooltip.data}
			pinned={true}
			onClose={() => (pinnedTooltip = null)}
			onDrag={handleTooltipDrag}
		/>
	{/if}

	<InspectorPanel
		bind:open={isInspectorOpen}
		bind:width={inspectorWidth}
		bind:isResizing={isInspectorResizing}
		pipe={pinnedTooltip?.type === 'pipe' ? pinnedTooltip.data : null}
		highlight={activeHighlight}
		{taxonomy}
		hasPartitionGraph={pinnedGraphEntry !== null}
		isDirectedGraph={pinnedGraphEntry?.directed ?? false}
		{isLoadingGraph}
		{graphError}
		{cohortOptions}
		onChangeCohortOptions={handleChangeCohortOptions}
		onSelectCohort={() => void executeCohortSelection()}
		onTraceUpstream={() => void executeGravityTrace('upstream')}
		onTraceDownstream={() => void executeGravityTrace('downstream')}
		onClearSelection={clearNetworkHighlight}
		onPopOut={handlePopOutInspector}
		onHoverSegment={(segmentId) => (hoveredCohortSegmentId = segmentId)}
	/>

	{#if locationError}
		<div
			role="alert"
			class="absolute right-6 bottom-28 z-20 flex max-w-xs items-center gap-2 rounded-xl border border-amber-500/40 bg-slate-950/95 px-3.5 py-2 text-xs text-amber-200 shadow-2xl backdrop-blur-xl"
		>
			<span class="flex-1">{locationError}</span>
			<button
				type="button"
				onclick={() => (locationError = null)}
				aria-label="Dismiss location error"
				class="cursor-pointer rounded p-0.5 text-amber-300/70 transition-colors hover:bg-slate-800 hover:text-white"
			>
				<X class="h-3.5 w-3.5" />
			</button>
		</div>
	{/if}

	{#if selectedAddress}
		<div
			class="absolute bottom-28 left-1/2 z-20 flex max-w-[calc(100vw-2rem)] -translate-x-1/2 items-center gap-2 rounded-full border border-blue-500/40 bg-slate-950/90 px-3.5 py-1.5 text-xs text-slate-200 shadow-2xl backdrop-blur-xl sm:bottom-6"
		>
			<MapPin class="h-3.5 w-3.5 shrink-0 text-sky-400" />
			<span class="truncate font-medium">{selectedAddress.fullAddress}</span>
			<button
				type="button"
				onclick={() => onClearAddress?.()}
				aria-label="Clear address marker"
				class="cursor-pointer rounded-full p-0.5 text-slate-400 transition-colors hover:bg-slate-800 hover:text-white"
			>
				<X class="h-3.5 w-3.5" />
			</button>
		</div>
	{/if}

	{#if linzAerialUrl}
		<!-- Mobile Basemap Style Toggle (top-left, clear of bottom sheet & top-right HUD) -->
		<div
			class="absolute top-4 left-4 z-20 flex items-center gap-1 rounded-xl border border-slate-800 bg-slate-950/80 p-1 shadow-2xl backdrop-blur-xl sm:hidden"
			role="group"
			aria-label="Map style"
		>
			<button
				type="button"
				onclick={() => (basemap = 'dark')}
				class={[
					'flex cursor-pointer items-center gap-1 rounded-lg px-2 py-1.5 text-[11px] font-bold transition-all',
					basemap === 'dark'
						? 'bg-slate-800 text-white shadow-sm'
						: 'text-slate-400 hover:text-slate-200'
				]}
				title="Dark basemap"
			>
				<Moon class="h-3.5 w-3.5" />
				<span>Dark</span>
			</button>
			<button
				type="button"
				onclick={() => (basemap = 'aerial')}
				class={[
					'flex cursor-pointer items-center gap-1 rounded-lg px-2 py-1.5 text-[11px] font-bold transition-all',
					basemap === 'aerial'
						? 'bg-blue-600 text-white shadow-sm shadow-blue-500/30'
						: 'text-slate-400 hover:text-slate-200'
				]}
				title="LINZ Aerial Satellite imagery (CC BY 4.0)"
			>
				<Satellite class="h-3.5 w-3.5" />
				<span>Aerial</span>
			</button>
		</div>
	{/if}

	{#if basemap === 'aerial' && linzAerialUrl}
		<div
			class={[
				'absolute bottom-2 z-20 hidden rounded-md border border-slate-800/80 bg-slate-950/75 px-2 py-0.5 text-[10px] text-slate-300 backdrop-blur-md sm:block',
				isInspectorResizing ? '' : 'transition-all duration-200'
			]}
			style="right: {isInspectorOpen ? inspectorWidth + 28 : 24}px;"
		>
			Imagery ©
			<a
				href="https://basemaps.linz.govt.nz/"
				target="_blank"
				rel="noreferrer"
				class="text-sky-400 hover:underline">LINZ</a
			>
			(CC BY 4.0)
		</div>
	{/if}

	<div
		class={[
			'absolute bottom-12 z-20 hidden items-center gap-3 sm:flex',
			isInspectorResizing ? '' : 'transition-all duration-200'
		]}
		style="right: {isInspectorOpen ? inspectorWidth + 28 : 24}px;"
	>
		{#if linzAerialUrl}
			<div
				class="flex items-center gap-1 rounded-full border border-slate-800 bg-slate-900/85 p-1 shadow-2xl backdrop-blur-xl"
				role="group"
				aria-label="Map style"
			>
				<button
					type="button"
					onclick={() => (basemap = 'dark')}
					class={[
						'flex cursor-pointer items-center gap-1.5 rounded-full px-3 py-2 text-xs font-bold transition-all',
						basemap === 'dark'
							? 'bg-slate-800 text-white shadow-sm'
							: 'text-slate-400 hover:text-slate-200'
					]}
					title="Dark vector basemap"
				>
					<Moon class="h-3.5 w-3.5" />
					<span>Dark</span>
				</button>
				<button
					type="button"
					onclick={() => (basemap = 'aerial')}
					class={[
						'flex cursor-pointer items-center gap-1.5 rounded-full px-3 py-2 text-xs font-bold transition-all',
						basemap === 'aerial'
							? 'bg-blue-600 text-white shadow-md shadow-blue-500/30'
							: 'text-slate-400 hover:text-slate-200'
					]}
					title="LINZ Aerial Satellite imagery (CC BY 4.0)"
				>
					<Satellite class="h-3.5 w-3.5" />
					<span>Aerial</span>
				</button>
			</div>
		{/if}

		<button
			type="button"
			onclick={() => onOpenSearch?.()}
			class="cursor-pointer rounded-full border border-slate-800 bg-slate-900/80 p-4 text-blue-400 shadow-2xl backdrop-blur-xl transition-all hover:text-white active:scale-95"
			aria-label="Search NZ address"
			title="Search NZ address (Ctrl+K)"
		>
			<Search class="h-6 w-6" />
		</button>

		<button
			type="button"
			onclick={zoomToLocation}
			class="cursor-pointer rounded-full border border-slate-800 bg-slate-900/80 p-4 text-blue-400 shadow-2xl backdrop-blur-xl transition-all hover:text-white active:scale-95 {isLocating
				? 'animate-pulse text-blue-500'
				: ''}"
			aria-label="Zoom to current location"
			title="Zoom to current location"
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
</div>
