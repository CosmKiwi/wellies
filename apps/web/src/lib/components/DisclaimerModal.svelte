<!-- apps/web/src/lib/components/DisclaimerModal.svelte -->
<script lang="ts">
	import type { LegacyManifest, LegacyManifestFileInfo } from '$lib/data-pipeline';

	interface Props {
		open: boolean;
		manifestData?: LegacyManifest | null;
	}

	let { open = $bindable(false), manifestData = null }: Props = $props();

	let freshnessEntries = $derived.by(() => {
		if (!manifestData) return [];
		return Object.entries(manifestData)
			.filter(([, info]) => Boolean((info as LegacyManifestFileInfo | null)?.latest_file))
			.map(([key, info]) => ({
				key,
				info: info as LegacyManifestFileInfo
			}));
	});
</script>

{#if open}
	<div
		class="fixed inset-0 z-[100] flex items-center justify-center bg-slate-950/90 p-4 backdrop-blur-md"
		onclick={(e) => {
			if (e.target === e.currentTarget) open = false;
		}}
		role="presentation"
	>
		<div
			class="flex max-h-[90vh] w-full max-w-lg flex-col overflow-hidden rounded-2xl border border-slate-800 bg-slate-900 shadow-2xl"
		>
			<div class="p-8 pb-4">
				<h2 class="text-3xl font-black tracking-tighter text-blue-500 uppercase italic">
					About Wellies
				</h2>
			</div>

			<div class="hide-scroll flex-1 space-y-6 overflow-y-auto p-8 pt-0">
				<section class="space-y-4 leading-relaxed text-slate-300">
					<p>
						<strong class="text-white">Wellies</strong> is an independent, open-source civil infrastructure
						platform visualizing municipal water networks across New Zealand. It provides a normalized
						historical, material, and spatial benchmarking overview using public council GIS data.
					</p>

					<div class="space-y-3 rounded-r-lg border-l-4 border-red-600 bg-red-500/10 p-5">
						<h3 class="text-xs font-bold tracking-widest text-red-500 uppercase">
							Disclaimer & Data Accuracy
						</h3>
						<p class="text-sm text-red-200/80">
							<strong class="text-red-200">Third-Party Tool:</strong> This application is strictly independent.
							It is not affiliated with, endorsed by, or operated by any municipal council or water authority.
						</p>
						<p class="text-sm text-red-200/80">
							<strong class="text-red-200">Educational & Benchmarking Use Only:</strong> Not suitable
							for engineering design, physical excavation, property development, or on-site decision-making.
						</p>
						<p class="text-sm text-red-200/80">
							<strong class="text-red-200">No Liability:</strong> By using this app, you acknowledge that
							creators and maintainers are not liable for any loss, damage, or disruption arising from
							reliance on this aggregated data.
						</p>
					</div>

					<div class="space-y-4 border-t border-slate-800 pt-4">
						<h3 class="text-xs font-bold tracking-widest text-slate-500 uppercase">
							Technical & Data Credits
						</h3>
						<ul class="space-y-3 text-sm text-slate-400">
							<li>
								<strong class="text-slate-300">Municipal Data Sources:</strong> Open GIS data published
								by Auckland Council/Watercare, Christchurch City Council, Dunedin City Council, Hamilton
								City Council, Tauranga City Council, Timaru District Council, and Wellington Water.
							</li>
							<li>
								<strong class="text-slate-300">Basemaps:</strong> ©
								<a
									href="https://www.openstreetmap.org/copyright"
									target="_blank"
									rel="noreferrer"
									class="text-blue-400 hover:underline">OpenStreetMap</a
								>
								contributors, styled by
								<a
									href="https://carto.com/attributions"
									target="_blank"
									rel="noreferrer"
									class="text-blue-400 hover:underline">CARTO</a
								>.
							</li>
						</ul>
					</div>

					<div class="space-y-4 border-t border-slate-800 pt-4">
						<h3 class="text-xs font-bold tracking-widest text-slate-500 uppercase">
							Source Freshness
						</h3>
						<div class="grid grid-cols-2 gap-x-4 gap-y-2 text-[11px] text-slate-400">
							{#if manifestData}
								{#each freshnessEntries as { key, info: fileInfo } (key)}
									<div class="truncate capitalize">
										<span class="text-slate-300">{key.replace(/_/g, ' ')}:</span>
									</div>
									<div class="text-right font-mono text-blue-400">
										{fileInfo.timestamp
											? new Date(fileInfo.timestamp).toLocaleString(undefined, {
													year: 'numeric',
													month: 'short',
													day: 'numeric',
													hour: 'numeric',
													minute: '2-digit'
												})
											: 'Synced'}
									</div>
								{/each}
							{:else}
								<div class="col-span-2 animate-pulse text-slate-500">Checking sync status...</div>
							{/if}
						</div>
					</div>

					<div class="space-y-4 border-t border-slate-800 pt-4">
						<h3 class="text-xs font-bold tracking-widest text-slate-500 uppercase">
							System Architecture
						</h3>
						<div class="grid grid-cols-2 gap-x-4 gap-y-2 text-[11px] text-slate-400">
							<div><span class="text-slate-300">Visuals:</span> WebGL & MapLibre</div>
							<div><span class="text-slate-300">Pipeline:</span> Kea (Polars & Bun)</div>
							<div><span class="text-slate-300">Tile Format:</span> .sbuf & .sidx</div>
							<div><span class="text-slate-300">Interface:</span> Svelte 5</div>
						</div>
					</div>

					<div class="pt-2">
						<a
							href="https://github.com/CosmKiwi/wellies"
							target="_blank"
							rel="noreferrer"
							class="flex items-center justify-center gap-2 rounded-xl border border-slate-700 bg-slate-800 p-3 text-xs font-bold tracking-widest text-slate-300 uppercase transition-all hover:bg-slate-700"
						>
							<svg
								xmlns="http://www.w3.org/2000/svg"
								width="18"
								height="18"
								viewBox="0 0 24 24"
								fill="none"
								stroke="currentColor"
								stroke-width="2"
								stroke-linecap="round"
								stroke-linejoin="round"
							>
								<path
									d="M15 22v-4a4.8 4.8 0 0 0-1-3.5c3 0 6-2 6-5.5.08-1.25-.27-2.48-1-3.5.28-1.15.28-2.35 0-3.5 0 0-1 0-3 1.5-2.64-.5-5.36-.5-8 0C6 2 5 2 5 2c-.3 1.15-.3 2.35 0 3.5A5.403 5.403 0 0 0 4 9c0 3.5 3 5.5 6 5.5-.39.49-.68 1.05-.85 1.65-.17.6-.22 1.23-.15 1.85v4"
								/>
								<path d="M9 18c-4.51 2-5-2-7-2" />
							</svg>
							View Source on GitHub
						</a>
					</div>
				</section>
			</div>

			<div class="border-t border-slate-800 bg-slate-900 p-8 pt-4">
				<button
					type="button"
					onclick={() => (open = false)}
					class="w-full cursor-pointer rounded-xl bg-blue-600 py-4 text-xs font-bold tracking-widest text-white uppercase shadow-lg shadow-blue-900/20 transition-all hover:bg-blue-500"
				>
					Acknowledge & Close
				</button>
			</div>
		</div>
	</div>
{/if}

<style>
	.hide-scroll::-webkit-scrollbar {
		display: none;
	}
	.hide-scroll {
		-ms-overflow-style: none;
		scrollbar-width: none;
	}
</style>
