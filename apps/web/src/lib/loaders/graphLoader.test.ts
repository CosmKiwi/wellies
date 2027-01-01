import { describe, expect, test } from 'bun:test';
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { initSync, NetworkGraph } from '@cosmkiwi/edge-spatial-wasm/web';
import {
	edgeIndexToSegmentId,
	findPartitionGraphEntry,
	parseCsrTopology,
	PartitionGraphCache,
	segmentIdToEdgeIndex
} from './graphLoader';
import type { ManifestGraphEntry, WelliesManifest } from './manifest';

// Initialize edge-spatial-wasm synchronously once for Bun tests
const wasmPath = resolve(
	import.meta.dir,
	'../../../node_modules/@cosmkiwi/edge-spatial-wasm/web/edge_spatial_wasm_bg.wasm'
);
initSync({ module: readFileSync(wasmPath) });

interface TestEdge {
	from: number;
	to: number;
	lengthM: number;
	open?: boolean;
}

export function buildCkgrV1Bytes(
	numNodes: number,
	edges: TestEdge[],
	directed: boolean
): Uint8Array {
	const nEdges = edges.length;
	const counts = new Uint32Array(numNodes);
	for (const e of edges) counts[e.from] += 1;

	const rowPtr = new Uint32Array(numNodes + 1);
	for (let i = 0; i < numNodes; i++) rowPtr[i + 1] = rowPtr[i] + counts[i];

	const cursor = rowPtr.slice(0, numNodes);
	const colIdx = new Uint32Array(nEdges);
	const edgeLen = new Float64Array(nEdges);
	const edgeOpen = new Uint8Array(nEdges);
	const origEdgeIdx = new Uint32Array(nEdges);

	for (let ei = 0; ei < nEdges; ei++) {
		const e = edges[ei];
		const slot = cursor[e.from]++;
		colIdx[slot] = e.to;
		edgeLen[slot] = e.lengthM;
		edgeOpen[slot] = e.open === false ? 0 : 1;
		origEdgeIdx[slot] = ei;
	}

	const totalBytes = 16 + (numNodes + 1) * 4 + nEdges * (4 + 8 + 1 + 4);
	const buf = new ArrayBuffer(totalBytes);
	const view = new DataView(buf);
	const bytes = new Uint8Array(buf);

	// 16-byte CKGR v1 header
	bytes.set([0x43, 0x4b, 0x47, 0x52], 0); // "CKGR"
	view.setUint16(4, 1, true); // version = 1
	view.setUint16(6, (directed ? 1 : 0) | 2, true); // directed | has_edge_ids
	view.setUint32(8, numNodes, true);
	view.setUint32(12, nEdges, true);

	let offset = 16;
	for (let i = 0; i <= numNodes; i++) {
		view.setUint32(offset + i * 4, rowPtr[i], true);
	}
	offset += (numNodes + 1) * 4;

	for (let i = 0; i < nEdges; i++) {
		view.setUint32(offset + i * 4, colIdx[i], true);
	}
	offset += nEdges * 4;

	for (let i = 0; i < nEdges; i++) {
		view.setFloat64(offset + i * 8, edgeLen[i], true);
	}
	offset += nEdges * 8;

	bytes.set(edgeOpen, offset);
	offset += nEdges;

	for (let i = 0; i < nEdges; i++) {
		view.setUint32(offset + i * 4, origEdgeIdx[i], true);
	}

	return bytes;
}

describe('graphLoader (CKGR v1 CSR + LRU cache)', () => {
	test('parseCsrTopology decodes endpoints, lengths, open flags, and undirected adjacency', () => {
		const bytes = buildCkgrV1Bytes(
			4,
			[
				{ from: 0, to: 1, lengthM: 120.5 },
				{ from: 1, to: 2, lengthM: 80.25 },
				{ from: 1, to: 3, lengthM: 15.0 }
			],
			true
		);

		const topo = parseCsrTopology(bytes);
		expect(topo.version).toBe(1);
		expect(topo.directed).toBe(true);
		expect(topo.numNodes).toBe(4);
		expect(topo.numEdges).toBe(3);
		expect(Array.from(topo.edgeFrom)).toEqual([0, 1, 1]);
		expect(Array.from(topo.edgeTo)).toEqual([1, 2, 3]);
		expect(topo.edgeLenM[0]).toBeCloseTo(120.5, 2);
		expect(topo.edgeLenM[1]).toBeCloseTo(80.25, 2);

		// Node 1 is a degree-3 tee incident to edges 0, 1, 2
		const deg1 = topo.nodePtr[2] - topo.nodePtr[1];
		expect(deg1).toBe(3);
		const incident1 = Array.from(topo.nodeEdgeIdx.slice(topo.nodePtr[1], topo.nodePtr[2])).sort();
		expect(incident1).toEqual([0, 1, 2]);
	});

	test('maps segment_id <-> edge_idx in O(1) via segment_id_base and finds partition entries', () => {
		const entry: ManifestGraphEntry = {
			file: 'tiles/new_zealand_water_pipes/graphs/part_network_id_3__system_type_2.graph.bin',
			partition: { network_id: 3, system_type: 2 },
			directed: true,
			segment_id_base: 500_001,
			segment_count: 100,
			node_count: 120,
			edge_count: 100
		};
		const manifest: WelliesManifest = {
			files: [
				{
					network: 'default',
					asset: 'new_zealand_water_pipes',
					path: 'tiles/new_zealand_water_pipes',
					hash: 'abc',
					bbox: { minX: 0, minY: 0, maxX: 1, maxY: 1 },
					is_tile_directory: true,
					artifacts: {
						archive: 'a',
						schema: 's',
						taxonomy: 't',
						aggregates: 'ag',
						aggregates_meta: 'am',
						grid: 'g',
						graphs: [entry]
					}
				}
			]
		};

		expect(findPartitionGraphEntry(manifest, 3, 2)).toEqual(entry);
		expect(findPartitionGraphEntry(manifest, 3, 1)).toBeNull();
		expect(segmentIdToEdgeIndex(entry, 500_001)).toBe(0);
		expect(segmentIdToEdgeIndex(entry, 500_100)).toBe(99);
		expect(segmentIdToEdgeIndex(entry, 500_000)).toBeNull();
		expect(segmentIdToEdgeIndex(entry, 500_101)).toBeNull();
		expect(edgeIndexToSegmentId(entry, 42)).toBe(500_043);
	});

	test('PartitionGraphCache enforces maxEntries=2 LRU, frees evicted WASM graphs, and handles gzip fallback', async () => {
		const rawGraph = buildCkgrV1Bytes(
			3,
			[
				{ from: 0, to: 1, lengthM: 50 },
				{ from: 1, to: 2, lengthM: 60 }
			],
			true
		);
		const cs = new CompressionStream('gzip');
		const gzGraph = new Uint8Array(
			await new Response(new Blob([rawGraph.slice()]).stream().pipeThrough(cs)).arrayBuffer()
		);

		const makeEntry = (netId: number, sysId: number): ManifestGraphEntry => ({
			file: `graphs/p_${netId}_${sysId}.graph.bin`,
			partition: { network_id: netId, system_type: sysId },
			directed: true,
			segment_id_base: netId * 1000 + 1,
			segment_count: 2,
			node_count: 3,
			edge_count: 2
		});

		const fetcher = (async (input: RequestInfo | URL) => {
			const url = String(input);
			// Serve first partition gzipped (without Content-Encoding header) to test 0x1f 0x8b fallback
			const body = url.includes('p_1_1') ? gzGraph.slice() : rawGraph.slice();
			return new Response(body, { status: 200 });
		}) as typeof fetch;

		const cache = new PartitionGraphCache({
			maxEntries: 2,
			host: 'https://data.wellies.app',
			ensureWasmReady: async () => {},
			fetcher
		});

		const g1 = await cache.getOrLoad(makeEntry(1, 1));
		let freedG1 = false;
		const origFree = g1.wasmGraph.free.bind(g1.wasmGraph);
		g1.wasmGraph.free = () => {
			freedG1 = true;
			origFree();
		};

		await cache.getOrLoad(makeEntry(2, 1));
		expect(cache.size).toBe(2);
		expect(freedG1).toBe(false);

		// Loading 3rd partition evicts 1st (LRU) and calls .free()
		const g3 = await cache.getOrLoad(makeEntry(3, 1));
		expect(cache.size).toBe(2);
		expect(cache.has(1, 1)).toBe(false);
		expect(cache.has(2, 1)).toBe(true);
		expect(cache.has(3, 1)).toBe(true);
		expect(freedG1).toBe(true);

		// Verify live WASM graph tracing works on loaded graph
		expect(g3.wasmGraph instanceof NetworkGraph).toBe(true);
		expect(
			Array.from(g3.wasmGraph.traceReachableEdgeIds(new Uint32Array([0]), 'downstream'))
		).toEqual([0, 1]);

		cache.clear();
		expect(cache.size).toBe(0);
	});
});
