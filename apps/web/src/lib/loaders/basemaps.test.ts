import { describe, expect, it } from 'bun:test';
import {
	buildLinzDirectTileUrl,
	buildLinzProxyTileUrl,
	resolveBasemapAvailability
} from './basemaps';

describe('basemaps loader', () => {
	it('uses local VITE_LINZ_BASEMAPS_KEY directly when provided', async () => {
		let fetched = false;
		const result = await resolveBasemapAvailability({
			localApiKey: 'dev-key-123',
			dataHost: 'https://data.wellies.app',
			fetchFn: (async () => {
				fetched = true;
				return new Response(JSON.stringify({ linzAerial: false }));
			}) as unknown as typeof fetch
		});

		expect(fetched).toBe(false);
		expect(result).toEqual({
			linzAerial: true,
			linzAerialUrl: buildLinzDirectTileUrl('dev-key-123')
		});
	});

	it('uses wellies-proxy aerial route when /basemaps/status reports linzAerial: true', async () => {
		const result = await resolveBasemapAvailability({
			localApiKey: null,
			dataHost: 'https://data.wellies.app/',
			fetchFn: (async (input: string | URL | Request) => {
				expect(String(input)).toBe('https://data.wellies.app/basemaps/status');
				return new Response(JSON.stringify({ linzAerial: true }), { status: 200 });
			}) as unknown as typeof fetch
		});

		expect(result).toEqual({
			linzAerial: true,
			linzAerialUrl: buildLinzProxyTileUrl('https://data.wellies.app')
		});
	});

	it('hides aerial toggle when /basemaps/status reports linzAerial: false or fails', async () => {
		const disabled = await resolveBasemapAvailability({
			localApiKey: null,
			dataHost: 'https://data.wellies.app',
			fetchFn: (async () =>
				new Response(JSON.stringify({ linzAerial: false }), {
					status: 200
				})) as unknown as typeof fetch
		});
		expect(disabled).toEqual({ linzAerial: false, linzAerialUrl: null });

		const failed = await resolveBasemapAvailability({
			localApiKey: null,
			dataHost: 'https://data.wellies.app',
			fetchFn: (async () => {
				throw new Error('network error');
			}) as unknown as typeof fetch
		});
		expect(failed).toEqual({ linzAerial: false, linzAerialUrl: null });

		const noHost = await resolveBasemapAvailability({
			localApiKey: null,
			dataHost: ''
		});
		expect(noHost).toEqual({ linzAerial: false, linzAerialUrl: null });
	});
});
