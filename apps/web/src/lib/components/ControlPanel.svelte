<!-- apps/web/src/lib/components/ControlPanel.svelte -->
<script lang="ts">
	import { SvelteSet } from 'svelte/reactivity';
	import { Search, LocateFixed } from '@lucide/svelte';
	import { MAX_INSTALL_YEAR, MIN_INSTALL_YEAR } from '$lib/constants';
	import type { SaggQueryResult } from '$lib/loaders/sagg';
	import type { TileMetadataContext, TileTaxonomy } from '$lib/loaders/tileMetadata';
	import DualRangeSlider from '$lib/components/DualRangeSlider.svelte';

	let {
		selectedNetworks = $bindable(new SvelteSet()),
		activeSystems = $bindable(new SvelteSet([1, 2, 3])),
		selectedHierarchies = $bindable(new SvelteSet()),
		selectedMaterialCategories = $bindable(new SvelteSet()),
		yearRange = $bindable([MIN_INSTALL_YEAR, MAX_INSTALL_YEAR]),
		showUnknown = $bindable(true),
		showLeaks = $bindable(true),
		colorMode = $bindable('default'),
		stats = {
			assetCount: 0,
			totalLengthKm: 0,
			histogram: [],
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
			minYear: MIN_INSTALL_YEAR,
			maxYear: MAX_INSTALL_YEAR
		},
		taxonomy = null,
		tileMeta = null,
		showDisclaimer = $bindable(false),
		isLocating = false,
		onOpenSearch,
		onLocate
	}: {
		selectedNetworks: SvelteSet<number>;
		activeSystems: SvelteSet<number>;
		selectedHierarchies: SvelteSet<number>;
		selectedMaterialCategories: SvelteSet<number>;
		yearRange: [number, number];
		showUnknown: boolean;
		showLeaks: boolean;
		colorMode: string;
		stats: SaggQueryResult;
		taxonomy: TileTaxonomy | null;
		tileMeta?: TileMetadataContext | null;
		showDisclaimer: boolean;
		isLocating?: boolean;
		onOpenSearch?: () => void;
		onLocate?: () => void;
	} = $props();

	let isPanelOpen = $state(true);
	let isNetworkMenuOpen = $state(false);
	let isHierarchyMenuOpen = $state(false);

	let networks = $derived(
		taxonomy?.network_id
			? Object.entries(taxonomy.network_id).map(([k, v]) => ({
					id: Number(k),
					label: v.label
				}))
			: []
	);

	let hierarchies = $derived(
		taxonomy?.network_hierarchy
			? Object.entries(taxonomy.network_hierarchy).map(([k, v]) => ({
					id: Number(k),
					label: v.label
				}))
			: []
	);

	let materialCategories = $derived(
		taxonomy?.material_category
			? Object.entries(taxonomy.material_category).map(([k, v]) => ({
					id: Number(k),
					label: v.label
				}))
			: []
	);

	// Extract active system colors from schema/display metadata with fallbacks
	const DEFAULT_SYSTEM_COLORS: Record<number, [number, number, number, number]> = {
		1: [37, 99, 235, 240], // Potable: Cobalt Blue
		2: [168, 85, 247, 240], // Stormwater: Amethyst
		3: [249, 115, 22, 240] // Wastewater: Safety Orange
	};

	let systemColorMap = $derived.by(() => {
		const map: Record<number, [number, number, number, number]> = { ...DEFAULT_SYSTEM_COLORS };
		const displayConfig = tileMeta?.display;
		if (displayConfig?.colors?.tiers) {
			for (const tier of displayConfig.colors.tiers) {
				map[tier.value] = tier.color;
			}
		}
		return map;
	});

	const SYSTEM_DEFINITIONS = [
		{ id: 1, label: 'Potable' },
		{ id: 3, label: 'Waste' },
		{ id: 2, label: 'Storm' }
	];

	// Mutate SvelteSet directly without re-assigning
	function toggleSystem(id: number) {
		if (activeSystems.has(id)) {
			activeSystems.delete(id);
		} else {
			activeSystems.add(id);
		}
	}

	function toggleNetwork(id: number | null) {
		if (id === null) {
			selectedNetworks.clear();
			return;
		}
		if (selectedNetworks.has(id)) {
			selectedNetworks.delete(id);
		} else {
			selectedNetworks.add(id);
		}
	}

	function toggleHierarchy(id: number | null) {
		if (id === null) {
			selectedHierarchies.clear();
			return;
		}
		if (selectedHierarchies.has(id)) {
			selectedHierarchies.delete(id);
		} else {
			selectedHierarchies.add(id);
		}
	}

	function toggleMaterial(id: number) {
		if (selectedMaterialCategories.has(id)) {
			selectedMaterialCategories.delete(id);
		} else {
			selectedMaterialCategories.add(id);
		}
	}

	const MATERIAL_STYLES: Record<number, { active: string; idle: string }> = {
		1: {
			active: 'border-orange-500 bg-orange-500/20 text-orange-400',
			idle: 'border-slate-700 bg-slate-800 text-slate-500'
		},
		2: {
			active: 'border-amber-500 bg-amber-500/20 text-amber-400',
			idle: 'border-slate-700 bg-slate-800 text-slate-500'
		},
		3: {
			active: 'border-purple-500 bg-purple-500/20 text-purple-400',
			idle: 'border-slate-700 bg-slate-800 text-slate-500'
		},
		4: {
			active: 'border-slate-500 bg-slate-600/50 text-slate-300',
			idle: 'border-slate-700 bg-slate-800 text-slate-500'
		},
		5: {
			active: 'border-blue-500 bg-blue-500/20 text-blue-400',
			idle: 'border-slate-700 bg-slate-800 text-slate-500'
		},
		6: {
			active: 'border-zinc-500 bg-zinc-600/30 text-zinc-400',
			idle: 'border-slate-700 bg-slate-800 text-slate-500'
		}
	};

	let chartData = $derived.by(() => {
		const bins = stats.histogram || [];
		if (bins.length === 0) return { pathData: '', startPct: 0, endPct: 100 };

		const maxVal = Math.max(...bins, 1);
		const points = bins.map((val: number, i: number) => {
			const x = (i / (bins.length - 1)) * 100;
			const y = maxVal === 0 ? 100 : 100 - (val / maxVal) * 100;
			return `${x.toFixed(1)},${y.toFixed(1)}`;
		});
		const pathData = `M 0 100 L ${points.join(' ')} L 100 100 Z`;

		const range = MAX_INSTALL_YEAR - MIN_INSTALL_YEAR;
		const startPct = ((yearRange[0] - MIN_INSTALL_YEAR) / range) * 100;
		const endPct = ((yearRange[1] - MIN_INSTALL_YEAR) / range) * 100;

		return { pathData, startPct, endPct };
	});

	function getSystemButtonStyle(sysId: number): string {
		if (!activeSystems.has(sysId)) return '';
		const [r, g, b] = systemColorMap[sysId] || DEFAULT_SYSTEM_COLORS[sysId];
		return `background-color: rgba(${r}, ${g}, ${b}, 0.85); box-shadow: 0 0 14px rgba(${r}, ${g}, ${b}, 0.35); border-color: rgba(${r}, ${g}, ${b}, 1);`;
	}

	function getMaterialButtonClass(matId: number): string {
		const style = MATERIAL_STYLES[matId] || MATERIAL_STYLES[4];
		return selectedMaterialCategories.has(matId) ? style.active : style.idle;
	}
</script>

<svelte:window
	onclick={(e) => {
		const target = e.target as HTMLElement;
		if (!target.closest('.dropdown-container')) {
			isNetworkMenuOpen = false;
			isHierarchyMenuOpen = false;
		}
	}}
/>

<div
	class="
	absolute z-[20] flex flex-col border-slate-800 bg-slate-950/80 shadow-2xl backdrop-blur-xl transition-all duration-300
	max-sm:fixed max-sm:inset-x-0 max-sm:bottom-0 max-sm:w-full max-sm:rounded-t-3xl max-sm:border-x-0 max-sm:border-t
	max-sm:border-b-0 max-sm:pb-[calc(24px+env(safe-area-inset-bottom))] sm:top-6 sm:left-6 sm:max-h-[calc(100dvh-48px)] sm:w-80 sm:rounded-2xl sm:border sm:p-6
	{isPanelOpen ? 'max-sm:max-h-[85dvh] max-sm:p-6' : 'max-sm:max-h-[100px] max-sm:p-4'}
"
>
	<button
		onclick={() => (isPanelOpen = !isPanelOpen)}
		aria-label="Toggle Panel"
		class="mx-auto mb-4 h-1.5 w-12 cursor-pointer rounded-full bg-slate-700 active:bg-slate-500 sm:hidden"
	></button>

	<div class="mb-4 flex items-center justify-between max-sm:mb-2">
		<div class="flex items-center gap-3">
			<img
				src="/images/gumboots_460.png"
				alt="Wellies"
				class="h-8 w-8 object-contain drop-shadow-md"
			/>
			<h1 class="text-3xl font-black tracking-tighter text-blue-500 uppercase italic select-none">
				Wellies
			</h1>
		</div>
		<div class="flex items-center gap-1.5 sm:hidden">
			<button
				type="button"
				onclick={() => onOpenSearch?.()}
				aria-label="Search NZ address"
				class="cursor-pointer rounded-lg border border-slate-800 bg-slate-900/90 p-2 text-blue-400 transition-colors active:scale-95 active:text-white"
			>
				<Search class="h-4 w-4" />
			</button>
			<button
				type="button"
				onclick={() => onLocate?.()}
				aria-label="Zoom to current location"
				class="cursor-pointer rounded-lg border border-slate-800 bg-slate-900/90 p-2 text-blue-400 transition-colors active:scale-95 active:text-white {isLocating
					? 'animate-pulse text-blue-500'
					: ''}"
			>
				<LocateFixed class="h-4 w-4" />
			</button>
			<button
				type="button"
				onclick={() => (isPanelOpen = !isPanelOpen)}
				aria-label="Toggle Panel"
				class="p-1 text-slate-400"
			>
				<svg
					xmlns="http://www.w3.org/2000/svg"
					width="24"
					height="24"
					viewBox="0 0 24 24"
					fill="none"
					stroke="currentColor"
					stroke-width="2.5"
					stroke-linecap="round"
					stroke-linejoin="round"
					style="transform: {isPanelOpen
						? 'rotate(180deg)'
						: 'rotate(0deg)'}; transition: transform 0.3s;"
				>
					<path d="m18 15-6-6-6 6" />
				</svg>
			</button>
		</div>
	</div>

	<div class="hide-scroll flex-1 overflow-y-auto {isPanelOpen ? 'block' : 'max-sm:hidden'} pr-1">
		<!-- Multi-select Network Scope -->
		<div class="dropdown-container relative mb-4 space-y-1">
			<span class="text-[10px] font-bold tracking-widest text-slate-500 uppercase"
				>Network Scope</span
			>
			<button
				type="button"
				onclick={() => {
					isNetworkMenuOpen = !isNetworkMenuOpen;
					isHierarchyMenuOpen = false;
				}}
				class="flex w-full items-center justify-between rounded-xl border border-slate-700 bg-slate-800 p-2 text-xs font-semibold text-slate-200 outline-none hover:border-slate-600"
			>
				<span class="truncate">
					{selectedNetworks.size === 0
						? '🇳🇿 All New Zealand'
						: `${selectedNetworks.size} Network${selectedNetworks.size > 1 ? 's' : ''} Selected`}
				</span>
				<svg
					xmlns="http://www.w3.org/2000/svg"
					width="16"
					height="16"
					viewBox="0 0 24 24"
					fill="none"
					stroke="currentColor"
					stroke-width="2"
					stroke-linecap="round"
					stroke-linejoin="round"
					class="text-slate-400 transition-transform {isNetworkMenuOpen ? 'rotate-180' : ''}"
				>
					<path d="m6 9 6 6 6-6" />
				</svg>
			</button>

			<div
				class={[
					'absolute top-full left-0 z-50 mt-1 max-h-48 w-full overflow-y-auto rounded-xl border border-slate-700 bg-slate-900/95 p-1 shadow-2xl backdrop-blur-xl',
					!isNetworkMenuOpen && 'hidden'
				]}
			>
				<button
					type="button"
					onclick={() => toggleNetwork(null)}
					class="flex w-full items-center justify-between rounded-lg px-2.5 py-1.5 text-left text-xs transition-colors {selectedNetworks.size ===
					0
						? 'bg-blue-600/20 font-bold text-blue-400'
						: 'text-slate-300 hover:bg-slate-800'}"
				>
					<span>🇳🇿 All New Zealand</span>
					{#if selectedNetworks.size === 0}
						<svg
							xmlns="http://www.w3.org/2000/svg"
							width="14"
							height="14"
							viewBox="0 0 24 24"
							fill="none"
							stroke="currentColor"
							stroke-width="2.5"
							stroke-linecap="round"
							stroke-linejoin="round"
							class="text-blue-400"><path d="M20 6 9 17l-5-5" /></svg
						>
					{/if}
				</button>
				{#each networks as net (net.id)}
					<button
						type="button"
						onclick={() => toggleNetwork(net.id)}
						class="flex w-full items-center justify-between rounded-lg px-2.5 py-1.5 text-left text-xs transition-colors {selectedNetworks.has(
							net.id
						)
							? 'bg-blue-600/20 font-bold text-blue-400'
							: 'text-slate-300 hover:bg-slate-800'}"
					>
						<span>{net.label}</span>
						{#if selectedNetworks.has(net.id)}
							<svg
								xmlns="http://www.w3.org/2000/svg"
								width="14"
								height="14"
								viewBox="0 0 24 24"
								fill="none"
								stroke="currentColor"
								stroke-width="2.5"
								stroke-linecap="round"
								stroke-linejoin="round"
								class="text-blue-400"><path d="M20 6 9 17l-5-5" /></svg
							>
						{/if}
					</button>
				{/each}
			</div>
		</div>

		<!-- 3-Way Dynamic System Type Toggles -->
		<div class="mb-6 grid grid-cols-3 gap-1 rounded-xl border border-slate-800 bg-slate-900 p-1">
			{#each SYSTEM_DEFINITIONS as sys (sys.id)}
				<button
					type="button"
					onclick={() => toggleSystem(sys.id)}
					style={getSystemButtonStyle(sys.id)}
					class="rounded-lg border border-transparent py-1.5 text-center text-[10px] font-bold tracking-widest uppercase transition-all {activeSystems.has(
						sys.id
					)
						? 'text-white'
						: 'text-slate-500 hover:text-slate-300'}"
				>
					{sys.label}
				</button>
			{/each}
		</div>

		<!-- Metrics Card -->
		<div
			class="mb-6 flex justify-between rounded-xl border border-white/5 bg-black/40 p-3 font-mono text-sm text-slate-300"
		>
			<span class="text-slate-400">{stats.assetCount.toLocaleString()} assets</span>
			<span class="font-bold text-blue-400">{stats.totalLengthKm.toLocaleString()} km</span>
		</div>

		<!-- Install Range & SVG Chart -->
		<div class="mb-6 space-y-2">
			<div class="flex justify-between text-xs font-bold tracking-widest text-slate-400 uppercase">
				<span>Install Range</span>
				<span class="text-blue-400">{yearRange[0]} - {yearRange[1]}</span>
			</div>

			<div class="pointer-events-none h-12 w-full overflow-hidden rounded-md opacity-80">
				<svg viewBox="0 0 100 100" preserveAspectRatio="none" class="h-full w-full">
					<path d={chartData.pathData} fill="rgba(51, 65, 85, 0.3)" />
					<path
						d={chartData.pathData}
						fill="rgba(59, 130, 246, 0.5)"
						stroke="#3b82f6"
						stroke-width="0.5"
						vector-effect="non-scaling-stroke"
						style="clip-path: polygon({chartData.startPct}% 0%, {chartData.endPct}% 0%, {chartData.endPct}% 100%, {chartData.startPct}% 100%)"
					/>
				</svg>
			</div>

			<div class="px-1 pt-1">
				<DualRangeSlider
					bind:value={yearRange}
					min={MIN_INSTALL_YEAR}
					max={MAX_INSTALL_YEAR}
					step={1}
				/>
			</div>
		</div>

		<!-- Toggles -->
		<div class="mb-6 space-y-3">
			<label class="flex cursor-pointer items-center justify-between select-none">
				<span class="text-xs font-bold tracking-widest text-slate-400 uppercase"
					>Include Unknown</span
				>
				<div class="relative inline-flex items-center">
					<input type="checkbox" bind:checked={showUnknown} class="peer sr-only" />
					<div
						class="h-5 w-9 rounded-full bg-slate-800 transition-colors peer-checked:bg-blue-600 after:absolute after:top-[2px] after:left-[2px] after:h-4 after:w-4 after:rounded-full after:bg-white after:shadow-sm after:transition-all peer-checked:after:translate-x-4"
					></div>
				</div>
			</label>

			<label class="flex cursor-pointer items-center justify-between select-none">
				<span class="text-xs font-bold tracking-widest text-slate-400 uppercase">Include Leaks</span
				>
				<div class="relative inline-flex items-center">
					<input type="checkbox" bind:checked={showLeaks} class="peer sr-only" />
					<div
						class="h-5 w-9 rounded-full bg-slate-800 transition-colors peer-checked:bg-blue-600 after:absolute after:top-[2px] after:left-[2px] after:h-4 after:w-4 after:rounded-full after:bg-white after:shadow-sm after:transition-all peer-checked:after:translate-x-4"
					></div>
				</div>
			</label>
		</div>

		<!-- Multi-select Hierarchy -->
		<div class="dropdown-container relative mb-6 space-y-1">
			<span class="text-[10px] font-bold tracking-widest text-slate-500 uppercase">Hierarchy</span>
			<button
				type="button"
				onclick={() => {
					isHierarchyMenuOpen = !isHierarchyMenuOpen;
					isNetworkMenuOpen = false;
				}}
				class="flex w-full items-center justify-between rounded-xl border border-slate-700 bg-slate-800 p-2 text-xs font-semibold text-slate-200 outline-none hover:border-slate-600"
			>
				<span class="truncate">
					{selectedHierarchies.size === 0
						? 'All Hierarchies'
						: `${selectedHierarchies.size} Hierarch${selectedHierarchies.size > 1 ? 'ies' : 'y'} Selected`}
				</span>
				<svg
					xmlns="http://www.w3.org/2000/svg"
					width="16"
					height="16"
					viewBox="0 0 24 24"
					fill="none"
					stroke="currentColor"
					stroke-width="2"
					stroke-linecap="round"
					stroke-linejoin="round"
					class="text-slate-400 transition-transform {isHierarchyMenuOpen ? 'rotate-180' : ''}"
				>
					<path d="m6 9 6 6 6-6" />
				</svg>
			</button>

			<div
				class={[
					'absolute top-full left-0 z-50 mt-1 max-h-48 w-full overflow-y-auto rounded-xl border border-slate-700 bg-slate-900/95 p-1 shadow-2xl backdrop-blur-xl',
					!isHierarchyMenuOpen && 'hidden'
				]}
			>
				<button
					type="button"
					onclick={() => toggleHierarchy(null)}
					class="flex w-full items-center justify-between rounded-lg px-2.5 py-1.5 text-left text-xs transition-colors {selectedHierarchies.size ===
					0
						? 'bg-blue-600/20 font-bold text-blue-400'
						: 'text-slate-300 hover:bg-slate-800'}"
				>
					<span>All Hierarchies</span>
					{#if selectedHierarchies.size === 0}
						<svg
							xmlns="http://www.w3.org/2000/svg"
							width="14"
							height="14"
							viewBox="0 0 24 24"
							fill="none"
							stroke="currentColor"
							stroke-width="2.5"
							stroke-linecap="round"
							stroke-linejoin="round"
							class="text-blue-400"><path d="M20 6 9 17l-5-5" /></svg
						>
					{/if}
				</button>
				{#each hierarchies as h (h.id)}
					<button
						type="button"
						onclick={() => toggleHierarchy(h.id)}
						class="flex w-full items-center justify-between rounded-lg px-2.5 py-1.5 text-left text-xs transition-colors {selectedHierarchies.has(
							h.id
						)
							? 'bg-blue-600/20 font-bold text-blue-400'
							: 'text-slate-300 hover:bg-slate-800'}"
					>
						<span>{h.label}</span>
						{#if selectedHierarchies.has(h.id)}
							<svg
								xmlns="http://www.w3.org/2000/svg"
								width="14"
								height="14"
								viewBox="0 0 24 24"
								fill="none"
								stroke="currentColor"
								stroke-width="2.5"
								stroke-linecap="round"
								stroke-linejoin="round"
								class="text-blue-400"><path d="M20 6 9 17l-5-5" /></svg
							>
						{/if}
					</button>
				{/each}
			</div>
		</div>

		<!-- Material Categories -->
		<div class="mb-6">
			<div class="mb-2 flex items-center justify-between">
				<span class="text-xs font-bold tracking-widest text-slate-400 uppercase"
					>Material Category</span
				>
				{#if selectedMaterialCategories.size > 0}
					<button
						type="button"
						onclick={() => selectedMaterialCategories.clear()}
						class="text-[9px] text-blue-400 hover:underline"
					>
						Reset
					</button>
				{/if}
			</div>
			<div class="flex flex-wrap gap-1.5">
				{#each materialCategories as mat (mat.id)}
					<button
						type="button"
						onclick={() => toggleMaterial(mat.id)}
						class="rounded border px-2 py-1 font-mono text-[10px] transition-all select-none {getMaterialButtonClass(
							mat.id
						)}"
					>
						{mat.label}
					</button>
				{/each}
			</div>
		</div>

		<!-- Color Overlay -->
		<div class="mb-6">
			<label
				for="color-mode"
				class="mb-2 block text-xs font-bold tracking-widest text-slate-400 uppercase"
				>Color Overlay</label
			>
			<select
				id="color-mode"
				bind:value={colorMode}
				class="w-full cursor-pointer appearance-none rounded-xl border border-slate-700 bg-slate-800 p-2.5 text-xs text-slate-200 outline-none focus:border-blue-500"
			>
				<option value="default">System Type</option>
				<option value="material">Material Category</option>
				<option value="age">Asset Age</option>
			</select>
		</div>

		<button
			onclick={() => (showDisclaimer = true)}
			class="mt-6 w-full cursor-pointer pb-4 text-center text-[12px] tracking-tighter text-slate-500 uppercase italic transition-colors hover:text-slate-300"
		>
			Data Credits & Disclaimer
		</button>
	</div>
</div>

<style>
	.hide-scroll::-webkit-scrollbar {
		display: none;
	}
	.hide-scroll {
		-ms-overflow-style: none;
		scrollbar-width: none;
	}
</style>
