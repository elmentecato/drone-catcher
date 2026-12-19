import type { ClientMessage, ServerMessage } from '#lib/shared/types.js';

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
		this.open();
	}

	stop() {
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
		const ws = new WebSocket(`${proto}://${location.host}/ws`);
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
