<!-- apps/web/src/lib/components/analytics/ExplorerTable.svelte -->
<script lang="ts">
	import {
		columnFilteringFeature,
		columnVisibilityFeature,
		createExpandedRowModel,
		createFilteredRowModel,
		createSortedRowModel,
		createTable,
		filterFns,
		globalFilteringFeature,
		rowExpandingFeature,
		rowSortingFeature,
		sortFns,
		tableFeatures,
		type ColumnDef
	} from '@tanstack/svelte-table';
	import {
		ArrowDown,
		ArrowUp,
		ArrowUpDown,
		Check,
		ChevronDown,
		ChevronRight,
		Columns3,
		Copy,
		Download,
		Search
	} from '@lucide/svelte';
	import type { SaggGroupDimension } from '$lib/loaders/sagg';
	import { formatYmdCompact, getDimensionLabel, type ExplorerTableRow } from './analytics-helpers';

	let {
		rows = [],
		groupBy,
		splitBy = null
	}: {
		rows: ExplorerTableRow[];
		groupBy: SaggGroupDimension;
		splitBy: SaggGroupDimension | null;
	} = $props();

	let showColumnMenu = $state(false);
	let copied = $state(false);

	let hasSplit = $derived(splitBy !== null && splitBy !== groupBy);

	const features = tableFeatures({
		columnVisibilityFeature,
		columnFilteringFeature,
		globalFilteringFeature,
		rowExpandingFeature,
		rowSortingFeature,
		filterFns,
		sortFns,
		filteredRowModel: createFilteredRowModel(),
		sortedRowModel: createSortedRowModel(),
		expandedRowModel: createExpandedRowModel()
	});

	const columns: ColumnDef<typeof features, ExplorerTableRow, unknown>[] = [
		{
			accessorKey: 'label',
			id: 'label',
			header: 'Group',
			enableHiding: false,
			sortFn: (rowA, rowB) => {
				const isDecadeRow =
					(rowA.depth === 0 && groupBy === 'install_decade') ||
					(rowA.depth > 0 && splitBy === 'install_decade');
				if (isDecadeRow) {
					const aKey = rowA.original.key === 0 ? Number.POSITIVE_INFINITY : rowA.original.key;
					const bKey = rowB.original.key === 0 ? Number.POSITIVE_INFINITY : rowB.original.key;
					return aKey - bKey;
				}
				const aText =
					rowA.depth > 0 ? (rowA.original.splitLabel ?? rowA.original.label) : rowA.original.label;
				const bText =
					rowB.depth > 0 ? (rowB.original.splitLabel ?? rowB.original.label) : rowB.original.label;
				return aText.localeCompare(bText);
			}
		},
		{
			accessorKey: 'assetCount',
			id: 'assetCount',
			header: 'Assets'
		},
		{
			accessorKey: 'lengthKm',
			id: 'lengthKm',
			header: 'Length (km)'
		},
		{
			accessorKey: 'sharePct',
			id: 'sharePct',
			header: 'Share %'
		},
		{
			accessorKey: 'datedPct',
			id: 'datedPct',
			header: 'Install Date %'
		},
		{
			accessorKey: 'knownMaterialPct',
			id: 'knownMaterialPct',
			header: 'Material Known %'
		},
		{
			accessorKey: 'avgRemainingLife',
			id: 'avgRemainingLife',
			header: 'Avg Rem. Life',
			sortUndefined: 'last'
		},
		{
			accessorKey: 'pastLifePct',
			id: 'pastLifePct',
			header: 'Past Life %',
			sortUndefined: 'last'
		},
		{
			accessorKey: 'latestInstallDate',
			id: 'latestInstallDate',
			header: 'Latest Install',
			sortUndefined: 'last'
		}
	];

	const table = createTable({
		features,
		columns,
		get data() {
			return rows;
		},
		getSubRows: (row) => row.subRows,
		paginateExpandedRows: true,
		autoResetExpanded: false,
		enableMultiSort: true,
		initialState: {
			sorting: [{ id: 'lengthKm', desc: true }],
			columnVisibility: {
				latestInstallDate: false
			}
		}
	});

	let globalFilterValue = $derived(String(table.atoms.globalFilter?.get() ?? ''));
	let displayRows = $derived.by(() => {
		void rows;
		void table.atoms.sorting?.get();
		void table.atoms.globalFilter?.get();
		void table.atoms.expanded?.get();
		return table.getRowModel().rows;
	});
	let isAllExpanded = $derived.by(() => {
		void table.atoms.expanded?.get();
		return table.getIsAllRowsExpanded();
	});

	function formatCellValue(colId: string, row: ExplorerTableRow): string {
		switch (colId) {
			case 'label':
				return row.splitLabel ? `${row.label} › ${row.splitLabel}` : row.label;
			case 'assetCount':
				return row.assetCount.toLocaleString();
			case 'lengthKm':
				return `${row.lengthKm.toLocaleString(undefined, { maximumFractionDigits: 1 })} km`;
			case 'sharePct':
				return `${row.sharePct.toFixed(1)}%`;
			case 'datedPct':
				return `${row.datedPct.toFixed(1)}%`;
			case 'knownMaterialPct':
				return `${row.knownMaterialPct.toFixed(1)}%`;
			case 'avgRemainingLife':
				return row.avgRemainingLife !== null ? `${row.avgRemainingLife.toFixed(1)} yrs` : 'N/A';
			case 'pastLifePct':
				return row.pastLifePct !== null ? `${row.pastLifePct.toFixed(1)}%` : 'N/A';
			case 'latestInstallDate':
				return formatYmdCompact(row.latestInstallDate, row.latestInstallYear);
			default:
				return '';
		}
	}

	function formatRawExportCell(colId: string, row: ExplorerTableRow): string {
		switch (colId) {
			case 'label':
				return row.splitLabel ? `${row.label} / ${row.splitLabel}` : row.label;
			case 'assetCount':
				return String(row.assetCount);
			case 'lengthKm':
				return String(row.lengthKm);
			case 'sharePct':
				return String(row.sharePct);
			case 'datedPct':
				return String(row.datedPct);
			case 'knownMaterialPct':
				return String(row.knownMaterialPct);
			case 'avgRemainingLife':
				return row.avgRemainingLife !== null ? String(row.avgRemainingLife) : '';
			case 'pastLifePct':
				return row.pastLifePct !== null ? String(row.pastLifePct) : '';
			case 'latestInstallDate':
				return formatYmdCompact(row.latestInstallDate, row.latestInstallYear);
			default:
				return '';
		}
	}

	function buildDelimitedText(delimiter: '\t' | ','): string {
		const visibleCols = table.getVisibleLeafColumns();
		const escape = (val: string) => {
			if (delimiter === ',') {
				return /[",\n]/.test(val) ? `"${val.replace(/"/g, '""')}"` : val;
			}
			return val.replace(/[\t\r\n]+/g, ' ');
		};

		const headerLine = visibleCols
			.map((col) => {
				const text =
					col.id === 'label'
						? hasSplit && splitBy
							? `${getDimensionLabel(groupBy)} / ${getDimensionLabel(splitBy)}`
							: getDimensionLabel(groupBy)
						: String(col.columnDef.header ?? col.id);
				return escape(text);
			})
			.join(delimiter);

		const bodyLines = table
			.getRowModel()
			.rows.map((r) =>
				visibleCols.map((col) => escape(formatRawExportCell(col.id, r.original))).join(delimiter)
			);

		return [headerLine, ...bodyLines].join('\n');
	}

	async function copyTsv() {
		const tsv = buildDelimitedText('\t');
		try {
			await navigator.clipboard.writeText(tsv);
			copied = true;
			setTimeout(() => {
				copied = false;
			}, 1800);
		} catch (err) {
			console.error('Failed to copy TSV:', err);
		}
	}

	function downloadCsv() {
		const csv = buildDelimitedText(',');
		const blob = new Blob([csv], { type: 'text/csv;charset=utf-8;' });
		const url = URL.createObjectURL(blob);
		const a = document.createElement('a');
		a.href = url;
		const suffix = hasSplit && splitBy ? `${groupBy}-by-${splitBy}` : groupBy;
		a.download = `wellies-analytics-${suffix}.csv`;
		document.body.appendChild(a);
		a.click();
		document.body.removeChild(a);
		URL.revokeObjectURL(url);
	}

	function getHeaderTitle(colId: string, defaultHeader: unknown): string {
		if (colId === 'label') {
			return hasSplit && splitBy
				? `${getDimensionLabel(groupBy)} / ${getDimensionLabel(splitBy)}`
				: getDimensionLabel(groupBy);
		}
		return String(defaultHeader ?? colId);
	}
</script>

<div class="relative z-10 rounded-2xl border border-slate-800 bg-slate-900/70 p-5 backdrop-blur-xl">
	<!-- Table Toolbar -->
	<div class="mb-4 flex flex-wrap items-center justify-between gap-3">
		<div class="flex flex-wrap items-center gap-2">
			<div class="relative">
				<Search
					class="pointer-events-none absolute top-1/2 left-2.5 h-3.5 w-3.5 -translate-y-1/2 text-slate-500"
				/>
				<input
					type="text"
					value={globalFilterValue}
					oninput={(e) => table.setGlobalFilter((e.currentTarget as HTMLInputElement).value)}
					placeholder="Filter rows..."
					class="w-44 rounded-lg border border-slate-700 bg-slate-950/80 py-1.5 pr-3 pl-8 text-xs text-slate-200 placeholder-slate-500 focus:border-blue-500 focus:outline-none sm:w-56"
				/>
			</div>

			{#if hasSplit}
				<button
					type="button"
					onclick={() => table.toggleAllRowsExpanded()}
					class="cursor-pointer rounded-lg border border-slate-700 bg-slate-950/80 px-2.5 py-1.5 text-[11px] font-semibold text-slate-300 transition-colors hover:border-slate-600 hover:text-white"
				>
					{isAllExpanded ? 'Collapse All' : 'Expand All'}
				</button>
			{/if}
		</div>

		<div class="flex flex-wrap items-center gap-2">
			<!-- Column Visibility Menu -->
			<div class="relative">
				<button
					type="button"
					onclick={() => (showColumnMenu = !showColumnMenu)}
					class="flex cursor-pointer items-center gap-1.5 rounded-lg border border-slate-700 bg-slate-950/80 px-2.5 py-1.5 text-[11px] font-semibold text-slate-300 transition-colors hover:border-slate-600 hover:text-white"
				>
					<Columns3 class="h-3.5 w-3.5" />
					<span>Columns</span>
				</button>

				{#if showColumnMenu}
					<div
						class="absolute right-0 z-30 mt-1.5 w-48 rounded-xl border border-slate-700 bg-slate-950/95 p-2 shadow-2xl backdrop-blur-xl"
					>
						{#each table.getAllLeafColumns() as col (col.id)}
							{#if col.getCanHide()}
								<label
									class="flex cursor-pointer items-center gap-2 rounded-lg px-2 py-1.5 text-xs text-slate-300 hover:bg-slate-800/80"
								>
									<input
										type="checkbox"
										checked={col.getIsVisible()}
										onchange={() => col.toggleVisibility()}
										class="accent-blue-500"
									/>
									<span>{getHeaderTitle(col.id, col.columnDef.header)}</span>
								</label>
							{/if}
						{/each}
					</div>
				{/if}
			</div>

			<!-- Copy TSV -->
			<button
				type="button"
				onclick={copyTsv}
				class="flex cursor-pointer items-center gap-1.5 rounded-lg border border-slate-700 bg-slate-950/80 px-2.5 py-1.5 text-[11px] font-semibold text-slate-300 transition-colors hover:border-blue-500/60 hover:text-white"
			>
				{#if copied}
					<Check class="h-3.5 w-3.5 text-emerald-400" />
					<span class="text-emerald-400">Copied TSV</span>
				{:else}
					<Copy class="h-3.5 w-3.5" />
					<span>Copy TSV</span>
				{/if}
			</button>

			<!-- Download CSV -->
			<button
				type="button"
				onclick={downloadCsv}
				class="flex cursor-pointer items-center gap-1.5 rounded-lg border border-blue-500/40 bg-blue-600/20 px-2.5 py-1.5 text-[11px] font-semibold text-blue-300 transition-colors hover:bg-blue-600/30 hover:text-white"
			>
				<Download class="h-3.5 w-3.5" />
				<span>Export CSV</span>
			</button>
		</div>
	</div>

	<!-- Data Table -->
	<div class="overflow-x-auto">
		<table class="w-full text-left text-xs">
			<thead class="border-b border-slate-800 text-[10px] tracking-wider text-slate-400 uppercase">
				{#each table.getHeaderGroups() as headerGroup (headerGroup.id)}
					<tr>
						{#each headerGroup.headers as header (header.id)}
							<th
								class={[
									'py-2.5 pr-4 font-bold whitespace-nowrap select-none',
									header.column.id !== 'label' && 'text-right'
								]}
							>
								{#if !header.isPlaceholder}
									<button
										type="button"
										onclick={header.column.getToggleSortingHandler()}
										class={[
											'inline-flex cursor-pointer items-center gap-1 transition-colors hover:text-white',
											header.column.id !== 'label' && 'flex-row-reverse'
										]}
									>
										<span>{getHeaderTitle(header.column.id, header.column.columnDef.header)}</span>
										{#if header.column.getIsSorted() === 'asc'}
											<ArrowUp class="h-3 w-3 text-blue-400" />
										{:else if header.column.getIsSorted() === 'desc'}
											<ArrowDown class="h-3 w-3 text-blue-400" />
										{:else}
											<ArrowUpDown class="h-3 w-3 text-slate-600" />
										{/if}
									</button>
								{/if}
							</th>
						{/each}
					</tr>
				{/each}
			</thead>
			<tbody class="divide-y divide-slate-800/60 font-mono text-slate-200">
				{#if displayRows.length === 0}
					<tr>
						<td
							colspan={table.getVisibleLeafColumns().length}
							class="py-8 text-center font-sans text-xs text-slate-500"
						>
							No matching rows.
						</td>
					</tr>
				{:else}
					{#each displayRows as row (row.id)}
						<tr
							class={[
								'transition-colors hover:bg-slate-800/40',
								row.depth > 0 && 'bg-slate-950/40 text-slate-400'
							]}
						>
							{#each row.getVisibleCells() as cell (cell.id)}
								<td
									class={[
										'py-2.5 pr-4 whitespace-nowrap',
										cell.column.id === 'label' ? 'font-sans' : 'text-right'
									]}
								>
									{#if cell.column.id === 'label'}
										<div class="flex items-center gap-1.5" style="padding-left: {row.depth * 18}px">
											{#if row.getCanExpand()}
												<button
													type="button"
													onclick={() => row.toggleExpanded()}
													aria-label={row.getIsExpanded() ? 'Collapse group' : 'Expand group'}
													class="flex cursor-pointer items-center gap-1.5 rounded px-1 py-0.5 text-left text-white transition-colors hover:bg-slate-800/80"
												>
													{#if row.getIsExpanded()}
														<ChevronDown class="h-3.5 w-3.5 shrink-0 text-blue-400" />
													{:else}
														<ChevronRight class="h-3.5 w-3.5 shrink-0 text-slate-400" />
													{/if}
													<span class="font-semibold">{row.original.label}</span>
													<span class="font-mono text-[10px] font-normal text-slate-500">
														({row.subRows.length})
													</span>
												</button>
											{:else}
												{#if hasSplit}
													<span class="inline-block w-4"></span>
												{/if}
												<span
													class={row.depth === 0 ? 'font-semibold text-white' : 'text-slate-300'}
												>
													{row.depth > 0 && row.original.splitLabel
														? row.original.splitLabel
														: row.original.label}
												</span>
											{/if}
										</div>
									{:else if cell.column.id === 'datedPct'}
										<span
											class={row.original.datedPct < 50
												? 'font-semibold text-amber-400'
												: 'text-slate-300'}
										>
											{formatCellValue(cell.column.id, row.original)}
										</span>
									{:else if cell.column.id === 'avgRemainingLife'}
										<span
											class={row.original.avgRemainingLife !== null
												? row.original.avgRemainingLife < 15
													? 'text-red-400'
													: 'text-emerald-400'
												: 'text-slate-600'}
										>
											{formatCellValue(cell.column.id, row.original)}
										</span>
										{#if row.original.expectedLifeCoveragePct > 0 && row.original.expectedLifeCoveragePct < 99.5}
											<span class="ml-1 text-[10px] text-slate-500">
												({row.original.expectedLifeCoveragePct.toFixed(0)}%)
											</span>
										{/if}
									{:else if cell.column.id === 'lengthKm'}
										<span class="font-semibold text-blue-400">
											{formatCellValue(cell.column.id, row.original)}
										</span>
									{:else}
										{formatCellValue(cell.column.id, row.original)}
									{/if}
								</td>
							{/each}
						</tr>
					{/each}
				{/if}
			</tbody>
		</table>
	</div>

	<div class="mt-3 flex items-center justify-between text-[11px] text-slate-500">
		<span>
			Showing {displayRows.length.toLocaleString()} row{displayRows.length === 1 ? '' : 's'} · Shift-click
			headers for multi-column sort
		</span>
		<span>Tip: Copy TSV pastes directly into Excel & Google Sheets</span>
	</div>
</div>
