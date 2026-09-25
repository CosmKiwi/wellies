<!-- apps/web/src/lib/components/ControlPanel.svelte -->
<script lang="ts">
	import DualRangeSlider from '$lib/components/DualRangeSlider.svelte';

	let {
		selectedNetwork = $bindable(null),
		activeSystems = $bindable(new Set([1, 2, 3])), // 1 = Potable, 2 = Stormwater, 3 = Wastewater
		selectedHierarchy = $bindable(null),
		selectedMaterialCategories = $bindable(new Set()),
		yearRange = $bindable([1870, 2026]),
		showUnknown = $bindable(true),
		showLeaks = $bindable(true),
		colorMode = $bindable('default'),
		stats = { assetCount: 0, totalLengthKm: 0, histogram: [], avgRemainingLife: null },
		taxonomy = null,
		isLoading = false,
		showDisclaimer = $bindable(false)
	}: {
		selectedNetwork: number | null;
		activeSystems: Set<number>;
		selectedHierarchy: number | null;
		selectedMaterialCategories: Set<number>;
		yearRange: [number, number];
		showUnknown: boolean;
		showLeaks: boolean;
		colorMode: string;
		stats: any;
		taxonomy: any;
		isLoading: boolean;
		showDisclaimer: boolean;
	} = $props();

	let isPanelOpen = $state(true);

	// Dynamic taxonomies derived directly from taxonomy.json
	let networks = $derived(
		taxonomy?.network_id
			? Object.entries(taxonomy.network_id).map(([k, v]: [string, any]) => ({
					id: Number(k),
					label: v.label
				}))
			: []
	);

	let hierarchies = $derived(
		taxonomy?.network_hierarchy
			? Object.entries(taxonomy.network_hierarchy).map(([k, v]: [string, any]) => ({
					id: Number(k),
					label: v.label
				}))
			: []
	);

	let materialCategories = $derived(
		taxonomy?.material_category
			? Object.entries(taxonomy.material_category).map(([k, v]: [string, any]) => ({
					id: Number(k),
					label: v.label
				}))
			: []
	);

	// Toggle a system type (Drinking: 1, Storm: 2, Waste: 3)
	function toggleSystem(id: number) {
		const next = new Set(activeSystems);
		if (next.has(id)) {
			if (next.size > 1) {
				next.delete(id);
			}
		} else {
			next.add(id);
		}
		activeSystems = next;
	}

	// Material theme coloring matching original visual aesthetics
	const MATERIAL_STYLES: Record<number, { active: string; idle: string }> = {
		1: {
			active: 'border-orange-500 bg-orange-500/20 text-orange-400',
			idle: 'border-slate-700 bg-slate-800 text-slate-500'
		}, // Ceramic
		2: {
			active: 'border-amber-500 bg-amber-500/20 text-amber-400',
			idle: 'border-slate-700 bg-slate-800 text-slate-500'
		}, // Concrete
		3: {
			active: 'border-purple-500 bg-purple-500/20 text-purple-400',
			idle: 'border-slate-700 bg-slate-800 text-slate-500'
		}, // Metal
		4: {
			active: 'border-slate-500 bg-slate-600/50 text-slate-300',
			idle: 'border-slate-700 bg-slate-800 text-slate-500'
		}, // Other
		5: {
			active: 'border-blue-500 bg-blue-500/20 text-blue-400',
			idle: 'border-slate-700 bg-slate-800 text-slate-500'
		}, // Plastic
		6: {
			active: 'border-zinc-500 bg-zinc-600/30 text-zinc-400',
			idle: 'border-slate-700 bg-slate-800 text-slate-500'
		} // Unknown
	};

	function toggleMaterial(id: number) {
		const next = new Set(selectedMaterialCategories);
		if (next.has(id)) next.delete(id);
		else next.add(id);
		selectedMaterialCategories = next;
	}

	// SVG Path generation from the reactive .sagg histogram
	let chartData = $derived.by(() => {
		const bins = stats.histogram || [];
		if (bins.length === 0) {
			return { pathData: '', startPct: 0, endPct: 100 };
		}

		const maxVal = Math.max(...bins, 1);
		const points = bins.map((val: number, i: number) => {
			const x = (i / (bins.length - 1)) * 100;
			const y = maxVal === 0 ? 100 : 100 - (val / maxVal) * 100;
			return `${x.toFixed(1)},${y.toFixed(1)}`;
		});
		const pathData = `M 0 100 L ${points.join(' ')} L 100 100 Z`;

		const range = 2026 - 1870;
		const startPct = ((yearRange[0] - 1870) / range) * 100;
		const endPct = ((yearRange[1] - 1870) / range) * 100;

		return { pathData, startPct, endPct };
	});
</script>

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
		<button
			onclick={() => (isPanelOpen = !isPanelOpen)}
			aria-label="Toggle Panel"
			class="p-1 text-slate-400 sm:hidden"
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

	<div class="hide-scroll flex-1 overflow-y-auto {isPanelOpen ? 'block' : 'max-sm:hidden'} pr-1">
		<!-- Network Scope Selector (Taxonomy Driven) -->
		<div class="mb-4 space-y-1">
			<label
				for="network-select"
				class="text-[10px] font-bold tracking-widest text-slate-500 uppercase">Network Scope</label
			>
			<select
				id="network-select"
				bind:value={selectedNetwork}
				class="w-full cursor-pointer appearance-none rounded-xl border border-slate-700 bg-slate-800 p-2 text-xs font-semibold text-slate-200 outline-none focus:border-blue-500"
			>
				<option value={null}>🇳🇿 All New Zealand</option>
				{#each networks as net}
					<option value={net.id}>{net.label}</option>
				{/each}
			</select>
		</div>

		<!-- 3-Way Independent System Toggles (Potable: 1, Waste: 3, Storm: 2) -->
		<div class="mb-6 grid grid-cols-3 gap-1 rounded-xl border border-slate-800 bg-slate-900 p-1">
			<button
				type="button"
				onclick={() => toggleSystem(1)}
				class="rounded-lg py-1.5 text-center text-[10px] font-bold tracking-widest uppercase transition-all {activeSystems.has(
					1
				)
					? 'bg-blue-600 text-white shadow-sm'
					: 'text-slate-500 hover:text-slate-300'}"
			>
				Drinking
			</button>
			<button
				type="button"
				onclick={() => toggleSystem(3)}
				class="rounded-lg py-1.5 text-center text-[10px] font-bold tracking-widest uppercase transition-all {activeSystems.has(
					3
				)
					? 'bg-purple-600 text-white shadow-sm'
					: 'text-slate-500 hover:text-slate-300'}"
			>
				Waste
			</button>
			<button
				type="button"
				onclick={() => toggleSystem(2)}
				class="rounded-lg py-1.5 text-center text-[10px] font-bold tracking-widest uppercase transition-all {activeSystems.has(
					2
				)
					? 'bg-cyan-600 text-white shadow-sm'
					: 'text-slate-500 hover:text-slate-300'}"
			>
				Storm
			</button>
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
				<DualRangeSlider bind:value={yearRange} min={1870} max={2026} step={1} />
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
						class="h-5 w-9 rounded-full bg-slate-800 transition-colors peer-checked:bg-blue-600 peer-focus-visible:ring-2 peer-focus-visible:ring-blue-500 after:absolute after:top-[2px] after:left-[2px] after:h-4 after:w-4 after:rounded-full after:bg-white after:shadow-sm after:transition-all after:content-[''] peer-checked:after:translate-x-4"
					></div>
				</div>
			</label>

			<label class="flex cursor-pointer items-center justify-between select-none">
				<span class="text-xs font-bold tracking-widest text-slate-400 uppercase">Include Leaks</span
				>
				<div class="relative inline-flex items-center">
					<input type="checkbox" bind:checked={showLeaks} class="peer sr-only" />
					<div
						class="h-5 w-9 rounded-full bg-slate-800 transition-colors peer-checked:bg-blue-600 peer-focus-visible:ring-2 peer-focus-visible:ring-blue-500 after:absolute after:top-[2px] after:left-[2px] after:h-4 after:w-4 after:rounded-full after:bg-white after:shadow-sm after:transition-all after:content-[''] peer-checked:after:translate-x-4"
					></div>
				</div>
			</label>
		</div>

		<!-- Network Hierarchy Selector -->
		<div class="mb-6 space-y-1">
			<label
				for="hierarchy-select"
				class="text-[10px] font-bold tracking-widest text-slate-500 uppercase">Hierarchy</label
			>
			<select
				id="hierarchy-select"
				bind:value={selectedHierarchy}
				class="w-full cursor-pointer appearance-none rounded-xl border border-slate-700 bg-slate-800 p-2 text-xs font-semibold text-slate-200 outline-none focus:border-blue-500"
			>
				<option value={null}>All Hierarchies</option>
				{#each hierarchies as h}
					<option value={h.id}>{h.label}</option>
				{/each}
			</select>
		</div>

		<!-- Taxonomy-Driven Material Categories -->
		<div class="mb-6">
			<div class="mb-2 flex items-center justify-between">
				<span class="text-xs font-bold tracking-widest text-slate-400 uppercase"
					>Material Category</span
				>
				{#if selectedMaterialCategories.size > 0}
					<button
						type="button"
						onclick={() => (selectedMaterialCategories = new Set())}
						class="text-[9px] text-blue-400 hover:underline"
					>
						Reset
					</button>
				{/if}
			</div>
			<div class="flex flex-wrap gap-1.5">
				{#each materialCategories as mat}
					{@const active = selectedMaterialCategories.has(mat.id)}
					{@const style = MATERIAL_STYLES[mat.id] || MATERIAL_STYLES[4]}
					<button
						type="button"
						onclick={() => toggleMaterial(mat.id)}
						class="rounded border px-2 py-1 font-mono text-[10px] transition-all select-none {active
							? style.active
							: style.idle}"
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
				<option value="default">Standard Blue</option>
				<option value="age">Asset Age (Heatmap)</option>
				<option value="material">Material Class</option>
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
