import type { Alert, AlertAction } from '#lib/shared/types.js';

export interface LocalLogEntry {
	at: number;
	alertId: string;
	callsign: string;
	action: AlertAction;
}

const KEY = 'skywatch-local-log';

/** Actions taken in THIS browser, persisted in localStorage (separate from the shared server history). */
class LocalLog {
	entries = $state<LocalLogEntry[]>([]);

	constructor() {
		try {
			this.entries = JSON.parse(localStorage.getItem(KEY) ?? '[]');
		} catch {
			this.entries = [];
		}
	}

	record(alert: Alert, action: AlertAction) {
		this.entries = [...this.entries, { at: Date.now(), alertId: alert.id, callsign: alert.callsign, action }].slice(-500);
		try {
			localStorage.setItem(KEY, JSON.stringify(this.entries));
		} catch {
			/* storage full / unavailable */
		}
	}

	toCsv(): string {
		const rows = this.entries.map((e) =>
			[new Date(e.at).toISOString(), e.alertId, JSON.stringify(e.callsign), e.action].join(',')
		);
		return ['time,alert_id,callsign,action', ...rows].join('\n');
	}

	exportCsv() {
		const url = URL.createObjectURL(new Blob([this.toCsv()], { type: 'text/csv' }));
		const a = document.createElement('a');
		a.href = url;
		a.download = `skywatch-log-${new Date().toISOString().slice(0, 19)}.csv`;
		a.click();
		URL.revokeObjectURL(url);
	}
}

export const localLog = new LocalLog();
