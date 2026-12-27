// apps/web/src/lib/loaders/spatialGrid.ts
import { getAssetManifestEntry, resolveArtifactUrl } from './manifest';

export interface SpatialGridIndex {
	macroZoom: number;
	minZoom: number;
	maxZoom: number;
	bbox: { minX: number; minY: number; maxX: number; maxY: number };
	hasTile: (z: number, x: number, y: number) => boolean;
}

function morton2D(x: number, y: number): number {
	let zx = x & 0xffff;
	let zy = y & 0xffff;

	zx = (zx | (zx << 8)) & 0x00ff00ff;
	zx = (zx | (zx << 4)) & 0x0f0f0f0f;
	zx = (zx | (zx << 2)) & 0x33333333;
	zx = (zx | (zx << 1)) & 0x55555555;

	zy = (zy | (zy << 8)) & 0x00ff00ff;
	zy = (zy | (zy << 4)) & 0x0f0f0f0f;
	zy = (zy | (zy << 2)) & 0x33333333;
	zy = (zy | (zy << 1)) & 0x55555555;

	return (zy << 1) | zx;
}

export function parseSpatialGridIndex(buf: ArrayBuffer): SpatialGridIndex {
	if (buf.byteLength < 32) {
		throw new Error(`Spatial grid index too small (${buf.byteLength} bytes)`);
	}
	const view = new DataView(buf);

	// Validate Header (32 bytes)
	const magic = String.fromCharCode(
		view.getUint8(0),
		view.getUint8(1),
		view.getUint8(2),
		view.getUint8(3)
	);
	if (magic !== 'SIDX') throw new Error(`Invalid grid index magic: ${magic}`);

	const macroZoom = view.getUint8(6);
	const minZoom = view.getUint8(7);
	const maxZoom = view.getUint8(8);
	const numParents = view.getUint16(10, true);

	const bbox = {
		minX: view.getFloat32(12, true),
		minY: view.getFloat32(16, true),
		maxX: view.getFloat32(20, true),
		maxY: view.getFloat32(24, true)
	};

	// Directory Map: key = (px << 16) | py -> { runCount, offset }
	const directory = new Map<number, { runCount: number; offset: number }>();
	let dirOffset = 32;

	for (let i = 0; i < numParents; i++) {
		const px = view.getUint16(dirOffset, true);
		const py = view.getUint16(dirOffset + 2, true);
		const runCount = view.getUint32(dirOffset + 4, true);
		const offset = view.getUint32(dirOffset + 8, true);

		directory.set((px << 16) | py, { runCount, offset });
		dirOffset += 16;
	}

	const runsArray = new Uint32Array(buf, 0, Math.floor(buf.byteLength / 4));

	function hasTile(z: number, x: number, y: number): boolean {
		if (z < minZoom || z > maxZoom) return false;

		const shift = Math.max(0, z - macroZoom);
		const px = x >> shift;
		const py = y >> shift;
		const parentKey = (px << 16) | py;

		const parent = directory.get(parentKey);
		if (!parent) return false;

		const localX = x - (px << shift);
		const localY = y - (py << shift);
		const localMorton = morton2D(localX, localY);
		const targetId = ((shift << 28) | (localMorton & 0x0fffffff)) >>> 0;

		// Binary search the contiguous [start_id, length] pairs for this parent
		const baseIdx = parent.offset >> 2;
		let low = 0;
		let high = parent.runCount - 1;

		while (low <= high) {
			const mid = (low + high) >> 1;
			const runStart = runsArray[baseIdx + mid * 2];
			const runLen = runsArray[baseIdx + mid * 2 + 1];

			if (targetId >= runStart && targetId < runStart + runLen) {
				return true;
			}
			if (targetId < runStart) {
				high = mid - 1;
			} else {
				low = mid + 1;
			}
		}

		return false;
	}

	return { macroZoom, minZoom, maxZoom, bbox, hasTile };
}

export async function loadSpatialGridIndex(assetName: string): Promise<SpatialGridIndex> {
	const entry = await getAssetManifestEntry(assetName);
	const gridUrl = resolveArtifactUrl(entry.artifacts.grid);
	const res = await fetch(gridUrl);
	if (!res.ok) throw new Error(`Failed to load grid index for ${assetName} (HTTP ${res.status})`);
	const buf = await res.arrayBuffer();
	return parseSpatialGridIndex(buf);
}
