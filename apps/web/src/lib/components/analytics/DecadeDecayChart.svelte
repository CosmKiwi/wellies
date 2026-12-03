<!-- apps/web/src/lib/components/analytics/DecadeDecayChart.svelte -->
<script lang="ts">
	let {
		histogram = [],
		minYear = 1870
	}: {
		histogram: number[];
		minYear?: number;
	} = $props();

	let decades = $derived.by(() => {
		const buckets: Record<number, number> = {};
		for (let i = 0; i < histogram.length; i++) {
			const count = histogram[i] || 0;
			const year = minYear + i;
			const decade = Math.floor(year / 10) * 10;
			buckets[decade] = (buckets[decade] ?? 0) + count;
		}
		const entries = Object.entries(buckets)
			.map(([decStr, count]) => {
				const decade = Number(decStr);
				return { decade, label: `${decade}s`, count };
			})
			.sort((a, b) => a.decade - b.decade);
		const maxCount = Math.max(...entries.map((e) => e.count), 1);
		return entries.map((e) => ({
			...e,
			heightPct: (e.count / maxCount) * 100
		}));
	});
</script>

<div class="flex flex-col rounded-2xl border border-slate-800 bg-slate-900/70 p-5 backdrop-blur-xl">
	<div class="mb-4">
		<h3 class="text-sm font-bold tracking-wide text-white uppercase">Installation by Decade</h3>
		<p class="mt-0.5 text-xs text-slate-400">
			Asset count installed per decade (known install years)
		</p>
	</div>

	<div class="flex h-52 items-end gap-1.5 pt-4">
		{#each decades as d (d.decade)}
			<div class="group flex h-full flex-1 flex-col items-center justify-end gap-1.5">
				<div class="relative flex h-full w-full items-end">
					<div
						class="w-full rounded-t-md bg-gradient-to-t from-blue-600/80 to-cyan-400/90 transition-all duration-300 group-hover:from-blue-500 group-hover:to-cyan-300"
						style="height: {Math.max(d.count > 0 ? 2 : 0, d.heightPct)}%;"
						title="{d.label}: {d.count.toLocaleString()} assets"
					></div>
				</div>
				<span
					class="origin-center -rotate-45 font-mono text-[9px] text-slate-500 group-hover:text-slate-200 sm:rotate-0"
				>
					{d.decade % 20 === 0 ? d.label : ''}
				</span>
			</div>
		{/each}
	</div>
</div>
