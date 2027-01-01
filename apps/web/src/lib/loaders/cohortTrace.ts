// apps/web/src/lib/loaders/cohortTrace.ts
import { CURRENT_YEAR } from '../constants';
import {
	edgeIndexToSegmentId,
	segmentIdToEdgeIndex,
	type LoadedPartitionGraph
} from './graphLoader';
import type { ParsedSbufTile } from './sbuf';

export type YearTolerance = 'exact' | 2 | 5 | 'any';
export type DiameterTolerance = 'exact' | 25 | 50 | 'any';

export interface CohortOptions {
	sameMaterial: boolean;
	yearTolerance: YearTolerance;
	diameterTolerance?: DiameterTolerance;
	includeLaterals: boolean;
}

export interface SegmentTileAttrs {
	segmentId: number;
	assetId: string | null;
	materialType: number;
	materialCategory: number;
	materialRaw?: string | null;
	installYear: number;
	networkHierarchy: number;
	diameterMm: number;
	lengthM: number;
	expectedLife: number;
	replacementCost: number;
	currentValue?: number;
	featureCount: number;
}

export interface CohortSegmentItem {
	segmentId: number;
	parentSegmentId: number | null;
	hop: number;
	assetId: string | null;
	networkHierarchy: number;
	materialType: number;
	materialCategory: number;
	materialRaw: string | null;
	installYear: number;
	diameterMm: number;
	lengthM: number;
	expectedLife: number;
	remainingLife: number | null;
	replacementCost: number;
	currentValue: number;
}

export interface CohortSelectionResult {
	mode: 'cohort';
	seedSegmentId: number;
	matchedSegmentIds: Set<number>;
	segments: CohortSegmentItem[];
	segmentCount: number;
	pipeCount: number;
	totalLengthKm: number;
	materialTypeIds: number[];
	materialCategoryIds: number[];
	diameterRangeMm: [number, number] | null;
	yearSpan: [number, number] | null;
	avgRemainingLife: number | null;
	estReplacementCostNzd: number;
	replacementCostIsEstimated: boolean;
	hitUnloadedBoundary: boolean;
	elapsedMs: number;
}

export interface OrientationProvenance {
	label: string;
	tier: 'authoritative' | 'modeled';
}

export interface GravityTraceResult {
	mode: 'upstream' | 'downstream';
	seedSegmentId: number;
	matchedSegmentIds: Set<number>;
	segmentCount: number;
	tracedAdditionalCount: number;
	totalLengthKm: number;
	directed: boolean;
	provenance: OrientationProvenance;
	elapsedMs: number;
}

export type ActiveNetworkHighlight = CohortSelectionResult | GravityTraceResult;

const SERVICE_LATERAL_HIERARCHY_ID = 3;

/**
 * Wellington-calibrated NZD/m pipe replacement rate fallback used only when a council's
 * `.sbuf` v3 `replacement_cost` attribute is null/0. Always labelled as estimated in UI.
 */
export function estimateReplacementRateNzdPerM(diameterMm: number): number {
	if (diameterMm <= 0) return 950;
	if (diameterMm < 100) return 420;
	if (diameterMm < 200) return 780;
	if (diameterMm < 400) return 1250;
	if (diameterMm < 700) return 2100;
	return 3400;
}

/**
 * Partition-level orientation provenance for directed Stormwater/Wastewater gravity traces.
 * Wellington (3) and Christchurch (4) publish authoritative council node IDs / inverts;
 * other councils use Kea's blind-validated Geometric Gravity Model (88.1%).
 */
export function getPartitionOrientationProvenance(networkId: number): OrientationProvenance {
	if (networkId === 3 || networkId === 4) {
		return {
			label: 'Council Node IDs / Inverts',
			tier: 'authoritative'
		};
	}
	return {
		label: 'Geometric Gravity Model (88.1% blind-validated)',
		tier: 'modeled'
	};
}

/**
 * Builds a deduplicated `segment_id -> SegmentTileAttrs` lookup from loaded `.sbuf` v3 tiles.
 */
export function indexLoadedTileSegments(
	tiles: Iterable<ParsedSbufTile>,
	networkId: number,
	systemType: number
): Map<number, SegmentTileAttrs> {
	const map = new Map<number, SegmentTileAttrs>();

	for (const tile of tiles) {
		const n = tile.featureCount;
		for (let i = 0; i < n; i++) {
			const net = tile.getUint8(i, 'network_id');
			if (net !== networkId) continue;
			const sys = tile.getUint8(i, 'system_type');
			if (sys !== systemType) continue;

			const segId = tile.getUint32(i, 'segment_id');
			if (segId === 0) continue;

			const existing = map.get(segId);
			if (existing) {
				// Same super-segment clipped across multiple tiles — keep richest non-zero attributes
				if (!existing.assetId) {
					existing.assetId = tile.getString(i, 'asset_id');
				}
				if (existing.materialType === 0) {
					existing.materialType = tile.getUint8(i, 'material_type');
				}
				if (existing.materialCategory === 0) {
					existing.materialCategory = tile.getUint8(i, 'material_category');
				}
				if (!existing.materialRaw) {
					existing.materialRaw = tile.getString(i, 'material_raw');
				}
				if (existing.installYear === 0) {
					existing.installYear = tile.getUint16(i, 'install_year');
				}
				if (existing.diameterMm === 0) {
					existing.diameterMm = tile.getUint16(i, 'diameter_mm');
				}
				if (existing.expectedLife === 0) {
					existing.expectedLife = tile.getUint8(i, 'expected_life');
				}
				if (existing.replacementCost === 0) {
					existing.replacementCost = tile.getUint32(i, 'replacement_cost');
				}
				if (!existing.currentValue) {
					existing.currentValue = tile.getUint32(i, 'current_value');
				}
				existing.featureCount += 1;
				continue;
			}

			map.set(segId, {
				segmentId: segId,
				assetId: tile.getString(i, 'asset_id'),
				materialType: tile.getUint8(i, 'material_type'),
				materialCategory: tile.getUint8(i, 'material_category'),
				materialRaw: tile.getString(i, 'material_raw'),
				installYear: tile.getUint16(i, 'install_year'),
				networkHierarchy: tile.getUint8(i, 'network_hierarchy'),
				diameterMm: tile.getUint16(i, 'diameter_mm'),
				lengthM: tile.getUint16(i, 'length_m'),
				expectedLife: tile.getUint8(i, 'expected_life'),
				replacementCost: tile.getUint32(i, 'replacement_cost'),
				currentValue: tile.getUint32(i, 'current_value'),
				featureCount: 1
			});
		}
	}

	return map;
}

function matchesCohort(
	seed: SegmentTileAttrs,
	candidate: SegmentTileAttrs,
	options: CohortOptions
): boolean {
	if (!options.includeLaterals && candidate.networkHierarchy === SERVICE_LATERAL_HIERARCHY_ID) {
		return false;
	}

	if (options.sameMaterial) {
		if (seed.materialType > 0 && candidate.materialType > 0) {
			if (candidate.materialType !== seed.materialType) return false;
		} else if (seed.materialCategory > 0 && candidate.materialCategory > 0) {
			if (candidate.materialCategory !== seed.materialCategory) return false;
		} else if (seed.materialType !== candidate.materialType) {
			return false;
		}
	}

	if (options.yearTolerance !== 'any') {
		if (seed.installYear === 0 || candidate.installYear === 0) {
			if (seed.installYear !== candidate.installYear) return false;
		} else if (options.yearTolerance === 'exact') {
			if (candidate.installYear !== seed.installYear) return false;
		} else {
			if (Math.abs(candidate.installYear - seed.installYear) > options.yearTolerance) {
				return false;
			}
		}
	}

	const diamTol = options.diameterTolerance ?? 'any';
	if (diamTol !== 'any') {
		if (seed.diameterMm === 0 || candidate.diameterMm === 0) {
			if (seed.diameterMm !== candidate.diameterMm) return false;
		} else if (diamTol === 'exact') {
			if (candidate.diameterMm !== seed.diameterMm) return false;
		} else if (Math.abs(candidate.diameterMm - seed.diameterMm) > diamTol) {
			return false;
		}
	}

	return true;
}

/**
 * Walks the partition `.graph.bin` topology from `seedSegmentId` using BFS, matching connected
 * pipes against `options` (material, install year tolerance, mains vs laterals) using attributes
 * from loaded `.sbuf` v3 tiles. Walks cleanly across degree-3 lateral tees without stopping.
 */
export function runCohortSelection(
	graph: LoadedPartitionGraph,
	seedSegmentId: number,
	segmentMap: Map<number, SegmentTileAttrs>,
	options: CohortOptions,
	seedFallback?: SegmentTileAttrs
): CohortSelectionResult {
	const t0 = performance.now();
	const seedEdge = segmentIdToEdgeIndex(graph.meta, seedSegmentId);
	const seedAttrs = segmentMap.get(seedSegmentId) ?? seedFallback;

	const matchedSegmentIds = new Set<number>([seedSegmentId]);
	const matchedEdges: number[] = [];
	const parentSegBySeg = new Map<number, number | null>([[seedSegmentId, null]]);
	const hopBySeg = new Map<number, number>([[seedSegmentId, 0]]);
	let hitUnloadedBoundary = false;

	if (seedEdge !== null && seedAttrs) {
		const { edgeFrom, edgeTo, edgeOpen, nodePtr, nodeEdgeIdx, numEdges } = graph.topology;
		const visitedEdge = new Uint8Array(numEdges);
		visitedEdge[seedEdge] = 1;
		matchedEdges.push(seedEdge);

		const queue: number[] = [seedEdge];
		let head = 0;

		while (head < queue.length) {
			const ei = queue[head++];
			const curSegId = edgeIndexToSegmentId(graph.meta, ei);
			const curHop = hopBySeg.get(curSegId) ?? 0;
			const endpoints = [edgeFrom[ei], edgeTo[ei]];

			for (let ep = 0; ep < 2; ep++) {
				const node = endpoints[ep];
				const start = nodePtr[node];
				const end = nodePtr[node + 1];

				for (let p = start; p < end; p++) {
					const nei = nodeEdgeIdx[p];
					if (visitedEdge[nei]) continue;
					visitedEdge[nei] = 1;
					if (edgeOpen[nei] === 0) continue;

					const nSegId = edgeIndexToSegmentId(graph.meta, nei);
					const nAttrs = segmentMap.get(nSegId);
					if (!nAttrs) {
						hitUnloadedBoundary = true;
						continue;
					}

					if (matchesCohort(seedAttrs, nAttrs, options)) {
						matchedSegmentIds.add(nSegId);
						matchedEdges.push(nei);
						parentSegBySeg.set(nSegId, curSegId);
						hopBySeg.set(nSegId, curHop + 1);
						queue.push(nei);
					}
				}
			}
		}
	}

	// Aggregate Cohort Summary metrics & build topological segment list
	let totalLengthM = 0;
	let pipeCount = 0;
	let minDiam = Number.POSITIVE_INFINITY;
	let maxDiam = 0;
	let minYr = Number.POSITIVE_INFINITY;
	let maxYr = 0;
	let lifeWeightedSum = 0;
	let lifeLengthWeight = 0;
	let estReplacementCostNzd = 0;
	let usedFallbackRate = false;
	const matTypes = new Set<number>();
	const matCats = new Set<number>();
	const segments: CohortSegmentItem[] = [];

	const iterSegs = matchedEdges.length > 0 ? matchedEdges : [];
	if (iterSegs.length > 0) {
		for (const ei of iterSegs) {
			const segId = edgeIndexToSegmentId(graph.meta, ei);
			const attrs = segmentMap.get(segId) ?? (segId === seedSegmentId ? seedFallback : undefined);
			const lenM =
				graph.topology.edgeLenM[ei] > 0 ? graph.topology.edgeLenM[ei] : (attrs?.lengthM ?? 0);
			totalLengthM += lenM;
			pipeCount += attrs?.featureCount ?? 1;

			const installYr = attrs?.installYear ?? 0;
			const expLife = attrs?.expectedLife ?? 0;
			const remLife = installYr > 0 && expLife > 0 ? installYr + expLife - CURRENT_YEAR : null;

			segments.push({
				segmentId: segId,
				parentSegmentId: parentSegBySeg.get(segId) ?? null,
				hop: hopBySeg.get(segId) ?? 0,
				assetId: attrs?.assetId ?? null,
				networkHierarchy: attrs?.networkHierarchy ?? 0,
				materialType: attrs?.materialType ?? 0,
				materialCategory: attrs?.materialCategory ?? 0,
				materialRaw: attrs?.materialRaw ?? null,
				installYear: installYr,
				diameterMm: attrs?.diameterMm ?? 0,
				lengthM: Math.round(lenM),
				expectedLife: expLife,
				remainingLife: remLife,
				replacementCost: attrs?.replacementCost ?? 0,
				currentValue: attrs?.currentValue ?? 0
			});

			if (attrs) {
				if (attrs.materialType > 0) matTypes.add(attrs.materialType);
				if (attrs.materialCategory > 0) matCats.add(attrs.materialCategory);
				if (attrs.diameterMm > 0) {
					if (attrs.diameterMm < minDiam) minDiam = attrs.diameterMm;
					if (attrs.diameterMm > maxDiam) maxDiam = attrs.diameterMm;
				}
				if (attrs.installYear > 0) {
					if (attrs.installYear < minYr) minYr = attrs.installYear;
					if (attrs.installYear > maxYr) maxYr = attrs.installYear;
				}
				if (attrs.installYear > 0 && attrs.expectedLife > 0) {
					const rem = attrs.expectedLife - (CURRENT_YEAR - attrs.installYear);
					const w = Math.max(1, lenM);
					lifeWeightedSum += rem * w;
					lifeLengthWeight += w;
				}
				if (attrs.replacementCost > 0) {
					estReplacementCostNzd += attrs.replacementCost;
				} else {
					estReplacementCostNzd += lenM * estimateReplacementRateNzdPerM(attrs.diameterMm);
					usedFallbackRate = true;
				}
			}
		}
	} else if (seedAttrs) {
		totalLengthM = seedAttrs.lengthM;
		pipeCount = 1;
		const seedRemLife =
			seedAttrs.installYear > 0 && seedAttrs.expectedLife > 0
				? seedAttrs.installYear + seedAttrs.expectedLife - CURRENT_YEAR
				: null;
		segments.push({
			segmentId: seedSegmentId,
			parentSegmentId: null,
			hop: 0,
			assetId: seedAttrs.assetId,
			networkHierarchy: seedAttrs.networkHierarchy,
			materialType: seedAttrs.materialType,
			materialCategory: seedAttrs.materialCategory,
			materialRaw: seedAttrs.materialRaw ?? null,
			installYear: seedAttrs.installYear,
			diameterMm: seedAttrs.diameterMm,
			lengthM: Math.round(seedAttrs.lengthM),
			expectedLife: seedAttrs.expectedLife,
			remainingLife: seedRemLife,
			replacementCost: seedAttrs.replacementCost,
			currentValue: seedAttrs.currentValue ?? 0
		});
		if (seedAttrs.materialType > 0) matTypes.add(seedAttrs.materialType);
		if (seedAttrs.materialCategory > 0) matCats.add(seedAttrs.materialCategory);
		if (seedAttrs.diameterMm > 0) {
			minDiam = seedAttrs.diameterMm;
			maxDiam = seedAttrs.diameterMm;
		}
		if (seedAttrs.installYear > 0) {
			minYr = seedAttrs.installYear;
			maxYr = seedAttrs.installYear;
		}
		if (seedAttrs.installYear > 0 && seedAttrs.expectedLife > 0) {
			lifeWeightedSum = seedAttrs.expectedLife - (CURRENT_YEAR - seedAttrs.installYear);
			lifeLengthWeight = 1;
		}
		if (seedAttrs.replacementCost > 0) {
			estReplacementCostNzd = seedAttrs.replacementCost;
		} else {
			estReplacementCostNzd =
				seedAttrs.lengthM * estimateReplacementRateNzdPerM(seedAttrs.diameterMm);
			usedFallbackRate = true;
		}
	}

	return {
		mode: 'cohort',
		seedSegmentId,
		matchedSegmentIds,
		segments,
		segmentCount: matchedSegmentIds.size,
		pipeCount,
		totalLengthKm: Number((totalLengthM / 1000).toFixed(2)),
		materialTypeIds: Array.from(matTypes),
		materialCategoryIds: Array.from(matCats),
		diameterRangeMm: Number.isFinite(minDiam) ? [minDiam, maxDiam] : null,
		yearSpan: Number.isFinite(minYr) ? [minYr, maxYr] : null,
		avgRemainingLife:
			lifeLengthWeight > 0 ? Number((lifeWeightedSum / lifeLengthWeight).toFixed(1)) : null,
		estReplacementCostNzd: Math.round(estReplacementCostNzd),
		replacementCostIsEstimated: usedFallbackRate,
		hitUnloadedBoundary,
		elapsedMs: Number((performance.now() - t0).toFixed(2))
	};
}

/**
 * Executes a `< 1 ms` WASM CSR upstream or downstream gravity trace on a directed partition.
 * Gracefully handles `reachable.length === 0` (e.g. terminal pipe or disconnected rising main).
 */
export function runGravityTrace(
	graph: LoadedPartitionGraph,
	seedSegmentId: number,
	direction: 'upstream' | 'downstream'
): GravityTraceResult {
	const t0 = performance.now();
	const seedEdge = segmentIdToEdgeIndex(graph.meta, seedSegmentId);
	const matchedSegmentIds = new Set<number>([seedSegmentId]);
	let totalLengthM = 0;
	let tracedAdditionalCount = 0;

	if (seedEdge !== null) {
		const seedNode =
			direction === 'upstream'
				? graph.topology.edgeFrom[seedEdge]
				: graph.topology.edgeTo[seedEdge];
		const reachable = graph.wasmGraph.traceReachableEdgeIds(new Uint32Array([seedNode]), direction);

		const seenEdges = new Set<number>([seedEdge]);
		totalLengthM += graph.topology.edgeLenM[seedEdge] ?? 0;

		for (let i = 0; i < reachable.length; i++) {
			const ei = reachable[i];
			if (seenEdges.has(ei)) continue;
			seenEdges.add(ei);
			tracedAdditionalCount += 1;
			matchedSegmentIds.add(edgeIndexToSegmentId(graph.meta, ei));
			totalLengthM += graph.topology.edgeLenM[ei] ?? 0;
		}
	}

	return {
		mode: direction,
		seedSegmentId,
		matchedSegmentIds,
		segmentCount: matchedSegmentIds.size,
		tracedAdditionalCount,
		totalLengthKm: Number((totalLengthM / 1000).toFixed(2)),
		directed: graph.meta.directed,
		provenance: getPartitionOrientationProvenance(graph.meta.partition.network_id),
		elapsedMs: Number((performance.now() - t0).toFixed(2))
	};
}
