// apps/web/src/lib/loaders/tileMetadata.ts
import { getAssetManifestEntry, resolveArtifactUrl } from './manifest';

export interface ColumnDefinition {
	type: string;
	offset: number;
	size: number;
}

export interface DisplayColorTier {
	value: number;
	label: string;
	color: [number, number, number, number];
}

export interface DisplayLodTier {
	value: number;
	label: string;
	min_zoom: number;
	width: number;
	style: string;
}

export interface TileDisplayConfig {
	enabled?: boolean;
	deck_props?: {
		widthUnits?: 'meters' | 'common' | 'pixels';
		widthMinPixels?: number;
		capRounded?: boolean;
		jointRounded?: boolean;
		highlightColor?: [number, number, number, number];
	};
	color_dimension?: string;
	colors?: {
		theme?: string;
		tiers?: DisplayColorTier[];
	};
	lod_dimension?: string;
	default_min_zoom?: number;
	lod_tiers?: DisplayLodTier[];
}

export interface TileSchema {
	version?: number;
	stride: number;
	columns: Record<string, ColumnDefinition>;
	display?: TileDisplayConfig;
}

export interface TaxonomyEntry {
	label: string;
}

export type TileTaxonomy = Record<string, Record<string, TaxonomyEntry>>;

export interface TileMetadataContext {
	schema: TileSchema;
	taxonomy: TileTaxonomy;
	display: TileDisplayConfig | null;
	// Direct column offset accessors
	offsets: {
		systemType: number;
		materialCategory: number;
		materialType: number;
		installYear: number;
		lengthM: number;
		diameterMm: number;
	};
	// Helpers to look up taxonomy IDs by string label and vice versa
	systemMap: Record<string, number>;
	systemLabels: Record<number, string>;
	materialCategories: { id: number; label: string }[];
}

const cachedMetadata = new Map<string, Promise<TileMetadataContext>>();

export function loadTileMetadata(
	dataset = 'new_zealand_water_pipes'
): Promise<TileMetadataContext> {
	const existing = cachedMetadata.get(dataset);
	if (existing) return existing;

	const promise = (async () => {
		const entry = await getAssetManifestEntry(dataset);
		const schemaUrl = resolveArtifactUrl(entry.artifacts.schema);
		const taxonomyUrl = resolveArtifactUrl(entry.artifacts.taxonomy);

		const [schemaRes, taxonomyRes] = await Promise.all([fetch(schemaUrl), fetch(taxonomyUrl)]);

		if (!schemaRes.ok || !taxonomyRes.ok) {
			throw new Error(`Failed to load tile metadata for ${dataset}`);
		}

		const schema: TileSchema = await schemaRes.json();
		const taxonomy: TileTaxonomy = await taxonomyRes.json();

		const cols = schema.columns;
		const offsets = {
			systemType: cols.system_type?.offset ?? 9,
			materialCategory: cols.material_category?.offset ?? 16,
			materialType: cols.material_type?.offset ?? 17,
			installYear: cols.install_year?.offset ?? 28,
			lengthM: cols.length_m?.offset ?? 24,
			diameterMm: cols.diameter_mm?.offset ?? 26
		};

		const systemMap: Record<string, number> = {};
		const systemLabels: Record<number, string> = {};

		if (taxonomy.system_type) {
			for (const [idStr, item] of Object.entries(taxonomy.system_type)) {
				const id = Number(idStr);
				const label = item.label;
				systemLabels[id] = label;

				const normalized = label.toLowerCase();
				systemMap[normalized] = id;

				if (normalized === 'potable') systemMap['potable'] = id;
				if (normalized === 'stormwater') systemMap['storm'] = id;
				if (normalized === 'wastewater') systemMap['waste'] = id;
			}
		}

		const materialCategories: { id: number; label: string }[] = [];
		if (taxonomy.material_category) {
			for (const [idStr, item] of Object.entries(taxonomy.material_category)) {
				materialCategories.push({
					id: Number(idStr),
					label: item.label
				});
			}
		}

		return {
			schema,
			taxonomy,
			display: schema.display ?? null,
			offsets,
			systemMap,
			systemLabels,
			materialCategories
		};
	})().catch((err) => {
		cachedMetadata.delete(dataset);
		throw err;
	});

	cachedMetadata.set(dataset, promise);
	return promise;
}
