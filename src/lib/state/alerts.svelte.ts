import type { Alert } from '#lib/shared/types.js';

class AlertStore {
	/** Newest first. */
	list = $state.raw<Alert[]>([]);

	/** Dismissed alerts sink to the bottom; otherwise newest first. */
	sorted = $derived(
		[...this.list].sort(
			(a, b) =>
				Number(a.status === 'dismissed') - Number(b.status === 'dismissed') ||
				b.createdAt - a.createdAt
		)
	);

	setAll(alerts: Alert[]) {
		this.list = [...alerts].sort((a, b) => b.createdAt - a.createdAt);
	}

	add(alert: Alert) {
		if (this.list.some((a) => a.id === alert.id)) return;
		this.list = [alert, ...this.list];
	}

	update(alert: Alert) {
		this.list = this.list.map((a) => (a.id === alert.id ? alert : a));
	}

	get(id: string) {
		return this.list.find((a) => a.id === id);
	}
}

export const alerts = new AlertStore();
