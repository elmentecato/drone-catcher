import { areaFromParams, isInArea, isTrackInArea } from './area';

// The area this browser page is showing, chosen by the page address (?lat=..&lon=..; none = Salt Lake City).
// Changing the area reloads the page with a new address, so this is fixed for the page's lifetime and the
// rest of the app can keep importing plain constants. (The Worker does not use this file: each Durable Object
// builds its own area, see worker/track-hub.ts.)
export const area = areaFromParams(new URLSearchParams((globalThis as { location?: { search: string } }).location?.search ?? ''));

export const ZONE_NAME = area.zoneName;
export const zoneFeature = area.zone;
export const CENTER = { lat: area.lat, lon: area.lon, radiusNm: area.radiusNm };

export function isInZone(lat: number, lon: number): boolean {
	return isInArea(area, lat, lon);
}

/** The rule the server alerts on: airborne (not reporting "ground") and inside the zone. */
export function isTrackInZone(t: { lat: number; lon: number; altFt: number | null }): boolean {
	return isTrackInArea(area, t);
}
