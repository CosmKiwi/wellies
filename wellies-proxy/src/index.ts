export interface Env {
	WELLIES_BUCKET: R2Bucket;
	LINZ_BASEMAPS_KEY?: string;
}

const LINZ_AERIAL_ROUTE_RE = /^basemaps\/linz\/aerial\/(\d+)\/(\d+)\/(\d+)\.webp$/;
const LINZ_AERIAL_MAX_ZOOM = 22;

function attachSecurityHeaders(headers: Headers) {
	headers.set('Strict-Transport-Security', 'max-age=31536000; includeSubDomains; preload');
	headers.set('X-Content-Type-Options', 'nosniff');
}

function isAllowedOrigin(origin: string): boolean {
	try {
		const parsed = new URL(origin);
		if (parsed.protocol === 'https:') {
			return (
				parsed.hostname === 'wellies.app' ||
				parsed.hostname === 'wellies.pages.dev' ||
				parsed.hostname.endsWith('.wellies.pages.dev')
			);
		}
		if (parsed.protocol === 'http:') {
			return parsed.hostname === 'localhost' || parsed.hostname === '127.0.0.1';
		}
		return false;
	} catch {
		return false;
	}
}

function attachCors(headers: Headers, request: Request) {
	const origin = request.headers.get('Origin');
	if (origin && isAllowedOrigin(origin)) {
		headers.set('Access-Control-Allow-Origin', origin);
		headers.set('Access-Control-Expose-Headers', 'Content-Range, Accept-Ranges, Content-Length, ETag');
		headers.set('Vary', 'Origin');
	}
}

function resolveByteRange(
	range: R2Range,
	totalSize: number
): { start: number; end: number; length: number } {
	if ('suffix' in range && typeof range.suffix === 'number') {
		const length = Math.min(range.suffix, totalSize);
		const start = Math.max(0, totalSize - length);
		const end = Math.max(start, totalSize - 1);
		return { start, end, length };
	}
	const offsetRange = range as { offset?: number; length?: number };
	const start = offsetRange.offset ?? 0;
	const length =
		typeof offsetRange.length === 'number'
			? Math.min(offsetRange.length, totalSize - start)
			: totalSize - start;
	const end = start + length - 1;
	return { start, end, length };
}

export default {
	async fetch(request: Request, env: Env): Promise<Response> {
		const url = new URL(request.url);

		if (url.protocol === 'http:' && url.hostname !== 'localhost' && url.hostname !== '127.0.0.1') {
			url.protocol = 'https:';
			return Response.redirect(url.toString(), 301);
		}

		if (request.method === 'OPTIONS') {
			const headers = new Headers();
			attachCors(headers, request);
			headers.set('Access-Control-Allow-Methods', 'GET, HEAD, OPTIONS');
			headers.set('Access-Control-Allow-Headers', 'Content-Type, Range');
			headers.set('Access-Control-Max-Age', '86400');
			return new Response(null, { headers, status: 204 });
		}

		if (request.method !== 'GET' && request.method !== 'HEAD') {
			const headers = new Headers();
			attachCors(headers, request);
			headers.set('Allow', 'GET, HEAD, OPTIONS');
			return new Response('Method Not Allowed', { status: 405, headers });
		}

		const objectName = url.pathname.slice(1);

		if (!objectName) {
			const headers = new Headers();
			attachCors(headers, request);
			return new Response('Wellies Proxy Active', { status: 200, headers });
		}

		if (objectName.includes('..') || objectName.includes('/.') || objectName.startsWith('.')) {
			const headers = new Headers();
			attachCors(headers, request);
			return new Response('Forbidden', { status: 403, headers });
		}

		const isHead = request.method === 'HEAD';

		if (objectName === 'basemaps/status') {
			const body = JSON.stringify({ linzAerial: Boolean(env.LINZ_BASEMAPS_KEY) });
			const headers = new Headers();
			attachCors(headers, request);
			attachSecurityHeaders(headers);
			headers.set('Content-Type', 'application/json; charset=utf-8');
			headers.set('Cache-Control', 'public, max-age=300');
			headers.set('Content-Length', String(new TextEncoder().encode(body).byteLength));
			return new Response(isHead ? null : body, { status: 200, headers });
		}

		if (objectName.startsWith('basemaps/linz/aerial/')) {
			const match = LINZ_AERIAL_ROUTE_RE.exec(objectName);
			if (!match) {
				const headers = new Headers();
				attachCors(headers, request);
				attachSecurityHeaders(headers);
				headers.set('Cache-Control', 'no-store');
				return new Response('Bad Request', { status: 400, headers });
			}

			const z = Number(match[1]);
			const x = Number(match[2]);
			const y = Number(match[3]);
			const maxCoord = 2 ** z;
			if (
				!Number.isInteger(z) ||
				z < 0 ||
				z > LINZ_AERIAL_MAX_ZOOM ||
				!Number.isInteger(x) ||
				!Number.isInteger(y) ||
				x < 0 ||
				x >= maxCoord ||
				y < 0 ||
				y >= maxCoord
			) {
				const headers = new Headers();
				attachCors(headers, request);
				attachSecurityHeaders(headers);
				headers.set('Cache-Control', 'no-store');
				return new Response('Invalid tile coordinates', { status: 400, headers });
			}

			if (!env.LINZ_BASEMAPS_KEY) {
				const headers = new Headers();
				attachCors(headers, request);
				attachSecurityHeaders(headers);
				headers.set('Cache-Control', 'no-store');
				return new Response('LINZ Basemaps key not configured', { status: 503, headers });
			}

			const upstreamUrl = `https://basemaps.linz.govt.nz/v1/tiles/aerial/WebMercatorQuad/${z}/${x}/${y}.webp?api=${encodeURIComponent(env.LINZ_BASEMAPS_KEY)}`;
			const upstream = await fetch(upstreamUrl, {
				method: isHead ? 'HEAD' : 'GET',
				headers: {
					Referer: 'https://wellies.app/'
				},
				cf: {
					cacheEverything: true,
					cacheTtlByStatus: {
						'200-299': 604800,
						'404': 3600,
						'500-599': 0
					}
				}
			});

			const headers = new Headers();
			attachCors(headers, request);
			attachSecurityHeaders(headers);
			headers.set(
				'Content-Type',
				upstream.headers.get('Content-Type') ||
					(upstream.ok ? 'image/webp' : 'text/plain; charset=utf-8')
			);
			const etag = upstream.headers.get('ETag');
			if (etag) {
				headers.set('ETag', etag);
			}

			if (upstream.ok) {
				headers.set('Cache-Control', 'public, max-age=604800');
			} else if (upstream.status === 404) {
				headers.set('Cache-Control', 'public, max-age=3600');
			} else {
				headers.set('Cache-Control', 'no-store');
			}

			return new Response(isHead ? null : upstream.body, {
				status: upstream.status,
				headers
			});
		}

		const hasRange = !isHead && request.headers.has('Range');

		const object = isHead
			? await env.WELLIES_BUCKET.head(objectName)
			: await env.WELLIES_BUCKET.get(objectName, hasRange ? { range: request.headers } : undefined);

		if (object === null) {
			const headers = new Headers();
			attachCors(headers, request);
			return new Response('File Not Found', { status: 404, headers });
		}

		const headers = new Headers();
		object.writeHttpMetadata(headers);
		attachCors(headers, request);
		headers.set('Accept-Ranges', 'bytes');
		headers.set('ETag', object.httpEtag);

		if (objectName === 'manifest.json') {
			headers.set('Cache-Control', 'no-cache, no-store, must-revalidate');
		} else {
			headers.set('Cache-Control', 'public, max-age=31536000, immutable');
		}

		headers.set('Strict-Transport-Security', 'max-age=31536000; includeSubDomains; preload');
		headers.set('X-Content-Type-Options', 'nosniff');

		if (isHead) {
			headers.set('Content-Length', String(object.size));
			return new Response(null, { status: 200, headers });
		}

		const bodyObject = object as R2ObjectBody;
		let status = 200;

		if (hasRange && bodyObject.range) {
			const { start, end, length } = resolveByteRange(bodyObject.range, bodyObject.size);
			if (start >= bodyObject.size || length <= 0) {
				await bodyObject.body?.cancel();
				headers.set('Content-Range', `bytes */${bodyObject.size}`);
				return new Response('Range Not Satisfiable', { status: 416, headers });
			}
			headers.set('Content-Range', `bytes ${start}-${end}/${bodyObject.size}`);
			headers.set('Content-Length', String(length));
			status = 206;
		} else {
			headers.set('Content-Length', String(bodyObject.size));
		}

		const responseInit: ResponseInit & { encodeBody?: 'automatic' | 'manual' } = {
			status,
			headers
		};
		if (headers.has('Content-Encoding')) {
			responseInit.encodeBody = 'manual';
		}

		return new Response(bodyObject.body, responseInit);
	}
};
