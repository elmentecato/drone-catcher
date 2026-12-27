import { areaFromParams, areaQuery } from '#lib/shared/area.js';

/**
 * Switches the app to a watch area centered on lat/lon by reloading the page with ?lat=..&lon=..
 * (or no query for the default area, SLC). A reload is the simplest way to reset everything that belongs
 * to the old area: the map, the globe, the alert list and the WebSocket (which joins the new area's room).
 */
export function goToArea(lat: number, lon: number) {
	const area = areaFromParams(new URLSearchParams({ lat: String(lat), lon: String(lon) }));
	location.assign(location.pathname + areaQuery(area));
}
