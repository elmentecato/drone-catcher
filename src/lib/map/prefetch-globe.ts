// Downloads the 3D globe's code (Cesium, about 1 MB compressed) in the background, so the first click on
// "3D GLOBE" feels instant. The specifiers must match GlobeView.svelte exactly: the browser then
// reuses the same module instead of fetching it again.
let started = false;

export function prefetchGlobe() {
	if (started) return;
	// Respect the browser's "data saver" setting.
	const conn = (navigator as Navigator & { connection?: { saveData?: boolean } }).connection;
	if (conn?.saveData) return;
	started = true;

	const load = () => {
		void import('cesium');
		void import('cesium/Build/Cesium/Widgets/widgets.css');
	};
	// Wait until the browser is idle (and a few seconds after load) so the 2D map and the first
	// data snapshot are never slowed down. Safari has no requestIdleCallback, so fall back to a timer.
	setTimeout(() => {
		if ('requestIdleCallback' in window) requestIdleCallback(load, { timeout: 5000 });
		else load();
	}, 3000);
}
