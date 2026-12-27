import { areaFromParams } from '../src/lib/shared/area';
import { TrackHub } from './track-hub';

export { TrackHub };

export interface Env {
	HUB: DurableObjectNamespace<TrackHub>;
	ASSETS: Fetcher;
}

export default {
	async fetch(request: Request, env: Env): Promise<Response> {
		const url = new URL(request.url);

		// wrangler.jsonc sets run_worker_first: ["/ws"], so only /ws normally lands here.
		if (url.pathname === '/ws') {
			if (request.headers.get('Upgrade') !== 'websocket') {
				return new Response('Expected WebSocket upgrade', { status: 426 });
			}
			// Durable Object = a single-instance stateful object. Viewers of the same area are routed to the
			// same one, so they share one poller and one set of alerts. The default area (SLC) keeps its
			// original object, "global"; any other area (?lat=..&lon=..) gets its own, named by its center.
			const area = areaFromParams(url.searchParams);
			const stub = env.HUB.get(env.HUB.idFromName(area.isDefault ? 'global' : `area:${area.key}`));
			return stub.fetch(request);
		}

		return env.ASSETS.fetch(request);
	}
} satisfies ExportedHandler<Env>;
