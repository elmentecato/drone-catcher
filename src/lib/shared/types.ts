// Types shared by the Worker and the browser app. No Svelte / browser APIs here.

export type TrackKind = 'aircraft' | 'drone';

export interface Track {
	kind: TrackKind;
	id: string; // ICAO hex
	callsign: string;
	registration: string;
	type: string;
	lat: number;
	lon: number;
	altFt: number | null; // null when on the ground / unknown
	speedKt: number | null;
	heading: number | null;
	updatedAt: number; // epoch ms
}

export type AlertAction = 'track' | 'acknowledge' | 'log' | 'dismiss' | 'flag';
export type AlertStatus = 'new' | 'tracking' | 'acknowledged' | 'logged' | 'dismissed' | 'flagged';

export interface Alert {
	id: string;
	trackId: string;
	callsign: string;
	trackKind: TrackKind;
	kind: 'zone-entry';
	createdAt: number;
	status: AlertStatus;
	lat: number;
	lon: number;
	altFt: number | null;
	speedKt: number | null;
	history: { action: AlertAction; at: number }[];
}

export type DataSource = 'live' | 'simulated';

export interface Snapshot {
	tracks: Track[];
	source: DataSource;
	ts: number;
}

export type ServerMessage =
	| { type: 'init'; alerts: Alert[]; snapshot: Snapshot | null }
	| ({ type: 'snapshot' } & Snapshot)
	| { type: 'alert'; alert: Alert }
	| { type: 'alert-update'; alert: Alert };

export type ClientMessage =
	| { type: 'action'; alertId: string; action: AlertAction }
	// Sent when the browser tab is hidden/shown, so the server can stop polling for nobody's eyes.
	| { type: 'visibility'; visible: boolean };

export const ACTION_STATUS: Record<AlertAction, AlertStatus> = {
	track: 'tracking',
	acknowledge: 'acknowledged',
	log: 'logged',
	dismiss: 'dismissed',
	flag: 'flagged'
};
