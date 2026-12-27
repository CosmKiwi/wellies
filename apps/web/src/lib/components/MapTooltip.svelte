<!-- apps/web/src/lib/components/MapTooltip.svelte -->
<script lang="ts">
	export interface LeakTooltipData {
		status: string;
		priority: string;
		watertype: string;
	}

	export interface PipeTooltipData {
		sysId: number;
		sysName: string;
		netName: string;
		hierName: string;
		matCatName: string;
		matTypeName: string | null;
		matRaw: string | null;
		yr: number;
		diam: number;
		lengthM: number;
		currentValue: number;
		replacementCost: number;
		expectedLife: number;
		remainingLife: number | null;
		assetId: string | null;
	}

	let {
		x,
		y,
		type,
		data,
		pinned = false,
		onClose,
		onDrag
	}:
		| {
				x: number;
				y: number;
				type: 'leak';
				data: LeakTooltipData;
				pinned?: boolean;
				onClose?: () => void;
				onDrag?: (dx: number, dy: number) => void;
		  }
		| {
				x: number;
				y: number;
				type: 'pipe';
				data: PipeTooltipData;
				pinned?: boolean;
				onClose?: () => void;
				onDrag?: (dx: number, dy: number) => void;
		  } = $props();

	let isDragging = $state(false);
	let lastPointer = { x: 0, y: 0 };

	function handleHeaderPointerDown(e: PointerEvent) {
		if (!pinned || !onDrag) return;
		if ((e.target as HTMLElement).closest('button')) return;
		e.stopPropagation();
		isDragging = true;
		lastPointer = { x: e.clientX, y: e.clientY };
		(e.currentTarget as HTMLElement).setPointerCapture(e.pointerId);
	}

	function handleHeaderPointerMove(e: PointerEvent) {
		if (!isDragging || !onDrag) return;
		e.stopPropagation();
		const dx = e.clientX - lastPointer.x;
		const dy = e.clientY - lastPointer.y;
		lastPointer = { x: e.clientX, y: e.clientY };
		onDrag(dx, dy);
	}

	function handleHeaderPointerUp(e: PointerEvent) {
		if (!isDragging) return;
		e.stopPropagation();
		isDragging = false;
		if ((e.currentTarget as HTMLElement).hasPointerCapture(e.pointerId)) {
			(e.currentTarget as HTMLElement).releasePointerCapture(e.pointerId);
		}
	}

	// For hover tooltips, clamp inside the viewport; for pinned tooltips, follow map pan + user drag directly
	let posX = $derived(
		pinned ? x : typeof window !== 'undefined' && x + 340 > window.innerWidth ? x - 320 : x + 16
	);
	let posY = $derived(
		pinned ? y : typeof window !== 'undefined' && y + 280 > window.innerHeight ? y - 260 : y + 16
	);
	let leak = $derived(type === 'leak' ? (data as LeakTooltipData) : null);
	let pipe = $derived(type === 'pipe' ? (data as PipeTooltipData) : null);
	let badgeColor = $derived(
		pipe?.sysId === 1
			? 'bg-blue-500/20 text-blue-400 border-blue-500/30'
			: pipe?.sysId === 2
				? 'bg-purple-500/20 text-purple-400 border-purple-500/30'
				: 'bg-orange-500/20 text-orange-400 border-orange-500/30'
	);
</script>

<div
	class="{pinned
		? 'pointer-events-auto'
		: 'pointer-events-none'} absolute top-0 left-0 z-[1000] will-change-transform"
	style="transform: translate3d({posX}px, {posY}px, 0);"
>
	{#if leak}
		<div
			class="rounded-xl border {pinned
				? 'border-red-400/70 ring-1 ring-red-400/30'
				: 'border-red-500/40'} bg-slate-950/95 p-3 font-mono text-xs text-white shadow-2xl backdrop-blur-md"
		>
			<div
				class="mb-1.5 flex items-center justify-between gap-3 {pinned
					? 'cursor-grab touch-none select-none active:cursor-grabbing'
					: ''}"
				onpointerdown={handleHeaderPointerDown}
				onpointermove={handleHeaderPointerMove}
				onpointerup={handleHeaderPointerUp}
				onpointercancel={handleHeaderPointerUp}
				role="presentation"
			>
				<span class="font-bold tracking-wide text-red-400 uppercase">ACTIVE LEAK</span>
				<div class="flex items-center gap-1.5">
					<span class="rounded bg-red-500/20 px-1.5 py-0.5 text-[10px] font-bold text-red-300">
						{leak.priority}
					</span>
					{#if pinned && onClose}
						<button
							type="button"
							onclick={onClose}
							aria-label="Close tooltip"
							class="cursor-pointer rounded p-0.5 text-slate-400 transition-colors hover:bg-slate-800 hover:text-white"
						>
							✕
						</button>
					{/if}
				</div>
			</div>
			<div class="space-y-1 border-t border-slate-800 pt-1.5 text-slate-300">
				<div><span class="text-slate-500">Status:</span> {leak.status}</div>
				<div><span class="text-slate-500">Type:</span> {leak.watertype}</div>
			</div>
		</div>
	{:else if pipe}
		<div
			class="w-80 rounded-xl border {pinned
				? 'border-blue-400/70 ring-1 ring-blue-400/30'
				: 'border-slate-700'} bg-slate-950/95 p-3.5 font-sans text-xs text-white shadow-2xl backdrop-blur-md"
		>
			<div
				class="mb-2 flex items-center justify-between gap-2 {pinned
					? 'cursor-grab touch-none select-none active:cursor-grabbing'
					: ''}"
				onpointerdown={handleHeaderPointerDown}
				onpointermove={handleHeaderPointerMove}
				onpointerup={handleHeaderPointerUp}
				onpointercancel={handleHeaderPointerUp}
				role="presentation"
			>
				<span
					class="rounded border px-2 py-0.5 text-[10px] font-bold tracking-widest uppercase {badgeColor}"
				>
					{pipe.sysName}
				</span>
				<div class="flex items-center gap-2">
					<span class="font-mono text-[10px] text-slate-400">{pipe.netName}</span>
					{#if pinned && onClose}
						<button
							type="button"
							onclick={onClose}
							aria-label="Close tooltip"
							class="cursor-pointer rounded px-1 py-0.5 text-[11px] leading-none text-slate-400 transition-colors hover:bg-slate-800 hover:text-white"
						>
							✕
						</button>
					{/if}
				</div>
			</div>

			<!-- Headline: SI gap between diameter and units -->
			<div class="text-sm font-bold tracking-tight text-white">
				{pipe.diam > 0 ? `${pipe.diam} mm ` : ''}{pipe.matTypeName || pipe.matCatName}
			</div>

			<!-- Material Details: Canonical Category & Raw Asset String -->
			<div class="mt-1.5 mb-2.5 flex flex-wrap items-center gap-1.5 text-[10px]">
				<span class="rounded bg-slate-800/80 px-2 py-0.5 text-slate-400">
					Category: <span class="font-semibold text-slate-200">{pipe.matCatName}</span>
				</span>
				{#if pipe.matRaw && pipe.matRaw.trim() !== ''}
					<span
						class="rounded border border-slate-700/80 bg-slate-900 px-2 py-0.5 font-mono text-slate-400"
					>
						Raw: <span class="font-bold text-blue-300">{pipe.matRaw}</span>
					</span>
				{/if}
			</div>

			<div
				class="grid grid-cols-2 gap-x-4 gap-y-1.5 border-t border-slate-800/80 pt-2 font-mono text-[11px] text-slate-300"
			>
				<div>
					<span class="text-slate-500">Hierarchy:</span>
					<span class="text-slate-200">{pipe.hierName}</span>
				</div>
				<div>
					<span class="text-slate-500">Installed:</span>
					<span class="text-slate-200">{pipe.yr > 0 ? pipe.yr : 'Unknown'}</span>
				</div>
				<div>
					<span class="text-slate-500">Length:</span>
					<span class="text-slate-200"
						>{pipe.lengthM > 0 ? `${pipe.lengthM.toLocaleString()} m` : 'N/A'}</span
					>
				</div>
				<div>
					<span class="text-slate-500">Exp. Life:</span>
					<span class="text-slate-200"
						>{pipe.expectedLife > 0 ? `${pipe.expectedLife} yrs` : 'N/A'}</span
					>
				</div>

				<!-- Remaining Design Life -->
				<div class="col-span-2 flex items-center justify-between border-t border-slate-800/60 pt-1">
					<span class="text-slate-500">Rem. Life:</span>
					{#if pipe.remainingLife !== null}
						{#if pipe.remainingLife > 0}
							<span class="font-bold text-emerald-400">+{pipe.remainingLife} yrs</span>
						{:else if pipe.remainingLife === 0}
							<span class="font-bold text-amber-400">Due renewal (0 yrs)</span>
						{:else}
							<span class="font-bold text-red-400">Overdue ({pipe.remainingLife} yrs)</span>
						{/if}
					{:else}
						<span class="text-slate-500">N/A</span>
					{/if}
				</div>

				<!-- Financial Metrics -->
				{#if pipe.replacementCost > 0}
					<div
						class="col-span-2 flex items-center justify-between border-t border-slate-800/60 pt-1"
					>
						<span class="text-slate-500">Est. Replacement:</span>
						<span class="font-bold text-slate-200">${pipe.replacementCost.toLocaleString()}</span>
					</div>
				{/if}

				{#if pipe.currentValue > 0}
					<div class="col-span-2 flex items-center justify-between pt-0.5">
						<span class="text-slate-500">Est. Deprival Value:</span>
						<span class="font-bold text-emerald-400">${pipe.currentValue.toLocaleString()}</span>
					</div>
				{/if}

				{#if pipe.assetId}
					<div
						class="col-span-2 truncate border-t border-slate-800/40 pt-1 text-[10px] text-slate-500"
					>
						<span class="text-slate-600">ID:</span>
						{pipe.assetId}
					</div>
				{/if}
			</div>
		</div>
	{/if}
</div>
