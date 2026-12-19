import booleanPointInPolygon from '@turf/boolean-point-in-polygon';
import { point, polygon } from '@turf/helpers';

// GeoJSON coordinates are [lon, lat]. Slightly irregular box over the KSLC approach corridor.
const ring: [number, number][] = [
	[-112.05, 40.72],
	[-111.99, 40.7],
	[-111.94, 40.74],
	[-111.93, 40.83],
	[-111.97, 40.9],
	[-112.03, 40.88],
	[-112.06, 40.8],
	[-112.05, 40.72]
];

export const ZONE_NAME = 'Zone A – SLC Approach';

export const zoneFeature = polygon([ring], { name: ZONE_NAME });

export function isInZone(lat: number, lon: number): boolean {
	return booleanPointInPolygon(point([lon, lat]), zoneFeature);
}

export const CENTER = { lat: 40.7608, lon: -111.891, radiusNm: 40 };

/** The rule the server alerts on: airborne (not reporting "ground") and inside the zone. */
export function isTrackInZone(t: { lat: number; lon: number; altFt: number | null }): boolean {
	return t.altFt !== null && isInZone(t.lat, t.lon);
}
