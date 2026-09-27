// apps/web/src/hooks.server.ts
import type { Handle } from '@sveltejs/kit';

export const handle: Handle = async ({ event, resolve }) => {
	// If the request is for an .sbuf tile that wasn't found in static/
	if (event.url.pathname.endsWith('.sbuf')) {
		const response = await resolve(event);

		if (response.status === 404) {
			return new Response(null, {
				status: 204,
				headers: {
					'Access-Control-Allow-Origin': '*',
					'Cache-Control': 'public, max-age=86400'
				}
			});
		}

		return response;
	}

	return resolve(event);
};
