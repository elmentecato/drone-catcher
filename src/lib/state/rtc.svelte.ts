import type { RtcSignal } from '#lib/shared/types.js';
import { connection } from './connection.svelte';

// WebRTC webcam demo: one viewer in the area ("broadcaster") shares their webcam, every other viewer can watch it.
//
// WebRTC sends video directly between browsers (peer to peer), but two browsers first have to exchange a few small
// messages to agree on how: an OFFER, an ANSWER and ICE candidates (possible network routes). That exchange is
// "signaling", and we relay it through the WebSocket we already have to the Durable Object. The video itself
// never touches our server.
//   viewer -> broadcaster: "watch"
//   broadcaster -> viewer: offer (describes the video it will send)
//   viewer -> broadcaster: answer
//   both ways: ice candidates, until a working network path is found, then video flows.
//
// STUN: a public server that tells a browser its own public address, which is what lets two browsers on
// different networks find each other. It carries no video. Strict corporate networks may need a TURN relay (not used here).
const ICE_SERVERS: RTCIceServer[] = [{ urls: 'stun:stun.l.google.com:19302' }];

export type RtcState = 'idle' | 'starting' | 'connecting' | 'live' | 'error';

class Rtc {
	/** Socket id of whoever is sharing a webcam (null = nobody). */
	broadcasterId = $state<string | null>(null);
	/** This tab's own socket id, given by the server. */
	peerId = $state<string | null>(null);
	/** This tab is sharing its webcam. */
	broadcasting = $state(false);
	/** The stream to show: our own camera (broadcaster) or the remote one (viewer). */
	stream = $state<MediaStream | null>(null);
	/** Which source the Camera panel shows: the HLS sample clip or the shared webcam. Lives here so it survives the panel closing. */
	source = $state<'sample' | 'webcam'>('sample');
	state = $state<RtcState>('idle');
	error = $state('');

	private local: MediaStream | null = null;
	// Broadcaster: one connection per viewer. Viewer: just one (to the broadcaster), under the key "broadcaster".
	private peers = new Map<string, RTCPeerConnection>();
	private watching = false;

	get isMine() {
		return this.broadcasting && this.broadcasterId === this.peerId;
	}
	/** Someone else is sharing. */
	get remoteAvailable() {
		return this.broadcasterId !== null && this.broadcasterId !== this.peerId;
	}

	// --- Messages from the server (called by hub.ts) ---------------------------------------------------------
	onInit(peerId: string, broadcasterId: string | null) {
		this.peerId = peerId;
		this.setBroadcaster(broadcasterId);
	}

	onBroadcaster(id: string | null) {
		this.setBroadcaster(id);
	}

	private setBroadcaster(id: string | null) {
		const changed = id !== this.broadcasterId;
		this.broadcasterId = id;
		if (!changed) return;
		if (!this.broadcasting) {
			// The one we were watching left or changed: drop that connection (re-watch if still wanted).
			this.closePeer('broadcaster');
			this.stream = null;
			if (this.watching) {
				this.state = id ? 'connecting' : 'idle';
				if (id) this.sendWatch();
			}
		}
	}

	async onSignal(from: string, data: RtcSignal) {
		try {
			if (data.kind === 'watch' && this.broadcasting && this.local) {
				await this.offerTo(from);
			} else if (data.kind === 'offer' && this.watching) {
				const pc = this.viewerPeer(from);
				await pc.setRemoteDescription({ type: 'offer', sdp: data.sdp });
				const answer = await pc.createAnswer();
				await pc.setLocalDescription(answer);
				this.signal(from, { kind: 'answer', sdp: answer.sdp ?? '' });
			} else if (data.kind === 'answer') {
				await this.peers.get(from)?.setRemoteDescription({ type: 'answer', sdp: data.sdp });
			} else if (data.kind === 'ice') {
				// Candidates can arrive before the peer exists or before the remote description is set; those are dropped,
				// which is fine for a demo (a few candidates are enough to connect).
				await this.peers.get(from === this.broadcasterId && !this.broadcasting ? 'broadcaster' : from)?.addIceCandidate(data.candidate);
			}
		} catch (err) {
			console.warn('webrtc signaling error', err);
		}
	}

	// --- Broadcaster ------------------------------------------------------------------------------------------
	async startBroadcast() {
		this.error = '';
		this.state = 'starting';
		if (!navigator.mediaDevices?.getUserMedia) {
			this.fail('Camera access needs https:// or localhost.');
			return;
		}
		try {
			// Video only (no microphone): no echo between two tabs, and fewer permission prompts.
			this.local = await navigator.mediaDevices.getUserMedia({ video: { width: { ideal: 1280 }, height: { ideal: 720 } }, audio: false });
		} catch (err) {
			this.fail(err instanceof DOMException && err.name === 'NotAllowedError' ? 'Camera permission denied.' : 'No camera available.');
			return;
		}
		// If the user stops sharing from the browser's own "stop sharing" control.
		this.local.getVideoTracks()[0]?.addEventListener('ended', () => this.stopBroadcast());
		this.broadcasting = true;
		this.stream = this.local;
		this.state = 'live';
		connection.send({ type: 'rtc-broadcast', on: true });
	}

	stopBroadcast() {
		if (!this.broadcasting) return;
		this.broadcasting = false;
		this.local?.getTracks().forEach((t) => t.stop());
		this.local = null;
		this.stream = null;
		for (const key of [...this.peers.keys()]) this.closePeer(key);
		this.state = 'idle';
		connection.send({ type: 'rtc-broadcast', on: false });
	}

	/** Builds a connection to one viewer and sends it an offer. */
	private async offerTo(viewerId: string) {
		if (!this.local) return;
		this.closePeer(viewerId);
		const pc = this.newPeer(viewerId, viewerId);
		for (const track of this.local.getTracks()) pc.addTrack(track, this.local);
		const offer = await pc.createOffer();
		await pc.setLocalDescription(offer);
		this.signal(viewerId, { kind: 'offer', sdp: offer.sdp ?? '' });
	}

	// --- Viewer ------------------------------------------------------------------------------------------------
	/** Start (or restart) watching the broadcaster, if any. Safe to call repeatedly. */
	startWatching() {
		if (this.broadcasting) return;
		this.watching = true;
		if (!this.broadcasterId) {
			this.state = 'idle';
			return;
		}
		if (this.peers.has('broadcaster')) return;
		this.state = 'connecting';
		this.error = '';
		this.sendWatch();
	}

	stopWatching() {
		this.watching = false;
		if (!this.broadcasting) {
			this.closePeer('broadcaster');
			this.stream = null;
			this.state = 'idle';
		}
	}

	private sendWatch() {
		if (this.broadcasterId) this.signal(this.broadcasterId, { kind: 'watch' });
	}

	private viewerPeer(broadcasterId: string): RTCPeerConnection {
		this.closePeer('broadcaster');
		return this.newPeer('broadcaster', broadcasterId);
	}

	// --- Shared ------------------------------------------------------------------------------------------------
	/** `key` indexes this.peers; `remoteId` is the socket id on the other end (ICE candidates are sent there). */
	private newPeer(key: string, remoteId: string): RTCPeerConnection {
		const pc = new RTCPeerConnection({ iceServers: ICE_SERVERS });
		this.peers.set(key, pc);
		pc.onicecandidate = (e) => {
			if (e.candidate) this.signal(remoteId, { kind: 'ice', candidate: e.candidate.toJSON() as { candidate: string; sdpMid?: string | null; sdpMLineIndex?: number | null } });
		};
		if (!this.broadcasting) {
			pc.ontrack = (e) => {
				this.stream = e.streams[0] ?? new MediaStream([e.track]);
			};
			pc.onconnectionstatechange = () => {
				if (pc.connectionState === 'connected') this.state = 'live';
				else if (pc.connectionState === 'failed') this.fail('Could not connect (network blocks peer-to-peer).');
				else if (pc.connectionState === 'disconnected' || pc.connectionState === 'closed') {
					if (this.peers.get(key) === pc) this.state = this.watching && this.broadcasterId ? 'connecting' : 'idle';
				}
			};
		}
		return pc;
	}

	private closePeer(key: string) {
		const pc = this.peers.get(key);
		if (!pc) return;
		pc.onicecandidate = pc.ontrack = pc.onconnectionstatechange = null;
		pc.close();
		this.peers.delete(key);
	}

	private signal(to: string, data: RtcSignal) {
		connection.send({ type: 'rtc-signal', to, data });
	}

	private fail(message: string) {
		this.error = message;
		this.state = 'error';
	}

	/** The socket reconnected (new peer id, all sessions gone): reset everything. */
	reset() {
		this.stopBroadcast();
		for (const key of [...this.peers.keys()]) this.closePeer(key);
		this.stream = null;
		this.broadcasterId = null;
		this.state = 'idle';
	}
}

export const rtc = new Rtc();
