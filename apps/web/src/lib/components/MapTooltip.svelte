<!-- apps/web/src/lib/components/MapTooltip.svelte -->
<script lang="ts">
	let {
		x,
		y,
		type,
		data
	}: {
		x: number;
		y: number;
		type: 'pipe' | 'leak';
		data: any;
	} = $props();

	let clampX = $derived(
		typeof window !== 'undefined' && x + 340 > window.innerWidth ? x - 320 : x + 16
	);
	let clampY = $derived(
		typeof window !== 'undefined' && y + 280 > window.innerHeight ? y - 260 : y + 16
	);
</script>

<div
	class="pointer-events-none absolute top-0 left-0 z-[1000] will-change-transform"
	style="transform: translate3d({clampX}px, {clampY}px, 0);"
>
	{#if type === 'leak'}
		<div
			class="rounded-xl border border-red-500/40 bg-slate-950/95 p-3 font-mono text-xs text-white shadow-2xl backdrop-blur-md"
		>
			<div class="mb-1.5 flex items-center justify-between gap-3">
				<span class="font-bold tracking-wide text-red-400 uppercase">ACTIVE LEAK</span>
				<span class="rounded bg-red-500/20 px-1.5 py-0.5 text-[10px] font-bold text-red-300">
					{data.priority}
				</span>
			</div>
			<div class="space-y-1 border-t border-slate-800 pt-1.5 text-slate-300">
				<div><span class="text-slate-500">Status:</span> {data.status}</div>
				<div><span class="text-slate-500">Type:</span> {data.watertype}</div>
			</div>
		</div>
	{:else if type === 'pipe'}
		{@const badgeColor =
			data.sysId === 1
				? 'bg-blue-500/20 text-blue-400 border-blue-500/30'
				: data.sysId === 2
					? 'bg-emerald-500/20 text-emerald-400 border-emerald-500/30'
					: 'bg-orange-500/20 text-orange-400 border-orange-500/30'}

		<div
			class="w-80 rounded-xl border border-slate-700 bg-slate-950/95 p-3.5 font-sans text-xs text-white shadow-2xl backdrop-blur-md"
		>
			<div class="mb-2 flex items-center justify-between gap-2">
				<span
					class="rounded border px-2 py-0.5 text-[10px] font-bold tracking-widest uppercase {badgeColor}"
				>
					{data.sysName}
				</span>
				<span class="font-mono text-[10px] text-slate-400">{data.netName}</span>
			</div>

			<!-- Headline: SI gap between diameter and units -->
			<div class="text-sm font-bold tracking-tight text-white">
				{data.diam > 0 ? `${data.diam} mm ` : ''}{data.matTypeName || data.matCatName}
			</div>

			<!-- Material Details: Canonical Category & Raw Asset String -->
			<div class="mt-1.5 mb-2.5 flex flex-wrap items-center gap-1.5 text-[10px]">
				<span class="rounded bg-slate-800/80 px-2 py-0.5 text-slate-400">
					Category: <span class="font-semibold text-slate-200">{data.matCatName}</span>
				</span>
				{#if data.matRaw && data.matRaw.trim() !== ''}
					<span
						class="rounded border border-slate-700/80 bg-slate-900 px-2 py-0.5 font-mono text-slate-400"
					>
						Raw: <span class="font-bold text-blue-300">{data.matRaw}</span>
					</span>
				{/if}
			</div>

			<div
				class="grid grid-cols-2 gap-x-4 gap-y-1.5 border-t border-slate-800/80 pt-2 font-mono text-[11px] text-slate-300"
			>
				<div>
					<span class="text-slate-500">Hierarchy:</span>
					<span class="text-slate-200">{data.hierName}</span>
				</div>
				<div>
					<span class="text-slate-500">Installed:</span>
					<span class="text-slate-200">{data.yr > 0 ? data.yr : 'Unknown'}</span>
				</div>
				<div>
					<span class="text-slate-500">Length:</span>
					<span class="text-slate-200"
						>{data.lengthM > 0 ? `${data.lengthM.toLocaleString()} m` : 'N/A'}</span
					>
				</div>
				<div>
					<span class="text-slate-500">Exp. Life:</span>
					<span class="text-slate-200"
						>{data.expectedLife > 0 ? `${data.expectedLife} yrs` : 'N/A'}</span
					>
				</div>

				<!-- Remaining Design Life -->
				<div class="col-span-2 flex items-center justify-between border-t border-slate-800/60 pt-1">
					<span class="text-slate-500">Rem. Life:</span>
					{#if data.remainingLife !== null}
						{#if data.remainingLife > 0}
							<span class="font-bold text-emerald-400">+{data.remainingLife} yrs</span>
						{:else if data.remainingLife === 0}
							<span class="font-bold text-amber-400">Due renewal (0 yrs)</span>
						{:else}
							<span class="font-bold text-red-400">Overdue ({data.remainingLife} yrs)</span>
						{/if}
					{:else}
						<span class="text-slate-500">N/A</span>
					{/if}
				</div>

				<!-- Financial Metrics -->
				{#if data.replacementCost > 0}
					<div
						class="col-span-2 flex items-center justify-between border-t border-slate-800/60 pt-1"
					>
						<span class="text-slate-500">Est. Replacement:</span>
						<span class="font-bold text-slate-200">${data.replacementCost.toLocaleString()}</span>
					</div>
				{/if}

				{#if data.currentValue > 0}
					<div class="col-span-2 flex items-center justify-between pt-0.5">
						<span class="text-slate-500">Est. Deprival Value:</span>
						<span class="font-bold text-emerald-400">${data.currentValue.toLocaleString()}</span>
					</div>
				{/if}

				{#if data.assetId}
					<div
						class="col-span-2 truncate border-t border-slate-800/40 pt-1 text-[10px] text-slate-500"
					>
						<span class="text-slate-600">ID:</span>
						{data.assetId}
					</div>
				{/if}
			</div>
		</div>
	{/if}
</div>
