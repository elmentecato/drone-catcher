import type { ClientMessage, ServerMessage } from '#lib/shared/types.js';
import { area } from '#lib/shared/zone.js';

export type ConnectionStatus = 'connecting' | 'open' | 'closed';

/**
 * WebSocket client with auto-reconnect (exponential backoff, capped at 15 s).
 * `$state` makes a class field reactive: components reading `connection.status` re-render
 * when it changes. Runes in classes only work in `.svelte.ts` files.
 */
class Connection {
	status = $state<ConnectionStatus>('closed');
	private ws: WebSocket | null = null;
	private attempt = 0;
	private timer: ReturnType<typeof setTimeout> | undefined;
	private onMessage: ((msg: ServerMessage) => void) | null = null;
	private stopped = true;

	start(onMessage: (msg: ServerMessage) => void) {
		this.onMessage = onMessage;
		this.stopped = false;
		document.addEventListener('visibilitychange', this.onVisibility);
		this.open();
	}

	// Tell the server when this tab is hidden/shown: it pauses upstream polling while every viewer is hidden.
	private onVisibility = () => {
		this.send({ type: 'visibility', visible: !document.hidden });
	};

	stop() {
		document.removeEventListener('visibilitychange', this.onVisibility);
		this.stopped = true;
		clearTimeout(this.timer);
		this.ws?.close();
		this.ws = null;
		this.status = 'closed';
	}

	send(msg: ClientMessage): boolean {
		if (this.ws?.readyState !== WebSocket.OPEN) return false;
		this.ws.send(JSON.stringify(msg));
		return true;
	}

	private open() {
		this.status = 'connecting';
		const proto = location.protocol === 'https:' ? 'wss' : 'ws';
		// The URL carries the watch area (the Worker picks the Durable Object for it) and, for a tab that
		// connects while hidden, ?hidden=1 so the server never polls for it.
		const q = new URLSearchParams();
		if (!area.isDefault) {
			q.set('lat', area.lat.toFixed(2));
			q.set('lon', area.lon.toFixed(2));
		}
		if (document.hidden) q.set('hidden', '1');
		const qs = q.toString();
		const ws = new WebSocket(`${proto}://${location.host}/ws${qs ? `?${qs}` : ''}`);
		this.ws = ws;
		ws.onopen = () => {
			this.attempt = 0;
			this.status = 'open';
		};
		ws.onmessage = (e) => {
			try {
				this.onMessage?.(JSON.parse(e.data) as ServerMessage);
			} catch (err) {
				console.error('bad message', err);
			}
		};
		ws.onclose = () => {
			if (this.ws !== ws) return;
			this.status = 'closed';
			if (this.stopped) return;
			const delay = Math.min(15_000, 500 * 2 ** this.attempt++);
			this.timer = setTimeout(() => this.open(), delay);
		};
		ws.onerror = () => ws.close();
	}
}

export const connection = new Connection();
