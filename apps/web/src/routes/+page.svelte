<!-- apps/web/src/routes/+page.svelte -->
<script lang="ts">
	import { onMount } from 'svelte';
	import { SvelteSet } from 'svelte/reactivity';
	import Map from '$lib/components/Map.svelte';
	import ControlPanel from '$lib/components/ControlPanel.svelte';
	import { fetchUtilityData, getManifest } from '$lib/data-pipeline';
	import { fetchAggregateCube, type SpatialAggregateCube } from '$lib/loaders/sagg';

	// Filters & Selections with SvelteSet
	let selectedNetworks = $state(new SvelteSet<number>()); // empty = All NZ
	let activeSystems = $state(new SvelteSet<number>([1, 2, 3])); // 1 = Potable, 2 = Storm, 3 = Waste
	let selectedHierarchies = $state(new SvelteSet<number>()); // empty = All Hierarchies
	let selectedMaterialCategories = $state(new SvelteSet<number>()); // empty = All Categories

	let yearRange = $state<[number, number]>([1870, 2026]);
	let showUnknown = $state(true);
	let showLeaks = $state(true);
	let colorMode = $state('default');
	let showDisclaimer = $state(false);

	// Throttled install range dedicated to <Map> to prevent WebGL uniform flooding
	let mapYearRange = $state<[number, number]>([1870, 2026]);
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

	let jobStatusData = $state<any>(null);
	let manifestData = $state<any>(null);
	let taxonomy = $state<any>(null);

	let cube = $state<SpatialAggregateCube | null>(null);
	let isCubeLoading = $state(true);

	// Reactive aggregate query
	let stats = $derived.by(() => {
		const numBins = 2026 - 1870 + 1;
		if (!cube || activeSystems.size === 0) {
			return {
				assetCount: 0,
				totalLengthKm: 0,
				avgRemainingLife: null,
				histogram: new Array(numBins).fill(0)
			};
		}

		let totalAssets = 0;
		let totalKm = 0;
		const combinedHistogram = new Array(numBins).fill(0);

		const netQueries: (number | null)[] =
			selectedNetworks.size > 0 ? Array.from(selectedNetworks) : [null];

		for (const sysId of activeSystems) {
			for (const netId of netQueries) {
				const hierId = selectedHierarchies.size === 1 ? Array.from(selectedHierarchies)[0] : null;

				const res = cube.query({
					networkId: netId,
					systemType: sysId,
					networkHierarchy: hierId,
					materialCategories:
						selectedMaterialCategories.size > 0 ? selectedMaterialCategories : null,
					yearRange,
					includeUnknown: showUnknown
				});

				totalAssets += res.assetCount;
				totalKm += res.totalLengthKm;

				for (let i = 0; i < numBins; i++) {
					combinedHistogram[i] += res.histogram[i] || 0;
				}
			}
		}

		return {
			assetCount: totalAssets,
			totalLengthKm: Number(totalKm.toFixed(1)),
			avgRemainingLife: null,
			histogram: combinedHistogram
		};
	});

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
		bind:selectedNetworks
		bind:activeSystems
		bind:selectedHierarchies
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
			{selectedNetworks}
			{activeSystems}
			{selectedHierarchies}
			{selectedMaterialCategories}
			yearRange={mapYearRange}
			{showUnknown}
			{showLeaks}
			{colorMode}
			{taxonomy}
			{jobStatusData}
		/>
	</main>
</div>
