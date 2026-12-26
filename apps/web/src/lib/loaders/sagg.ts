// apps/web/src/lib/loaders/sagg.ts
import { MAX_INSTALL_YEAR, MIN_INSTALL_YEAR } from '$lib/constants';
import { getAssetManifestEntry, resolveArtifactUrl } from './manifest';

export interface SaggMeta {
	version: number;
	hash?: string;
	rowCount: number;
	stride: number;
	layout: Record<string, { offset: number; size: number; type: string }>;
}

export interface SaggFilterQuery {
	networkId?: number | null; // null or undefined means "All"
	networkIds?: Set<number> | null;
	systemType?: number | null; // 1: potable, 2: stormwater, 3: wastewater
	systemTypes?: Set<number> | null;
	networkHierarchy?: number | null;
	networkHierarchies?: Set<number> | null;
	materialCategories?: Set<number> | null;
	yearRange?: [number, number];
	includeUnknown?: boolean;
}

export type SaggGroupDimension =
	'network_id' | 'system_type' | 'network_hierarchy' | 'material_category' | 'install_decade';

export interface SaggGroupByOptions extends SaggFilterQuery {
	groupBy: SaggGroupDimension;
	splitBy?: SaggGroupDimension | null;
	minYear?: number;
	maxYear?: number;
	unknownMaterialCategoryId?: number;
}

export interface SaggGroupMetrics {
	key: number;
	assetCount: number;
	lengthKm: number;
	sharePct: number;
	datedPct: number;
	knownMaterialPct: number;
	expectedLifeCoveragePct: number;
	avgRemainingLife: number | null;
	pastLifePct: number | null;
	latestInstallDate: number | null;
	latestInstallYear: number | null;
}

export interface SaggGroupRow extends SaggGroupMetrics {
	splits?: SaggGroupMetrics[];
}

export interface SaggQueryResult {
	assetCount: number;
	totalLengthKm: number;
	avgRemainingLife: number | null;
	datedAssetCount: number;
	datedCoveragePct: number;
	knownMaterialAssetCount: number;
	knownMaterialCoveragePct: number;
	expectedLifeAssetCount: number;
	expectedLifeCoveragePct: number;
	pastLifeAssetCount: number;
	pastLifePct: number | null;
	earliestInstallDate: number | null;
	latestInstallDate: number | null;
	histogram: number[]; // Binned array aligned from minYear to maxYear
	minYear: number;
	maxYear: number;
}

interface RawBucket {
	key: number;
	assetCount: number;
	lengthM: number;
	datedCount: number;
	knownMaterialCount: number;
	validLifeCount: number;
	remainingLifeYears: number;
	pastLifeCount: number;
	latestInstallDate: number | null;
	latestInstallYear: number | null;
	splits?: Map<number, RawBucket>;
}

const DEFAULT_UNKNOWN_MATERIAL_CATEGORY_ID = 6;

export interface NetworkSystemFreshness {
	networkId: number;
	systemType: number;
	assetCount: number;
	latestInstallDate: number | null; // YYYYMMDD
	latestInstallYear: number | null;
}

export class SpatialAggregateCube {
	private view: DataView;
	private rowCount: number;
	private stride: number;
	private offsets: Record<string, number>;

	constructor(buffer: ArrayBuffer, meta?: SaggMeta) {
		this.view = new DataView(buffer);

		// Verify Magic
		const magic = String.fromCharCode(
			this.view.getUint8(0),
			this.view.getUint8(1),
			this.view.getUint8(2),
			this.view.getUint8(3)
		);
		if (magic !== 'SAGG') throw new Error(`Invalid SAGG header: ${magic}`);

		this.stride = this.view.getUint16(6, true) || meta?.stride || 18;
		this.rowCount = this.view.getUint32(8, true) || meta?.rowCount || 0;

		// Default layout matching 26-byte cube (with graceful support for older 18-byte cubes)
		this.offsets = {
			network_id: meta?.layout?.network_id?.offset ?? 0,
			system_type: meta?.layout?.system_type?.offset ?? 1,
			network_hierarchy: meta?.layout?.network_hierarchy?.offset ?? 2,
			material_category: meta?.layout?.material_category?.offset ?? 3,
			install_year: meta?.layout?.install_year?.offset ?? 4,
			asset_count: meta?.layout?.asset_count?.offset ?? 6,
			asset_length_m: meta?.layout?.asset_length_m?.offset ?? 10,
			expected_life: meta?.layout?.expected_life?.offset ?? 14,
			earliest_install_date: meta?.layout?.earliest_install_date?.offset ?? 18,
			latest_install_date: meta?.layout?.latest_install_date?.offset ?? 22
		};
	}

	private get hasInstallDates(): boolean {
		return this.stride >= this.offsets.latest_install_date + 4;
	}

	public getNetworkSystemFreshness(): NetworkSystemFreshness[] {
		const headerOffset = 16;
		const stride = this.stride;
		const rowCount = this.rowCount;
		const view = this.view;
		const hasDates = this.hasInstallDates;

		const now = new Date();
		const maxValidYmd = now.getFullYear() * 10000 + (now.getMonth() + 1) * 100 + now.getDate();
		const maxValidYear = now.getFullYear();

		const buckets = new Map<number, NetworkSystemFreshness>();

		for (let r = 0; r < rowCount; r++) {
			const base = headerOffset + r * stride;
			const networkId = view.getUint8(base + this.offsets.network_id);
			const systemType = view.getUint8(base + this.offsets.system_type);
			const yr = view.getUint16(base + this.offsets.install_year, true);
			const count = view.getUint32(base + this.offsets.asset_count, true);
			const latestDate = hasDates
				? view.getUint32(base + this.offsets.latest_install_date, true)
				: 0;

			const key = (networkId << 8) | systemType;
			let entry = buckets.get(key);
			if (!entry) {
				entry = {
					networkId,
					systemType,
					assetCount: 0,
					latestInstallDate: null,
					latestInstallYear: null
				};
				buckets.set(key, entry);
			}

			entry.assetCount += count;

			if (yr > 0 && yr <= maxValidYear) {
				if (entry.latestInstallYear === null || yr > entry.latestInstallYear) {
					entry.latestInstallYear = yr;
				}
			}

			if (latestDate >= 18000101 && latestDate <= maxValidYmd) {
				if (entry.latestInstallDate === null || latestDate > entry.latestInstallDate) {
					entry.latestInstallDate = latestDate;
				}
			}
		}

		return Array.from(buckets.values());
	}

	public query(
		query: SaggFilterQuery,
		minYear = MIN_INSTALL_YEAR,
		maxYear = MAX_INSTALL_YEAR,
		unknownMaterialCategoryId = DEFAULT_UNKNOWN_MATERIAL_CATEGORY_ID
	): SaggQueryResult {
		const headerOffset = 16;
		const stride = this.stride;
		const rowCount = this.rowCount;
		const view = this.view;

		const currentYear = new Date().getFullYear();
		const numBins = maxYear - minYear + 1;
		const histogram = new Array(numBins).fill(0);

		let assetCount = 0;
		let totalLengthM = 0;
		let datedAssetCount = 0;
		let knownMaterialAssetCount = 0;
		let totalRemainingLifeYears = 0;
		let validLifeCount = 0;
		let pastLifeAssetCount = 0;
		let earliestInstallDate: number | null = null;
		let latestInstallDate: number | null = null;

		const hasDates = this.hasInstallDates;
		const now = new Date();
		const maxValidYmd = now.getFullYear() * 10000 + (now.getMonth() + 1) * 100 + now.getDate();

		const yrMin = query.yearRange ? query.yearRange[0] : minYear;
		const yrMax = query.yearRange ? query.yearRange[1] : maxYear;
		const includeUnknown = query.includeUnknown ?? true;

		for (let r = 0; r < rowCount; r++) {
			const base = headerOffset + r * stride;

			// 1. Dimensional Filters
			const net = view.getUint8(base + this.offsets.network_id);
			if (query.networkId != null && net !== query.networkId) continue;
			if (query.networkIds && query.networkIds.size > 0 && !query.networkIds.has(net)) continue;

			const sys = view.getUint8(base + this.offsets.system_type);
			if (query.systemType != null && sys !== query.systemType) continue;
			if (query.systemTypes && !query.systemTypes.has(sys)) continue;

			const hier = view.getUint8(base + this.offsets.network_hierarchy);
			if (query.networkHierarchy != null && hier !== query.networkHierarchy) continue;
			if (
				query.networkHierarchies &&
				query.networkHierarchies.size > 0 &&
				!query.networkHierarchies.has(hier)
			) {
				continue;
			}

			const mat = view.getUint8(base + this.offsets.material_category);
			if (
				query.materialCategories &&
				query.materialCategories.size > 0 &&
				!query.materialCategories.has(mat)
			) {
				continue;
			}

			const yr = view.getUint16(base + this.offsets.install_year, true);
			const count = view.getUint32(base + this.offsets.asset_count, true);

			// Populate full dimensional histogram (independent of yearRange so slider background stays intact)
			if (yr >= minYear && yr <= maxYear) {
				histogram[yr - minYear] += count;
			}

			// Year filter check for KPI metrics
			if (yr === 0) {
				if (!includeUnknown) continue;
			} else if (yr < yrMin || yr > yrMax) {
				continue;
			}

			// 2. Metrics Accumulation
			const lenM = view.getUint32(base + this.offsets.asset_length_m, true);
			const sumExpLife = view.getUint32(base + this.offsets.expected_life, true);

			assetCount += count;
			totalLengthM += lenM;
			if (yr > 0) datedAssetCount += count;
			if (mat !== 0 && mat !== unknownMaterialCategoryId) knownMaterialAssetCount += count;

			// Compute remaining life if install year is known
			if (yr > 0 && sumExpLife > 0) {
				const age = currentYear - yr;
				const remaining = sumExpLife - age * count;
				totalRemainingLifeYears += remaining;
				validLifeCount += count;
				if (remaining <= 0) {
					pastLifeAssetCount += count;
				}
			}

			if (hasDates) {
				const earliest = view.getUint32(base + this.offsets.earliest_install_date, true);
				const latest = view.getUint32(base + this.offsets.latest_install_date, true);
				if (earliest >= 18000101 && earliest <= maxValidYmd) {
					if (earliestInstallDate === null || earliest < earliestInstallDate) {
						earliestInstallDate = earliest;
					}
				}
				if (latest >= 18000101 && latest <= maxValidYmd) {
					if (latestInstallDate === null || latest > latestInstallDate) {
						latestInstallDate = latest;
					}
				}
			}
		}

		return {
			assetCount,
			totalLengthKm: Number((totalLengthM / 1000).toFixed(1)),
			avgRemainingLife:
				validLifeCount > 0 ? Number((totalRemainingLifeYears / validLifeCount).toFixed(1)) : null,
			datedAssetCount,
			datedCoveragePct:
				assetCount > 0 ? Number(((datedAssetCount / assetCount) * 100).toFixed(1)) : 0,
			knownMaterialAssetCount,
			knownMaterialCoveragePct:
				assetCount > 0 ? Number(((knownMaterialAssetCount / assetCount) * 100).toFixed(1)) : 0,
			expectedLifeAssetCount: validLifeCount,
			expectedLifeCoveragePct:
				assetCount > 0 ? Number(((validLifeCount / assetCount) * 100).toFixed(1)) : 0,
			pastLifeAssetCount,
			pastLifePct:
				validLifeCount > 0
					? Number(((pastLifeAssetCount / validLifeCount) * 100).toFixed(1))
					: null,
			earliestInstallDate,
			latestInstallDate,
			histogram,
			minYear,
			maxYear
		};
	}

	private readDimKey(
		dim: SaggGroupDimension,
		net: number,
		sys: number,
		hier: number,
		mat: number,
		yr: number
	): number {
		switch (dim) {
			case 'network_id':
				return net;
			case 'system_type':
				return sys;
			case 'network_hierarchy':
				return hier;
			case 'material_category':
				return mat;
			case 'install_decade':
				return yr > 0 ? Math.floor(yr / 10) * 10 : 0;
		}
	}

	private finalizeBucket(
		bucket: RawBucket,
		grandTotalLengthM: number,
		grandTotalAssets: number
	): SaggGroupMetrics {
		const shareBasis =
			grandTotalLengthM > 0
				? (bucket.lengthM / grandTotalLengthM) * 100
				: grandTotalAssets > 0
					? (bucket.assetCount / grandTotalAssets) * 100
					: 0;
		return {
			key: bucket.key,
			assetCount: bucket.assetCount,
			lengthKm: Number((bucket.lengthM / 1000).toFixed(1)),
			sharePct: Number(shareBasis.toFixed(1)),
			datedPct:
				bucket.assetCount > 0
					? Number(((bucket.datedCount / bucket.assetCount) * 100).toFixed(1))
					: 0,
			knownMaterialPct:
				bucket.assetCount > 0
					? Number(((bucket.knownMaterialCount / bucket.assetCount) * 100).toFixed(1))
					: 0,
			expectedLifeCoveragePct:
				bucket.assetCount > 0
					? Number(((bucket.validLifeCount / bucket.assetCount) * 100).toFixed(1))
					: 0,
			avgRemainingLife:
				bucket.validLifeCount > 0
					? Number((bucket.remainingLifeYears / bucket.validLifeCount).toFixed(1))
					: null,
			pastLifePct:
				bucket.validLifeCount > 0
					? Number(((bucket.pastLifeCount / bucket.validLifeCount) * 100).toFixed(1))
					: null,
			latestInstallDate: bucket.latestInstallDate,
			latestInstallYear: bucket.latestInstallYear
		};
	}

	public groupBy(options: SaggGroupByOptions): SaggGroupRow[] {
		const headerOffset = 16;
		const stride = this.stride;
		const rowCount = this.rowCount;
		const view = this.view;

		const minYear = options.minYear ?? MIN_INSTALL_YEAR;
		const maxYear = options.maxYear ?? MAX_INSTALL_YEAR;
		const yrMin = options.yearRange ? options.yearRange[0] : minYear;
		const yrMax = options.yearRange ? options.yearRange[1] : maxYear;
		const includeUnknown = options.includeUnknown ?? true;
		const unknownMatId = options.unknownMaterialCategoryId ?? DEFAULT_UNKNOWN_MATERIAL_CATEGORY_ID;

		const primaryDim = options.groupBy;
		const secondaryDim = options.splitBy && options.splitBy !== primaryDim ? options.splitBy : null;

		const hasDates = this.hasInstallDates;
		const now = new Date();
		const currentYear = now.getFullYear();
		const maxValidYmd = currentYear * 10000 + (now.getMonth() + 1) * 100 + now.getDate();

		const buckets = new Map<number, RawBucket>();
		let grandTotalLengthM = 0;
		let grandTotalAssets = 0;

		const accumulate = (
			target: RawBucket,
			count: number,
			lenM: number,
			yr: number,
			isKnownMat: boolean,
			sumExpLife: number,
			latestDate: number
		) => {
			target.assetCount += count;
			target.lengthM += lenM;
			if (yr > 0) target.datedCount += count;
			if (isKnownMat) target.knownMaterialCount += count;

			if (yr > 0 && sumExpLife > 0) {
				const age = currentYear - yr;
				const remaining = sumExpLife - age * count;
				target.remainingLifeYears += remaining;
				target.validLifeCount += count;
				if (remaining <= 0) {
					target.pastLifeCount += count;
				}
			}

			if (yr > 0 && yr <= currentYear) {
				if (target.latestInstallYear === null || yr > target.latestInstallYear) {
					target.latestInstallYear = yr;
				}
			}

			if (latestDate >= 18000101 && latestDate <= maxValidYmd) {
				if (target.latestInstallDate === null || latestDate > target.latestInstallDate) {
					target.latestInstallDate = latestDate;
				}
			}
		};

		const createBucket = (key: number, withSplits: boolean): RawBucket => ({
			key,
			assetCount: 0,
			lengthM: 0,
			datedCount: 0,
			knownMaterialCount: 0,
			validLifeCount: 0,
			remainingLifeYears: 0,
			pastLifeCount: 0,
			latestInstallDate: null,
			latestInstallYear: null,
			splits: withSplits ? new Map<number, RawBucket>() : undefined
		});

		for (let r = 0; r < rowCount; r++) {
			const base = headerOffset + r * stride;

			const net = view.getUint8(base + this.offsets.network_id);
			if (options.networkId != null && net !== options.networkId) continue;
			if (options.networkIds && options.networkIds.size > 0 && !options.networkIds.has(net)) {
				continue;
			}

			const sys = view.getUint8(base + this.offsets.system_type);
			if (options.systemType != null && sys !== options.systemType) continue;
			if (options.systemTypes && !options.systemTypes.has(sys)) continue;

			const hier = view.getUint8(base + this.offsets.network_hierarchy);
			if (options.networkHierarchy != null && hier !== options.networkHierarchy) continue;
			if (
				options.networkHierarchies &&
				options.networkHierarchies.size > 0 &&
				!options.networkHierarchies.has(hier)
			) {
				continue;
			}

			const mat = view.getUint8(base + this.offsets.material_category);
			if (
				options.materialCategories &&
				options.materialCategories.size > 0 &&
				!options.materialCategories.has(mat)
			) {
				continue;
			}

			const yr = view.getUint16(base + this.offsets.install_year, true);
			if (yr === 0) {
				if (!includeUnknown) continue;
			} else if (yr < yrMin || yr > yrMax) {
				continue;
			}

			const count = view.getUint32(base + this.offsets.asset_count, true);
			const lenM = view.getUint32(base + this.offsets.asset_length_m, true);
			const sumExpLife = view.getUint32(base + this.offsets.expected_life, true);
			const latestDate = hasDates
				? view.getUint32(base + this.offsets.latest_install_date, true)
				: 0;
			const isKnownMat = mat !== 0 && mat !== unknownMatId;

			grandTotalAssets += count;
			grandTotalLengthM += lenM;

			const primaryKey = this.readDimKey(primaryDim, net, sys, hier, mat, yr);
			let bucket = buckets.get(primaryKey);
			if (!bucket) {
				bucket = createBucket(primaryKey, secondaryDim !== null);
				buckets.set(primaryKey, bucket);
			}
			accumulate(bucket, count, lenM, yr, isKnownMat, sumExpLife, latestDate);

			if (secondaryDim !== null && bucket.splits) {
				const secKey = this.readDimKey(secondaryDim, net, sys, hier, mat, yr);
				let sub = bucket.splits.get(secKey);
				if (!sub) {
					sub = createBucket(secKey, false);
					bucket.splits.set(secKey, sub);
				}
				accumulate(sub, count, lenM, yr, isKnownMat, sumExpLife, latestDate);
			}
		}

		const rows: SaggGroupRow[] = [];
		for (const bucket of buckets.values()) {
			const metrics = this.finalizeBucket(bucket, grandTotalLengthM, grandTotalAssets);
			if (bucket.splits) {
				const splits = Array.from(bucket.splits.values()).map((sub) =>
					this.finalizeBucket(sub, grandTotalLengthM, grandTotalAssets)
				);
				rows.push({ ...metrics, splits });
			} else {
				rows.push(metrics);
			}
		}

		return rows;
	}
}

export async function fetchAggregateCube(assetName: string): Promise<SpatialAggregateCube> {
	const entry = await getAssetManifestEntry(assetName);
	const saggUrl = resolveArtifactUrl(entry.artifacts.aggregates);
	const metaUrl = resolveArtifactUrl(entry.artifacts.aggregates_meta);

	const [saggRes, metaRes] = await Promise.all([fetch(saggUrl), fetch(metaUrl).catch(() => null)]);

	if (!saggRes.ok) {
		throw new Error(`Failed to load aggregate cube for ${assetName} (HTTP ${saggRes.status})`);
	}

	const buf = await saggRes.arrayBuffer();
	const meta = metaRes && metaRes.ok ? await metaRes.json() : undefined;

	return new SpatialAggregateCube(buf, meta);
}
