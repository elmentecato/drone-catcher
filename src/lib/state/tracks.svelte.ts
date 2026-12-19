import type { DataSource, Snapshot, Track } from '#lib/shared/types.js';
import { isTrackInZone } from '#lib/shared/zone.js';

class TrackStore {
	// $state.raw: only reassignment is tracked (no deep proxying) - right for a big Map we replace each tick.
	byId = $state.raw(new Map<string, Track>());
	source = $state<DataSource | null>(null);
	lastUpdate = $state<number | null>(null);

	// $derived values recompute automatically when what they read changes.
	list = $derived([...this.byId.values()]);
	count = $derived(this.byId.size);
	droneCount = $derived(this.list.filter((t) => t.kind === 'drone').length);
	inZoneCount = $derived(this.list.filter((t) => isTrackInZone(t)).length);

	apply(s: Snapshot) {
		this.byId = new Map(s.tracks.map((t) => [t.id, t]));
		this.source = s.source;
		this.lastUpdate = s.ts;
	}
}

export const tracks = new TrackStore();
