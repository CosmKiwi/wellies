<!-- apps/web/src/lib/components/analytics/MaterialBarChart.svelte -->
<script lang="ts">
	export interface MaterialBreakdownRow {
		id: number;
		label: string;
		assetCount: number;
		totalLengthKm: number;
		sharePct: number;
	}

	let { rows = [] }: { rows: MaterialBreakdownRow[] } = $props();

	const BAR_COLORS: Record<number, string> = {
		1: 'bg-orange-500',
		2: 'bg-amber-500',
		3: 'bg-purple-500',
		4: 'bg-slate-400',
		5: 'bg-blue-500',
		6: 'bg-zinc-500'
	};
</script>

<div class="flex flex-col rounded-2xl border border-slate-800 bg-slate-900/70 p-5 backdrop-blur-xl">
	<div class="mb-4">
		<h3 class="text-sm font-bold tracking-wide text-white uppercase">Material Composition</h3>
		<p class="mt-0.5 text-xs text-slate-400">Share of total network length by material category</p>
	</div>

	<div class="space-y-3">
		{#if rows.length === 0}
			<p class="py-8 text-center text-xs text-slate-500">No material data available.</p>
		{:else}
			{#each rows as row (row.id)}
				<div class="space-y-1">
					<div class="flex items-center justify-between text-xs">
						<span class="font-semibold text-slate-200">{row.label}</span>
						<span class="font-mono text-slate-400">
							<span class="font-bold text-slate-200">{row.totalLengthKm.toLocaleString()} km</span>
							<span class="ml-1.5 text-[11px]">({row.sharePct.toFixed(1)}%)</span>
						</span>
					</div>
					<div class="h-2 w-full overflow-hidden rounded-full bg-slate-800">
						<div
							class="h-full rounded-full transition-all duration-300 {BAR_COLORS[row.id] ??
								'bg-blue-500'}"
							style="width: {Math.max(row.totalLengthKm > 0 ? 1 : 0, row.sharePct)}%;"
						></div>
					</div>
				</div>
			{/each}
		{/if}
	</div>
</div>
