<!-- apps/web/src/routes/+page.svelte -->
<script lang="ts">
	import { onMount } from 'svelte';
	import { SvelteSet } from 'svelte/reactivity';
	import Map from '$lib/components/Map.svelte';
	import ControlPanel from '$lib/components/ControlPanel.svelte';
	import InspectorPanel from '$lib/components/InspectorPanel.svelte';
	import AnalyticsView from '$lib/components/analytics/AnalyticsView.svelte';
	import DisclaimerModal from '$lib/components/DisclaimerModal.svelte';
	import AddressSearchModal from '$lib/components/AddressSearchModal.svelte';
	import type { PipeTooltipData } from '$lib/components/MapTooltip.svelte';
	import type { ResolvedAddress } from '@cosmkiwi/nz-address-svelte';
	import { Map as MapIcon, BarChart3, Info, PanelRight } from '@lucide/svelte';
	import { MAX_INSTALL_YEAR, MIN_INSTALL_YEAR } from '$lib/constants';
	import type { LegacyManifest, UtilityBinaryData } from '$lib/data-pipeline';
	import {
		createInspectorSyncChannel,
		deserializeHighlight,
		type InspectorSyncMessage
	} from '$lib/inspector-sync';
	import type { ActiveNetworkHighlight, CohortOptions } from '$lib/loaders/cohortTrace';
	import { resolveBasemapAvailability, type BasemapStyle } from '$lib/loaders/basemaps';
	import { loadTileManifest, type WelliesManifest } from '$lib/loaders/manifest';
	import { fetchAggregateCube, type SpatialAggregateCube } from '$lib/loaders/sagg';
	import {
		loadTileMetadata,
		type TileMetadataContext,
		type TileTaxonomy
	} from '$lib/loaders/tileMetadata';

	const isInspectorPopout =
		typeof window !== 'undefined' &&
		new URLSearchParams(window.location.search).get('popout') === 'inspector';

	let currentView = $state<'map' | 'analytics'>('map');

	// Standalone pop-out inspector synced state
	let popoutChannel: BroadcastChannel | null = null;
	let popoutConnected = $state(false);
	let popoutPipe = $state<PipeTooltipData | null>(null);
	let popoutHighlight = $state<ActiveNetworkHighlight | null>(null);
	let popoutTaxonomy = $state<TileTaxonomy | null>(null);
	let popoutHasPartitionGraph = $state(false);
	let popoutIsDirectedGraph = $state(false);
	let popoutIsLoadingGraph = $state(false);
	let popoutGraphError = $state<string | null>(null);
	let popoutCohortOptions = $state<CohortOptions>({
		sameMaterial: true,
		yearTolerance: 2,
		diameterTolerance: 'any',
		includeLaterals: false
	});

	function sendPopoutMessage(msg: InspectorSyncMessage) {
		popoutChannel?.postMessage(msg);
	}

	// Filters & Selections with SvelteSet (already reactive without $state)
	let selectedNetworks = new SvelteSet<number>(); // empty = All NZ
	let activeSystems = new SvelteSet<number>([1, 2, 3]); // 1 = Potable, 2 = Storm, 3 = Waste
	let selectedHierarchies = new SvelteSet<number>();
	let selectedMaterialCategories = new SvelteSet<number>();

	let yearRange = $state<[number, number]>([MIN_INSTALL_YEAR, MAX_INSTALL_YEAR]);
	let showUnknown = $state(true);
	const showLeaks = false;
	let colorMode = $state('default');
	let showDisclaimer = $state(false);
	let showAddressSearch = $state(false);
	let selectedAddress = $state<ResolvedAddress | null>(null);
	let basemap = $state<BasemapStyle>('dark');
	let linzAerialUrl = $state<string | null>(null);
	let gpuBackend = $state<string | null>(null);
	let isLocating = $state(false);
	let isInspectorOpen = $state(false);
	let hasInspectorSelection = $state(false);
	let mapRef = $state<Map | null>(null);

	// Throttled install range dedicated to <Map>
	let mapYearRange = $state<[number, number]>([MIN_INSTALL_YEAR, MAX_INSTALL_YEAR]);
	let rafId: number | null = null;

	$effect(() => {
		const current = yearRange;
		if (rafId !== null) cancelAnimationFrame(rafId);
		rafId = requestAnimationFrame(() => {
			mapYearRange = current;
			rafId = null;
		});
		return () => {
			if (rafId !== null) cancelAnimationFrame(rafId);
		};
	});

	const jobStatusData: UtilityBinaryData | null = null;
	const manifestData: LegacyManifest | null = null;
	let extractionDate = $state<string | null>(null);
	let tileManifest = $state<WelliesManifest | null>(null);
	let tileMeta = $state<TileMetadataContext | null>(null);
	let taxonomy = $state<TileTaxonomy | null>(null);
	let cube = $state<SpatialAggregateCube | null>(null);
	let loadError = $state<string | null>(null);

	// Reactive aggregate query for the map panel (single pass over SAGG cube)
	let stats = $derived.by(() => {
		const numBins = MAX_INSTALL_YEAR - MIN_INSTALL_YEAR + 1;
		if (!cube || activeSystems.size === 0) {
			return {
				assetCount: 0,
				totalLengthKm: 0,
				avgRemainingLife: null,
				datedAssetCount: 0,
				datedCoveragePct: 0,
				knownMaterialAssetCount: 0,
				knownMaterialCoveragePct: 0,
				expectedLifeAssetCount: 0,
				expectedLifeCoveragePct: 0,
				pastLifeAssetCount: 0,
				pastLifePct: null,
				earliestInstallDate: null,
				latestInstallDate: null,
				histogram: new Array(numBins).fill(0),
				minYear: MIN_INSTALL_YEAR,
				maxYear: MAX_INSTALL_YEAR
			};
		}

		return cube.query({
			networkIds: selectedNetworks.size > 0 ? selectedNetworks : null,
			systemTypes: activeSystems,
			networkHierarchies: selectedHierarchies.size > 0 ? selectedHierarchies : null,
			materialCategories: selectedMaterialCategories.size > 0 ? selectedMaterialCategories : null,
			yearRange,
			includeUnknown: showUnknown
		});
	});

	onMount(() => {
		if (isInspectorPopout) {
			document.title = 'Pipe Inspector — Wellies';
			popoutChannel = createInspectorSyncChannel();
			if (popoutChannel) {
				popoutChannel.onmessage = (event: MessageEvent<InspectorSyncMessage>) => {
					const msg = event.data;
					if (!msg || msg.type !== 'state') return;
					const s = msg.payload;
					popoutConnected = true;
					popoutPipe = s.pipe;
					popoutHighlight = deserializeHighlight(s.highlight);
					popoutTaxonomy = s.taxonomy;
					popoutHasPartitionGraph = s.hasPartitionGraph;
					popoutIsDirectedGraph = s.isDirectedGraph;
					popoutIsLoadingGraph = s.isLoadingGraph;
					popoutGraphError = s.graphError;
					popoutCohortOptions = s.cohortOptions;
				};
				popoutChannel.postMessage({ type: 'request_state' } satisfies InspectorSyncMessage);
			}
			const handlePageHide = () => {
				popoutChannel?.postMessage({ type: 'popout_closed' } satisfies InspectorSyncMessage);
			};
			window.addEventListener('pagehide', handlePageHide);
			return () => {
				window.removeEventListener('pagehide', handlePageHide);
				handlePageHide();
				popoutChannel?.close();
				popoutChannel = null;
			};
		}

		void (async () => {
			try {
				const [cubeInstance, meta, loadedManifest, basemapAvail] = await Promise.all([
					fetchAggregateCube('new_zealand_water_pipes'),
					loadTileMetadata('new_zealand_water_pipes'),
					loadTileManifest().catch(() => null),
					resolveBasemapAvailability()
				]);
				cube = cubeInstance;
				tileMeta = meta;
				taxonomy = meta.taxonomy;
				tileManifest = loadedManifest;
				extractionDate = loadedManifest?.manifest_updated ?? null;
				linzAerialUrl = basemapAvail.linzAerialUrl;
				if (basemapAvail.linzAerial) {
					try {
						const saved = localStorage.getItem('wellies:basemap');
						if (saved === 'aerial' || saved === 'dark') {
							basemap = saved;
						}
					} catch {
						// Ignore storage errors
					}
				}
				loadError = null;
			} catch (err) {
				console.error('Failed to initialize engine artifacts:', err);
				loadError =
					err instanceof Error ? err.message : 'Unable to load spatial infrastructure data.';
			}
		})();
	});

	$effect(() => {
		if (!linzAerialUrl) return;
		try {
			localStorage.setItem('wellies:basemap', basemap);
		} catch {
			// Ignore storage errors
		}
	});
</script>

<svelte:window
	onkeydown={(e) => {
		if (isInspectorPopout) {
			if (e.key === 'Escape') {
				sendPopoutMessage({ type: 'clear_selection' });
			}
			return;
		}
		if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === 'k') {
			e.preventDefault();
			showAddressSearch = !showAddressSearch;
			return;
		}
		if (e.key === 'Escape') {
			showAddressSearch = false;
			showDisclaimer = false;
			mapRef?.clearNetworkHighlight();
		}
	}}
/>

{#if isInspectorPopout}
	<InspectorPanel
		open={true}
		standalone={true}
		connected={popoutConnected}
		pipe={popoutPipe}
		highlight={popoutHighlight}
		taxonomy={popoutTaxonomy}
		hasPartitionGraph={popoutHasPartitionGraph}
		isDirectedGraph={popoutIsDirectedGraph}
		isLoadingGraph={popoutIsLoadingGraph}
		graphError={popoutGraphError}
		cohortOptions={popoutCohortOptions}
		onChangeCohortOptions={(options) =>
			sendPopoutMessage({ type: 'change_cohort_options', options })}
		onSelectCohort={() => sendPopoutMessage({ type: 'select_cohort' })}
		onTraceUpstream={() => sendPopoutMessage({ type: 'trace_upstream' })}
		onTraceDownstream={() => sendPopoutMessage({ type: 'trace_downstream' })}
		onClearSelection={() => sendPopoutMessage({ type: 'clear_selection' })}
		onHoverSegment={(segmentId) => sendPopoutMessage({ type: 'hover_segment', segmentId })}
	/>
{:else}
	<div class="relative h-[100dvh] w-full overflow-hidden bg-slate-950 font-sans">
		{#if loadError}
			<div
				role="alert"
				class="fixed top-4 left-1/2 z-50 flex max-w-md -translate-x-1/2 items-center gap-3 rounded-xl border border-red-500/40 bg-slate-950/95 px-4 py-3 text-xs text-red-200 shadow-2xl backdrop-blur-xl"
			>
				<span class="flex-1">{loadError}</span>
				<button
					type="button"
					onclick={() => location.reload()}
					class="cursor-pointer rounded-lg bg-red-600/80 px-2.5 py-1 font-bold text-white transition-colors hover:bg-red-500"
				>
					Retry
				</button>
			</div>
		{/if}

		<!-- FLOATING VIEW SWITCHER & MODAL HUD -->
		<div class="absolute top-4 right-4 z-40 flex items-center select-none">
			<div
				class="flex items-center gap-1 rounded-xl border border-slate-800 bg-slate-950/80 p-1 shadow-2xl backdrop-blur-xl"
			>
				<button
					type="button"
					class="flex items-center gap-2 rounded-lg px-2.5 py-1.5 text-xs font-bold transition-all duration-150 sm:px-3 {currentView ===
					'map'
						? 'bg-blue-600 text-white shadow-md shadow-blue-500/30'
						: 'text-slate-400 hover:text-slate-200'}"
					onclick={() => (currentView = 'map')}
					title="Map"
				>
					<MapIcon class="h-4 w-4 shrink-0" />
					<span class="hidden sm:inline">Map</span>
				</button>

				<button
					type="button"
					class="flex items-center gap-2 rounded-lg px-2.5 py-1.5 text-xs font-bold transition-all duration-150 sm:px-3 {currentView ===
					'analytics'
						? 'bg-purple-600 text-white shadow-md shadow-purple-500/30'
						: 'text-slate-400 hover:text-slate-200'}"
					onclick={() => (currentView = 'analytics')}
					title="Analytics"
				>
					<BarChart3 class="h-4 w-4 shrink-0" />
					<span class="hidden sm:inline">Analytics</span>
				</button>

				<div class="mx-0.5 h-4 w-px bg-slate-800"></div>

				<button
					type="button"
					onclick={() => (showDisclaimer = true)}
					class="flex items-center gap-2 rounded-lg px-2.5 py-1.5 text-xs font-bold text-slate-400 transition-all duration-150 hover:bg-slate-800 hover:text-slate-200 sm:px-3"
					aria-label="Info & Disclaimer"
					title="Info"
				>
					<Info class="h-4 w-4 shrink-0" />
					<span class="hidden sm:inline">Info</span>
				</button>

				{#if currentView === 'map'}
					<div class="mx-0.5 h-4 w-px bg-slate-800"></div>
					<button
						type="button"
						onclick={() => (isInspectorOpen = !isInspectorOpen)}
						class={[
							'relative flex cursor-pointer items-center gap-1.5 rounded-lg px-2.5 py-1.5 text-xs font-bold transition-all duration-150',
							isInspectorOpen
								? 'bg-slate-800 text-white'
								: 'text-slate-400 hover:bg-slate-800/70 hover:text-slate-200'
						]}
						aria-label="Toggle Inspector Panel"
						title={isInspectorOpen ? 'Collapse Inspector Panel' : 'Open Inspector Panel'}
					>
						<PanelRight class="h-4 w-4 shrink-0" />
						{#if hasInspectorSelection && !isInspectorOpen}
							<span class="absolute top-1.5 right-1.5 h-2 w-2 rounded-full bg-emerald-400"></span>
						{/if}
					</button>
				{/if}
			</div>
		</div>

		<!-- CONTROL PANEL (Map mode only) -->
		{#if currentView === 'map'}
			<ControlPanel
				{selectedNetworks}
				{activeSystems}
				{selectedHierarchies}
				{selectedMaterialCategories}
				bind:yearRange
				bind:showUnknown
				bind:colorMode
				{stats}
				{taxonomy}
				{tileMeta}
				bind:showDisclaimer
				{isLocating}
				onOpenSearch={() => (showAddressSearch = true)}
				onLocate={() => mapRef?.zoomToLocation()}
			/>
		{/if}

		<!-- MAP VIEWPORT: stays mounted for WebGL -->
		<div class="absolute inset-0 z-0 {currentView === 'map' ? 'block' : 'hidden'}">
			<Map
				bind:this={mapRef}
				{selectedNetworks}
				{activeSystems}
				{selectedHierarchies}
				{selectedMaterialCategories}
				yearRange={mapYearRange}
				{showUnknown}
				{showLeaks}
				{colorMode}
				{taxonomy}
				{tileManifest}
				{jobStatusData}
				{selectedAddress}
				bind:basemap
				{linzAerialUrl}
				bind:gpuBackend
				bind:isLocating
				bind:isInspectorOpen
				bind:hasInspectorSelection
				onOpenSearch={() => (showAddressSearch = true)}
				onClearAddress={() => (selectedAddress = null)}
			/>
		</div>

		<!-- ANALYTICS CANVAS: full-width responsive dashboard -->
		{#if currentView === 'analytics'}
			<div class="relative z-10 h-full w-full overflow-y-auto bg-slate-950/95 p-6 pt-20">
				<AnalyticsView {cube} {taxonomy} {activeSystems} />
			</div>
		{/if}

		<!-- MODALS (top-level z-[100] above ControlPanel & HUD) -->
		<AddressSearchModal
			bind:open={showAddressSearch}
			onSelect={(address) => {
				currentView = 'map';
				selectedAddress = address;
			}}
		/>
		<DisclaimerModal
			bind:open={showDisclaimer}
			{manifestData}
			{tileManifest}
			{cube}
			{taxonomy}
			{extractionDate}
			{gpuBackend}
		/>
	</div>
{/if}
