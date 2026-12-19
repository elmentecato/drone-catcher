import { DurableObject } from 'cloudflare:workers';
import { ACTION_STATUS } from '../src/lib/shared/types';
import type {
	Alert,
	ClientMessage,
	DataSource,
	ServerMessage,
	Snapshot,
	Track
} from '../src/lib/shared/types';
import { CENTER, isTrackInZone } from '../src/lib/shared/zone';
import { simulatedDrones, simulatedTracks } from './sim';

const POLL_MS = 15_000;
const MAX_ALERTS = 50;
const MIN_RATE_REMAINING = 20;
const STALE_MS = 2 * 60_000;
const API = `https://api.adsb.lol/v2/point/${CENTER.lat}/${CENTER.lon}/${CENTER.radiusNm}`;

interface AdsbAircraft {
	hex: string;
	flight?: string;
	r?: string;
	t?: string;
	alt_baro?: number | 'ground';
	gs?: number;
	track?: number;
	lat?: number;
	lon?: number;
	category?: string; // emitter category; B6 = unmanned aircraft
}

/**
 * Durable Object: one globally-unique instance with its own storage. It owns the upstream
 * polling, alert state, and all WebSocket connections.
 *
 * WebSocket Hibernation: we call ctx.acceptWebSocket() instead of ws.accept(). The runtime
 * keeps sockets open while the object is evicted from memory when idle, and wakes it by
 * calling webSocketMessage / webSocketClose / alarm. Therefore anything in `this` may be lost
 * between events, and durable state must live in ctx.storage.
 */
export class TrackHub extends DurableObject {
	private alerts: Alert[] = [];
	private inZone = new Set<string>();
	private snapshot: Snapshot | null = null;

	constructor(ctx: DurableObjectState, env: Cloudflare.Env) {
		super(ctx, env);
		// Restore state after (re)start, before any event is delivered.
		ctx.blockConcurrencyWhile(async () => {
			this.alerts = (await ctx.storage.get<Alert[]>('alerts')) ?? [];
			this.inZone = new Set((await ctx.storage.get<string[]>('inZone')) ?? []);
			this.snapshot = (await ctx.storage.get<Snapshot>('snapshot')) ?? null;
		});
	}

	async fetch(request: Request): Promise<Response> {
		if (request.headers.get('Upgrade') !== 'websocket') {
			return new Response('Expected WebSocket', { status: 426 });
		}
		const pair = new WebSocketPair();
		const [client, server] = Object.values(pair);
		this.ctx.acceptWebSocket(server);

		this.send(server, { type: 'init', alerts: this.alerts, snapshot: this.snapshot });

		// Alarms are the Durable Object's timer: a persisted, one-shot wake-up. We only
		// schedule one if none is pending, and the alarm handler re-arms itself while viewers exist.
		if ((await this.ctx.storage.getAlarm()) === null) {
			await this.ctx.storage.setAlarm(Date.now() + 100);
		}
		return new Response(null, { status: 101, webSocket: client });
	}

	async webSocketMessage(ws: WebSocket, raw: string | ArrayBuffer): Promise<void> {
		if (typeof raw !== 'string') return;
		let msg: ClientMessage;
		try {
			msg = JSON.parse(raw);
		} catch {
			return;
		}
		if (msg?.type !== 'action' || !(msg.action in ACTION_STATUS)) return;

		const alert = this.alerts.find((a) => a.id === msg.alertId);
		if (!alert) return;
		alert.status = ACTION_STATUS[msg.action];
		alert.history.push({ action: msg.action, at: Date.now() });
		await this.ctx.storage.put('alerts', this.alerts);
		this.broadcast({ type: 'alert-update', alert });
	}

	async webSocketClose(ws: WebSocket, code: number, reason: string): Promise<void> {
		ws.close(code, reason);
	}

	async alarm(): Promise<void> {
		// Nobody watching: don't poll (protects the 500 requests/day upstream quota).
		if (this.ctx.getWebSockets().length === 0) return;

		const fetched = await this.fetchTracks();
		const source = fetched.source;
		// Simulated drones are merged into every snapshot, whatever the aircraft source is.
		const tracks = [...fetched.tracks, ...simulatedDrones(Date.now())];
		const now = Date.now();
		// If the last snapshot is old (nobody was watching), the in-zone set is stale: re-seed
		// it silently so aircraft that were already inside don't all raise alerts at once.
		const stale = !this.snapshot || now - this.snapshot.ts > STALE_MS || this.snapshot.source !== source;
		this.snapshot = { tracks, source, ts: now };
		await this.ctx.storage.put('snapshot', this.snapshot);
		this.broadcast({ type: 'snapshot', ...this.snapshot });
		await this.detectZoneEntries(tracks, stale);

		if (this.ctx.getWebSockets().length > 0) {
			await this.ctx.storage.setAlarm(now + POLL_MS);
		}
	}

	private async fetchTracks(): Promise<{ tracks: Track[]; source: DataSource }> {
		try {
			const res = await fetch(API, { headers: { 'User-Agent': 'skywatch-poc' } });
			const remaining = Number(res.headers.get('x-ratelimit-remaining') ?? Infinity);
			if (!res.ok || remaining < MIN_RATE_REMAINING) throw new Error(`upstream ${res.status}`);
			const data = (await res.json()) as { ac?: AdsbAircraft[]; now?: number };
			const now = Date.now();
			const tracks: Track[] = [];
			for (const a of data.ac ?? []) {
				if (typeof a.lat !== 'number' || typeof a.lon !== 'number') continue;
				tracks.push({
					kind: a.category === 'B6' ? 'drone' : 'aircraft',
					id: a.hex,
					callsign: (a.flight ?? '').trim() || a.r || a.hex.toUpperCase(),
					registration: a.r ?? '',
					type: a.t ?? '',
					lat: a.lat,
					lon: a.lon,
					altFt: typeof a.alt_baro === 'number' ? a.alt_baro : null,
					speedKt: typeof a.gs === 'number' ? a.gs : null,
					heading: typeof a.track === 'number' ? a.track : null,
					updatedAt: now
				});
			}
			return { tracks, source: 'live' };
		} catch (err) {
			console.warn('live feed unavailable, using simulation:', err);
			return { tracks: simulatedTracks(Date.now()), source: 'simulated' };
		}
	}

	private async detectZoneEntries(tracks: Track[], seedOnly: boolean): Promise<void> {
		const nowInside = new Set<string>();
		for (const t of tracks) {
			// Only airborne aircraft count (altFt is null when the aircraft reports "ground").
			if (!isTrackInZone(t)) continue;
			nowInside.add(t.id);
			if (seedOnly || this.inZone.has(t.id)) continue;
			const alert: Alert = {
				id: crypto.randomUUID(),
				trackId: t.id,
				callsign: t.callsign,
				trackKind: t.kind,
				kind: 'zone-entry',
				createdAt: Date.now(),
				status: 'new',
				lat: t.lat,
				lon: t.lon,
				altFt: t.altFt,
				speedKt: t.speedKt,
				history: []
			};
			this.alerts.push(alert);
			this.alerts = this.alerts.slice(-MAX_ALERTS);
			this.broadcast({ type: 'alert', alert });
		}
		this.inZone = nowInside;
		await this.ctx.storage.put({ alerts: this.alerts, inZone: [...nowInside] });
	}

	private send(ws: WebSocket, msg: ServerMessage): void {
		try {
			ws.send(JSON.stringify(msg));
		} catch {
			/* socket already closing */
		}
	}

	private broadcast(msg: ServerMessage): void {
		const text = JSON.stringify(msg);
		for (const ws of this.ctx.getWebSockets()) {
			try {
				ws.send(text);
			} catch {
				/* ignore dead sockets */
			}
		}
	}
}
