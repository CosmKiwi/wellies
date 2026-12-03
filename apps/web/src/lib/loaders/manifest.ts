// apps/web/src/lib/loaders/manifest.ts

export interface TileArtifacts {
	archive: string;
	schema: string;
	taxonomy: string;
	aggregates: string;
	aggregates_meta: string;
	grid: string;
}

export interface TileManifestEntry {
	network: string;
	asset: string;
	path: string;
	hash: string;
	bbox: {
		minX: number;
		minY: number;
		maxX: number;
		maxY: number;
	};
	is_tile_directory: boolean;
	artifacts: TileArtifacts;
}

export interface WelliesManifest {
	manifest_updated?: string;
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
