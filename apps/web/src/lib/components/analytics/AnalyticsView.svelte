<!-- apps/web/src/lib/components/analytics/AnalyticsView.svelte -->
<script lang="ts">
	import { SvelteSet } from 'svelte/reactivity';
	import { MAX_INSTALL_YEAR, MIN_INSTALL_YEAR } from '$lib/constants';
	import type {
		SaggGroupDimension,
		SaggGroupMetrics,
		SpatialAggregateCube
	} from '$lib/loaders/sagg';
	import type { TileTaxonomy } from '$lib/loaders/tileMetadata';
	import DualRangeSlider from '$lib/components/DualRangeSlider.svelte';
	import ExplorerChart from './ExplorerChart.svelte';
	import ExplorerTable from './ExplorerTable.svelte';
	import {
		DIMENSION_OPTIONS,
		METRIC_OPTIONS,
		getMetricDef,
		resolveDimensionValueLabel,
		type ChartDatum,
		type ExplorerMetricKey,
		type ExplorerTableRow
	} from './analytics-helpers';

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

	// Explorer filter & pivot state
	let selectedNetworks = new SvelteSet<number>(); // empty = All NZ
	let selectedHierarchies = new SvelteSet<number>(); // empty = All
	let selectedMaterials = new SvelteSet<number>(); // empty = All
	let yearRange = $state<[number, number]>([MIN_INSTALL_YEAR, MAX_INSTALL_YEAR]);
	let includeUnknown = $state(true);

	let groupBy = $state<SaggGroupDimension>('network_id');
	let splitBy = $state<SaggGroupDimension | 'none'>('system_type');
	let metric = $state<ExplorerMetricKey>('lengthKm');
	let stackMode = $state<'stacked' | 'grouped'>('stacked');

	let networkMenuOpen = $state(false);
	let networkSearch = $state('');

	let activeSplitBy = $derived<SaggGroupDimension | null>(
		splitBy === 'none' || splitBy === groupBy ? null : splitBy
	);

	// Taxonomy lists
	let networks = $derived.by(() => {
		if (!taxonomy?.network_id) return [];
		return Object.entries(taxonomy.network_id)
			.map(([id, entry]) => ({ id: Number(id), label: entry.label }))
			.sort((a, b) => a.label.localeCompare(b.label));
	});

	let filteredNetworks = $derived.by(() => {
		const q = networkSearch.trim().toLowerCase();
		if (!q) return networks;
		return networks.filter((n) => n.label.toLowerCase().includes(q));
	});

	let hierarchies = $derived.by(() => {
		if (!taxonomy?.network_hierarchy) return [];
		return Object.entries(taxonomy.network_hierarchy)
			.map(([id, entry]) => ({ id: Number(id), label: entry.label }))
			.sort((a, b) => a.id - b.id);
	});

	let materialCategories = $derived.by(() => {
		if (!taxonomy?.material_category) return [];
		return Object.entries(taxonomy.material_category)
			.map(([id, entry]) => ({ id: Number(id), label: entry.label }))
			.sort((a, b) => a.id - b.id);
	});

	let networkScopeLabel = $derived.by(() => {
		if (selectedNetworks.size === 0) return `All Networks (${networks.length || 'NZ'})`;
		if (selectedNetworks.size === 1) {
			const id = Array.from(selectedNetworks)[0];
			return taxonomy?.network_id?.[id]?.label ?? `Network #${id}`;
		}
		return `${selectedNetworks.size} Networks Selected`;
	});

	function toggleSetItem(set: SvelteSet<number>, id: number) {
		if (set.has(id)) {
			set.delete(id);
		} else {
			set.add(id);
		}
	}

	function selectAllNetworks() {
		selectedNetworks.clear();
	}

	function excludeAuckland() {
		selectedNetworks.clear();
		for (const net of networks) {
			if (net.label.toLowerCase() !== 'auckland') {
				selectedNetworks.add(net.id);
			}
		}
	}

	function selectNoNetworks() {
		// Pick first network or clear to all — "Clear" resets selection to All NZ
		selectedNetworks.clear();
	}

	// Single-pass top KPI query
	let summary = $derived.by(() => {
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
				histogram: [] as number[],
				minYear: MIN_INSTALL_YEAR,
				maxYear: MAX_INSTALL_YEAR
			};
		}
		return cube.query({
			networkIds: selectedNetworks.size > 0 ? selectedNetworks : null,
			systemTypes: activeSystems,
			networkHierarchies: selectedHierarchies.size > 0 ? selectedHierarchies : null,
			materialCategories: selectedMaterials.size > 0 ? selectedMaterials : null,
			yearRange,
			includeUnknown
		});
	});

	// Single-pass groupBy query
	let groupedRows = $derived.by(() => {
		if (!cube || activeSystems.size === 0) return [];
		return cube.groupBy({
			networkIds: selectedNetworks.size > 0 ? selectedNetworks : null,
			systemTypes: activeSystems,
			networkHierarchies: selectedHierarchies.size > 0 ? selectedHierarchies : null,
			materialCategories: selectedMaterials.size > 0 ? selectedMaterials : null,
			yearRange,
			includeUnknown,
			groupBy,
			splitBy: activeSplitBy
		});
	});

	function readMetricValue(m: SaggGroupMetrics, key: ExplorerMetricKey): number | null {
		switch (key) {
			case 'lengthKm':
				return m.lengthKm;
			case 'assetCount':
				return m.assetCount;
			case 'datedPct':
				return m.datedPct;
			case 'knownMaterialPct':
				return m.knownMaterialPct;
			case 'avgRemainingLife':
				return m.avgRemainingLife;
			case 'pastLifePct':
				return m.pastLifePct;
		}
	}

	// Ordered table rows (hierarchical when splitBy is active)
	let tableRows = $derived.by<ExplorerTableRow[]>(() => {
		const isDecade = groupBy === 'install_decade';
		const sorted = [...groupedRows].sort((a, b) => {
			if (isDecade) {
				if (a.key === 0) return 1;
				if (b.key === 0) return -1;
				return a.key - b.key;
			}
			const av = readMetricValue(a, metric) ?? -Infinity;
			const bv = readMetricValue(b, metric) ?? -Infinity;
			return bv - av || b.lengthKm - a.lengthKm;
		});

		const isSplitDecade = activeSplitBy === 'install_decade';

		return sorted.map((row) => {
			const label = resolveDimensionValueLabel(groupBy, row.key, taxonomy);
			const subRows =
				activeSplitBy && row.splits
					? [...row.splits]
							.sort((a, b) => {
								if (isSplitDecade) {
									if (a.key === 0) return 1;
									if (b.key === 0) return -1;
									return a.key - b.key;
								}
								return b.lengthKm - a.lengthKm;
							})
							.map((sub) => {
								const splitLabel = resolveDimensionValueLabel(activeSplitBy, sub.key, taxonomy);
								return {
									...sub,
									id: `${row.key}-${sub.key}`,
									label,
									splitLabel
								};
							})
					: undefined;

			return {
				...row,
				id: String(row.key),
				label,
				subRows
			};
		});
	});

	// Flat chart series derived from ordered tableRows
	let chartData = $derived.by<ChartDatum[]>(() => {
		const metricDef = getMetricDef(metric);
		const out: ChartDatum[] = [];

		for (const row of tableRows) {
			if (activeSplitBy && row.subRows && row.subRows.length > 0) {
				for (const sub of row.subRows) {
					const raw = readMetricValue(sub, metric);
					if (raw === null) continue;
					out.push({
						id: sub.id,
						category: row.label,
						series: sub.splitLabel ?? sub.label,
						value: raw,
						rawValue: raw,
						assetCount: sub.assetCount,
						lengthKm: sub.lengthKm,
						sharePct: sub.sharePct,
						datedPct: sub.datedPct,
						knownMaterialPct: sub.knownMaterialPct,
						expectedLifeCoveragePct: sub.expectedLifeCoveragePct,
						avgRemainingLife: sub.avgRemainingLife,
						pastLifePct: sub.pastLifePct
					});
				}
			} else {
				const raw = readMetricValue(row, metric);
				if (raw === null) continue;
				out.push({
					id: row.id,
					category: row.label,
					series: metricDef.shortLabel,
					value: raw,
					rawValue: raw,
					assetCount: row.assetCount,
					lengthKm: row.lengthKm,
					sharePct: row.sharePct,
					datedPct: row.datedPct,
					knownMaterialPct: row.knownMaterialPct,
					expectedLifeCoveragePct: row.expectedLifeCoveragePct,
					avgRemainingLife: row.avgRemainingLife,
					pastLifePct: row.pastLifePct
				});
			}
		}

		return out;
	});
</script>

<svelte:window
	onclick={(e) => {
		const target = e.target as HTMLElement;
		if (!target.closest('.analytics-network-picker')) {
			networkMenuOpen = false;
		}
	}}
/>

<div class="mx-auto max-w-7xl space-y-5 pb-14">
	<!-- Header & System Toggles -->
	<div class="flex flex-col justify-between gap-4 sm:flex-row sm:items-end">
		<div>
			<h2 class="text-2xl font-black tracking-tight text-white uppercase italic">
				Interactive Analytics Explorer
			</h2>
			<p class="mt-1 text-xs text-slate-400">
				Slice, pivot, and benchmark NZ 3-waters infrastructure directly over the in-memory OLAP cube
			</p>
		</div>

		<div class="flex items-center gap-1.5 rounded-xl border border-slate-800 bg-slate-900 p-1">
			{#each SYSTEMS as sys (sys.id)}
				<button
					type="button"
					onclick={() => toggleSetItem(activeSystems, sys.id)}
					class="cursor-pointer rounded-lg border px-3 py-1.5 text-[11px] font-bold tracking-widest uppercase transition-all {activeSystems.has(
						sys.id
					)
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
		<!-- Explorer Controls Panel -->
		<div
			class="relative z-30 space-y-4 rounded-2xl border border-slate-800 bg-slate-900/70 p-4 backdrop-blur-xl"
		>
			<!-- Row 1: Pivot & Metric Selectors -->
			<div class="grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-4">
				<!-- Network Scope Multi-Select -->
				<div class="analytics-network-picker relative">
					<span class="mb-1.5 block text-[10px] font-bold tracking-widest text-slate-400 uppercase">
						Networks
					</span>
					<button
						type="button"
						onclick={() => (networkMenuOpen = !networkMenuOpen)}
						class="flex w-full cursor-pointer items-center justify-between rounded-xl border border-slate-700 bg-slate-950/90 px-3 py-2 text-xs font-medium text-white transition-colors hover:border-slate-600"
					>
						<span class="truncate">{networkScopeLabel}</span>
						<span class="text-slate-400">▾</span>
					</button>

					{#if networkMenuOpen}
						<div
							class="absolute top-full left-0 z-40 mt-1.5 w-72 rounded-xl border border-slate-700 bg-slate-950/95 p-2 shadow-2xl backdrop-blur-xl"
						>
							<div class="mb-2 flex items-center gap-1">
								<button
									type="button"
									onclick={selectAllNetworks}
									class="cursor-pointer rounded-md bg-slate-800 px-2 py-1 text-[10px] font-bold text-slate-200 hover:bg-slate-700"
								>
									All
								</button>
								<button
									type="button"
									onclick={excludeAuckland}
									class="cursor-pointer rounded-md bg-slate-800 px-2 py-1 text-[10px] font-bold text-amber-300 hover:bg-slate-700"
								>
									Exclude Auckland
								</button>
								<button
									type="button"
									onclick={selectNoNetworks}
									class="cursor-pointer rounded-md bg-slate-800 px-2 py-1 text-[10px] font-bold text-slate-400 hover:bg-slate-700 hover:text-white"
								>
									Clear
								</button>
							</div>
							<input
								type="text"
								bind:value={networkSearch}
								placeholder="Search councils..."
								class="mb-2 w-full rounded-lg border border-slate-800 bg-slate-900 px-2.5 py-1.5 text-xs text-white placeholder-slate-500 focus:border-blue-500 focus:outline-none"
							/>
							<div class="max-h-52 space-y-0.5 overflow-y-auto">
								{#each filteredNetworks as net (net.id)}
									<label
										class="flex cursor-pointer items-center justify-between rounded-lg px-2 py-1 text-xs text-slate-300 hover:bg-slate-800/80"
									>
										<span class="truncate">{net.label}</span>
										<input
											type="checkbox"
											checked={selectedNetworks.has(net.id)}
											onchange={() => toggleSetItem(selectedNetworks, net.id)}
											class="accent-blue-500"
										/>
									</label>
								{/each}
							</div>
						</div>
					{/if}
				</div>

				<!-- Group By -->
				<div>
					<label
						for="analytics-group-by"
						class="mb-1.5 block text-[10px] font-bold tracking-widest text-slate-400 uppercase"
					>
						Group By
					</label>
					<select
						id="analytics-group-by"
						bind:value={groupBy}
						class="w-full cursor-pointer rounded-xl border border-slate-700 bg-slate-950/90 px-3 py-2 text-xs font-medium text-white focus:border-blue-500 focus:outline-none"
					>
						{#each DIMENSION_OPTIONS as opt (opt.value)}
							<option value={opt.value}>{opt.label}</option>
						{/each}
					</select>
				</div>

				<!-- Split By -->
				<div>
					<label
						for="analytics-split-by"
						class="mb-1.5 block text-[10px] font-bold tracking-widest text-slate-400 uppercase"
					>
						Split By (Optional)
					</label>
					<select
						id="analytics-split-by"
						bind:value={splitBy}
						class="w-full cursor-pointer rounded-xl border border-slate-700 bg-slate-950/90 px-3 py-2 text-xs font-medium text-white focus:border-blue-500 focus:outline-none"
					>
						<option value="none">None</option>
						{#each DIMENSION_OPTIONS as opt (opt.value)}
							{#if opt.value !== groupBy}
								<option value={opt.value}>{opt.label}</option>
							{/if}
						{/each}
					</select>
				</div>

				<!-- Metric -->
				<div>
					<label
						for="analytics-metric"
						class="mb-1.5 block text-[10px] font-bold tracking-widest text-slate-400 uppercase"
					>
						Metric
					</label>
					<select
						id="analytics-metric"
						bind:value={metric}
						class="w-full cursor-pointer rounded-xl border border-slate-700 bg-slate-950/90 px-3 py-2 text-xs font-medium text-white focus:border-blue-500 focus:outline-none"
					>
						{#each METRIC_OPTIONS as opt (opt.key)}
							<option value={opt.key}>{opt.label}</option>
						{/each}
					</select>
				</div>
			</div>

			<!-- Row 2: Secondary Filters (Hierarchy, Material, Install Year Range + Unknown) -->
			<div
				class="grid grid-cols-1 gap-4 border-t border-slate-800/80 pt-3 lg:grid-cols-12 lg:items-center"
			>
				<!-- Hierarchy Pills -->
				<div class="lg:col-span-4">
					<div class="mb-1.5 flex items-center justify-between">
						<span class="text-[10px] font-bold tracking-widest text-slate-400 uppercase">
							Hierarchy
						</span>
						{#if selectedHierarchies.size > 0}
							<button
								type="button"
								onclick={() => selectedHierarchies.clear()}
								class="cursor-pointer text-[10px] text-blue-400 hover:underline"
							>
								Reset
							</button>
						{/if}
					</div>
					<div class="flex flex-wrap gap-1">
						{#each hierarchies as h (h.id)}
							<button
								type="button"
								onclick={() => toggleSetItem(selectedHierarchies, h.id)}
								class={[
									'cursor-pointer rounded-md border px-2 py-0.5 text-[10px] font-medium transition-colors',
									selectedHierarchies.has(h.id)
										? 'border-blue-500/70 bg-blue-600/30 text-blue-200'
										: 'border-slate-800 bg-slate-950/60 text-slate-400 hover:border-slate-700 hover:text-slate-200'
								]}
							>
								{h.label.split(' / ')[0]}
							</button>
						{/each}
					</div>
				</div>

				<!-- Material Pills -->
				<div class="lg:col-span-4">
					<div class="mb-1.5 flex items-center justify-between">
						<span class="text-[10px] font-bold tracking-widest text-slate-400 uppercase">
							Material
						</span>
						{#if selectedMaterials.size > 0}
							<button
								type="button"
								onclick={() => selectedMaterials.clear()}
								class="cursor-pointer text-[10px] text-blue-400 hover:underline"
							>
								Reset
							</button>
						{/if}
					</div>
					<div class="flex flex-wrap gap-1">
						{#each materialCategories as m (m.id)}
							<button
								type="button"
								onclick={() => toggleSetItem(selectedMaterials, m.id)}
								class={[
									'cursor-pointer rounded-md border px-2 py-0.5 text-[10px] font-medium transition-colors',
									selectedMaterials.has(m.id)
										? 'border-blue-500/70 bg-blue-600/30 text-blue-200'
										: 'border-slate-800 bg-slate-950/60 text-slate-400 hover:border-slate-700 hover:text-slate-200'
								]}
							>
								{m.label}
							</button>
						{/each}
					</div>
				</div>

				<!-- Install Year Range & Unknown Toggle -->
				<div class="lg:col-span-4">
					<div class="mb-1.5 flex items-center justify-between">
						<span class="text-[10px] font-bold tracking-widest text-slate-400 uppercase">
							Install Years: <span class="font-mono text-blue-400"
								>{yearRange[0]}–{yearRange[1]}</span
							>
						</span>
						<label class="flex cursor-pointer items-center gap-1.5 text-[10px] text-slate-400">
							<input type="checkbox" bind:checked={includeUnknown} class="accent-blue-500" />
							<span>Include unknown</span>
						</label>
					</div>
					<DualRangeSlider min={MIN_INSTALL_YEAR} max={MAX_INSTALL_YEAR} bind:value={yearRange} />
				</div>
			</div>
		</div>

		<!-- Data-Honest KPI Summary Row -->
		<div class="grid grid-cols-2 gap-3 lg:grid-cols-4">
			<div class="rounded-2xl border border-slate-800 bg-slate-900/70 p-4 backdrop-blur-xl">
				<div class="text-[10px] font-bold tracking-widest text-slate-500 uppercase">
					Total Assets
				</div>
				<div class="mt-1.5 font-mono text-2xl font-bold text-white">
					{summary.assetCount.toLocaleString()}
				</div>
				<div class="mt-1 text-[11px] text-slate-400">
					<span class="font-mono text-slate-300">{summary.datedCoveragePct.toFixed(1)}%</span>
					have install dates
				</div>
			</div>

			<div class="rounded-2xl border border-slate-800 bg-slate-900/70 p-4 backdrop-blur-xl">
				<div class="text-[10px] font-bold tracking-widest text-slate-500 uppercase">
					Total Pipe Length
				</div>
				<div class="mt-1.5 font-mono text-2xl font-bold text-blue-400">
					{summary.totalLengthKm.toLocaleString()} km
				</div>
				<div class="mt-1 text-[11px] text-slate-400">
					<span class="font-mono text-slate-300"
						>{summary.knownMaterialCoveragePct.toFixed(1)}%</span
					>
					known material
				</div>
			</div>

			<div class="rounded-2xl border border-slate-800 bg-slate-900/70 p-4 backdrop-blur-xl">
				<div class="text-[10px] font-bold tracking-widest text-slate-500 uppercase">
					Avg Remaining Life
				</div>
				<div class="mt-1.5 font-mono text-2xl font-bold text-emerald-400">
					{summary.avgRemainingLife !== null ? `${summary.avgRemainingLife} yrs` : 'N/A'}
				</div>
				<div class="mt-1 text-[11px] text-slate-400">
					{#if summary.expectedLifeCoveragePct > 0}
						<span class="font-mono text-amber-300"
							>{summary.expectedLifeCoveragePct.toFixed(1)}%</span
						>
						of assets report expected life
					{:else}
						No expected life data in slice
					{/if}
				</div>
			</div>

			<div class="rounded-2xl border border-slate-800 bg-slate-900/70 p-4 backdrop-blur-xl">
				<div class="text-[10px] font-bold tracking-widest text-slate-500 uppercase">
					Past Expected Life
				</div>
				<div class="mt-1.5 font-mono text-2xl font-bold text-orange-400">
					{summary.pastLifePct !== null ? `${summary.pastLifePct.toFixed(1)}%` : 'N/A'}
				</div>
				<div class="mt-1 text-[11px] text-slate-400">
					{#if summary.expectedLifeAssetCount > 0}
						<span class="font-mono text-slate-300"
							>{summary.pastLifeAssetCount.toLocaleString()}</span
						>
						of {summary.expectedLifeAssetCount.toLocaleString()} covered assets
					{:else}
						Requires expected life attribute
					{/if}
				</div>
			</div>
		</div>

		<!-- Interactive Chart (@tanstack/charts) -->
		<ExplorerChart data={chartData} {groupBy} splitBy={activeSplitBy} {metric} bind:stackMode />

		<!-- Interactive Data Grid (@tanstack/svelte-table v9) -->
		<ExplorerTable rows={tableRows} {groupBy} splitBy={activeSplitBy} />
	{/if}
</div>
