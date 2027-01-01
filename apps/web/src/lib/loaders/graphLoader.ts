// apps/web/src/lib/loaders/graphLoader.ts
import initWasm, { NetworkGraph } from '@cosmkiwi/edge-spatial-wasm/web';
import {
	getTileDataHost,
	resolveArtifactUrl,
	type ManifestGraphEntry,
	type WelliesManifest
} from './manifest';

const CSR_MAGIC = 'CKGR';
const CSR_FLAG_DIRECTED = 1 << 0;
const CSR_FLAG_EDGE_IDS = 1 << 1;

export interface ParsedCsrTopology {
	version: number;
	directed: boolean;
	numNodes: number;
	numEdges: number;
	/** Per-edge source node, indexed by original edge index (0..numEdges-1). */
	edgeFrom: Uint32Array;
	/** Per-edge target node, indexed by original edge index (0..numEdges-1). */
	edgeTo: Uint32Array;
	/** Per-edge length in metres, indexed by original edge index. */
	edgeLenM: Float32Array;
	/** Per-edge open/closed flag (1 = open, 0 = closed), indexed by original edge index. */
	edgeOpen: Uint8Array;
	/** Undirected CSR node pointer (`length = numNodes + 1`) for O(1) junction neighbor walks. */
	nodePtr: Uint32Array;
	/** Undirected incident edge indices (`length = numEdges * 2`). */
	nodeEdgeIdx: Uint32Array;
}

export interface LoadedPartitionGraph {
	key: string;
	meta: ManifestGraphEntry;
	topology: ParsedCsrTopology;
	wasmGraph: NetworkGraph;
}

/**
 * Parses the compact binary `CKGR` v1 CSR buffer into O(1) per-edge endpoint/length arrays
 * and an undirected node-to-edge CSR adjacency table for cohort traversal.
 */
export function parseCsrTopology(bytes: Uint8Array): ParsedCsrTopology {
	if (bytes.byteLength < 16) {
		throw new Error(`CKGR buffer too short (${bytes.byteLength} bytes)`);
	}
	const magic = String.fromCharCode(bytes[0], bytes[1], bytes[2], bytes[3]);
	if (magic !== CSR_MAGIC) {
		throw new Error(`Invalid CSR magic header: "${magic}" (expected "CKGR")`);
	}

	const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
	const version = view.getUint16(4, true);
	if (version !== 1) {
		throw new Error(`Unsupported CKGR version: ${version}`);
	}

	const flags = view.getUint16(6, true);
	const directed = (flags & CSR_FLAG_DIRECTED) !== 0;
	const hasEdgeIds = (flags & CSR_FLAG_EDGE_IDS) !== 0;
	const numNodes = view.getUint32(8, true);
	const numEdges = view.getUint32(12, true);

	const rowPtrBytes = (numNodes + 1) * 4;
	const colIdxBytes = numEdges * 4;
	const lenBytes = numEdges * 8;
	const openBytes = numEdges;
	const edgeIdBytes = hasEdgeIds ? numEdges * 4 : 0;
	const expectedBytes = 16 + rowPtrBytes + colIdxBytes + lenBytes + openBytes + edgeIdBytes;
	if (bytes.byteLength < expectedBytes) {
		throw new Error(
			`Truncated CKGR buffer: got ${bytes.byteLength} bytes, expected at least ${expectedBytes}`
		);
	}

	let offset = 16;
	const rowPtr = new Uint32Array(numNodes + 1);
	for (let i = 0; i <= numNodes; i++) {
		rowPtr[i] = view.getUint32(offset + i * 4, true);
	}
	offset += rowPtrBytes;

	const colIdxOffset = offset;
	offset += colIdxBytes;
	const lenOffset = offset;
	offset += lenBytes;
	const openOffset = offset;
	offset += openBytes;
	const edgeIdOffset = offset;

	const edgeFrom = new Uint32Array(numEdges);
	const edgeTo = new Uint32Array(numEdges);
	const edgeLenM = new Float32Array(numEdges);
	const edgeOpen = new Uint8Array(numEdges);
	const nodeDeg = new Uint32Array(numNodes);

	for (let u = 0; u < numNodes; u++) {
		const start = rowPtr[u];
		const end = rowPtr[u + 1];
		for (let slot = start; slot < end; slot++) {
			const v = view.getUint32(colIdxOffset + slot * 4, true);
			const len = view.getFloat64(lenOffset + slot * 8, true);
			const open = bytes[openOffset + slot];
			const origIdx = hasEdgeIds ? view.getUint32(edgeIdOffset + slot * 4, true) : slot;
			if (origIdx < numEdges) {
				edgeFrom[origIdx] = u;
				edgeTo[origIdx] = v;
				edgeLenM[origIdx] = Number.isFinite(len) ? len : 0;
				edgeOpen[origIdx] = open;
				nodeDeg[u] += 1;
				nodeDeg[v] += 1;
			}
		}
	}

	const nodePtr = new Uint32Array(numNodes + 1);
	for (let u = 0; u < numNodes; u++) {
		nodePtr[u + 1] = nodePtr[u] + nodeDeg[u];
	}
	const cursor = nodePtr.slice(0, numNodes);
	const nodeEdgeIdx = new Uint32Array(numEdges * 2);
	for (let ei = 0; ei < numEdges; ei++) {
		const u = edgeFrom[ei];
		const v = edgeTo[ei];
		nodeEdgeIdx[cursor[u]++] = ei;
		nodeEdgeIdx[cursor[v]++] = ei;
	}

	return {
		version,
		directed,
		numNodes,
		numEdges,
		edgeFrom,
		edgeTo,
		edgeLenM,
		edgeOpen,
		nodePtr,
		nodeEdgeIdx
	};
}

export function findPartitionGraphEntry(
	manifest: WelliesManifest | null,
	networkId: number,
	systemType: number,
	assetName = 'new_zealand_water_pipes'
): ManifestGraphEntry | null {
	const fileEntry =
		manifest?.files?.find((f) => f.asset === assetName) ?? manifest?.files?.[0] ?? null;
	const graphs = fileEntry?.artifacts?.graphs;
	if (!graphs || graphs.length === 0) return null;
	return (
		graphs.find(
			(g) => g.partition.network_id === networkId && g.partition.system_type === systemType
		) ?? null
	);
}

export function segmentIdToEdgeIndex(meta: ManifestGraphEntry, segmentId: number): number | null {
	if (segmentId < meta.segment_id_base) return null;
	const idx = segmentId - meta.segment_id_base;
	return idx >= 0 && idx < meta.edge_count ? idx : null;
}

export function edgeIndexToSegmentId(meta: ManifestGraphEntry, edgeIndex: number): number {
	return meta.segment_id_base + edgeIndex;
}

async function gunzipIfNeeded(bytes: Uint8Array): Promise<Uint8Array> {
	// Safety net for local static dev servers that serve pre-gzipped .graph.bin without Content-Encoding: gzip
	if (bytes.byteLength >= 2 && bytes[0] === 0x1f && bytes[1] === 0x8b) {
		const ds = new DecompressionStream('gzip');
		const decompressed = await new Response(
			new Blob([bytes.slice()]).stream().pipeThrough(ds)
		).arrayBuffer();
		return new Uint8Array(decompressed);
	}
	return bytes;
}

let wasmInitPromise: Promise<void> | null = null;

async function defaultEnsureWasmReady(): Promise<void> {
	if (!wasmInitPromise) {
		wasmInitPromise = initWasm()
			.then(() => undefined)
			.catch((err) => {
				wasmInitPromise = null;
				throw err;
			});
	}
	return wasmInitPromise;
}

export interface PartitionGraphCacheOptions {
	maxEntries?: number;
	host?: string;
	ensureWasmReady?: () => Promise<void>;
	fetcher?: typeof fetch;
}

/**
 * Lazy LRU cache for per-partition `.graph.bin` WASM `NetworkGraph` instances.
 * Enforces `maxEntries` (default 2) and explicitly calls `wasmGraph.free()` on eviction.
 */
export class PartitionGraphCache {
	private readonly maxEntries: number;
	private readonly host?: string;
	private readonly ensureWasmReady: () => Promise<void>;
	private readonly fetcher: typeof fetch;
	private readonly cache = new Map<string, LoadedPartitionGraph>();
	private readonly inFlight = new Map<string, Promise<LoadedPartitionGraph>>();

	constructor(options: PartitionGraphCacheOptions = {}) {
		this.maxEntries = Math.max(1, options.maxEntries ?? 2);
		this.host = options.host;
		this.ensureWasmReady = options.ensureWasmReady ?? defaultEnsureWasmReady;
		this.fetcher = options.fetcher ?? fetch;
	}

	public static makeKey(networkId: number, systemType: number): string {
		return `${networkId}:${systemType}`;
	}

	public get size(): number {
		return this.cache.size;
	}

	public has(networkId: number, systemType: number): boolean {
		return this.cache.has(PartitionGraphCache.makeKey(networkId, systemType));
	}

	public async getOrLoad(entry: ManifestGraphEntry): Promise<LoadedPartitionGraph> {
		const key = PartitionGraphCache.makeKey(
			entry.partition.network_id,
			entry.partition.system_type
		);

		const cached = this.cache.get(key);
		if (cached) {
			// Refresh LRU recency
			this.cache.delete(key);
			this.cache.set(key, cached);
			return cached;
		}

		const pending = this.inFlight.get(key);
		if (pending) return pending;

		const loadPromise = (async () => {
			await this.ensureWasmReady();
			const url = resolveArtifactUrl(entry.file, this.host ?? getTileDataHost());
			const res = await this.fetcher(url);
			if (!res.ok) {
				throw new Error(`Failed to load network graph (${res.status}) from ${url}`);
			}
			const rawBytes = new Uint8Array(await res.arrayBuffer());
			const bytes = await gunzipIfNeeded(rawBytes);

			const topology = parseCsrTopology(bytes);
			const wasmGraph = NetworkGraph.fromBytes(bytes);

			// Evict least-recently-used entry before inserting if at capacity
			while (this.cache.size >= this.maxEntries) {
				const oldestKey = this.cache.keys().next().value;
				if (oldestKey === undefined) break;
				const oldest = this.cache.get(oldestKey);
				this.cache.delete(oldestKey);
				oldest?.wasmGraph.free();
			}

			const loaded: LoadedPartitionGraph = { key, meta: entry, topology, wasmGraph };
			this.cache.set(key, loaded);
			return loaded;
		})().finally(() => {
			this.inFlight.delete(key);
		});

		this.inFlight.set(key, loadPromise);
		return loadPromise;
	}

	public clear(): void {
		for (const item of this.cache.values()) {
			item.wasmGraph.free();
		}
		this.cache.clear();
		this.inFlight.clear();
	}
}
