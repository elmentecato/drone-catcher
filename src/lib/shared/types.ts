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

// --- WebRTC signaling (webcam demo). The server never looks inside `data`: it only forwards it. ---
// "watch" = a viewer asks the broadcaster for the video; the rest is the standard offer/answer/ICE exchange.
export interface IceCandidateInit {
	candidate: string;
	sdpMid?: string | null;
	sdpMLineIndex?: number | null;
}
export type RtcSignal =
	| { kind: 'watch' }
	| { kind: 'offer'; sdp: string }
	| { kind: 'answer'; sdp: string }
	| { kind: 'ice'; candidate: IceCandidateInit };

export type ServerMessage =
	// peerId = this socket's id in the room; broadcasterId = who is sharing a webcam right now (null = nobody).
	| { type: 'init'; alerts: Alert[]; snapshot: Snapshot | null; peerId: string; broadcasterId: string | null }
	| { type: 'rtc-broadcaster'; id: string | null }
	| { type: 'rtc-signal'; from: string; data: RtcSignal }
	| ({ type: 'snapshot' } & Snapshot)
	| { type: 'alert'; alert: Alert }
	| { type: 'alert-update'; alert: Alert };

export type ClientMessage =
	| { type: 'action'; alertId: string; action: AlertAction }
	// Sent when the browser tab is hidden/shown, so the server can stop polling for nobody's eyes.
	| { type: 'visibility'; visible: boolean }
	// Start/stop sharing a webcam to the other viewers in this area, and relay signaling to one peer.
	| { type: 'rtc-broadcast'; on: boolean }
	| { type: 'rtc-signal'; to: string; data: RtcSignal };

export const ACTION_STATUS: Record<AlertAction, AlertStatus> = {
	track: 'tracking',
	acknowledge: 'acknowledged',
	log: 'logged',
	dismiss: 'dismissed',
	flag: 'flagged'
};
