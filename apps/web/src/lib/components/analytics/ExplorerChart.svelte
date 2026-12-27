<!-- apps/web/src/lib/components/analytics/ExplorerChart.svelte -->
<script lang="ts">
	import { barY, defineChart, group, stack } from '@tanstack/charts';
	import { scaleBand } from '@tanstack/charts/scales/band';
	import { scaleLinear } from '@tanstack/charts/scales/linear';
	import { tooltip } from '@tanstack/charts/tooltip';
	import { Chart, type ChartTooltipBodySnippetContext } from '@tanstack/charts/svelte';
	import type { SaggGroupDimension } from '$lib/loaders/sagg';
	import {
		CHART_PALETTE,
		SYSTEM_COLOR_HEX,
		getDimensionLabel,
		getMetricDef,
		type ChartDatum,
		type ExplorerMetricKey
	} from './analytics-helpers';

	let {
		data = [],
		groupBy,
		splitBy = null,
		metric = 'lengthKm',
		stackMode = $bindable<'stacked' | 'grouped'>('stacked')
	}: {
		data: ChartDatum[];
		groupBy: SaggGroupDimension;
		splitBy: SaggGroupDimension | null;
		metric: ExplorerMetricKey;
		stackMode: 'stacked' | 'grouped';
	} = $props();

	let metricDef = $derived(getMetricDef(metric));
	let hasSplit = $derived(splitBy !== null && splitBy !== groupBy);
	let effectiveMode = $derived<'stacked' | 'grouped'>(
		hasSplit && metricDef.stackable ? stackMode : 'grouped'
	);

	function parseDecadeLabel(label: string): number {
		const n = Number.parseInt(label, 10);
		return Number.isFinite(n) ? n : Number.POSITIVE_INFINITY;
	}

	// Distinct ordered series for legend & consistent colors
	let seriesNames = $derived.by(() => {
		const seen: Record<string, boolean> = {};
		const out: string[] = [];
		for (const row of data) {
			if (!seen[row.series]) {
				seen[row.series] = true;
				out.push(row.series);
			}
		}
		if (splitBy === 'install_decade') {
			out.sort((a, b) => parseDecadeLabel(a) - parseDecadeLabel(b));
		}
		return out;
	});

	let seriesPalette = $derived.by(() => {
		if (!hasSplit) return ['#3b82f6'];
		if (splitBy === 'system_type') {
			return seriesNames.map(
				(name, idx) => SYSTEM_COLOR_HEX[name] ?? CHART_PALETTE[idx % CHART_PALETTE.length]
			);
		}
		return seriesNames.map((_, idx) => CHART_PALETTE[idx % CHART_PALETTE.length]);
	});

	let seriesColorMap = $derived.by(() => {
		const map: Record<string, string> = {};
		seriesNames.forEach((name, idx) => {
			map[name] = seriesPalette[idx] ?? CHART_PALETTE[idx % CHART_PALETTE.length];
		});
		return map;
	});

	let orderedChartData = $derived.by(() => {
		if (splitBy !== 'install_decade') return data;
		const orderIndex: Record<string, number> = {};
		seriesNames.forEach((name, idx) => {
			orderIndex[name] = idx;
		});
		// Preserve category order while ensuring each category's decades stack chronologically
		const catOrder: Record<string, number> = {};
		let catIdx = 0;
		for (const row of data) {
			if (catOrder[row.category] === undefined) {
				catOrder[row.category] = catIdx++;
			}
		}
		return [...data].sort(
			(a, b) =>
				(catOrder[a.category] ?? 0) - (catOrder[b.category] ?? 0) ||
				(orderIndex[a.series] ?? 0) - (orderIndex[b.series] ?? 0)
		);
	});

	let chartDefinition = $derived.by(() => {
		const rows = orderedChartData;
		const isSplit = hasSplit;
		const mode = effectiveMode;
		const yLabel = metricDef.axisLabel;
		const palette = seriesPalette;
		const colorMap = seriesColorMap;

		const barMark = isSplit
			? barY(rows, {
					x: 'category',
					y: 'value',
					z: 'series',
					color: 'series',
					fill: (d) => colorMap[d.series] ?? '#3b82f6',
					key: 'id',
					layout: mode === 'stacked' ? stack() : group({ padding: 0.08 }),
					radius: mode === 'stacked' ? { end: 3 } : { end: 4 },
					maxThickness: 44
				})
			: barY(rows, {
					x: 'category',
					y: 'value',
					key: 'id',
					fill: '#3b82f6',
					radius: { end: 4 },
					maxThickness: 48
				});

		const categoryCount = new Set(rows.map((r) => r.category)).size;
		const rotateLabels = categoryCount > 7;

		return defineChart({
			marks: [barMark],
			scales: {
				x: {
					scale: () => scaleBand<string>().padding(0.24),
					axis: {
						ticks: {
							format: (v: string) => {
								const s = String(v);
								return s.length > 14 ? `${s.slice(0, 13)}…` : s;
							}
						},
						...(rotateLabels ? { tickLabels: { rotate: -32 } } : {})
					}
				},
				y: {
					scale: scaleLinear,
					grid: true,
					axis: {
						label: yLabel,
						ticks: {
							format: (v: number) => {
								const n = Number(v);
								if (!Number.isFinite(n)) return String(v);
								if (metricDef.unit === '%') return `${n}%`;
								if (Math.abs(n) >= 1_000_000) return `${(n / 1_000_000).toFixed(1)}M`;
								if (Math.abs(n) >= 1_000) return `${(n / 1_000).toFixed(n >= 10_000 ? 0 : 1)}k`;
								return String(n);
							}
						}
					}
				}
			},
			theme: {
				foreground: '#e2e8f0',
				muted: '#94a3b8',
				grid: '#1e293b',
				background: 'transparent',
				palette
			},
			focus: isSplit ? 'group-x' : 'nearest-x',
			tooltip: {
				use: tooltip,
				placement: ['right', 'left'],
				offset: 32
			}
		});
	});
</script>

{#snippet customTooltip(ctx: ChartTooltipBodySnippetContext<ChartDatum>)}
	<div
		class={[
			'rounded-xl border border-slate-700/90 bg-slate-950/95 p-3 text-xs text-slate-200 shadow-2xl backdrop-blur-md',
			ctx.points.length > 6 ? 'max-w-[380px] min-w-[300px]' : 'min-w-[210px]'
		]}
	>
		<div class="mb-2 border-b border-slate-800 pb-1.5 font-bold text-white">
			{String(ctx.primaryPoint?.xValue ?? ctx.points[0]?.xValue ?? '')}
		</div>

		{#if ctx.points.length > 6}
			<!-- Compact layout for high-cardinality splits (e.g. 16 install decades) -->
			{#if ctx.primaryPoint}
				<div class="mb-2 rounded-lg border border-blue-500/30 bg-blue-500/10 px-2.5 py-1.5">
					<div class="flex items-center justify-between gap-3">
						<div class="flex items-center gap-1.5 truncate">
							<span
								class="inline-block h-2 w-2 shrink-0 rounded-full"
								style="background-color: {ctx.primaryPoint.color ||
									seriesColorMap[ctx.primaryPoint.datum.series] ||
									'#3b82f6'}"
							></span>
							<span class="truncate font-semibold text-white">
								{ctx.primaryPoint.datum.series}
							</span>
						</div>
						<span class="font-mono font-bold text-blue-300">
							{metricDef.format(ctx.primaryPoint.datum.rawValue)}
						</span>
					</div>
					<div class="mt-0.5 flex flex-wrap gap-x-2.5 font-mono text-[10px] text-slate-300">
						<span>{ctx.primaryPoint.datum.assetCount.toLocaleString()} assets</span>
						<span>{ctx.primaryPoint.datum.lengthKm.toLocaleString()} km</span>
						<span>Dated {ctx.primaryPoint.datum.datedPct.toFixed(0)}%</span>
					</div>
				</div>
			{/if}
			<div class="grid max-h-60 grid-cols-2 gap-x-4 gap-y-1 overflow-y-auto text-[11px]">
				{#each ctx.points as pt (pt.key)}
					<div
						class={[
							'flex items-center justify-between gap-2 rounded px-1.5 py-0.5',
							ctx.primaryPoint?.key === pt.key &&
								'bg-blue-500/20 font-semibold text-white ring-1 ring-blue-400/50'
						]}
					>
						<div class="flex items-center gap-1.5 truncate">
							<span
								class="inline-block h-2 w-2 shrink-0 rounded-full"
								style="background-color: {pt.color || seriesColorMap[pt.datum.series] || '#3b82f6'}"
							></span>
							<span class="truncate text-slate-300">{pt.datum.series}</span>
						</div>
						<span class="shrink-0 font-mono text-[10px] font-semibold text-slate-200">
							{metricDef.format(pt.datum.rawValue)}
						</span>
					</div>
				{/each}
			</div>
		{:else}
			<div class="space-y-2">
				{#each ctx.points as pt (pt.datum.id)}
					<div class="space-y-0.5">
						<div class="flex items-center justify-between gap-4">
							<div class="flex items-center gap-1.5 truncate">
								{#if hasSplit}
									<span
										class="inline-block h-2 w-2 shrink-0 rounded-full"
										style="background-color: {seriesColorMap[pt.datum.series] ?? '#3b82f6'}"
									></span>
									<span class="truncate font-medium text-slate-200">{pt.datum.series}</span>
								{:else}
									<span class="font-medium text-slate-300">{metricDef.shortLabel}</span>
								{/if}
							</div>
							<span class="font-mono font-bold text-white">
								{metricDef.format(pt.datum.rawValue)}
							</span>
						</div>
						<div class="flex flex-wrap gap-x-2.5 gap-y-0.5 font-mono text-[10px] text-slate-400">
							<span>{pt.datum.assetCount.toLocaleString()} assets</span>
							<span>{pt.datum.lengthKm.toLocaleString()} km</span>
							<span>Dated {pt.datum.datedPct.toFixed(0)}%</span>
							{#if pt.datum.expectedLifeCoveragePct > 0}
								<span>Life cov {pt.datum.expectedLifeCoveragePct.toFixed(0)}%</span>
							{/if}
						</div>
					</div>
				{/each}
			</div>
		{/if}
	</div>
{/snippet}

<div class="relative z-20 rounded-2xl border border-slate-800 bg-slate-900/70 p-5 backdrop-blur-xl">
	<div class="mb-4 flex flex-wrap items-center justify-between gap-3">
		<div>
			<h3 class="text-xs font-bold tracking-widest text-slate-200 uppercase">
				{metricDef.label} by {getDimensionLabel(groupBy)}
				{#if hasSplit && splitBy}
					<span class="text-slate-500">×</span> {getDimensionLabel(splitBy)}
				{/if}
			</h3>
			<p class="mt-0.5 text-[11px] text-slate-500">
				Hover bars for exact asset count, length, and attribute coverage
			</p>
		</div>

		{#if hasSplit}
			<div class="flex items-center gap-1 rounded-lg border border-slate-800 bg-slate-950/80 p-0.5">
				<button
					type="button"
					disabled={!metricDef.stackable}
					onclick={() => (stackMode = 'stacked')}
					title={metricDef.stackable
						? 'Stack split series'
						: 'Percentages and averages cannot be stacked'}
					class={[
						'cursor-pointer rounded-md px-2.5 py-1 text-[10px] font-bold tracking-wider uppercase transition-colors',
						effectiveMode === 'stacked'
							? 'bg-blue-600/80 text-white'
							: 'text-slate-400 hover:text-slate-200',
						!metricDef.stackable && 'cursor-not-allowed opacity-40'
					]}
				>
					Stacked
				</button>
				<button
					type="button"
					onclick={() => (stackMode = 'grouped')}
					class={[
						'cursor-pointer rounded-md px-2.5 py-1 text-[10px] font-bold tracking-wider uppercase transition-colors',
						effectiveMode === 'grouped'
							? 'bg-blue-600/80 text-white'
							: 'text-slate-400 hover:text-slate-200'
					]}
				>
					Grouped
				</button>
			</div>
		{/if}
	</div>

	{#if hasSplit && seriesNames.length > 0}
		<div class="mb-3 flex flex-wrap items-center gap-x-4 gap-y-1.5 text-[11px] text-slate-300">
			{#each seriesNames as name (name)}
				<div class="flex items-center gap-1.5">
					<span
						class="inline-block h-2.5 w-2.5 rounded-sm"
						style="background-color: {seriesColorMap[name] ?? '#3b82f6'}"
					></span>
					<span>{name}</span>
				</div>
			{/each}
		</div>
	{/if}

	{#if data.length === 0}
		<div
			class="flex h-72 items-center justify-center rounded-xl border border-dashed border-slate-800 text-xs text-slate-500"
		>
			No matching data for the active filters and metric.
		</div>
	{:else}
		<div class="w-full text-slate-200">
			<Chart
				definition={chartDefinition}
				height={340}
				ariaLabel={`${metricDef.label} by ${getDimensionLabel(groupBy)}`}
				tooltipBody={customTooltip}
			/>
		</div>
	{/if}
</div>
