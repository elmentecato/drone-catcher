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
import { DEFAULT_AREA, makeArea, areaFromParams, isTrackInArea, type Area } from '../src/lib/shared/area';
import { simulatedDrones, simulatedTracks } from './sim';

const POLL_MS = 15_000;
const MAX_ALERTS = 50;
const MIN_RATE_REMAINING = 20;
const STALE_MS = 2 * 60_000;
// adsb.lol returns only aircraft within `radiusNm` of the point (max 250 nm): no worldwide feed.
const apiUrl = (a: Area) => `https://api.adsb.lol/v2/point/${a.lat}/${a.lon}/${a.radiusNm}`;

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
/** Small per-socket record that survives hibernation (serializeAttachment). */
interface SocketInfo {
	hidden: boolean;
	id: string;
	broadcasting: boolean;
}

export class TrackHub extends DurableObject {
	private alerts: Alert[] = [];
	private inZone = new Set<string>();
	private snapshot: Snapshot | null = null;
	// This room's watch area. One Durable Object per area: "global" is the SLC default, others are keyed by their center.
	private area: Area = DEFAULT_AREA;

	constructor(ctx: DurableObjectState, env: Cloudflare.Env) {
		super(ctx, env);
		// Restore state after (re)start, before any event is delivered.
		ctx.blockConcurrencyWhile(async () => {
			this.alerts = (await ctx.storage.get<Alert[]>('alerts')) ?? [];
			this.inZone = new Set((await ctx.storage.get<string[]>('inZone')) ?? []);
			this.snapshot = (await ctx.storage.get<Snapshot>('snapshot')) ?? null;
			const savedArea = await ctx.storage.get<{ lat: number; lon: number }>('area');
			if (savedArea) this.area = makeArea(savedArea.lat, savedArea.lon);
		});
	}

	async fetch(request: Request): Promise<Response> {
		if (request.headers.get('Upgrade') !== 'websocket') {
			return new Response('Expected WebSocket', { status: 426 });
		}
		// The first connection tells this room which area it is (the Worker routes by the same lat/lon).
		// It is saved so alarms, which have no request, still know it after the object restarts.
		const requested = areaFromParams(new URL(request.url).searchParams);
		if (requested.key !== this.area.key) {
			this.area = requested;
			await this.ctx.storage.put('area', { lat: requested.lat, lon: requested.lon });
		}
		const pair = new WebSocketPair();
		const [client, server] = Object.values(pair);
		this.ctx.acceptWebSocket(server);
		// Per-socket flag that survives hibernation: a tab that connects while hidden says so in the URL.
		// `id` identifies this socket to the others (WebRTC signaling); `broadcasting` = it is sharing a webcam.
		const peerId = crypto.randomUUID();
		server.serializeAttachment({ hidden: new URL(request.url).searchParams.get('hidden') === '1', id: peerId, broadcasting: false });

		this.send(server, { type: 'init', alerts: this.alerts, snapshot: this.snapshot, peerId, broadcasterId: this.broadcasterId() });
		await this.ensureAlarm();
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
		// A tab was hidden/shown. Poll only while at least one viewer can actually see the page.
		if (msg?.type === 'visibility') {
			ws.serializeAttachment({ ...ws.deserializeAttachment(), hidden: !msg.visible });
			if (msg.visible) await this.ensureAlarm();
			return;
		}
		// WebRTC webcam demo: the hub only keeps track of who is broadcasting and forwards signaling.
		if (msg?.type === 'rtc-broadcast') {
			const me = ws.deserializeAttachment() as SocketInfo;
			ws.serializeAttachment({ ...me, broadcasting: !!msg.on });
			this.broadcast({ type: 'rtc-broadcaster', id: this.broadcasterId() });
			return;
		}
		if (msg?.type === 'rtc-signal') {
			const from = (ws.deserializeAttachment() as SocketInfo).id;
			const target = this.ctx.getWebSockets().find((w) => (w.deserializeAttachment() as SocketInfo | null)?.id === msg.to);
			if (target && from) this.send(target, { type: 'rtc-signal', from, data: msg.data });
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
		const wasBroadcasting = (ws.deserializeAttachment() as SocketInfo | null)?.broadcasting;
		ws.close(code, reason);
		// The webcam owner left: tell everyone else (the closing socket is excluded, it is no longer open).
		if (wasBroadcasting) this.broadcast({ type: 'rtc-broadcaster', id: this.broadcasterId(ws) });
	}

	/** The id of the socket that is sharing a webcam (the first one, if several), or null. `except` = a closing socket. */
	private broadcasterId(except?: WebSocket): string | null {
		for (const w of this.ctx.getWebSockets()) {
			if (w === except) continue;
			const info = w.deserializeAttachment() as SocketInfo | null;
			if (info?.broadcasting) return info.id;
		}
		return null;
	}

	async alarm(): Promise<void> {
		// Nobody watching (no sockets, or every tab hidden): don't poll. This protects the 500
		// requests/day upstream quota. ensureAlarm() restarts polling when a tab becomes visible.
		if (!this.hasVisibleViewer()) {
			console.log(`[hub] paused: ${this.ctx.getWebSockets().length} viewer(s), none visible`);
			return;
		}
		console.log(`[hub] polling adsb.lol (${this.area.place})`);

		const fetched = await this.fetchTracks();
		const source = fetched.source;
		// Simulated drones are merged into every snapshot, whatever the aircraft source is.
		const tracks = [...fetched.tracks, ...simulatedDrones(Date.now(), this.area)];
		const now = Date.now();
		// If the last snapshot is old (nobody was watching), the in-zone set is stale: re-seed
		// it silently so aircraft that were already inside don't all raise alerts at once.
		const stale = !this.snapshot || now - this.snapshot.ts > STALE_MS || this.snapshot.source !== source;
		this.snapshot = { tracks, source, ts: now };
		await this.ctx.storage.put('snapshot', this.snapshot);
		this.broadcast({ type: 'snapshot', ...this.snapshot });
		await this.detectZoneEntries(tracks, stale);

		if (this.hasVisibleViewer()) {
			await this.ctx.storage.setAlarm(now + POLL_MS);
		}
	}

	/** True if any connected tab is visible (a socket with no flag counts as visible). */
	private hasVisibleViewer(): boolean {
		return this.ctx.getWebSockets().some((ws) => !(ws.deserializeAttachment() as { hidden?: boolean } | null)?.hidden);
	}

	/**
	 * Alarms are the Durable Object's timer: a persisted, one-shot wake-up. Schedule one only if a
	 * visible viewer exists and none is pending. It never fires sooner than POLL_MS after the last
	 * snapshot, so flipping tabs back and forth can't be used to burn the quota.
	 */
	private async ensureAlarm(): Promise<void> {
		if (!this.hasVisibleViewer()) return;
		if ((await this.ctx.storage.getAlarm()) !== null) return;
		const earliest = this.snapshot ? this.snapshot.ts + POLL_MS : 0;
		await this.ctx.storage.setAlarm(Math.max(Date.now() + 100, earliest));
	}

	private async fetchTracks(): Promise<{ tracks: Track[]; source: DataSource }> {
		try {
			const res = await fetch(apiUrl(this.area), { headers: { 'User-Agent': 'skywatch-poc' } });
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
			return { tracks: simulatedTracks(Date.now(), this.area), source: 'simulated' };
		}
	}

	private async detectZoneEntries(tracks: Track[], seedOnly: boolean): Promise<void> {
		const nowInside = new Set<string>();
		for (const t of tracks) {
			// Only airborne aircraft count (altFt is null when the aircraft reports "ground").
			if (!isTrackInArea(this.area, t)) continue;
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
