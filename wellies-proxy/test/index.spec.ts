import { env, fetchMock, SELF } from 'cloudflare:test';
import { afterEach, beforeAll, describe, it, expect } from 'vitest';
import worker from '../src/index';

beforeAll(() => {
	fetchMock.activate();
	fetchMock.disableNetConnect();
});

afterEach(() => {
	fetchMock.assertNoPendingInterceptors();
});

describe('wellies-proxy worker', () => {
	it('returns active status on root path', async () => {
		const response = await SELF.fetch('https://data.wellies.app/', {
			headers: { Origin: 'https://wellies.app' }
		});
		expect(response.status).toBe(200);
		expect(await response.text()).toBe('Wellies Proxy Active');
		expect(response.headers.get('Access-Control-Allow-Origin')).toBe('https://wellies.app');
	});

	it('handles OPTIONS preflight with Range header allowed', async () => {
		const response = await SELF.fetch('https://data.wellies.app/tiles/test.sbufpack', {
			method: 'OPTIONS',
			headers: { Origin: 'http://localhost:5173' }
		});
		expect(response.status).toBe(204);
		expect(response.headers.get('Access-Control-Allow-Origin')).toBe('http://localhost:5173');
		expect(response.headers.get('Access-Control-Allow-Headers')).toContain('Range');
		expect(response.headers.get('Access-Control-Expose-Headers')).toContain('Content-Range');
	});

	it('rejects untrusted CORS origins including spoofing attempts', async () => {
		const response = await SELF.fetch('https://data.wellies.app/', {
			headers: { Origin: 'http://localhost:8080.evil.com' }
		});
		expect(response.status).toBe(200);
		expect(response.headers.get('Access-Control-Allow-Origin')).toBeNull();
	});

	it('blocks path traversal with 403', async () => {
		const response = await SELF.fetch('https://data.wellies.app/..%2Fsecret');
		expect(response.status).toBe(403);
	});

	it('rejects unsupported HTTP methods with 405', async () => {
		const response = await SELF.fetch('https://data.wellies.app/manifest.json', {
			method: 'POST'
		});
		expect(response.status).toBe(405);
	});

	it('serves R2 objects with HTTP Range requests (206 Partial Content)', async () => {
		const payload = new Uint8Array([0, 1, 2, 3, 4, 5, 6, 7, 8, 9]);
		await env.WELLIES_BUCKET.put('tiles/sample.sbufpack', payload);

		const response = await SELF.fetch('https://data.wellies.app/tiles/sample.sbufpack', {
			headers: {
				Origin: 'https://wellies.app',
				Range: 'bytes=2-5'
			}
		});

		expect(response.status).toBe(206);
		expect(response.headers.get('Accept-Ranges')).toBe('bytes');
		expect(response.headers.get('Content-Range')).toBe('bytes 2-5/10');
		expect(response.headers.get('Content-Length')).toBe('4');
		expect(response.headers.get('Access-Control-Expose-Headers')).toContain('Content-Range');
		expect(new Uint8Array(await response.arrayBuffer())).toEqual(new Uint8Array([2, 3, 4, 5]));
	});

	it('serves gzipped graphs/*.graph.bin with Content-Encoding: gzip and immutable caching', async () => {
		const raw = new Uint8Array([0x43, 0x4b, 0x47, 0x52, 1, 0, 1, 0]);
		const cs = new CompressionStream('gzip');
		const gzBytes = new Uint8Array(
			await new Response(new Blob([raw]).stream().pipeThrough(cs)).arrayBuffer()
		);
		const key = 'tiles/new_zealand_water_pipes/graphs/part_network_id_3__system_type_2_test.graph.bin';
		await env.WELLIES_BUCKET.put(key, gzBytes, {
			httpMetadata: {
				contentType: 'application/octet-stream',
				contentEncoding: 'gzip'
			}
		});

		const response = await SELF.fetch(`https://data.wellies.app/${key}`, {
			headers: { Origin: 'https://wellies.app' }
		});

		expect(response.status).toBe(200);
		expect(response.headers.get('Cache-Control')).toBe('public, max-age=31536000, immutable');
		expect(response.headers.get('Access-Control-Allow-Origin')).toBe('https://wellies.app');
		// workerd/fetch transparently decompresses Content-Encoding: gzip back to raw CKGR bytes
		const body = new Uint8Array(await response.arrayBuffer());
		expect(body.slice(0, 4)).toEqual(new Uint8Array([0x43, 0x4b, 0x47, 0x52]));
	});

	it('serves wellies_segments_*.parquet with HTTP 206 Range support', async () => {
		const parquetStub = new Uint8Array([0x50, 0x41, 0x52, 0x31, 0, 0, 0, 0, 0x50, 0x41, 0x52, 0x31]);
		const key = 'tiles/new_zealand_water_pipes/wellies_segments_test.parquet';
		await env.WELLIES_BUCKET.put(key, parquetStub);

		const response = await SELF.fetch(`https://data.wellies.app/${key}`, {
			headers: {
				Origin: 'https://wellies.app',
				Range: 'bytes=8-11'
			}
		});

		expect(response.status).toBe(206);
		expect(response.headers.get('Content-Range')).toBe('bytes 8-11/12');
		expect(new Uint8Array(await response.arrayBuffer())).toEqual(
			new Uint8Array([0x50, 0x41, 0x52, 0x31])
		);
	});

	it('reports linzAerial: false from /basemaps/status when LINZ_BASEMAPS_KEY is unset', async () => {
		const response = await SELF.fetch('https://data.wellies.app/basemaps/status', {
			headers: { Origin: 'https://wellies.app' }
		});
		expect(response.status).toBe(200);
		expect(response.headers.get('Cache-Control')).toBe('public, max-age=300');
		expect(response.headers.get('Access-Control-Allow-Origin')).toBe('https://wellies.app');
		expect(await response.json()).toEqual({ linzAerial: false });
	});

	it('reports linzAerial: true from /basemaps/status when LINZ_BASEMAPS_KEY is configured', async () => {
		const req = new Request('https://data.wellies.app/basemaps/status', {
			headers: { Origin: 'https://wellies.app' }
		});
		const response = await worker.fetch(req, { ...env, LINZ_BASEMAPS_KEY: 'test-linz-key' });
		expect(response.status).toBe(200);
		expect(response.headers.get('Cache-Control')).toBe('public, max-age=300');
		expect(await response.json()).toEqual({ linzAerial: true });
	});

	it('returns 503 on /basemaps/linz/aerial when LINZ_BASEMAPS_KEY is unset', async () => {
		const response = await SELF.fetch('https://data.wellies.app/basemaps/linz/aerial/12/4036/2571.webp', {
			headers: { Origin: 'https://wellies.app' }
		});
		expect(response.status).toBe(503);
		expect(response.headers.get('Cache-Control')).toBe('no-store');
		expect(response.headers.get('Access-Control-Allow-Origin')).toBe('https://wellies.app');
	});

	it('rejects out-of-range or malformed LINZ aerial tile coordinates with 400', async () => {
		const outOfBounds = await SELF.fetch('https://data.wellies.app/basemaps/linz/aerial/2/4/0.webp');
		expect(outOfBounds.status).toBe(400);
		expect(outOfBounds.headers.get('Cache-Control')).toBe('no-store');

		const badZoom = await SELF.fetch('https://data.wellies.app/basemaps/linz/aerial/23/0/0.webp');
		expect(badZoom.status).toBe(400);

		const badExt = await SELF.fetch('https://data.wellies.app/basemaps/linz/aerial/10/1/1.png');
		expect(badExt.status).toBe(400);
	});

	it('proxies valid LINZ aerial tiles with 7-day cache and CORS', async () => {
		const webpStub = new Uint8Array([0x52, 0x49, 0x46, 0x46, 0x00, 0x00, 0x00, 0x00]);
		fetchMock
			.get('https://basemaps.linz.govt.nz')
			.intercept({
				path: '/v1/tiles/aerial/WebMercatorQuad/12/4036/2571.webp?api=test-linz-key',
				method: 'GET',
				headers: {
					referer: 'https://wellies.app/'
				}
			})
			.reply(200, webpStub, {
				headers: {
					'Content-Type': 'image/webp',
					ETag: '"linz-etag-1"'
				}
			});

		const req = new Request('https://data.wellies.app/basemaps/linz/aerial/12/4036/2571.webp', {
			headers: { Origin: 'https://wellies.app' }
		});
		const response = await worker.fetch(req, { ...env, LINZ_BASEMAPS_KEY: 'test-linz-key' });
		expect(response.status).toBe(200);
		expect(response.headers.get('Content-Type')).toBe('image/webp');
		expect(response.headers.get('Cache-Control')).toBe('public, max-age=604800');
		expect(response.headers.get('ETag')).toBe('"linz-etag-1"');
		expect(response.headers.get('Access-Control-Allow-Origin')).toBe('https://wellies.app');
		expect(new Uint8Array(await response.arrayBuffer())).toEqual(webpStub);
	});

	it('does not cache transient LINZ upstream 429 or 5xx errors', async () => {
		fetchMock
			.get('https://basemaps.linz.govt.nz')
			.intercept({
				path: '/v1/tiles/aerial/WebMercatorQuad/12/4036/2572.webp?api=test-linz-key',
				method: 'GET'
			})
			.reply(429, 'Too Many Requests');

		const req = new Request('https://data.wellies.app/basemaps/linz/aerial/12/4036/2572.webp', {
			headers: { Origin: 'https://wellies.app' }
		});
		const response = await worker.fetch(req, { ...env, LINZ_BASEMAPS_KEY: 'test-linz-key' });
		expect(response.status).toBe(429);
		expect(response.headers.get('Cache-Control')).toBe('no-store');
	});
});
