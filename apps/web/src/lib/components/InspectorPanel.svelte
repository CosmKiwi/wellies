<!-- apps/web/src/lib/components/InspectorPanel.svelte -->
<script lang="ts">
	import { onMount } from 'svelte';
	import { SvelteSet } from 'svelte/reactivity';
	import type {
		ActiveNetworkHighlight,
		CohortOptions,
		CohortSegmentItem,
		DiameterTolerance,
		YearTolerance
	} from '$lib/loaders/cohortTrace';
	import type { TileTaxonomy } from '$lib/loaders/tileMetadata';
	import type { PipeTooltipData } from '$lib/components/MapTooltip.svelte';
	import {
		ArrowDownRight,
		ArrowUpRight,
		Check,
		ChevronDown,
		ChevronRight,
		Copy,
		ExternalLink,
		GitBranch,
		Loader2,
		PanelRightClose,
		X
	} from '@lucide/svelte';

	const DEFAULT_WIDTH = 368;
	const MIN_WIDTH = 300;
	const MAX_WIDTH = 720;
	const WIDTH_STORAGE_KEY = 'wellies:inspector-width';

	const YEAR_TOLERANCE_OPTIONS: { value: YearTolerance; label: string }[] = [
		{ value: 'exact', label: 'Exact' },
		{ value: 2, label: '±2y' },
		{ value: 5, label: '±5y' },
		{ value: 'any', label: 'Any' }
	];

	const DIAMETER_TOLERANCE_OPTIONS: { value: DiameterTolerance; label: string }[] = [
		{ value: 'exact', label: 'Exact' },
		{ value: 25, label: '±25' },
		{ value: 50, label: '±50' },
		{ value: 'any', label: 'Any' }
	];

	let {
		open = $bindable(false),
		width = $bindable(DEFAULT_WIDTH),
		isResizing = $bindable(false),
		standalone = false,
		connected = true,
		pipe = null,
		highlight = null,
		taxonomy = null,
		hasPartitionGraph = false,
		isDirectedGraph = false,
		isLoadingGraph = false,
		graphError = null,
		cohortOptions = {
			sameMaterial: true,
			yearTolerance: 2,
			diameterTolerance: 'any',
			includeLaterals: false
		},
		onChangeCohortOptions,
		onSelectCohort,
		onTraceUpstream,
		onTraceDownstream,
		onClearSelection,
		onPopOut,
		onHoverSegment
	}: {
		open: boolean;
		width?: number;
		isResizing?: boolean;
		standalone?: boolean;
		connected?: boolean;
		pipe: PipeTooltipData | null;
		highlight: ActiveNetworkHighlight | null;
		taxonomy?: TileTaxonomy | null;
		hasPartitionGraph?: boolean;
		isDirectedGraph?: boolean;
		isLoadingGraph?: boolean;
		graphError?: string | null;
		cohortOptions?: CohortOptions;
		onChangeCohortOptions?: (opts: CohortOptions) => void;
		onSelectCohort?: () => void;
		onTraceUpstream?: () => void;
		onTraceDownstream?: () => void;
		onClearSelection?: () => void;
		onPopOut?: () => void;
		onHoverSegment?: (segmentId: number | null) => void;
	} = $props();

	let collapsedNodes = new SvelteSet<number>();
	let expandedDetails = new SvelteSet<number>();
	let hoveredRowSegmentId = $state<number | null>(null);
	let copiedId = $state<string | null>(null);
	let copyTimer: ReturnType<typeof setTimeout> | null = null;

	async function copyAssetId(id: string) {
		try {
			await navigator.clipboard.writeText(id);
			copiedId = id;
			if (copyTimer) clearTimeout(copyTimer);
			copyTimer = setTimeout(() => {
				copiedId = null;
				copyTimer = null;
			}, 1500);
		} catch {
			// Ignore clipboard errors in restricted contexts
		}
	}
	let dragStartX = 0;
	let dragStartWidth = DEFAULT_WIDTH;

	function clampWidth(next: number): number {
		const viewportMax =
			typeof window !== 'undefined'
				? Math.max(MIN_WIDTH, Math.floor(window.innerWidth * 0.65))
				: MAX_WIDTH;
		return Math.round(Math.max(MIN_WIDTH, Math.min(Math.min(MAX_WIDTH, viewportMax), next)));
	}

	onMount(() => {
		if (standalone) return;
		try {
			const saved = localStorage.getItem(WIDTH_STORAGE_KEY);
			if (saved) {
				const parsed = Number(saved);
				if (Number.isFinite(parsed) && parsed >= MIN_WIDTH) {
					width = clampWidth(parsed);
				}
			}
		} catch {
			// Ignore storage errors in private browsing
		}
	});

	function handleResizeStart(e: PointerEvent) {
		if (standalone) return;
		e.preventDefault();
		isResizing = true;
		dragStartX = e.clientX;
		dragStartWidth = width;
		(e.currentTarget as HTMLElement).setPointerCapture(e.pointerId);
	}

	function handleResizeMove(e: PointerEvent) {
		if (!isResizing) return;
		const delta = dragStartX - e.clientX;
		width = clampWidth(dragStartWidth + delta);
	}

	function handleResizeEnd(e: PointerEvent) {
		if (!isResizing) return;
		isResizing = false;
		if ((e.currentTarget as HTMLElement).hasPointerCapture(e.pointerId)) {
			(e.currentTarget as HTMLElement).releasePointerCapture(e.pointerId);
		}
		try {
			localStorage.setItem(WIDTH_STORAGE_KEY, String(width));
		} catch {
			// Ignore storage errors
		}
	}

	function handleResizeReset() {
		width = DEFAULT_WIDTH;
		try {
			localStorage.setItem(WIDTH_STORAGE_KEY, String(width));
		} catch {
			// Ignore storage errors
		}
	}

	interface TreeRow {
		item: CohortSegmentItem;
		depth: number;
		hasChildren: boolean;
	}

	function formatNzd(amount: number): string {
		if (amount >= 1_000_000) return `$${(amount / 1_000_000).toFixed(2)}M`;
		if (amount >= 1_000) return `$${Math.round(amount / 1_000).toLocaleString()}k`;
		return `$${Math.round(amount).toLocaleString()}`;
	}

	function resolveMaterialLabel(item: CohortSegmentItem): string {
		return (
			taxonomy?.material_type?.[item.materialType]?.label ??
			taxonomy?.material_category?.[item.materialCategory]?.label ??
			'Unknown'
		);
	}

	function resolveMaterialCategoryLabel(item: CohortSegmentItem): string {
		return taxonomy?.material_category?.[item.materialCategory]?.label ?? 'Unknown';
	}

	function resolveHierarchyLabel(item: CohortSegmentItem): string {
		return taxonomy?.network_hierarchy?.[item.networkHierarchy]?.label ?? 'General Network';
	}

	function toggleDetail(segmentId: number) {
		if (expandedDetails.has(segmentId)) {
			expandedDetails.delete(segmentId);
		} else {
			expandedDetails.add(segmentId);
		}
	}

	function handleRowHover(segmentId: number | null) {
		if (hoveredRowSegmentId === segmentId) return;
		hoveredRowSegmentId = segmentId;
		onHoverSegment?.(segmentId);
	}

	let badgeColor = $derived(
		pipe?.sysId === 1
			? 'bg-blue-500/20 text-blue-400 border-blue-500/30'
			: pipe?.sysId === 2
				? 'bg-purple-500/20 text-purple-400 border-purple-500/30'
				: 'bg-orange-500/20 text-orange-400 border-orange-500/30'
	);

	let materialSummary = $derived.by(() => {
		if (!highlight || highlight.mode !== 'cohort') return '';
		const names: string[] = [];
		for (const id of highlight.materialTypeIds) {
			const label = taxonomy?.material_type?.[id]?.label;
			if (label && !names.includes(label)) names.push(label);
		}
		if (names.length === 0) {
			for (const id of highlight.materialCategoryIds) {
				const label = taxonomy?.material_category?.[id]?.label;
				if (label && !names.includes(label)) names.push(label);
			}
		}
		if (names.length === 0) return 'Unknown';
		if (names.length <= 2) return names.join(', ');
		return `${names[0]} +${names.length - 1}`;
	});

	let visibleTreeRows = $derived.by<TreeRow[]>(() => {
		if (!highlight || highlight.mode !== 'cohort' || highlight.segments.length === 0) return [];
		const childrenByParent: Record<number, CohortSegmentItem[]> = {};
		const roots: CohortSegmentItem[] = [];

		for (const seg of highlight.segments) {
			if (seg.parentSegmentId === null) {
				roots.push(seg);
			} else {
				const list = childrenByParent[seg.parentSegmentId];
				if (list) {
					list.push(seg);
				} else {
					childrenByParent[seg.parentSegmentId] = [seg];
				}
			}
		}

		const rows: TreeRow[] = [];
		const visit = (item: CohortSegmentItem, depth: number) => {
			const children = childrenByParent[item.segmentId] ?? [];
			rows.push({
				item,
				depth,
				hasChildren: children.length > 0
			});
			if (children.length > 0 && !collapsedNodes.has(item.segmentId)) {
				for (const child of children) {
					visit(child, depth + 1);
				}
			}
		};

		for (const root of roots) {
			visit(root, 0);
		}
		return rows;
	});

	function toggleNode(segmentId: number) {
		if (collapsedNodes.has(segmentId)) {
			collapsedNodes.delete(segmentId);
		} else {
			collapsedNodes.add(segmentId);
		}
	}
</script>

{#if open || standalone}
	<aside
		aria-label="Pipe Inspector"
		style={standalone ? undefined : `--inspector-w: ${width}px;`}
		class={[
			'flex flex-col text-xs text-slate-200',
			standalone
				? 'h-[100dvh] w-full bg-slate-950'
				: 'fixed inset-x-0 bottom-0 z-30 max-h-[75dvh] rounded-t-2xl border-t border-slate-800 bg-slate-950/92 shadow-2xl backdrop-blur-xl sm:inset-x-auto sm:top-16 sm:right-4 sm:bottom-4 sm:max-h-none sm:w-[var(--inspector-w)] sm:rounded-2xl sm:border',
			isResizing ? 'select-none' : 'select-text'
		]}
	>
		{#if !standalone}
			<!-- Left-edge horizontal resize grab handle (desktop) -->
			<div
				role="separator"
				aria-orientation="vertical"
				aria-label="Resize inspector panel"
				title="Drag to resize · Double-click to reset"
				onpointerdown={handleResizeStart}
				onpointermove={handleResizeMove}
				onpointerup={handleResizeEnd}
				onpointercancel={handleResizeEnd}
				ondblclick={handleResizeReset}
				class="group absolute inset-y-3 -left-1.5 z-10 hidden w-3 cursor-col-resize items-center justify-center sm:flex"
			>
				<div
					class={[
						'h-12 w-1 rounded-full transition-colors',
						isResizing
							? 'bg-blue-400 shadow-[0_0_8px_rgba(96,165,250,0.6)]'
							: 'bg-slate-700/60 group-hover:bg-blue-400/80'
					]}
				></div>
			</div>
		{/if}

		<!-- Panel Header -->
		<div class="flex items-center justify-between border-b border-slate-800 px-4 py-3">
			<div class="flex items-center gap-2">
				<span class="text-[11px] font-bold tracking-widest text-slate-200 uppercase">
					Inspector
				</span>
				{#if standalone}
					<span
						class={[
							'inline-flex items-center gap-1 rounded px-1.5 py-0.5 text-[9px] font-bold uppercase',
							connected ? 'bg-emerald-500/15 text-emerald-300' : 'bg-slate-800 text-slate-400'
						]}
					>
						<span
							class={['h-1.5 w-1.5 rounded-full', connected ? 'bg-emerald-400' : 'bg-slate-500']}
						></span>
						{connected ? 'Live Sync' : 'Waiting'}
					</span>
				{/if}
				{#if highlight}
					<span
						class={[
							'rounded px-1.5 py-0.5 text-[9px] font-bold uppercase',
							highlight.mode === 'cohort'
								? 'bg-emerald-500/20 text-emerald-300'
								: highlight.mode === 'upstream'
									? 'bg-sky-500/20 text-sky-300'
									: 'bg-amber-500/20 text-amber-300'
						]}
					>
						{highlight.mode === 'cohort'
							? `Cohort · ${highlight.segmentCount}`
							: highlight.mode === 'upstream'
								? 'Upstream'
								: 'Downstream'}
					</span>
				{/if}
			</div>

			<div class="flex items-center gap-1">
				{#if pipe || highlight}
					<button
						type="button"
						onclick={() => onClearSelection?.()}
						title="Clear selection & trace (Esc)"
						class="inline-flex cursor-pointer items-center gap-1 rounded-lg border border-slate-800 bg-slate-900 px-2 py-1 text-[10px] font-semibold text-slate-400 transition-colors hover:border-slate-600 hover:text-white"
					>
						<X class="h-3 w-3" />
						<span>Clear</span>
					</button>
				{/if}
				{#if !standalone && onPopOut}
					<button
						type="button"
						onclick={() => onPopOut?.()}
						aria-label="Pop out inspector to separate window"
						title="Pop out to separate window"
						class="hidden cursor-pointer rounded-lg p-1 text-slate-400 transition-colors hover:bg-slate-800 hover:text-white sm:inline-flex"
					>
						<ExternalLink class="h-3.5 w-3.5" />
					</button>
				{/if}
				{#if !standalone}
					<button
						type="button"
						onclick={() => (open = false)}
						aria-label="Collapse inspector panel"
						title="Collapse panel"
						class="cursor-pointer rounded-lg p-1 text-slate-400 transition-colors hover:bg-slate-800 hover:text-white"
					>
						<PanelRightClose class="h-4 w-4" />
					</button>
				{/if}
			</div>
		</div>

		<!-- Scrollable Body -->
		<div
			class={[
				'flex-1 space-y-4 overflow-y-auto p-4',
				standalone ? '' : 'pb-[calc(7rem+env(safe-area-inset-bottom))] sm:pb-4'
			]}
		>
			{#if !pipe}
				<div
					class="rounded-xl border border-dashed border-slate-800 bg-slate-900/40 p-6 text-center text-slate-400"
				>
					<p class="font-medium text-slate-300">No pipe selected</p>
					<p class="mt-1 text-[11px] text-slate-500">
						Click any pipe on the map to inspect its attributes, select its connected renewal
						cohort, or run a gravity trace.
					</p>
				</div>
			{:else}
				<!-- Selected Pipe Summary -->
				<div class="space-y-3 rounded-xl border border-slate-800 bg-slate-900/60 p-3.5">
					<div class="flex items-center justify-between gap-2">
						<span
							class="rounded border px-2 py-0.5 text-[10px] font-bold tracking-widest uppercase {badgeColor}"
						>
							{pipe.sysName}
						</span>
						<span class="truncate text-[11px] font-medium text-slate-400">{pipe.netName}</span>
					</div>

					<div>
						<div class="text-sm font-bold text-white">
							{pipe.diam > 0 ? `${pipe.diam} mm ` : ''}{pipe.matTypeName || pipe.matCatName}
						</div>
						<div class="mt-1 flex flex-wrap items-center gap-1.5 text-[10px] text-slate-400">
							<span class="rounded bg-slate-800/80 px-1.5 py-0.5"
								>Category: <strong class="text-slate-300">{pipe.matCatName}</strong></span
							>
							{#if pipe.matRaw}
								<span class="rounded bg-slate-800/80 px-1.5 py-0.5 font-mono"
									>Raw: <strong class="text-slate-300">{pipe.matRaw}</strong></span
								>
							{/if}
						</div>
					</div>

					<div
						class="grid grid-cols-2 gap-x-3 gap-y-1.5 border-t border-slate-800/80 pt-2.5 font-mono text-[11px]"
					>
						<div>
							<span class="text-slate-500">Hierarchy:</span>
							<span class="font-sans text-slate-200">{pipe.hierName}</span>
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
						<div
							class="col-span-2 flex items-center justify-between border-t border-slate-800/60 pt-1.5"
						>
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
						{#if pipe.replacementCost > 0}
							<div
								class="col-span-2 flex items-center justify-between border-t border-slate-800/60 pt-1"
							>
								<span class="text-slate-500">Est. Replacement:</span>
								<span class="font-bold text-slate-200"
									>${pipe.replacementCost.toLocaleString()}</span
								>
							</div>
						{/if}
						{#if pipe.currentValue > 0}
							<div class="col-span-2 flex items-center justify-between pt-0.5">
								<span class="text-slate-500">Est. Deprival Value:</span>
								<span class="font-bold text-emerald-400">${pipe.currentValue.toLocaleString()}</span
								>
							</div>
						{/if}
						{#if pipe.assetId}
							<div
								class="col-span-2 flex items-center justify-between gap-2 border-t border-slate-800/40 pt-1.5 text-[10px] text-slate-400"
							>
								<span class="truncate select-text">
									<span class="text-slate-600 select-none">ID:</span>
									<span class="font-mono text-slate-300">{pipe.assetId}</span>
								</span>
								<button
									type="button"
									onclick={() => copyAssetId(pipe.assetId!)}
									aria-label="Copy asset ID"
									title={copiedId === pipe.assetId ? 'Copied!' : 'Copy asset ID'}
									class="inline-flex shrink-0 cursor-pointer items-center gap-1 rounded border border-slate-800 bg-slate-900 px-1.5 py-0.5 text-[9px] font-medium text-slate-400 transition-colors hover:border-slate-600 hover:text-white"
								>
									{#if copiedId === pipe.assetId}
										<Check class="h-2.5 w-2.5 text-emerald-400" />
										<span class="text-emerald-400">Copied</span>
									{:else}
										<Copy class="h-2.5 w-2.5" />
										<span>Copy</span>
									{/if}
								</button>
							</div>
						{/if}
					</div>
				</div>

				<!-- Network Actions (Cohort + Gravity Trace) -->
				{#if hasPartitionGraph && pipe.segmentId > 0}
					<div class="space-y-2.5 rounded-xl border border-slate-800 bg-slate-900/60 p-3.5">
						<div class="text-[10px] font-bold tracking-widest text-slate-400 uppercase">
							Network Analysis
						</div>

						<button
							type="button"
							disabled={isLoadingGraph}
							onclick={() => onSelectCohort?.()}
							class={[
								'flex w-full cursor-pointer items-center justify-center gap-1.5 rounded-lg border px-3 py-2 text-[11px] font-bold transition-colors disabled:opacity-50',
								highlight?.mode === 'cohort'
									? 'border-emerald-500/60 bg-emerald-500/20 text-emerald-300'
									: 'border-slate-700 bg-slate-950 text-slate-200 hover:border-emerald-500/50 hover:text-white'
							]}
						>
							{#if isLoadingGraph}
								<Loader2 class="h-3.5 w-3.5 animate-spin" />
							{:else}
								<GitBranch class="h-3.5 w-3.5 text-emerald-400" />
							{/if}
							<span>Select Connected Cohort</span>
						</button>

						<!-- Compact Cohort Controls -->
						<div
							class="space-y-1.5 rounded-lg border border-slate-800/90 bg-slate-950/70 p-2 text-[10px]"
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
											: 'border-slate-700 bg-slate-900 text-slate-400 hover:text-slate-200'
									]}
								>
									{cohortOptions.includeLaterals ? '+ Laterals' : 'Mains Only'}
								</button>
							</div>
							<div class="flex items-center justify-between gap-1">
								<span class="text-slate-500">Year Tol:</span>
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
													: 'bg-slate-900 text-slate-400 hover:text-slate-200'
											]}
										>
											{opt.label}
										</button>
									{/each}
								</div>
							</div>
							<div class="flex items-center justify-between gap-1">
								<span class="text-slate-500">Size (mm):</span>
								<div class="flex items-center gap-1">
									{#each DIAMETER_TOLERANCE_OPTIONS as opt (String(opt.value))}
										<button
											type="button"
											onclick={() =>
												onChangeCohortOptions?.({
													...cohortOptions,
													diameterTolerance: opt.value
												})}
											class={[
												'cursor-pointer rounded px-1.5 py-0.5 font-mono transition-colors',
												(cohortOptions.diameterTolerance ?? 'any') === opt.value
													? 'bg-blue-600/80 font-bold text-white'
													: 'bg-slate-900 text-slate-400 hover:text-slate-200'
											]}
										>
											{opt.label}
										</button>
									{/each}
								</div>
							</div>
						</div>

						{#if isDirectedGraph}
							<div class="grid grid-cols-2 gap-1.5 pt-0.5">
								<button
									type="button"
									disabled={isLoadingGraph}
									onclick={() => onTraceUpstream?.()}
									class={[
										'flex cursor-pointer items-center justify-center gap-1 rounded-lg border px-2 py-1.5 text-[11px] font-bold transition-colors disabled:opacity-50',
										highlight?.mode === 'upstream'
											? 'border-sky-500/60 bg-sky-500/20 text-sky-300'
											: 'border-slate-700 bg-slate-950 text-slate-200 hover:border-sky-500/50 hover:text-white'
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
										highlight?.mode === 'downstream'
											? 'border-amber-500/60 bg-amber-500/20 text-amber-300'
											: 'border-slate-700 bg-slate-950 text-slate-200 hover:border-amber-500/50 hover:text-white'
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

				<!-- Active Cohort or Gravity Trace Results -->
				{#if highlight}
					{#if highlight.mode === 'cohort'}
						<div class="space-y-3 rounded-xl border border-emerald-500/30 bg-slate-900/70 p-3.5">
							<div class="flex items-center justify-between">
								<span class="text-[10px] font-bold tracking-widest text-emerald-300 uppercase">
									Connected Cohort
								</span>
								<span class="font-mono text-[10px] text-slate-500">{highlight.elapsedMs} ms</span>
							</div>

							<div class="grid grid-cols-2 gap-3 font-mono text-[11px]">
								<div>
									<div class="font-sans text-[9px] font-bold text-slate-500 uppercase">
										Segments
									</div>
									<div class="font-bold text-white">{highlight.segmentCount.toLocaleString()}</div>
								</div>
								<div>
									<div class="font-sans text-[9px] font-bold text-slate-500 uppercase">
										Total Length
									</div>
									<div class="font-bold text-emerald-400">
										{highlight.totalLengthKm.toLocaleString()} km
									</div>
								</div>
								<div>
									<div class="font-sans text-[9px] font-bold text-slate-500 uppercase">
										Install Span
									</div>
									<div class="text-slate-200">
										{#if highlight.yearSpan}
											{highlight.yearSpan[0] === highlight.yearSpan[1]
												? highlight.yearSpan[0]
												: `${highlight.yearSpan[0]}–${highlight.yearSpan[1]}`}
										{:else}
											Unknown
										{/if}
									</div>
								</div>
								<div>
									<div class="font-sans text-[9px] font-bold text-slate-500 uppercase">
										Replacement {highlight.replacementCostIsEstimated ? '(est.)' : ''}
									</div>
									<div class="font-bold text-blue-300">
										{formatNzd(highlight.estReplacementCostNzd)}
									</div>
								</div>
							</div>

							<div
								class="flex flex-wrap gap-x-3 gap-y-1 border-t border-slate-800/80 pt-2 text-[11px] text-slate-400"
							>
								<span><strong class="text-slate-300">Material:</strong> {materialSummary}</span>
								{#if highlight.diameterRangeMm}
									<span>
										<strong class="text-slate-300">Size:</strong>
										<span class="font-mono">
											{highlight.diameterRangeMm[0] === highlight.diameterRangeMm[1]
												? `${highlight.diameterRangeMm[0]} mm`
												: `${highlight.diameterRangeMm[0]}–${highlight.diameterRangeMm[1]} mm`}
										</span>
									</span>
								{/if}
								{#if highlight.avgRemainingLife !== null}
									<span>
										<strong class="text-slate-300">Rem. Life:</strong>
										<span
											class={[
												'font-mono font-semibold',
												highlight.avgRemainingLife < 15 ? 'text-amber-400' : 'text-emerald-400'
											]}
										>
											{highlight.avgRemainingLife > 0
												? `+${highlight.avgRemainingLife}`
												: highlight.avgRemainingLife} yrs
										</span>
									</span>
								{/if}
							</div>

							{#if highlight.hitUnloadedBoundary}
								<div class="text-[10px] text-amber-300/90">
									Matched within loaded map area — zoom out or pan to expand cohort coverage.
								</div>
							{/if}

							<!-- Connected Pipe Tree -->
							{#if visibleTreeRows.length > 0}
								<div class="border-t border-slate-800/80 pt-2.5">
									<div
										class="mb-1.5 flex items-center justify-between text-[9px] font-bold tracking-wider text-slate-500 uppercase"
									>
										<span>Connected Pipes ({highlight.segmentCount})</span>
										<span>Yr · Mat · Size</span>
									</div>
									<div
										role="list"
										onmouseleave={() => handleRowHover(null)}
										class={[
											'space-y-0.5 overflow-y-auto rounded-lg border border-slate-800/80 bg-slate-950/70 p-1 font-mono text-[10px]',
											standalone ? 'max-h-[45vh]' : 'max-h-72'
										]}
									>
										{#each visibleTreeRows as row (row.item.segmentId)}
											<div
												role="listitem"
												onmouseenter={() => handleRowHover(row.item.segmentId)}
												onmouseleave={() => {
													if (hoveredRowSegmentId === row.item.segmentId) {
														handleRowHover(null);
													}
												}}
												class={[
													'rounded transition-colors',
													hoveredRowSegmentId === row.item.segmentId
														? 'bg-sky-500/15 ring-1 ring-sky-500/35'
														: expandedDetails.has(row.item.segmentId)
															? 'bg-slate-900/90 ring-1 ring-slate-700/70'
															: 'hover:bg-slate-800/70'
												]}
											>
												<div
													role="button"
													tabindex="0"
													onclick={() => toggleDetail(row.item.segmentId)}
													onkeydown={(e) => {
														if (e.key === 'Enter' || e.key === ' ') {
															e.preventDefault();
															toggleDetail(row.item.segmentId);
														}
													}}
													class="cursor-pointer px-1 py-1"
													style="padding-left: {Math.min(row.depth, 6) * 12 + 4}px"
												>
													<div class="flex items-center justify-between gap-1.5">
														<div class="flex min-w-0 items-center gap-1">
															{#if row.hasChildren}
																<button
																	type="button"
																	onclick={(e) => {
																		e.stopPropagation();
																		toggleNode(row.item.segmentId);
																	}}
																	aria-label={collapsedNodes.has(row.item.segmentId)
																		? 'Expand branch'
																		: 'Collapse branch'}
																	class="cursor-pointer rounded p-0.5 text-slate-400 hover:bg-slate-700 hover:text-white"
																>
																	{#if collapsedNodes.has(row.item.segmentId)}
																		<ChevronRight class="h-3 w-3" />
																	{:else}
																		<ChevronDown class="h-3 w-3 text-emerald-400" />
																	{/if}
																</button>
															{:else}
																<span class="inline-block w-3.5 text-center text-slate-600">└</span>
															{/if}

															{#if row.depth === 0}
																<span
																	class="rounded bg-emerald-500/20 px-1 font-sans text-[8px] font-bold text-emerald-300 uppercase"
																>
																	Seed
																</span>
															{/if}

															<span class="truncate font-semibold text-slate-200">
																{row.item.assetId ?? `Seg #${row.item.segmentId}`}
															</span>
														</div>
														<span class="shrink-0 text-emerald-400">
															{row.item.lengthM.toLocaleString()}m
														</span>
													</div>
													<div
														class="mt-0.5 flex items-center gap-2 pl-4 text-[9px] text-slate-400"
													>
														<span>{row.item.installYear > 0 ? row.item.installYear : 'Unk'}</span>
														<span>·</span>
														<span class="truncate font-sans">{resolveMaterialLabel(row.item)}</span>
														<span>·</span>
														<span>{row.item.diameterMm > 0 ? `${row.item.diameterMm}mm` : '—'}</span
														>
													</div>
												</div>

												{#if expandedDetails.has(row.item.segmentId)}
													<div
														class="mx-1.5 mb-1.5 space-y-2 rounded-lg border border-slate-800 bg-slate-950/90 p-2.5 font-sans text-[10px]"
													>
														<div>
															<div class="font-bold text-white">
																{row.item.diameterMm > 0
																	? `${row.item.diameterMm} mm `
																	: ''}{resolveMaterialLabel(row.item)}
															</div>
															<div
																class="mt-1 flex flex-wrap items-center gap-1 text-[9px] text-slate-400"
															>
																<span class="rounded bg-slate-800/80 px-1.5 py-0.5"
																	>Category: <strong class="text-slate-300"
																		>{resolveMaterialCategoryLabel(row.item)}</strong
																	></span
																>
																{#if row.item.materialRaw}
																	<span class="rounded bg-slate-800/80 px-1.5 py-0.5 font-mono"
																		>Raw: <strong class="text-slate-300"
																			>{row.item.materialRaw}</strong
																		></span
																	>
																{/if}
															</div>
														</div>

														<div
															class="grid grid-cols-2 gap-x-2.5 gap-y-1 border-t border-slate-800/80 pt-2 font-mono text-[10px]"
														>
															<div>
																<span class="text-slate-500">Hierarchy:</span>
																<span class="font-sans text-slate-200"
																	>{resolveHierarchyLabel(row.item)}</span
																>
															</div>
															<div>
																<span class="text-slate-500">Installed:</span>
																<span class="text-slate-200"
																	>{row.item.installYear > 0
																		? row.item.installYear
																		: 'Unknown'}</span
																>
															</div>
															<div>
																<span class="text-slate-500">Length:</span>
																<span class="text-slate-200"
																	>{row.item.lengthM > 0
																		? `${row.item.lengthM.toLocaleString()} m`
																		: 'N/A'}</span
																>
															</div>
															<div>
																<span class="text-slate-500">Exp. Life:</span>
																<span class="text-slate-200"
																	>{row.item.expectedLife > 0
																		? `${row.item.expectedLife} yrs`
																		: 'N/A'}</span
																>
															</div>
															<div
																class="col-span-2 flex items-center justify-between border-t border-slate-800/60 pt-1"
															>
																<span class="text-slate-500">Rem. Life:</span>
																{#if row.item.remainingLife !== null}
																	{#if row.item.remainingLife > 0}
																		<span class="font-bold text-emerald-400"
																			>+{row.item.remainingLife} yrs</span
																		>
																	{:else if row.item.remainingLife === 0}
																		<span class="font-bold text-amber-400">Due renewal (0 yrs)</span
																		>
																	{:else}
																		<span class="font-bold text-red-400"
																			>Overdue ({row.item.remainingLife} yrs)</span
																		>
																	{/if}
																{:else}
																	<span class="text-slate-500">N/A</span>
																{/if}
															</div>
															{#if row.item.replacementCost > 0}
																<div
																	class="col-span-2 flex items-center justify-between border-t border-slate-800/60 pt-1"
																>
																	<span class="text-slate-500">Est. Replacement:</span>
																	<span class="font-bold text-slate-200"
																		>${row.item.replacementCost.toLocaleString()}</span
																	>
																</div>
															{/if}
															{#if row.item.currentValue > 0}
																<div class="col-span-2 flex items-center justify-between pt-0.5">
																	<span class="text-slate-500">Est. Deprival Value:</span>
																	<span class="font-bold text-emerald-400"
																		>${row.item.currentValue.toLocaleString()}</span
																	>
																</div>
															{/if}
															<div
																class="col-span-2 flex items-center justify-between gap-2 border-t border-slate-800/40 pt-1 text-[9px] text-slate-400"
															>
																<span class="truncate select-text">
																	<span class="text-slate-600 select-none">ID:</span>
																	<span class="font-mono text-slate-300"
																		>{row.item.assetId ?? 'N/A'}</span
																	>
																	<span class="text-slate-600"> · Seg #{row.item.segmentId}</span>
																</span>
																{#if row.item.assetId}
																	<button
																		type="button"
																		onclick={(e) => {
																			e.stopPropagation();
																			copyAssetId(row.item.assetId!);
																		}}
																		aria-label="Copy asset ID"
																		title={copiedId === row.item.assetId
																			? 'Copied!'
																			: 'Copy asset ID'}
																		class="inline-flex shrink-0 cursor-pointer items-center gap-1 rounded border border-slate-800 bg-slate-900 px-1.5 py-0.5 text-[9px] font-medium text-slate-400 transition-colors hover:border-slate-600 hover:text-white"
																	>
																		{#if copiedId === row.item.assetId}
																			<Check class="h-2.5 w-2.5 text-emerald-400" />
																			<span class="text-emerald-400">Copied</span>
																		{:else}
																			<Copy class="h-2.5 w-2.5" />
																			<span>Copy</span>
																		{/if}
																	</button>
																{/if}
															</div>
														</div>
													</div>
												{/if}
											</div>
										{/each}
									</div>
								</div>
							{/if}
						</div>
					{:else}
						<div
							class={[
								'space-y-3 rounded-xl border bg-slate-900/70 p-3.5',
								highlight.mode === 'upstream' ? 'border-sky-500/30' : 'border-amber-500/30'
							]}
						>
							<div class="flex items-center justify-between">
								<span
									class={[
										'text-[10px] font-bold tracking-widest uppercase',
										highlight.mode === 'upstream' ? 'text-sky-300' : 'text-amber-300'
									]}
								>
									{highlight.mode === 'upstream' ? 'Upstream Catchment' : 'Downstream to Outfall'}
								</span>
								<span class="font-mono text-[10px] text-emerald-400">
									WASM {highlight.elapsedMs < 1 ? '< 1' : highlight.elapsedMs} ms
								</span>
							</div>

							<div class="grid grid-cols-2 gap-3 font-mono text-[11px]">
								<div>
									<div class="font-sans text-[9px] font-bold text-slate-500 uppercase">
										Traced Segments
									</div>
									<div class="font-bold text-white">{highlight.segmentCount.toLocaleString()}</div>
								</div>
								<div>
									<div class="font-sans text-[9px] font-bold text-slate-500 uppercase">
										Traced Length
									</div>
									<div
										class={[
											'font-bold',
											highlight.mode === 'upstream' ? 'text-sky-400' : 'text-amber-400'
										]}
									>
										{highlight.totalLengthKm.toLocaleString()} km
									</div>
								</div>
							</div>

							<div class="border-t border-slate-800/80 pt-2">
								<div class="text-[9px] font-bold tracking-wider text-slate-500 uppercase">
									Flow Orientation Provenance
								</div>
								<div class="mt-1 flex items-center gap-1.5 text-[11px] text-slate-300">
									<span
										class={[
											'inline-block h-2 w-2 shrink-0 rounded-full',
											highlight.provenance.tier === 'authoritative'
												? 'bg-emerald-400'
												: 'bg-sky-400'
										]}
									></span>
									<span>{highlight.provenance.label}</span>
								</div>
							</div>

							{#if highlight.tracedAdditionalCount === 0}
								<div class="text-[10px] text-amber-300/90">
									No further connected gravity pipes found — terminal pipe, outfall, or
									pressure/rising main.
								</div>
							{/if}
						</div>
					{/if}
				{/if}
			{/if}
		</div>
	</aside>
{/if}
