import booleanPointInPolygon from '@turf/boolean-point-in-polygon';
import { point, polygon } from '@turf/helpers';
import type { Feature, Polygon } from 'geojson';

// An "area" = where we ask adsb.lol for aircraft (a circle: center + radius) plus the watch zone inside it
// (a polygon that raises alerts). This file is pure (no browser or Worker APIs), so the page and the
// Durable Object build the exact same area from the same two numbers: the center's latitude and longitude.
//
// The page address carries the choice: /?lat=39.86&lon=-104.67. No parameters means the default area (SLC).

export interface Area {
	/** Stable id for a room: the center rounded to 2 decimals (~1 km). */
	key: string;
	isDefault: boolean;
	/** Center of the data circle sent to adsb.lol. */
	lat: number;
	lon: number;
	radiusNm: number;
	/** Place name, e.g. "Denver" or "39.86, -104.67". */
	place: string;
	/** Label for the watch zone on the map. */
	zoneName: string;
	/** Rough middle of the watch zone (the simulated traffic is arranged around it). */
	zoneCenter: { lat: number; lon: number };
	zone: Feature<Polygon, { name: string }>;
}

export const DEFAULT_RADIUS_NM = 40; // SLC: the original, wider circle
export const CUSTOM_RADIUS_NM = 25; // custom areas: smaller, because big hubs have hundreds of aircraft
const ZONE_RADIUS_NM = 7; // custom zone = a regular octagon this far (nm) from the center to its corners

export const PRESETS: { name: string; lat: number; lon: number }[] = [
	{ name: 'Salt Lake City', lat: 40.7608, lon: -111.891 },
	{ name: 'Denver', lat: 39.8561, lon: -104.6737 },
	{ name: 'Seattle', lat: 47.4502, lon: -122.3088 },
	{ name: 'Los Angeles', lat: 33.9416, lon: -118.4085 },
	{ name: 'Chicago', lat: 41.9742, lon: -87.9073 },
	{ name: 'New York', lat: 40.6413, lon: -73.7781 },
	{ name: 'Atlanta', lat: 33.6407, lon: -84.4277 },
	{ name: 'London', lat: 51.47, lon: -0.4543 }
];

// --- The default area: an irregular box over the KSLC approach corridor (GeoJSON is [lon, lat]) ---------
const SLC_RING: [number, number][] = [
	[-112.05, 40.72],
	[-111.99, 40.7],
	[-111.94, 40.74],
	[-111.93, 40.83],
	[-111.97, 40.9],
	[-112.03, 40.88],
	[-112.06, 40.8],
	[-112.05, 40.72]
];
const SLC = { lat: 40.7608, lon: -111.891 };
const SLC_ZONE_NAME = 'Zone A – SLC Approach';

export const DEFAULT_AREA: Area = {
	key: 'default',
	isDefault: true,
	lat: SLC.lat,
	lon: SLC.lon,
	radiusNm: DEFAULT_RADIUS_NM,
	place: 'Salt Lake City',
	zoneName: SLC_ZONE_NAME,
	zoneCenter: { lat: 40.8, lon: -111.995 },
	zone: polygon([SLC_RING], { name: SLC_ZONE_NAME })
};

const round2 = (n: number) => Math.round(n * 100) / 100;

/** A custom area centered on lat/lon (clamped to valid values and rounded to 2 decimals). */
export function makeArea(lat: number, lon: number): Area {
	lat = round2(Math.max(-85, Math.min(85, lat)));
	lon = round2(((((lon + 180) % 360) + 360) % 360) - 180);
	const preset = PRESETS.find((p) => Math.abs(p.lat - lat) < 0.06 && Math.abs(p.lon - lon) < 0.06);
	const place = preset?.name ?? `${lat.toFixed(2)}, ${lon.toFixed(2)}`;
	const zoneName = `Zone – ${place}`;
	// Regular octagon: 8 corners, 45 degrees apart. 1 degree of latitude = 60 nm; longitude shrinks by cos(lat).
	const dLat = ZONE_RADIUS_NM / 60;
	const dLon = dLat / Math.cos((lat * Math.PI) / 180);
	const ring: [number, number][] = [];
	for (let i = 0; i < 8; i++) {
		const a = (i * Math.PI) / 4 + Math.PI / 8;
		ring.push([round4(lon + dLon * Math.sin(a)), round4(lat + dLat * Math.cos(a))]);
	}
	ring.push(ring[0]);
	return {
		key: `${lat.toFixed(2)},${lon.toFixed(2)}`,
		isDefault: false,
		lat,
		lon,
		radiusNm: CUSTOM_RADIUS_NM,
		place,
		zoneName,
		zoneCenter: { lat, lon },
		zone: polygon([ring], { name: zoneName })
	};
}
const round4 = (n: number) => Math.round(n * 10000) / 10000;

/** Reads ?lat=..&lon=.. . Missing or invalid values (or the SLC point itself) give the default area. */
export function areaFromParams(params: URLSearchParams): Area {
	const rawLat = params.get('lat');
	const rawLon = params.get('lon');
	if (rawLat === null || rawLon === null || rawLat.trim() === '' || rawLon.trim() === '') return DEFAULT_AREA;
	const lat = Number(rawLat);
	const lon = Number(rawLon);
	if (!Number.isFinite(lat) || !Number.isFinite(lon) || Math.abs(lat) > 90 || Math.abs(lon) > 360) return DEFAULT_AREA;
	const area = makeArea(lat, lon);
	// Picking the SLC preset (or clicking within ~6 km of it) is just the default area.
	return Math.abs(area.lat - SLC.lat) < 0.06 && Math.abs(area.lon - SLC.lon) < 0.06 ? DEFAULT_AREA : area;
}

export function isInArea(area: Area, lat: number, lon: number): boolean {
	return booleanPointInPolygon(point([lon, lat]), area.zone);
}

/** The rule the server alerts on: airborne (not reporting "ground") and inside the zone. */
export function isTrackInArea(area: Area, t: { lat: number; lon: number; altFt: number | null }): boolean {
	return t.altFt !== null && isInArea(area, t.lat, t.lon);
}

/** The page address (query string) that selects this area. */
export function areaQuery(area: Area): string {
	return area.isDefault ? '' : `?lat=${area.lat.toFixed(2)}&lon=${area.lon.toFixed(2)}`;
}
