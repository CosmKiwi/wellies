// apps/web/src/lib/loaders/manifest.ts

export interface ManifestGraphEntry {
	file: string;
	partition: {
		network_id: number;
		system_type: number;
	};
	directed: boolean;
	segment_id_base: number;
	segment_count: number;
	node_count: number;
	edge_count: number;
}

export interface TileArtifacts {
	archive: string;
	schema: string;
	taxonomy: string;
	aggregates: string;
	aggregates_meta: string;
	grid: string;
	lineage?: string;
	segments_parquet?: string;
	graphs?: ManifestGraphEntry[];
}

export interface ManifestSourceEntry {
	asset: string;
	network: string;
	network_id: number;
	system_type: string;
	system_type_id: number;
	url: string;
	extracted_at: string;
	last_edit_date?: string;
	layer_name?: string;
	copyright_text?: string;
}

export interface ManifestHealthSummary {
	total: number;
	healthy: number;
	cached: number;
	stale_fallback: number;
	unhealthy: number;
}

export interface ManifestHealthEntry {
	asset: string;
	url: string;
	status: 'healthy' | 'cached' | 'stale_fallback' | 'unhealthy' | string;
	checked_at: string;
	latency_ms?: number;
	http_status?: number;
	error?: string;
	used_cached_artifact?: boolean;
	fallback_source?: string;
	last_good_extracted_at?: string;
	network?: string;
	network_id?: number;
	system_type?: string;
	system_type_id?: number;
}

export interface TileManifestEntry {
	network: string;
	asset: string;
	path: string;
	hash: string;
	load_date?: string;
	tile_count?: number;
	bbox: {
		minX: number;
		minY: number;
		maxX: number;
		maxY: number;
	};
	is_tile_directory: boolean;
	artifacts: TileArtifacts;
	sources?: ManifestSourceEntry[];
}

export interface WelliesManifest {
	manifest_updated?: string;
	attributions?: string[];
	health_summary?: ManifestHealthSummary;
	health?: ManifestHealthEntry[];
	files?: TileManifestEntry[];
	[key: string]: unknown;
}

const DEFAULT_PROD_HOST = 'https://data.wellies.app';

export function getTileDataHost(): string {
	const configured = import.meta.env.VITE_DATA_HOST as string | undefined;
	if (configured !== undefined) {
		return configured.replace(/\/+$/, '');
	}
	return import.meta.env.DEV ? '' : DEFAULT_PROD_HOST;
}

export function resolveArtifactUrl(relativePath: string, host = getTileDataHost()): string {
	const cleanPath = relativePath.replace(/^\/+/, '');
	return host ? `${host}/${cleanPath}` : `/${cleanPath}`;
}

let manifestPromise: Promise<WelliesManifest> | null = null;

export function loadTileManifest(host = getTileDataHost()): Promise<WelliesManifest> {
	if (!manifestPromise) {
		const url = resolveArtifactUrl('manifest.json', host);
		manifestPromise = fetch(url)
			.then(async (res) => {
				if (!res.ok) {
					throw new Error(`Failed to load manifest from ${url} (HTTP ${res.status})`);
				}
				return (await res.json()) as WelliesManifest;
			})
			.catch((err) => {
				manifestPromise = null;
				throw err;
			});
	}
	return manifestPromise;
}

export async function getAssetManifestEntry(
	assetName: string,
	host = getTileDataHost()
): Promise<TileManifestEntry> {
	const manifest = await loadTileManifest(host);
	const entry = manifest.files?.find((f) => f.asset === assetName);
	if (!entry || !entry.artifacts) {
		throw new Error(`Asset "${assetName}" not found in manifest.json`);
	}
	return entry;
}
