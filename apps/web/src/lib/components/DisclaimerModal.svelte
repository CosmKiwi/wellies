<!-- apps/web/src/lib/components/DisclaimerModal.svelte -->
<script lang="ts">
	import type { LegacyManifest, LegacyManifestFileInfo } from '$lib/data-pipeline';
	import type { WelliesManifest } from '$lib/loaders/manifest';
	import type { SpatialAggregateCube } from '$lib/loaders/sagg';
	import type { TileTaxonomy } from '$lib/loaders/tileMetadata';

	interface Props {
		open: boolean;
		manifestData?: LegacyManifest | null;
		tileManifest?: WelliesManifest | null;
		cube?: SpatialAggregateCube | null;
		taxonomy?: TileTaxonomy | null;
		extractionDate?: string | null;
		gpuBackend?: string | null;
	}

	let {
		open = $bindable(false),
		manifestData = null,
		tileManifest = null,
		cube = null,
		taxonomy = null,
		extractionDate = null,
		gpuBackend = null
	}: Props = $props();

	function formatYmd(ymd: number | null, fallbackYear: number | null): string {
		if (ymd && ymd >= 18000101) {
			const year = Math.floor(ymd / 10000);
			const month = Math.floor((ymd % 10000) / 100);
			const day = ymd % 100;
			const date = new Date(Date.UTC(year, Math.max(0, month - 1), Math.max(1, day)));
			if (!Number.isNaN(date.getTime())) {
				return date.toLocaleDateString(undefined, {
					year: 'numeric',
					month: 'short',
					day: 'numeric',
					timeZone: 'UTC'
				});
			}
		}
		if (fallbackYear && fallbackYear > 0) return String(fallbackYear);
		return 'Unknown';
	}

	function formatIsoDate(iso: string | null): string {
		if (!iso) return 'N/A';
		const date = new Date(iso);
		if (Number.isNaN(date.getTime())) return iso;
		return date.toLocaleDateString(undefined, {
			year: 'numeric',
			month: 'short',
			day: 'numeric'
		});
	}

	let formattedExtractionDate = $derived(
		formatIsoDate(extractionDate ?? tileManifest?.manifest_updated ?? null)
	);

	let manifestSources = $derived(
		tileManifest?.files?.find((f) => f.asset === 'new_zealand_water_pipes')?.sources ??
			tileManifest?.files?.[0]?.sources ??
			[]
	);

	// Per-(network_id, system_type_id) extracted_at lookup from Kea manifest sources[]
	let sourceExtractedByKey = $derived.by(() => {
		const map: Record<string, string> = {};
		for (const src of manifestSources) {
			if (!src.extracted_at) continue;
			const key = `${src.network_id}-${src.system_type_id}`;
			const existing = map[key];
			if (!existing || src.extracted_at > existing) {
				map[key] = src.extracted_at;
			}
		}
		return map;
	});

	let pipelineHealthNote = $derived.by(() => {
		const summary = tileManifest?.health_summary;
		if (!summary || summary.unhealthy <= 0) return null;
		const activeCount = summary.total - summary.unhealthy;
		const unavailable = (tileManifest?.health ?? []).filter((h) => h.status === 'unhealthy');
		return {
			activeCount,
			total: summary.total,
			unhealthyCount: summary.unhealthy,
			unavailable
		};
	});

	let networkNames = $derived.by(() => {
		if (manifestSources.length > 0) {
			const seen: Record<string, boolean> = {};
			const names: string[] = [];
			for (const src of manifestSources) {
				const label = src.network?.trim();
				if (label && !seen[label]) {
					seen[label] = true;
					names.push(label);
				}
			}
			if (names.length > 0) {
				return names.sort((a, b) => a.localeCompare(b));
			}
		}
		if (!taxonomy?.network_id) return [];
		return Object.values(taxonomy.network_id)
			.map((n) => n.label)
			.sort((a, b) => a.localeCompare(b));
	});

	let networkFreshnessRows = $derived.by(() => {
		if (!cube) return [];
		return cube
			.getNetworkSystemFreshness()
			.map((row) => {
				const networkLabel =
					taxonomy?.network_id?.[row.networkId]?.label ?? `Network #${row.networkId}`;
				const systemLabel =
					taxonomy?.system_type?.[row.systemType]?.label ??
					(row.systemType === 1
						? 'Potable'
						: row.systemType === 2
							? 'Stormwater'
							: row.systemType === 3
								? 'Wastewater'
								: `System #${row.systemType}`);
				const key = `${row.networkId}-${row.systemType}`;
				const sourceIso = sourceExtractedByKey[key];
				return {
					key,
					networkLabel,
					systemType: row.systemType,
					systemLabel,
					latestInstall: formatYmd(row.latestInstallDate, row.latestInstallYear),
					extracted: sourceIso ? formatIsoDate(sourceIso) : formattedExtractionDate
				};
			})
			.sort((a, b) => a.networkLabel.localeCompare(b.networkLabel) || a.systemType - b.systemType);
	});

	const appVersion = typeof __APP_VERSION__ !== 'undefined' ? __APP_VERSION__ : '0.2.0';

	let jobStatusInfo = $derived.by(() => {
		const info = manifestData?.['job_status'] as LegacyManifestFileInfo | undefined;
		return info?.latest_file ? info : null;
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
			class="flex max-h-[90vh] w-full max-w-2xl flex-col overflow-hidden rounded-2xl border border-slate-800 bg-slate-900 shadow-2xl"
		>
			<div class="flex items-baseline justify-between gap-3 p-8 pb-4">
				<h2 class="text-3xl font-black tracking-tighter text-blue-500 uppercase italic">
					About Wellies
				</h2>
				<span
					class="rounded-md border border-slate-700/80 bg-slate-800/80 px-2 py-0.5 font-mono text-[11px] font-semibold text-slate-300"
				>
					v{appVersion}
				</span>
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
								<strong class="text-slate-300">Municipal Data Sources:</strong> Open GIS data
								published by
								{#if networkNames.length > 0}
									{networkNames.join(', ')} ({networkNames.length} NZ networks).
								{:else}
									New Zealand municipal councils and water authorities (under CC BY 4.0, NZGOAL, or
									each authority's published open-data terms).
								{/if}
							</li>
							<li>
								<strong class="text-slate-300">Address Search:</strong> Contains data sourced from
								<a
									href="https://data.linz.govt.nz/layer/123113-nz-addresses/"
									target="_blank"
									rel="noreferrer"
									class="text-blue-400 hover:underline">Land Information New Zealand (LINZ)</a
								>
								(NZ Addresses, CC BY 4.0), powered by
								<a
									href="https://github.com/CosmKiwi/nz-address"
									target="_blank"
									rel="noreferrer"
									class="text-blue-400 hover:underline">@cosmkiwi/nz-address</a
								>.
							</li>
							<li>
								<strong class="text-slate-300">Basemaps:</strong> Aerial satellite imagery ©
								<a
									href="https://basemaps.linz.govt.nz/"
									target="_blank"
									rel="noreferrer"
									class="text-blue-400 hover:underline"
									>Toitū Te Whenua Land Information New Zealand (LINZ)</a
								>
								(CC BY 4.0); Dark map ©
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

					<div class="space-y-3 border-t border-slate-800 pt-4">
						<div class="flex items-center justify-between gap-2">
							<h3 class="text-xs font-bold tracking-widest text-slate-500 uppercase">
								Source Freshness
							</h3>
							{#if extractionDate}
								<span class="font-mono text-[10px] text-slate-400">
									Extracted: <span class="text-blue-400">{formattedExtractionDate}</span>
								</span>
							{/if}
						</div>

						{#if networkFreshnessRows.length > 0}
							<div
								class="max-h-60 overflow-y-auto rounded-xl border border-slate-800 bg-slate-950/60"
							>
								<table class="w-full text-left text-[11px]">
									<thead
										class="sticky top-0 border-b border-slate-800 bg-slate-950/95 text-[9px] tracking-widest text-slate-500 uppercase backdrop-blur-sm"
									>
										<tr>
											<th class="px-3 py-2 font-bold">Network</th>
											<th class="px-2 py-2 font-bold">System</th>
											<th class="px-2 py-2 text-right font-bold">Latest Install</th>
											<th class="px-3 py-2 text-right font-bold">Extracted</th>
										</tr>
									</thead>
									<tbody class="divide-y divide-slate-800/50 font-mono">
										{#each networkFreshnessRows as row (row.key)}
											<tr class="hover:bg-slate-900/60">
												<td class="px-3 py-1.5 font-sans font-medium text-slate-200">
													{row.networkLabel}
												</td>
												<td
													class="px-2 py-1.5 font-sans font-semibold {row.systemType === 1
														? 'text-blue-400'
														: row.systemType === 2
															? 'text-purple-400'
															: 'text-orange-400'}"
												>
													{row.systemLabel}
												</td>
												<td class="px-2 py-1.5 text-right text-slate-300">
													{row.latestInstall}
												</td>
												<td class="px-3 py-1.5 text-right text-slate-500">
													{row.extracted}
												</td>
											</tr>
										{/each}
									</tbody>
								</table>
							</div>
						{:else}
							<div class="animate-pulse text-[11px] text-slate-500">
								Loading freshness metrics...
							</div>
						{/if}

						{#if pipelineHealthNote}
							<div
								class="rounded-lg border border-amber-500/25 bg-amber-950/20 px-3 py-2 text-[11px] leading-relaxed text-amber-200/90"
							>
								<span class="font-mono font-semibold text-amber-300">
									{pipelineHealthNote.activeCount} / {pipelineHealthNote.total}
								</span>
								council layers active ·
								<span class="font-semibold text-amber-300">
									{pipelineHealthNote.unhealthyCount} unavailable upstream:
								</span>
								{#each pipelineHealthNote.unavailable as item, idx (item.asset)}
									<span
										title={item.error ?? 'Upstream endpoint unavailable'}
										class="cursor-help underline decoration-amber-400/50 decoration-dotted underline-offset-2"
										>{item.asset}</span
									>{#if idx < pipelineHealthNote.unavailable.length - 1},
									{/if}
								{/each}
							</div>
						{/if}

						{#if jobStatusInfo}
							<div
								class="flex items-center justify-between rounded-lg border border-slate-800/80 bg-slate-950/40 px-3 py-2 text-[11px] text-slate-400"
							>
								<span class="text-slate-300">Active Leaks (Job Status):</span>
								<span class="font-mono text-blue-400">
									{jobStatusInfo.timestamp
										? new Date(jobStatusInfo.timestamp).toLocaleString(undefined, {
												year: 'numeric',
												month: 'short',
												day: 'numeric',
												hour: 'numeric',
												minute: '2-digit'
											})
										: 'Synced'}
								</span>
							</div>
						{/if}
					</div>

					<div class="space-y-4 border-t border-slate-800 pt-4">
						<h3 class="text-xs font-bold tracking-widest text-slate-500 uppercase">
							System Architecture
						</h3>
						<div class="grid grid-cols-2 gap-x-4 gap-y-2 text-[11px] text-slate-400">
							<div>
								<span class="text-slate-300">Visuals:</span> Deck.gl 10 ({gpuBackend === 'webgpu'
									? 'WebGPU'
									: gpuBackend === 'webgl'
										? 'WebGL2'
										: 'WebGPU / WebGL2'}) & MapLibre
							</div>
							<div><span class="text-slate-300">Pipeline:</span> Kea (@cosmkiwi/bun-polars)</div>
							<div>
								<span class="text-slate-300">Tile Format:</span> .sbufpack / .sbuf v3 & .sidx
							</div>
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

			<div class="space-y-3 border-t border-slate-800 bg-slate-900 p-8 pt-4 pb-6">
				<button
					type="button"
					onclick={() => (open = false)}
					class="w-full cursor-pointer rounded-xl bg-blue-600 py-4 text-xs font-bold tracking-widest text-white uppercase shadow-lg shadow-blue-900/20 transition-all hover:bg-blue-500"
				>
					Acknowledge & Close
				</button>

				<div class="flex items-center justify-center gap-1.5 text-[11px] text-slate-400">
					<span>© 2026</span>
					<a
						href="https://cosm.kiwi"
						target="_blank"
						rel="noreferrer"
						class="text-slate-200 underline decoration-slate-500 underline-offset-2 transition-colors hover:text-white hover:decoration-white"
					>
						CosmKiwi
					</a>
					<a
						href="https://github.com/CosmKiwi/wellies"
						target="_blank"
						rel="noreferrer"
						aria-label="Wellies on GitHub"
						class="inline-flex items-center text-slate-400 transition-colors hover:text-white"
					>
						<svg
							xmlns="http://www.w3.org/2000/svg"
							width="14"
							height="14"
							viewBox="0 0 24 24"
							fill="currentColor"
						>
							<path
								d="M12 0C5.37 0 0 5.37 0 12c0 5.31 3.435 9.795 8.205 11.385.6.105.825-.255.825-.57 0-.285-.015-1.23-.015-2.235-3.015.555-3.795-.735-4.035-1.41-.135-.345-.72-1.41-1.23-1.695-.42-.225-1.02-.78-.015-.795.945-.015 1.62.87 1.845 1.23 1.08 1.815 2.805 1.305 3.495.99.105-.78.42-1.305.765-1.605-2.67-.3-5.46-1.335-5.46-5.925 0-1.305.465-2.385 1.23-3.225-.12-.3-.54-1.53.12-3.18 0 0 1.005-.315 3.3 1.23.96-.27 1.98-.405 3-.405s2.04.135 3 .405c2.295-1.56 3.3-1.23 3.3-1.23.66 1.65.24 2.88.12 3.18.765.84 1.23 1.905 1.23 3.225 0 4.605-2.805 5.625-5.475 5.925.435.375.81 1.095.81 2.22 0 1.605-.015 2.895-.015 3.3 0 .315.225.69.825.57A12.02 12.02 0 0 0 24 12c0-6.63-5.37-12-12-12z"
							/>
						</svg>
					</a>
					<span>(MIT) ·</span>
					<span class="font-mono text-slate-300">v{appVersion}</span>
				</div>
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
