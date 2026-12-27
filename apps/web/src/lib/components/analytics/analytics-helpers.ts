// apps/web/src/lib/components/analytics/analytics-helpers.ts
import type { SaggGroupDimension, SaggGroupMetrics } from '$lib/loaders/sagg';
import type { TileTaxonomy } from '$lib/loaders/tileMetadata';

export type ExplorerMetricKey =
	'lengthKm' | 'assetCount' | 'datedPct' | 'knownMaterialPct' | 'avgRemainingLife' | 'pastLifePct';

export interface ExplorerMetricDef {
	key: ExplorerMetricKey;
	label: string;
	shortLabel: string;
	axisLabel: string;
	stackable: boolean;
	unit: string;
	format: (value: number | null) => string;
}

export const DIMENSION_OPTIONS: { value: SaggGroupDimension; label: string }[] = [
	{ value: 'network_id', label: 'Network' },
	{ value: 'system_type', label: 'System Type' },
	{ value: 'network_hierarchy', label: 'Hierarchy' },
	{ value: 'material_category', label: 'Material' },
	{ value: 'install_decade', label: 'Install Decade' }
];

export const METRIC_OPTIONS: ExplorerMetricDef[] = [
	{
		key: 'lengthKm',
		label: 'Length (km)',
		shortLabel: 'Length',
		axisLabel: 'Length (km)',
		stackable: true,
		unit: 'km',
		format: (v) =>
			v === null ? '—' : `${v.toLocaleString(undefined, { maximumFractionDigits: 1 })} km`
	},
	{
		key: 'assetCount',
		label: 'Assets',
		shortLabel: 'Assets',
		axisLabel: 'Asset Count',
		stackable: true,
		unit: 'assets',
		format: (v) => (v === null ? '—' : Math.round(v).toLocaleString())
	},
	{
		key: 'datedPct',
		label: 'Install Date %',
		shortLabel: 'Dated %',
		axisLabel: 'Dated Assets (%)',
		stackable: false,
		unit: '%',
		format: (v) => (v === null ? '—' : `${v.toFixed(1)}%`)
	},
	{
		key: 'knownMaterialPct',
		label: 'Material Known %',
		shortLabel: 'Known Mat %',
		axisLabel: 'Known Material (%)',
		stackable: false,
		unit: '%',
		format: (v) => (v === null ? '—' : `${v.toFixed(1)}%`)
	},
	{
		key: 'avgRemainingLife',
		label: 'Avg Remaining Life (yrs)',
		shortLabel: 'Rem. Life',
		axisLabel: 'Avg Remaining Life (yrs)',
		stackable: false,
		unit: 'yrs',
		format: (v) => (v === null ? 'N/A' : `${v.toFixed(1)} yrs`)
	},
	{
		key: 'pastLifePct',
		label: 'Past Expected Life %',
		shortLabel: 'Past Life %',
		axisLabel: 'Past Expected Life (%)',
		stackable: false,
		unit: '%',
		format: (v) => (v === null ? 'N/A' : `${v.toFixed(1)}%`)
	}
];

export function getMetricDef(key: ExplorerMetricKey): ExplorerMetricDef {
	return METRIC_OPTIONS.find((m) => m.key === key) ?? METRIC_OPTIONS[0];
}

export function getDimensionLabel(dim: SaggGroupDimension): string {
	return DIMENSION_OPTIONS.find((d) => d.value === dim)?.label ?? dim;
}

export function resolveDimensionValueLabel(
	dim: SaggGroupDimension,
	key: number,
	taxonomy: TileTaxonomy | null
): string {
	if (dim === 'install_decade') {
		return key > 0 ? `${key}s` : 'Unknown';
	}
	if (key === 0) {
		return 'Unclassified';
	}
	const dict = taxonomy?.[dim];
	if (dict && dict[key]?.label) {
		return dict[key].label;
	}
	if (dim === 'system_type') {
		if (key === 1) return 'Potable';
		if (key === 2) return 'Stormwater';
		if (key === 3) return 'Wastewater';
	}
	return `#${key}`;
}

export function formatYmdCompact(ymd: number | null, fallbackYear: number | null): string {
	if (ymd && ymd >= 18000101) {
		const year = Math.floor(ymd / 10000);
		const month = Math.floor((ymd % 10000) / 100);
		const day = ymd % 100;
		const d = new Date(Date.UTC(year, Math.max(0, month - 1), Math.max(1, day)));
		if (!Number.isNaN(d.getTime())) {
			return d.toLocaleDateString(undefined, {
				year: 'numeric',
				month: 'short',
				day: 'numeric',
				timeZone: 'UTC'
			});
		}
	}
	if (fallbackYear && fallbackYear > 0) return String(fallbackYear);
	return '—';
}

export interface ExplorerTableRow extends SaggGroupMetrics {
	id: string;
	label: string;
	splitLabel?: string;
	subRows?: ExplorerTableRow[];
}

export interface ChartDatum {
	id: string;
	category: string;
	series: string;
	value: number;
	rawValue: number | null;
	assetCount: number;
	lengthKm: number;
	sharePct: number;
	datedPct: number;
	knownMaterialPct: number;
	expectedLifeCoveragePct: number;
	avgRemainingLife: number | null;
	pastLifePct: number | null;
}

export const CHART_PALETTE = [
	'#3b82f6', // cobalt blue
	'#f97316', // safety orange
	'#a855f7', // amethyst purple
	'#10b981', // emerald
	'#06b6d4', // cyan
	'#eab308', // amber
	'#ec4899', // pink
	'#6366f1', // indigo
	'#14b8a6', // teal
	'#f43f5e' // rose
];

export const SYSTEM_COLOR_HEX: Record<string, string> = {
	Potable: '#3b82f6',
	Stormwater: '#a855f7',
	Wastewater: '#f97316'
};
