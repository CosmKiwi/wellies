<!-- apps/web/src/lib/components/analytics/BenchmarkTable.svelte -->
<script lang="ts">
	export interface NetworkBenchmarkRow {
		id: number;
		label: string;
		assetCount: number;
		totalLengthKm: number;
		sharePct: number;
		avgRemainingLife: number | null;
	}

	let { rows = [] }: { rows: NetworkBenchmarkRow[] } = $props();
</script>

<div class="overflow-hidden rounded-2xl border border-slate-800 bg-slate-900/70 backdrop-blur-xl">
	<div class="flex items-center justify-between border-b border-slate-800 px-5 py-4">
		<div>
			<h3 class="text-sm font-bold tracking-wide text-white uppercase">Network Benchmarking</h3>
			<p class="mt-0.5 text-xs text-slate-400">
				Municipal network scale and estimated remaining design life
			</p>
		</div>
		<span class="rounded-lg bg-slate-800 px-2.5 py-1 font-mono text-[11px] text-slate-300">
			{rows.length} networks
		</span>
	</div>

	<div class="overflow-x-auto">
		<table class="w-full text-left text-xs">
			<thead
				class="border-b border-slate-800/80 bg-slate-950/60 text-[10px] tracking-widest text-slate-400 uppercase"
			>
				<tr>
					<th class="px-5 py-3 font-bold">Network</th>
					<th class="px-4 py-3 text-right font-bold">Assets</th>
					<th class="px-4 py-3 text-right font-bold">Total Length</th>
					<th class="px-4 py-3 text-right font-bold">NZ Share</th>
					<th class="px-5 py-3 text-right font-bold">Avg Rem. Life</th>
				</tr>
			</thead>
			<tbody class="divide-y divide-slate-800/60 font-mono">
				{#if rows.length === 0}
					<tr>
						<td colspan="5" class="px-5 py-8 text-center font-sans text-slate-500">
							No network data matches the selected system filters.
						</td>
					</tr>
				{:else}
					{#each rows as row (row.id)}
						<tr class="transition-colors hover:bg-slate-800/40">
							<td class="px-5 py-3 font-sans font-semibold text-slate-200">{row.label}</td>
							<td class="px-4 py-3 text-right text-slate-300">
								{row.assetCount.toLocaleString()}
							</td>
							<td class="px-4 py-3 text-right font-bold text-blue-400">
								{row.totalLengthKm.toLocaleString()} km
							</td>
							<td class="px-4 py-3 text-right text-slate-400">{row.sharePct.toFixed(1)}%</td>
							<td class="px-5 py-3 text-right">
								{#if row.avgRemainingLife !== null}
									<span
										class="inline-block rounded-md px-2 py-0.5 text-[11px] font-bold {row.avgRemainingLife >=
										30
											? 'bg-emerald-500/15 text-emerald-400'
											: row.avgRemainingLife >= 10
												? 'bg-amber-500/15 text-amber-400'
												: 'bg-red-500/15 text-red-400'}"
									>
										{row.avgRemainingLife > 0 ? `+${row.avgRemainingLife}` : row.avgRemainingLife} yrs
									</span>
								{:else}
									<span class="text-slate-600">N/A</span>
								{/if}
							</td>
						</tr>
					{/each}
				{/if}
			</tbody>
		</table>
	</div>
</div>
