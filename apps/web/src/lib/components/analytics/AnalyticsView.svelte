<!-- apps/web/src/lib/components/analytics/AnalyticsView.svelte -->
<script lang="ts">
	import { SvelteSet } from 'svelte/reactivity';
	import type { SpatialAggregateCube } from '$lib/loaders/sagg';
	import type { TileTaxonomy } from '$lib/loaders/tileMetadata';
	import BenchmarkTable, { type NetworkBenchmarkRow } from './BenchmarkTable.svelte';
	import DecadeDecayChart from './DecadeDecayChart.svelte';
	import MaterialBarChart, { type MaterialBreakdownRow } from './MaterialBarChart.svelte';

	let {
		cube = null,
		taxonomy = null,
		activeSystems = $bindable(new SvelteSet<number>([1, 2, 3]))
	}: {
		cube: SpatialAggregateCube | null;
		taxonomy: TileTaxonomy | null;
		activeSystems: SvelteSet<number>;
	} = $props();

	const SYSTEMS = [
		{ id: 1, label: 'Potable', activeClass: 'border-blue-500 bg-blue-600/80 text-white' },
		{ id: 3, label: 'Waste', activeClass: 'border-orange-500 bg-orange-600/80 text-white' },
		{ id: 2, label: 'Storm', activeClass: 'border-purple-500 bg-purple-600/80 text-white' }
	];

	function toggleSystem(id: number) {
		if (activeSystems.has(id)) {
			activeSystems.delete(id);
		} else {
			activeSystems.add(id);
		}
	}

	let summary = $derived.by(() => {
		if (!cube || activeSystems.size === 0) {
			return {
				assetCount: 0,
				totalLengthKm: 0,
				avgRemainingLife: null,
				histogram: [] as number[],
				minYear: 1870,
				maxYear: 2026
			};
		}
		return cube.query({ systemTypes: activeSystems, includeUnknown: true });
	});

	let networkRows = $derived.by<NetworkBenchmarkRow[]>(() => {
		if (!cube || !taxonomy?.network_id || activeSystems.size === 0) return [];
		const totalKm = summary.totalLengthKm || 1;
		return Object.entries(taxonomy.network_id)
			.map(([idStr, entry]) => {
				const id = Number(idStr);
				const res = cube.query({
					networkId: id,
					systemTypes: activeSystems,
					includeUnknown: true
				});
				return {
					id,
					label: entry.label,
					assetCount: res.assetCount,
					totalLengthKm: res.totalLengthKm,
					sharePct: (res.totalLengthKm / totalKm) * 100,
					avgRemainingLife: res.avgRemainingLife
				};
			})
			.filter((row) => row.assetCount > 0)
			.sort((a, b) => b.totalLengthKm - a.totalLengthKm);
	});

	let materialRows = $derived.by<MaterialBreakdownRow[]>(() => {
		if (!cube || !taxonomy?.material_category || activeSystems.size === 0) return [];
		const totalKm = summary.totalLengthKm || 1;
		return Object.entries(taxonomy.material_category)
			.map(([idStr, entry]) => {
				const id = Number(idStr);
				const res = cube.query({
					systemTypes: activeSystems,
					materialCategories: new Set([id]),
					includeUnknown: true
				});
				return {
					id,
					label: entry.label,
					assetCount: res.assetCount,
					totalLengthKm: res.totalLengthKm,
					sharePct: (res.totalLengthKm / totalKm) * 100
				};
			})
			.filter((row) => row.assetCount > 0)
			.sort((a, b) => b.totalLengthKm - a.totalLengthKm);
	});
</script>

<div class="mx-auto max-w-6xl space-y-6 pb-12">
	<!-- Header & System Toggles -->
	<div class="flex flex-col justify-between gap-4 sm:flex-row sm:items-end">
		<div>
			<h2 class="text-2xl font-black tracking-tight text-white uppercase italic">
				National Network Analytics
			</h2>
			<p class="mt-1 text-xs text-slate-400">
				Cross-council infrastructure scale, age profile, and material composition
			</p>
		</div>

		<div class="flex items-center gap-1.5 rounded-xl border border-slate-800 bg-slate-900 p-1">
			{#each SYSTEMS as sys (sys.id)}
				{@const active = activeSystems.has(sys.id)}
				<button
					type="button"
					onclick={() => toggleSystem(sys.id)}
					class="rounded-lg border px-3 py-1.5 text-[11px] font-bold tracking-widest uppercase transition-all {active
						? sys.activeClass
						: 'border-transparent text-slate-500 hover:text-slate-300'}"
				>
					{sys.label}
				</button>
			{/each}
		</div>
	</div>

	{#if !cube}
		<div
			class="rounded-2xl border border-slate-800 bg-slate-900/60 p-12 text-center text-sm text-slate-400"
		>
			Loading aggregate cube...
		</div>
	{:else}
		<!-- KPI Summary Row -->
		<div class="grid grid-cols-1 gap-4 sm:grid-cols-3">
			<div class="rounded-2xl border border-slate-800 bg-slate-900/70 p-5 backdrop-blur-xl">
				<div class="text-[10px] font-bold tracking-widest text-slate-500 uppercase">
					Total Assets
				</div>
				<div class="mt-2 font-mono text-2xl font-bold text-white">
					{summary.assetCount.toLocaleString()}
				</div>
			</div>

			<div class="rounded-2xl border border-slate-800 bg-slate-900/70 p-5 backdrop-blur-xl">
				<div class="text-[10px] font-bold tracking-widest text-slate-500 uppercase">
					Total Pipe Length
				</div>
				<div class="mt-2 font-mono text-2xl font-bold text-blue-400">
					{summary.totalLengthKm.toLocaleString()} km
				</div>
			</div>

			<div class="rounded-2xl border border-slate-800 bg-slate-900/70 p-5 backdrop-blur-xl">
				<div class="text-[10px] font-bold tracking-widest text-slate-500 uppercase">
					Avg Remaining Life
				</div>
				<div class="mt-2 font-mono text-2xl font-bold text-emerald-400">
					{summary.avgRemainingLife !== null ? `${summary.avgRemainingLife} yrs` : 'N/A'}
				</div>
			</div>
		</div>

		<!-- Charts Grid -->
		<div class="grid grid-cols-1 gap-6 lg:grid-cols-2">
			<DecadeDecayChart histogram={summary.histogram} minYear={summary.minYear} />
			<MaterialBarChart rows={materialRows} />
		</div>

		<!-- Council Benchmark Table -->
		<BenchmarkTable rows={networkRows} />
	{/if}
</div>
