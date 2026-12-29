import { toast } from 'svelte-sonner';
import type { Alert, AlertAction, ServerMessage } from '#lib/shared/types.js';
import { alerts } from './alerts.svelte';
import { connection } from './connection.svelte';
import { rtc } from './rtc.svelte';
import { localLog } from './eventlog.svelte';
import { selection } from './selection.svelte';
import { tracks } from './tracks.svelte';

/** Routes server messages into the stores. */
function handle(msg: ServerMessage) {
	switch (msg.type) {
		case 'init':
			// A (re)connection gets a new peer id, so any webcam session from the old socket is gone.
			rtc.reset();
			rtc.onInit(msg.peerId, msg.broadcasterId);
			alerts.setAll(msg.alerts);
			if (msg.snapshot) tracks.apply(msg.snapshot);
			break;
		case 'snapshot':
			tracks.apply(msg);
			break;
		case 'alert':
			alerts.add(msg.alert);
			toast.warning(`Zone entry: ${msg.alert.callsign}${msg.alert.trackKind === 'drone' ? ' (drone)' : ''}`, {
				action: { label: 'Review', onClick: () => selection.select(msg.alert.trackId) }
			});
			break;
		case 'alert-update':
			alerts.update(msg.alert);
			break;
		case 'rtc-broadcaster':
			rtc.onBroadcaster(msg.id);
			break;
		case 'rtc-signal':
			void rtc.onSignal(msg.from, msg.data);
			break;
	}
}

export const startHub = () => connection.start(handle);
export const stopHub = () => connection.stop();

/** Operator action on an alert: send to server, record locally. */
export function act(alert: Alert, action: AlertAction) {
	if (action === 'track') {
		selection.select(alert.trackId);
		selection.follow(alert.trackId);
	}
	if (connection.send({ type: 'action', alertId: alert.id, action })) {
		localLog.record(alert, action);
	} else {
		toast.error('Not connected - action not sent');
	}
}
