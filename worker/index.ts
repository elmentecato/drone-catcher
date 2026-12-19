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
			// Durable Object = a single-instance stateful object. Every viewer is routed to the
			// same one ("global"), so all browsers share one poller and one set of alerts.
			const stub = env.HUB.get(env.HUB.idFromName('global'));
			return stub.fetch(request);
		}

		return env.ASSETS.fetch(request);
	}
} satisfies ExportedHandler<Env>;
