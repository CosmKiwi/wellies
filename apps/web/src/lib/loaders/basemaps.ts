// apps/web/src/lib/loaders/basemaps.ts
import { getTileDataHost } from './manifest';

export type BasemapStyle = 'dark' | 'aerial';

export interface BasemapAvailability {
	linzAerial: boolean;
	linzAerialUrl: string | null;
}

const LINZ_DIRECT_TEMPLATE =
	'https://basemaps.linz.govt.nz/v1/tiles/aerial/WebMercatorQuad/{z}/{x}/{y}.webp';

export function buildLinzDirectTileUrl(apiKey: string): string {
	return `${LINZ_DIRECT_TEMPLATE}?api=${encodeURIComponent(apiKey)}`;
}

export function buildLinzProxyTileUrl(host: string): string {
	const cleanHost = host.replace(/\/+$/, '');
	return `${cleanHost}/basemaps/linz/aerial/{z}/{x}/{y}.webp`;
}

export async function resolveBasemapAvailability(options?: {
	localApiKey?: string | null;
	dataHost?: string;
	fetchFn?: typeof fetch;
}): Promise<BasemapAvailability> {
	const localKey = (
		options?.localApiKey !== undefined
			? options.localApiKey
			: (import.meta.env.VITE_LINZ_BASEMAPS_KEY as string | undefined)
	)?.trim();

	if (localKey) {
		return {
			linzAerial: true,
			linzAerialUrl: buildLinzDirectTileUrl(localKey)
		};
	}

	const host = options?.dataHost !== undefined ? options.dataHost : getTileDataHost();
	if (!host) {
		return { linzAerial: false, linzAerialUrl: null };
	}

	const fetchImpl = options?.fetchFn ?? fetch;
	try {
		const res = await fetchImpl(`${host.replace(/\/+$/, '')}/basemaps/status`);
		if (!res.ok) {
			return { linzAerial: false, linzAerialUrl: null };
		}
		const payload = (await res.json()) as { linzAerial?: unknown };
		if (payload?.linzAerial === true) {
			return {
				linzAerial: true,
				linzAerialUrl: buildLinzProxyTileUrl(host)
			};
		}
	} catch {
		// Degrade silently to Dark-only if /basemaps/status is unreachable
	}

	return { linzAerial: false, linzAerialUrl: null };
}
