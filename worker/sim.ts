import { DEFAULT_AREA, type Area } from '../src/lib/shared/area';
import type { Track } from '../src/lib/shared/types';

// All coordinates below are written around Salt Lake City's watch zone (DEFAULT_AREA.zoneCenter).
// shift() moves a point so the same pattern is arranged around any other area's zone center,
// keeping ground distances (a degree of longitude is shorter the further from the equator).
function shift(area: Area, lat: number, lon: number): [number, number] {
	const ref = DEFAULT_AREA.zoneCenter;
	const scale = Math.cos((ref.lat * Math.PI) / 180) / Math.cos((area.zoneCenter.lat * Math.PI) / 180);
	return [area.zoneCenter.lat + (lat - ref.lat), area.zoneCenter.lon + (lon - ref.lon) * scale];
}
function lonScale(area: Area): number {
	return Math.cos((DEFAULT_AREA.zoneCenter.lat * Math.PI) / 180) / Math.cos((area.zoneCenter.lat * Math.PI) / 180);
}

// Synthetic traffic used when the live API is unavailable or near its rate limit.
// Position is a pure function of time: each aircraft ping-pongs along a fixed segment,
// so motion is smooth and deterministic, and some segments cross the watch zone.

interface Leg {
	callsign: string;
	type: string;
	from: [number, number]; // [lat, lon]
	to: [number, number];
	altFt: number;
	speedKt: number;
}

const LEGS: Leg[] = [
	{ callsign: 'SIM101', type: 'B738', from: [40.95, -111.99], to: [40.65, -112.0], altFt: 7500, speedKt: 160 },
	{ callsign: 'SIM102', type: 'A320', from: [40.62, -111.95], to: [40.95, -112.02], altFt: 8200, speedKt: 170 },
	{ callsign: 'SIM103', type: 'C172', from: [40.8, -112.2], to: [40.8, -111.8], altFt: 6500, speedKt: 105 },
	{ callsign: 'SIM104', type: 'E75L', from: [40.9, -111.7], to: [40.7, -112.1], altFt: 9000, speedKt: 190 },
	{ callsign: 'SIM105', type: 'PC12', from: [40.55, -111.9], to: [40.85, -111.9], altFt: 11000, speedKt: 230 },
	{ callsign: 'SIM106', type: 'R44', from: [40.76, -111.75], to: [40.78, -112.05], altFt: 5200, speedKt: 90 },
	{ callsign: 'SIM107', type: 'B739', from: [41.05, -111.6], to: [40.6, -112.1], altFt: 15000, speedKt: 320 },
	{ callsign: 'SIM108', type: 'SR22', from: [40.5, -111.6], to: [40.5, -112.2], altFt: 8500, speedKt: 150 },
	{ callsign: 'SIM109', type: 'BE20', from: [40.95, -111.5], to: [40.6, -111.6], altFt: 12000, speedKt: 260 },
	{ callsign: 'SIM110', type: 'H60', from: [40.7, -112.1], to: [40.9, -111.95], altFt: 4800, speedKt: 110 },
	{ callsign: 'SIM111', type: 'CRJ9', from: [41.0, -112.1], to: [40.7, -111.97], altFt: 10500, speedKt: 250 },
	{ callsign: 'SIM112', type: 'C208', from: [40.65, -111.7], to: [40.85, -111.4], altFt: 9500, speedKt: 160 }
];

const PERIOD_MS = 240_000; // one leg end-to-end in ~4 min (visually obvious, not physically exact)

export function simulatedTracks(now: number, area: Area = DEFAULT_AREA): Track[] {
	return LEGS.map((legBase, i) => {
		const leg = { ...legBase, from: shift(area, ...legBase.from), to: shift(area, ...legBase.to) };
		// Triangle wave 0..1..0, phase-shifted per aircraft.
		const phase = ((now / PERIOD_MS + i * 0.173) % 2 + 2) % 2;
		const forward = phase < 1;
		const f = forward ? phase : 2 - phase;
		const lat = leg.from[0] + (leg.to[0] - leg.from[0]) * f;
		const lon = leg.from[1] + (leg.to[1] - leg.from[1]) * f;
		const dLat = leg.to[0] - leg.from[0];
		const dLon = (leg.to[1] - leg.from[1]) * Math.cos((lat * Math.PI) / 180);
		let heading = (Math.atan2(dLon, dLat) * 180) / Math.PI;
		if (!forward) heading += 180;
		return {
			kind: 'aircraft',
			id: `sim${i.toString().padStart(3, '0')}`,
			callsign: leg.callsign,
			registration: `N${100 + i}SW`,
			type: leg.type,
			lat,
			lon,
			altFt: leg.altFt,
			speedKt: leg.speedKt,
			heading: (heading + 360) % 360,
			updatedAt: now
		};
	});
}

// --- Simulated drones -------------------------------------------------------------------
// Stateless: position = f(clock). Each drone follows a Lissajous curve
//   lat = cLat + aLat * sin(wLat * t + pLat),  lon = cLon + aLon * sin(wLon * t + pLon)
// The curves are centered near the watch zone (~40.80, -112.00) and big enough to leave it.

interface DroneCurve {
	cLat: number;
	cLon: number;
	aLat: number; // amplitude in degrees
	aLon: number;
	wLat: number; // angular speed in rad/s
	wLon: number;
	pLat: number; // phase in rad
	pLon: number;
	altFt: number;
	speedKt: number;
}

const DRONES: DroneCurve[] = [
	{ cLat: 40.8, cLon: -112.0, aLat: 0.08, aLon: 0.07, wLat: 0.0042, wLon: 0.0042, pLat: 0, pLon: Math.PI / 2, altFt: 220, speedKt: 28 }, // circle
	{ cLat: 40.8, cLon: -112.0, aLat: 0.08, aLon: 0.12, wLat: 0.0056, wLon: 0.0028, pLat: 1, pLon: 0, altFt: 310, speedKt: 24 }, // figure-eight
	{ cLat: 40.78, cLon: -111.97, aLat: 0.12, aLon: 0.07, wLat: 0.0033, wLon: 0.005, pLat: 2, pLon: 0.5, altFt: 180, speedKt: 18 },
	{ cLat: 40.82, cLon: -112.03, aLat: 0.07, aLon: 0.1, wLat: 0.0048, wLon: 0.0036, pLat: 4, pLon: 1.5, altFt: 380, speedKt: 33 },
	{ cLat: 40.76, cLon: -112.0, aLat: 0.1, aLon: 0.1, wLat: 0.0025, wLon: 0.0037, pLat: 5, pLon: 3, altFt: 260, speedKt: 21 }
];

function dronePos(d: DroneCurve, tSec: number): [number, number] {
	return [d.cLat + d.aLat * Math.sin(d.wLat * tSec + d.pLat), d.cLon + d.aLon * Math.sin(d.wLon * tSec + d.pLon)];
}

export function simulatedDrones(now: number, area: Area = DEFAULT_AREA): Track[] {
	const t = now / 1000;
	const k = lonScale(area);
	return DRONES.map((base, i) => {
		const [cLat, cLon] = shift(area, base.cLat, base.cLon);
		const d = { ...base, cLat, cLon, aLon: base.aLon * k };
		const [lat, lon] = dronePos(d, t);
		// Heading = direction of motion, from a position a moment ahead.
		const [lat2, lon2] = dronePos(d, t + 1);
		const dLon = (lon2 - lon) * Math.cos((lat * Math.PI) / 180);
		const heading = ((Math.atan2(dLon, lat2 - lat) * 180) / Math.PI + 360) % 360;
		const n = i + 1;
		return {
			id: `sim-uas-${n}`,
			kind: 'drone',
			callsign: `UAS-${String(n).padStart(2, '0')}`,
			registration: '',
			type: 'UAS',
			lat,
			lon,
			altFt: d.altFt + 20 * Math.sin(t / 40 + i), // gentle bobbing within 150-400 ft
			speedKt: d.speedKt,
			heading,
			updatedAt: now
		};
	});
}
