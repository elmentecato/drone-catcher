// Fetches the OpenFreeMap style JSON and recolors it in code to an arcade look.
// A MapLibre style is plain JSON: { sources, layers: [{ id, type, source-layer, paint, layout }] }.
// Each layer has a `type` (fill, line, symbol, ...) and only that type's paint/layout properties are
// valid, so every change below is guarded by the layer type (or MapLibre rejects the whole style).

import type { StyleSpecification } from 'maplibre-gl';

const BLUE = '#2541ff';
const GREEN = '#5f9a5f';
const ORANGE = '#ff5a1f';
const WATER = '#020a24';

type AnyLayer = Record<string, any> & { id: string; type: string };

const has = (l: AnyLayer, ...needles: string[]) => needles.some((n) => l.id.includes(n) || l['source-layer'] === n);

function hide(l: AnyLayer) {
	l.layout = { ...l.layout, visibility: 'none' };
}

const dotted = (width: number, color = ORANGE) => ({
	'line-color': color,
	'line-width': width,
	'line-dasharray': [1, 2],
	'line-opacity': 0.9
});

function restyle(l: AnyLayer) {
	switch (l.type) {
		case 'background':
			l.paint = { 'background-color': '#000000' };
			break;

		case 'fill':
			if (l.id === 'water') l.paint = { 'fill-color': WATER };
			else hide(l); // landuse, landcover, parks, buildings, aeroway areas, pier areas
			break;

		case 'line': {
			if (has(l, 'boundary', 'waterway')) {
				l.paint = dotted(1.2); // borders and waterway outlines: dotted orange
			} else if (has(l, 'casing', 'subtle', 'railway', 'pier', 'taxiway', 'runway')) {
				hide(l); // casings/rails/etc. would just add clutter
			} else if (has(l, 'motorway', 'major')) {
				l.paint = { 'line-color': BLUE, 'line-opacity': 0.5, 'line-width': ['interpolate', ['linear'], ['zoom'], 6, 0.4, 12, 1.2] };
			} else if (has(l, 'highway')) {
				l.paint = { 'line-color': GREEN, 'line-opacity': 0.35, 'line-width': ['interpolate', ['linear'], ['zoom'], 8, 0.2, 14, 0.8] };
			} else {
				hide(l);
			}
			break;
		}

		case 'symbol': {
			// Keep only city/town style place names; everything else (POIs, roads, water, minor places) goes.
			const keep = ['place_city', 'place_city_large', 'place_town', 'place_village'].includes(l.id);
			if (!keep) {
				hide(l);
				break;
			}
			// text-font stays whatever the style already uses (those glyph files exist on the server).
			l.layout = { ...l.layout, 'text-size': 11, 'text-transform': 'uppercase' };
			l.paint = { 'text-color': GREEN, 'text-halo-color': '#000000', 'text-halo-width': 1.5 };
			break;
		}
	}
}

export async function loadArcadeStyle(url: string): Promise<StyleSpecification> {
	const style = (await (await fetch(url)).json()) as StyleSpecification;
	const layers = style.layers as AnyLayer[];
	layers.forEach(restyle);

	// Coastlines: the water polygon's edge, drawn as a dotted orange line just above the water fill.
	const water = layers.find((l) => l.id === 'water' && l.type === 'fill');
	if (water) {
		const i = layers.indexOf(water);
		layers.splice(i + 1, 0, {
			id: 'arcade-coastline',
			type: 'line',
			source: water.source,
			'source-layer': water['source-layer'],
			paint: dotted(1.2)
		});
	}
	return style;
}
