// apps/web/src/lib/loaders/tileMetadata.ts
export interface ColumnDefinition {
	type: string;
	offset: number;
	size: number;
}

export interface TileSchema {
	stride: number;
	columns: Record<string, ColumnDefinition>;
}

export interface TaxonomyEntry {
	label: string;
}

export type TileTaxonomy = Record<string, Record<string, TaxonomyEntry>>;

export interface TileMetadataContext {
	schema: TileSchema;
	taxonomy: TileTaxonomy;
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
	systemMap: Record<string, number>; // e.g. { drinking: 1, potable: 1, storm: 2, stormwater: 2, waste: 3, wastewater: 3 }
	systemLabels: Record<number, string>; // e.g. { 1: "Potable", 2: "Stormwater", 3: "Wastewater" }
	materialCategories: { id: number; label: string }[];
}

let cachedMetadata: TileMetadataContext | null = null;

export async function loadTileMetadata(
	dataset = 'new_zealand_water_pipes'
): Promise<TileMetadataContext> {
	if (cachedMetadata) return cachedMetadata;

	const [schemaRes, taxonomyRes] = await Promise.all([
		fetch(`/tiles/${dataset}/schema.json`),
		fetch(`/tiles/${dataset}/taxonomy.json`)
	]);

	if (!schemaRes.ok || !taxonomyRes.ok) {
		throw new Error(`Failed to load tile metadata for ${dataset}`);
	}

	const schema: TileSchema = await schemaRes.json();
	const taxonomy: TileTaxonomy = await taxonomyRes.json();

	// Extract offsets safely from columns dictionary
	const cols = schema.columns;
	const offsets = {
		systemType: cols.system_type?.offset ?? 2,
		materialCategory: cols.material_category?.offset ?? 8,
		materialType: cols.material_type?.offset ?? 9,
		installYear: cols.install_year?.offset ?? 16,
		lengthM: cols.length_m?.offset ?? 18,
		diameterMm: cols.diameter_mm?.offset ?? 14
	};

	// Build bidirectional System Type mapping
	const systemMap: Record<string, number> = {};
	const systemLabels: Record<number, string> = {};

	if (taxonomy.system_type) {
		for (const [idStr, entry] of Object.entries(taxonomy.system_type)) {
			const id = Number(idStr);
			const label = entry.label;
			systemLabels[id] = label;

			const normalized = label.toLowerCase();
			systemMap[normalized] = id;

			// Add common aliases
			if (normalized === 'potable') systemMap['drinking'] = id;
			if (normalized === 'stormwater') systemMap['storm'] = id;
			if (normalized === 'wastewater') systemMap['waste'] = id;
		}
	}

	// Material Category list for UI chips/buttons
	const materialCategories: { id: number; label: string }[] = [];
	if (taxonomy.material_category) {
		for (const [idStr, entry] of Object.entries(taxonomy.material_category)) {
			materialCategories.push({
				id: Number(idStr),
				label: entry.label
			});
		}
	}

	cachedMetadata = {
		schema,
		taxonomy,
		offsets,
		systemMap,
		systemLabels,
		materialCategories
	};

	return cachedMetadata;
}
