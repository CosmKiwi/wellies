import { describe, expect, test } from 'bun:test';
import { NetworkGraph } from '@cosmkiwi/edge-spatial-wasm/web';
import {
	getPartitionOrientationProvenance,
	runCohortSelection,
	runGravityTrace,
	type SegmentTileAttrs
} from './cohortTrace';
import { parseCsrTopology, type LoadedPartitionGraph } from './graphLoader';
import { buildCkgrV1Bytes } from './graphLoader.test';

function makeLoadedGraph(
	networkId: number,
	systemType: number,
	directed: boolean,
	numNodes: number,
	edges: { from: number; to: number; lengthM: number }[],
	segmentIdBase = 100
): LoadedPartitionGraph {
	const bytes = buildCkgrV1Bytes(numNodes, edges, directed);
	return {
		key: `${networkId}:${systemType}`,
		meta: {
			file: 'test.graph.bin',
			partition: { network_id: networkId, system_type: systemType },
			directed,
			segment_id_base: segmentIdBase,
			segment_count: edges.length,
			node_count: numNodes,
			edge_count: edges.length
		},
		topology: parseCsrTopology(bytes),
		wasmGraph: NetworkGraph.fromBytes(bytes)
	};
}

describe('cohortTrace (Connected Cohort Selection & Gravity Trace)', () => {
	test('Mains Only walks cleanly across a degree-3 lateral tee without including the lateral', () => {
		// Topology:
		//   edge 0 (seg 100): main (PVC, 1995) node 0 -> node 1
		//   edge 1 (seg 101): main (PVC, 1996) node 1 -> node 2
		//   edge 2 (seg 102): service lateral (PVC, 1995, hier=3) node 1 -> node 3
		//   edge 3 (seg 103): main (Cast Iron, 1960) node 2 -> node 4
		const graph = makeLoadedGraph(3, 1, false, 5, [
			{ from: 0, to: 1, lengthM: 100 },
			{ from: 1, to: 2, lengthM: 150 },
			{ from: 1, to: 3, lengthM: 20 },
			{ from: 2, to: 4, lengthM: 200 }
		]);

		const segMap = new Map<number, SegmentTileAttrs>([
			[
				100,
				{
					segmentId: 100,
					assetId: 'PIPE-100',
					materialType: 27,
					materialCategory: 5,
					installYear: 1995,
					networkHierarchy: 2,
					diameterMm: 150,
					lengthM: 100,
					expectedLife: 80,
					replacementCost: 80_000,
					featureCount: 1
				}
			],
			[
				101,
				{
					segmentId: 101,
					assetId: 'PIPE-101',
					materialType: 27,
					materialCategory: 5,
					installYear: 1996,
					networkHierarchy: 2,
					diameterMm: 150,
					lengthM: 150,
					expectedLife: 80,
					replacementCost: 120_000,
					featureCount: 1
				}
			],
			[
				102,
				{
					segmentId: 102,
					assetId: 'LAT-102',
					materialType: 27,
					materialCategory: 5,
					installYear: 1995,
					networkHierarchy: 3, // Service / Lateral
					diameterMm: 25,
					lengthM: 20,
					expectedLife: 60,
					replacementCost: 8_000,
					featureCount: 1
				}
			],
			[
				103,
				{
					segmentId: 103,
					assetId: 'PIPE-103',
					materialType: 9, // Cast Iron
					materialCategory: 3,
					installYear: 1960,
					networkHierarchy: 2,
					diameterMm: 150,
					lengthM: 200,
					expectedLife: 80,
					replacementCost: 0, // triggers est. fallback if matched
					featureCount: 1
				}
			]
		]);

		try {
			// Mains Only, Same Material, ±2 yr -> matches seg 100 & 101 (crosses tee at node 1, excludes lateral 102 & Cast Iron 103)
			const mainsOnly = runCohortSelection(graph, 100, segMap, {
				sameMaterial: true,
				yearTolerance: 2,
				includeLaterals: false
			});
			expect(Array.from(mainsOnly.matchedSegmentIds).sort((a, b) => a - b)).toEqual([100, 101]);
			expect(mainsOnly.totalLengthKm).toBe(0.25);
			expect(mainsOnly.estReplacementCostNzd).toBe(200_000);
			expect(mainsOnly.replacementCostIsEstimated).toBe(false);
			expect(mainsOnly.yearSpan).toEqual([1995, 1996]);
			expect(mainsOnly.hitUnloadedBoundary).toBe(false);
			expect(mainsOnly.segments.map((s) => [s.segmentId, s.parentSegmentId, s.hop])).toEqual([
				[100, null, 0],
				[101, 100, 1]
			]);

			// Exact year tolerance -> only seg 100
			const exactYear = runCohortSelection(graph, 100, segMap, {
				sameMaterial: true,
				yearTolerance: 'exact',
				includeLaterals: false
			});
			expect(Array.from(exactYear.matchedSegmentIds)).toEqual([100]);

			// Include Laterals -> adds seg 102
			const withLaterals = runCohortSelection(graph, 100, segMap, {
				sameMaterial: true,
				yearTolerance: 2,
				includeLaterals: true
			});
			expect(Array.from(withLaterals.matchedSegmentIds).sort((a, b) => a - b)).toEqual([
				100, 101, 102
			]);

			// Any material + Any year -> includes seg 103 and activates est. fallback rate
			const anyAll = runCohortSelection(graph, 100, segMap, {
				sameMaterial: false,
				yearTolerance: 'any',
				includeLaterals: false
			});
			expect(Array.from(anyAll.matchedSegmentIds).sort((a, b) => a - b)).toEqual([100, 101, 103]);
			expect(anyAll.replacementCostIsEstimated).toBe(true);
			expect(anyAll.estReplacementCostNzd).toBeGreaterThan(200_000);
		} finally {
			graph.wasmGraph.free();
		}
	});

	test('skips unloaded neighbor segments cleanly and flags hitUnloadedBoundary', () => {
		const graph = makeLoadedGraph(1, 1, false, 3, [
			{ from: 0, to: 1, lengthM: 100 },
			{ from: 1, to: 2, lengthM: 120 }
		]);
		const partialSegMap = new Map<number, SegmentTileAttrs>([
			[
				100,
				{
					segmentId: 100,
					assetId: 'PIPE-100',
					materialType: 25,
					materialCategory: 5,
					installYear: 2010,
					networkHierarchy: 2,
					diameterMm: 100,
					lengthM: 100,
					expectedLife: 0,
					replacementCost: 0,
					featureCount: 1
				}
			]
		]);

		try {
			const res = runCohortSelection(graph, 100, partialSegMap, {
				sameMaterial: true,
				yearTolerance: 'any',
				includeLaterals: true
			});
			expect(Array.from(res.matchedSegmentIds)).toEqual([100]);
			expect(res.hitUnloadedBoundary).toBe(true);
		} finally {
			graph.wasmGraph.free();
		}
	});

	test('runGravityTrace traces upstream & downstream on directed partitions and handles terminal pipes gracefully', () => {
		// Directed chain: node 0 --(e0: 100m)--> node 1 --(e1: 200m)--> node 2 --(e2: 300m)--> node 3
		const graph = makeLoadedGraph(3, 2, true, 4, [
			{ from: 0, to: 1, lengthM: 100 },
			{ from: 1, to: 2, lengthM: 200 },
			{ from: 2, to: 3, lengthM: 300 }
		]);

		try {
			// Click middle edge (seg 101): upstream -> seg 101 + 100 (0.30 km), downstream -> seg 101 + 102 (0.50 km)
			const up = runGravityTrace(graph, 101, 'upstream');
			expect(Array.from(up.matchedSegmentIds).sort((a, b) => a - b)).toEqual([100, 101]);
			expect(up.tracedAdditionalCount).toBe(1);
			expect(up.totalLengthKm).toBe(0.3);
			expect(up.provenance.tier).toBe('authoritative');

			const down = runGravityTrace(graph, 101, 'downstream');
			expect(Array.from(down.matchedSegmentIds).sort((a, b) => a - b)).toEqual([101, 102]);
			expect(down.tracedAdditionalCount).toBe(1);
			expect(down.totalLengthKm).toBe(0.5);

			// Terminal outfall edge (seg 102) downstream -> reachable.length === 0 handled gracefully
			const terminal = runGravityTrace(graph, 102, 'downstream');
			expect(Array.from(terminal.matchedSegmentIds)).toEqual([102]);
			expect(terminal.tracedAdditionalCount).toBe(0);
			expect(terminal.totalLengthKm).toBe(0.3);

			// Modeled provenance for non-Wellington/Christchurch councils
			expect(getPartitionOrientationProvenance(1).tier).toBe('modeled');
			expect(getPartitionOrientationProvenance(4).tier).toBe('authoritative');
		} finally {
			graph.wasmGraph.free();
		}
	});

	test('filters connected cohort by diameterTolerance (exact, ±25mm, ±50mm, any)', () => {
		// Chain: seg 100 (150mm) -- seg 101 (160mm) -- seg 102 (200mm) -- seg 103 (300mm)
		const graph = makeLoadedGraph(1, 3, false, 5, [
			{ from: 0, to: 1, lengthM: 100 },
			{ from: 1, to: 2, lengthM: 100 },
			{ from: 2, to: 3, lengthM: 100 },
			{ from: 3, to: 4, lengthM: 100 }
		]);
		const segMap = new Map<number, SegmentTileAttrs>(
			[
				[100, 150],
				[101, 160],
				[102, 200],
				[103, 300]
			].map(([segId, diameterMm]) => [
				segId,
				{
					segmentId: segId,
					assetId: `P-${segId}`,
					materialType: 25,
					materialCategory: 5,
					installYear: 2000,
					networkHierarchy: 2,
					diameterMm,
					lengthM: 100,
					expectedLife: 100,
					replacementCost: 50_000,
					featureCount: 1
				}
			])
		);

		try {
			const exact = runCohortSelection(graph, 100, segMap, {
				sameMaterial: true,
				yearTolerance: 'any',
				diameterTolerance: 'exact',
				includeLaterals: false
			});
			expect(Array.from(exact.matchedSegmentIds)).toEqual([100]);

			const tol25 = runCohortSelection(graph, 100, segMap, {
				sameMaterial: true,
				yearTolerance: 'any',
				diameterTolerance: 25,
				includeLaterals: false
			});
			expect(Array.from(tol25.matchedSegmentIds).sort((a, b) => a - b)).toEqual([100, 101]);

			const tol50 = runCohortSelection(graph, 100, segMap, {
				sameMaterial: true,
				yearTolerance: 'any',
				diameterTolerance: 50,
				includeLaterals: false
			});
			expect(Array.from(tol50.matchedSegmentIds).sort((a, b) => a - b)).toEqual([100, 101, 102]);

			const any = runCohortSelection(graph, 100, segMap, {
				sameMaterial: true,
				yearTolerance: 'any',
				diameterTolerance: 'any',
				includeLaterals: false
			});
			expect(Array.from(any.matchedSegmentIds).sort((a, b) => a - b)).toEqual([100, 101, 102, 103]);
		} finally {
			graph.wasmGraph.free();
		}
	});
});
