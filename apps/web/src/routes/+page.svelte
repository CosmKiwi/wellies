<!-- apps/web/src/routes/+page.svelte -->
<script lang="ts">
	import { onMount } from 'svelte';
	import Map from '$lib/components/Map.svelte';
	import ControlPanel from '$lib/components/ControlPanel.svelte';
	import { fetchUtilityData, getManifest } from '$lib/data-pipeline';
	import { fetchAggregateCube, type SpatialAggregateCube } from '$lib/loaders/sagg';

	// Filters & Selections (Fully numeric & aligned to taxonomy.json)
	let selectedNetwork = $state<number | null>(null); // null = "All New Zealand"
	let activeSystems = $state<Set<number>>(new Set([1, 2, 3])); // 1 = Potable, 2 = Stormwater, 3 = Wastewater
	let selectedHierarchy = $state<number | null>(null); // null = "All Hierarchies"
	let selectedMaterialCategories = $state<Set<number>>(new Set()); // empty = All Categories

	let yearRange = $state<[number, number]>([1870, 2026]);
	let showUnknown = $state(true);
	let showLeaks = $state(true);
	let colorMode = $state('default');
	let showDisclaimer = $state(false);

	// Ancillary Data
	let jobStatusData = $state<any>(null);
	let manifestData = $state<any>(null);
	let taxonomy = $state<any>(null);

	// OLAP Aggregate Cube
	let cube = $state<SpatialAggregateCube | null>(null);
	let isCubeLoading = $state(true);

	// Reactive aggregation query accumulating results across all active systems
	let stats = $derived.by(() => {
		if (!cube || activeSystems.size === 0) {
			return {
				assetCount: 0,
				totalLengthKm: 0,
				avgRemainingLife: null,
				histogram: []
			};
		}

		let totalAssets = 0;
		let totalKm = 0;
		const numBins = 2026 - 1870 + 1;
		const combinedHistogram = new Array(numBins).fill(0);

		for (const sysId of activeSystems) {
			const res = cube.query({
				networkId: selectedNetwork,
				systemType: sysId,
				networkHierarchy: selectedHierarchy,
				materialCategories: selectedMaterialCategories.size > 0 ? selectedMaterialCategories : null,
				yearRange,
				includeUnknown: showUnknown
			});

			totalAssets += res.assetCount;
			totalKm += res.totalLengthKm;

			for (let i = 0; i < numBins; i++) {
				combinedHistogram[i] += res.histogram[i] || 0;
			}
		}

		return {
			assetCount: totalAssets,
			totalLengthKm: Number(totalKm.toFixed(1)),
			avgRemainingLife: null,
			histogram: combinedHistogram
		};
	});

	// Fetch Manifest & Leaks
	$effect(() => {
		getManifest().then((data) => (manifestData = data));
		fetchUtilityData('job_status', true).then((data) => (jobStatusData = data));
	});

	onMount(async () => {
		isCubeLoading = true;
		try {
			const [cubeInstance, taxRes] = await Promise.all([
				fetchAggregateCube('new_zealand_water_pipes'),
				fetch('/tiles/new_zealand_water_pipes/taxonomy.json').catch(() => null)
			]);

			cube = cubeInstance;
			if (taxRes && taxRes.ok) {
				taxonomy = await taxRes.json();
			}
		} catch (err) {
			console.error('Failed to initialize engine artifacts:', err);
		} finally {
			isCubeLoading = false;
		}
	});
</script>

<svelte:window onkeydown={(e) => e.key === 'Escape' && (showDisclaimer = false)} />

<div class="relative h-[100dvh] w-full overflow-hidden bg-slate-950">
	<ControlPanel
		bind:selectedNetwork
		bind:activeSystems
		bind:selectedHierarchy
		bind:selectedMaterialCategories
		bind:yearRange
		bind:showUnknown
		bind:showLeaks
		bind:colorMode
		{stats}
		{taxonomy}
		isLoading={isCubeLoading}
		bind:showDisclaimer
	/>

	<main class="absolute inset-0 z-0">
		<Map
			{selectedNetwork}
			{activeSystems}
			{selectedHierarchy}
			{selectedMaterialCategories}
			{yearRange}
			{showUnknown}
			{showLeaks}
			{colorMode}
			{jobStatusData}
		/>
	</main>

	{#if showDisclaimer}
		<div
			class="fixed inset-0 z-[100] flex items-center justify-center bg-slate-950/90 p-4 backdrop-blur-md"
			onclick={(e) => {
				if (e.target === e.currentTarget) showDisclaimer = false;
			}}
		>
			<div
				class="flex max-h-[90vh] w-full max-w-lg flex-col overflow-hidden rounded-2xl border border-slate-800 bg-slate-900 shadow-2xl"
			>
				<div class="p-8 pb-4">
					<h2 class="text-3xl font-black tracking-tighter text-blue-500 uppercase italic">
						About Wellies
					</h2>
				</div>

				<div class="hide-scroll flex-1 space-y-6 overflow-y-auto p-8 pt-0">
					<section class="space-y-4 leading-relaxed text-slate-300">
						<p>
							<strong class="text-white">Wellies</strong> is an independent, open-source tool designed
							to visualize the water infrastructure of New Zealand. It provides a historical and spatial
							overview of networks using publicly available data.
						</p>

						<div class="space-y-3 rounded-r-lg border-l-4 border-red-600 bg-red-500/10 p-5">
							<h3 class="text-xs font-bold tracking-widest text-red-500 uppercase">
								Disclaimer & Data Accuracy
							</h3>
							<p class="text-sm text-red-200/80">
								<strong class="text-red-200">Third-Party Tool:</strong> This application is strictly independent.
								It is not affiliated with or endorsed by any regional council or water entity.
							</p>
							<p class="text-sm text-red-200/80">
								<strong class="text-red-200">Educational Use Only:</strong> Not suitable for engineering
								design, property development, or on-site decision-making.
							</p>
							<p class="text-sm text-red-200/80">
								<strong class="text-red-200">No Liability:</strong> By using this app, you acknowledge
								that creators are not responsible for any loss or damage arising from reliance on this
								information.
							</p>
						</div>

						<div class="space-y-4 border-t border-slate-800 pt-4">
							<h3 class="text-xs font-bold tracking-widest text-slate-500 uppercase">
								System Architecture
							</h3>
							<div class="grid grid-cols-2 gap-x-4 gap-y-2 text-[11px] text-slate-400">
								<div><span class="text-slate-300">Visuals:</span> Deck.gl & MapLibre</div>
								<div><span class="text-slate-300">Pipeline:</span> Kea Engine</div>
								<div><span class="text-slate-300">Tile Storage:</span> Binary .sbuf & .sagg</div>
								<div><span class="text-slate-300">Interface:</span> Svelte 5</div>
							</div>
						</div>
					</section>
				</div>

				<div class="border-t border-slate-800 bg-slate-900 p-8 pt-4">
					<button
						onclick={() => (showDisclaimer = false)}
						class="w-full cursor-pointer rounded-xl bg-blue-600 py-4 text-xs font-bold tracking-widest text-white uppercase shadow-lg shadow-blue-900/20 transition-all hover:bg-blue-500"
					>
						Acknowledge & Close
					</button>
				</div>
			</div>
		</div>
	{/if}
</div>

<style>
	.hide-scroll::-webkit-scrollbar {
		display: none;
	}
	.hide-scroll {
		-ms-overflow-style: none;
		scrollbar-width: none;
	}
</style>
