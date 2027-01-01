import { env, SELF } from 'cloudflare:test';
import { describe, it, expect } from 'vitest';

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
});
