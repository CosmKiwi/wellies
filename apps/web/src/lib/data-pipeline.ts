// apps/web/src/lib/data-pipeline.ts
import { tableFromIPC, type Table, type Vector } from 'apache-arrow';

const DATA_HOST = 'https://data.wellies.app';

export interface LegacyManifestFileInfo {
	latest_file?: string;
	timestamp?: string;
}

export type LegacyManifest = Record<string, LegacyManifestFileInfo | unknown>;

export interface UtilityBinaryData {
	length: number;
	startIndices?: Uint32Array;
	attributes: {
		getPosition?: { value: Float32Array | Float64Array; size: number };
		getPath?: { value: Float32Array | Float64Array; size: number };
	};
	table: Table;
	years: Int32Array;
	lengths: Float32Array;
}

let manifestPromise: Promise<LegacyManifest> | null = null;

export function getManifest(): Promise<LegacyManifest> {
	if (!manifestPromise) {
		manifestPromise = fetch(`${DATA_HOST}/manifest.json`)
			.then(async (res) => {
				if (!res.ok) {
					throw new Error(`Manifest HTTP Error ${res.status}`);
				}
				return (await res.json()) as LegacyManifest;
			})
			.catch((err) => {
				manifestPromise = null;
				throw err;
			});
	}
	return manifestPromise;
}

function extractCoordinateChunks(coordsCol: Vector): {
	flatCoords: Float32Array | Float64Array;
	vertexOffsets: Uint32Array;
} {
	const chunks = coordsCol.data;
	if (!chunks || chunks.length === 0) {
		throw new Error('Arrow file is missing coordinate chunks');
	}

	// Single-chunk zero-copy fast path
	if (chunks.length === 1) {
		const leaf = chunks[0];
		const rawValues = (leaf.values ?? leaf.children?.[0]?.values) as
			Float32Array | Float64Array | undefined;
		const pathOffsets = leaf.valueOffsets;
		if (!rawValues || !pathOffsets) {
			throw new Error('Arrow file is missing valid coordinate/offset data');
		}
		const vertexOffsets = new Uint32Array(pathOffsets.length);
		for (let i = 0; i < pathOffsets.length; i++) {
			vertexOffsets[i] = pathOffsets[i] / 2;
		}
		return { flatCoords: rawValues, vertexOffsets };
	}

	// Multi-chunk concatenation path
	let totalValues = 0;
	let totalFeatures = 0;
	let isFloat64 = false;

	for (const chunk of chunks) {
		const vals = (chunk.values ?? chunk.children?.[0]?.values) as
			Float32Array | Float64Array | undefined;
		const offs = chunk.valueOffsets;
		if (!vals || !offs) continue;
		if (vals instanceof Float64Array) isFloat64 = true;
		totalValues += vals.length;
		totalFeatures += offs.length - 1;
	}

	const flatCoords = isFloat64 ? new Float64Array(totalValues) : new Float32Array(totalValues);
	const vertexOffsets = new Uint32Array(totalFeatures + 1);

	let valCursor = 0;
	let featCursor = 0;
	for (const chunk of chunks) {
		const vals = (chunk.values ?? chunk.children?.[0]?.values) as
			Float32Array | Float64Array | undefined;
		const offs = chunk.valueOffsets;
		if (!vals || !offs) continue;

		flatCoords.set(vals, valCursor);
		const vertexBase = valCursor / 2;
		for (let i = 0; i < offs.length - 1; i++) {
			vertexOffsets[featCursor++] = vertexBase + offs[i] / 2;
		}
		valCursor += vals.length;
	}
	vertexOffsets[featCursor] = valCursor / 2;

	return { flatCoords, vertexOffsets };
}

function extractInt32Column(col: Vector | null, numRows: number): Int32Array {
	const out = new Int32Array(numRows);
	if (!col) return out;
	let offset = 0;
	for (const chunk of col.data) {
		const vals = chunk.values as ArrayLike<number> | undefined;
		if (!vals) continue;
		for (let i = 0; i < chunk.length && offset < numRows; i++) {
			out[offset++] = Number(vals[i] ?? 0);
		}
	}
	return out;
}

function extractFloat32Column(col: Vector | null, numRows: number): Float32Array {
	const out = new Float32Array(numRows);
	if (!col) return out;
	let offset = 0;
	for (const chunk of col.data) {
		const vals = chunk.values as ArrayLike<number> | undefined;
		if (!vals) continue;
		for (let i = 0; i < chunk.length && offset < numRows; i++) {
			out[offset++] = Number(vals[i] ?? 0);
		}
	}
	return out;
}

export async function fetchUtilityData(
	manifestKey: string,
	isPoint = false
): Promise<UtilityBinaryData | null> {
	try {
		const manifest = await getManifest();
		const fileInfo = manifest?.[manifestKey] as LegacyManifestFileInfo | undefined;
		if (!fileInfo || !fileInfo.latest_file) {
			throw new Error(`No manifest entry found for: ${manifestKey}`);
		}

		const fileName = fileInfo.latest_file;
		const res = await fetch(`${DATA_HOST}/${fileName}`);
		if (!res.ok) throw new Error(`HTTP Error ${res.status}`);

		const ds = new DecompressionStream('gzip');
		const decompressedStream = res.body!.pipeThrough(ds);
		const buffer = await new Response(decompressedStream).arrayBuffer();

		const table = tableFromIPC(buffer);
		const numRows = table.numRows;

		const coordsCol =
			table.getChild('coords') || table.getChild('SHAPE') || table.getChild('geometry');
		if (!coordsCol) throw new Error('Geometry column not found.');

		const { flatCoords, vertexOffsets } = extractCoordinateChunks(coordsCol);

		const yearCol = table.getChild('install_year') || table.getChild('year');
		const lengthCol = table.getChild('length_m');

		const binaryData: UtilityBinaryData = {
			length: numRows,
			attributes: {},
			table,
			years: extractInt32Column(yearCol, numRows),
			lengths: extractFloat32Column(lengthCol, numRows)
		};

		if (isPoint) {
			binaryData.attributes.getPosition = { value: flatCoords, size: 2 };
		} else {
			binaryData.startIndices = vertexOffsets.subarray(0, numRows);
			binaryData.attributes.getPath = { value: flatCoords, size: 2 };
		}

		return binaryData;
	} catch (err) {
		console.error(`Failed to load ${manifestKey}:`, err);
		return null;
	}
}
