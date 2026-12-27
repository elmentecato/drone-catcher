// Layout state shared by the page, header and drawer.
// "compact" = small screen OR the user pressed the map's full-screen button. In compact mode only the
// header and the map/globe are shown; the other three panels live in a slide-in drawer.
export type PanelId = 'alerts' | 'events' | 'camera';

const SMALL_QUERY = '(max-width: 1023px)'; // keep in sync with Tailwind's `lg:` breakpoint (64rem)

class UiState {
	small = $state(false);
	fullscreen = $state(false);
	panel = $state<PanelId | null>(null); // which drawer panel is open (only one at a time)
	pickingArea = $state(false); // true while the next map/globe click chooses a new watch-area center

	get compact() {
		return this.small || this.fullscreen;
	}

	toggleFullscreen() {
		this.fullscreen = !this.fullscreen;
		if (!this.compact) this.panel = null;
	}

	// Clicking the open tab again closes it; clicking another tab swaps the content.
	togglePanel(id: PanelId) {
		this.panel = this.panel === id ? null : id;
	}

	// Call once from onMount; returns a cleanup function.
	watchViewport() {
		const mq = window.matchMedia(SMALL_QUERY);
		const sync = () => {
			this.small = mq.matches;
			if (!this.compact) this.panel = null;
		};
		sync();
		mq.addEventListener('change', sync);
		return () => mq.removeEventListener('change', sync);
	}
}

export const ui = new UiState();
