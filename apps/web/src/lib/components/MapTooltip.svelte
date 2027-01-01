<!-- apps/web/src/lib/components/MapTooltip.svelte -->
<script lang="ts">
	import type { CohortOptions, YearTolerance } from '$lib/loaders/cohortTrace';
	import { ArrowDownRight, ArrowUpRight, GitBranch, Loader2 } from '@lucide/svelte';

	export interface LeakTooltipData {
		status: string;
		priority: string;
		watertype: string;
	}

	export interface PipeTooltipData {
		sysId: number;
		netId: number;
		hierId: number;
		matCatId: number;
		matTypeId: number;
		segmentId: number;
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

	const YEAR_TOLERANCE_OPTIONS: { value: YearTolerance; label: string }[] = [
		{ value: 'exact', label: 'Exact' },
		{ value: 2, label: '±2y' },
		{ value: 5, label: '±5y' },
		{ value: 'any', label: 'Any' }
	];

	let {
		x,
		y,
		type,
		data,
		pinned = false,
		hasPartitionGraph = false,
		isDirectedGraph = false,
		isLoadingGraph = false,
		graphError = null,
		activeTraceMode = null,
		cohortOptions = { sameMaterial: true, yearTolerance: 2, includeLaterals: false },
		onChangeCohortOptions,
		onSelectCohort,
		onTraceUpstream,
		onTraceDownstream,
		onClose,
		onDrag
	}:
		| {
				x: number;
				y: number;
				type: 'leak';
				data: LeakTooltipData;
				pinned?: boolean;
				hasPartitionGraph?: boolean;
				isDirectedGraph?: boolean;
				isLoadingGraph?: boolean;
				graphError?: string | null;
				activeTraceMode?: 'cohort' | 'upstream' | 'downstream' | null;
				cohortOptions?: CohortOptions;
				onChangeCohortOptions?: (opts: CohortOptions) => void;
				onSelectCohort?: () => void;
				onTraceUpstream?: () => void;
				onTraceDownstream?: () => void;
				onClose?: () => void;
				onDrag?: (dx: number, dy: number) => void;
		  }
		| {
				x: number;
				y: number;
				type: 'pipe';
				data: PipeTooltipData;
				pinned?: boolean;
				hasPartitionGraph?: boolean;
				isDirectedGraph?: boolean;
				isLoadingGraph?: boolean;
				graphError?: string | null;
				activeTraceMode?: 'cohort' | 'upstream' | 'downstream' | null;
				cohortOptions?: CohortOptions;
				onChangeCohortOptions?: (opts: CohortOptions) => void;
				onSelectCohort?: () => void;
				onTraceUpstream?: () => void;
				onTraceDownstream?: () => void;
				onClose?: () => void;
				onDrag?: (dx: number, dy: number) => void;
		  } = $props();

	let showCohortSettings = $state(false);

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

			{#if pinned && hasPartitionGraph && pipe.segmentId > 0}
				<div class="mt-2.5 space-y-2 border-t border-slate-800 pt-2.5">
					<div class="flex items-center justify-between gap-2">
						<button
							type="button"
							disabled={isLoadingGraph}
							onclick={() => onSelectCohort?.()}
							class={[
								'flex flex-1 cursor-pointer items-center justify-center gap-1.5 rounded-lg border px-2.5 py-1.5 text-[11px] font-bold transition-colors disabled:opacity-50',
								activeTraceMode === 'cohort'
									? 'border-emerald-500/60 bg-emerald-500/20 text-emerald-300'
									: 'border-slate-700 bg-slate-900 text-slate-200 hover:border-emerald-500/50 hover:text-white'
							]}
						>
							{#if isLoadingGraph}
								<Loader2 class="h-3.5 w-3.5 animate-spin" />
							{:else}
								<GitBranch class="h-3.5 w-3.5 text-emerald-400" />
							{/if}
							<span>Select Connected Cohort</span>
						</button>
						<button
							type="button"
							onclick={() => (showCohortSettings = !showCohortSettings)}
							title="Cohort filter options"
							class="cursor-pointer rounded-lg border border-slate-700 bg-slate-900 px-2 py-1.5 text-[10px] font-semibold text-slate-400 hover:border-slate-500 hover:text-white"
						>
							{showCohortSettings ? 'Hide' : 'Opts'}
						</button>
					</div>

					{#if showCohortSettings || activeTraceMode === 'cohort'}
						<div
							class="space-y-1.5 rounded-lg border border-slate-800 bg-slate-900/70 p-2 text-[10px]"
						>
							<div class="flex items-center justify-between gap-2">
								<label class="flex cursor-pointer items-center gap-1.5 text-slate-300">
									<input
										type="checkbox"
										checked={cohortOptions.sameMaterial}
										onchange={(e) =>
											onChangeCohortOptions?.({
												...cohortOptions,
												sameMaterial: (e.currentTarget as HTMLInputElement).checked
											})}
										class="accent-emerald-500"
									/>
									<span>Same Material</span>
								</label>
								<button
									type="button"
									onclick={() =>
										onChangeCohortOptions?.({
											...cohortOptions,
											includeLaterals: !cohortOptions.includeLaterals
										})}
									class={[
										'cursor-pointer rounded border px-1.5 py-0.5 font-semibold transition-colors',
										cohortOptions.includeLaterals
											? 'border-emerald-500/50 bg-emerald-500/15 text-emerald-300'
											: 'border-slate-700 bg-slate-950 text-slate-400 hover:text-slate-200'
									]}
								>
									{cohortOptions.includeLaterals ? '+ Laterals' : 'Mains Only'}
								</button>
							</div>
							<div class="flex items-center justify-between gap-1">
								<span class="text-slate-500">Year:</span>
								<div class="flex items-center gap-1">
									{#each YEAR_TOLERANCE_OPTIONS as opt (String(opt.value))}
										<button
											type="button"
											onclick={() =>
												onChangeCohortOptions?.({
													...cohortOptions,
													yearTolerance: opt.value
												})}
											class={[
												'cursor-pointer rounded px-1.5 py-0.5 font-mono transition-colors',
												cohortOptions.yearTolerance === opt.value
													? 'bg-blue-600/80 font-bold text-white'
													: 'bg-slate-950 text-slate-400 hover:text-slate-200'
											]}
										>
											{opt.label}
										</button>
									{/each}
								</div>
							</div>
						</div>
					{/if}

					{#if isDirectedGraph}
						<div class="grid grid-cols-2 gap-1.5">
							<button
								type="button"
								disabled={isLoadingGraph}
								onclick={() => onTraceUpstream?.()}
								class={[
									'flex cursor-pointer items-center justify-center gap-1 rounded-lg border px-2 py-1.5 text-[11px] font-bold transition-colors disabled:opacity-50',
									activeTraceMode === 'upstream'
										? 'border-sky-500/60 bg-sky-500/20 text-sky-300'
										: 'border-slate-700 bg-slate-900 text-slate-200 hover:border-sky-500/50 hover:text-white'
								]}
							>
								<ArrowUpRight class="h-3.5 w-3.5 text-sky-400" />
								<span>Upstream</span>
							</button>
							<button
								type="button"
								disabled={isLoadingGraph}
								onclick={() => onTraceDownstream?.()}
								class={[
									'flex cursor-pointer items-center justify-center gap-1 rounded-lg border px-2 py-1.5 text-[11px] font-bold transition-colors disabled:opacity-50',
									activeTraceMode === 'downstream'
										? 'border-amber-500/60 bg-amber-500/20 text-amber-300'
										: 'border-slate-700 bg-slate-900 text-slate-200 hover:border-amber-500/50 hover:text-white'
								]}
							>
								<ArrowDownRight class="h-3.5 w-3.5 text-amber-400" />
								<span>Downstream</span>
							</button>
						</div>
					{:else}
						<div class="text-center text-[10px] text-slate-500">
							Potable network · Topology-only (no valves yet)
						</div>
					{/if}

					{#if graphError}
						<div class="rounded bg-red-950/60 px-2 py-1 text-[10px] text-red-300">
							{graphError}
						</div>
					{/if}
				</div>
			{/if}
		</div>
	{/if}
</div>
