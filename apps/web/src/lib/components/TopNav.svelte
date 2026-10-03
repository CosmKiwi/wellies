<!-- apps/web/src/lib/components/TopNav.svelte -->
<script lang="ts">
	import { Map, BarChart3, Database, Info } from '@lucide/svelte';

	interface Props {
		currentView: 'map' | 'analytics';
		stats?: {
			assetCount: number;
			totalLengthKm: number;
		};
		isLoading?: boolean;
		showDisclaimer?: boolean;
	}

	let {
		currentView = $bindable(),
		stats,
		isLoading = false,
		showDisclaimer = $bindable(false)
	}: Props = $props();
</script>

<header
	class="absolute top-0 right-0 left-0 z-30 flex h-14 items-center justify-between border-b border-slate-800/80 bg-slate-950/80 px-3 backdrop-blur-xl select-none sm:px-6"
>
	<!-- LEFT: Consistent Brand & Sub-badge -->
	<div class="flex items-center gap-2 sm:gap-3">
		<img
			src="/images/gumboots_460.png"
			alt="Wellies"
			class="h-6 w-6 object-contain drop-shadow-md sm:h-7 sm:w-7"
		/>
		<span class="text-xl font-black tracking-tighter text-blue-500 uppercase italic sm:text-2xl">
			Wellies
		</span>
		<span
			class="hidden rounded border border-blue-500/30 bg-blue-500/20 px-1.5 py-0.5 text-[9px] font-bold tracking-widest text-blue-400 uppercase sm:inline-block"
		>
			NZ 3-Waters
		</span>

		<!-- Desktop Inline Stats -->
		{#if !isLoading && stats}
			<div
				class="hidden items-center gap-2 border-l border-slate-800 pl-3 font-mono text-xs text-slate-400 md:flex"
			>
				<Database class="h-3.5 w-3.5 text-purple-400" />
				<span>{(stats.assetCount ?? 0).toLocaleString()} assets</span>
				<span class="text-slate-600">/</span>
				<span class="font-bold text-slate-300"
					>{(stats.totalLengthKm ?? 0).toLocaleString()} km</span
				>
			</div>
		{/if}
	</div>

	<!-- CENTER: View Toggle Switch (Icons on mobile, Icon + Text on desktop) -->
	<div
		class="flex items-center rounded-xl border border-slate-800 bg-slate-900/90 p-1 shadow-inner"
	>
		<button
			type="button"
			aria-label="Map"
			class="flex items-center gap-1.5 rounded-lg px-2.5 py-1 text-xs font-bold transition-all duration-150 sm:px-3.5 {currentView ===
			'map'
				? 'bg-blue-600 text-white shadow-sm shadow-blue-500/30'
				: 'text-slate-400 hover:text-slate-200'}"
			onclick={() => (currentView = 'map')}
		>
			<Map class="h-4 w-4" />
			<span class="hidden sm:inline">Map</span>
		</button>

		<button
			type="button"
			aria-label="Analytics"
			class="flex items-center gap-1.5 rounded-lg px-2.5 py-1 text-xs font-bold transition-all duration-150 sm:px-3.5 {currentView ===
			'analytics'
				? 'bg-purple-600 text-white shadow-sm shadow-purple-500/30'
				: 'text-slate-400 hover:text-slate-200'}"
			onclick={() => (currentView = 'analytics')}
		>
			<BarChart3 class="h-4 w-4" />
			<span class="hidden sm:inline">Analytics</span>
		</button>
	</div>

	<!-- RIGHT: Actions / Info modal toggle -->
	<div class="flex items-center gap-2">
		<button
			type="button"
			onclick={() => (showDisclaimer = true)}
			aria-label="Information and Disclaimers"
			class="flex h-8 w-8 items-center justify-center rounded-lg border border-slate-800 bg-slate-900/80 text-slate-400 transition-colors hover:border-slate-700 hover:text-slate-200"
		>
			<Info class="h-4 w-4" />
			<span class="hidden sm:inline">Info</span>
		</button>
	</div>
</header>
