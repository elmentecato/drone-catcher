class Selection {
	selectedTrackId = $state<string | null>(null);
	/** When set, the map camera follows this track on every update. */
	followTrackId = $state<string | null>(null);
	/** Bumped on each explicit select so the map re-flies even to the same track. */
	focusTick = $state(0);

	select(id: string | null) {
		this.selectedTrackId = id;
		this.focusTick++;
	}
	follow(id: string | null) {
		this.followTrackId = id;
	}
}

export const selection = new Selection();
