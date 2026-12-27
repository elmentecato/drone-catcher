<script lang="ts">
	import * as maplibregl from 'maplibre-gl';
	import 'maplibre-gl/dist/maplibre-gl.css';
	// MapLibre parses tiles in a Web Worker and, by default, looks for the worker script next to
	// its own file. Once Vite bundles the app that file isn't there, so we import it with `?url`
	// (Vite copies it into the build and gives us its final URL) and tell MapLibre where it is.
	import maplibreWorkerUrl from 'maplibre-gl/dist/maplibre-gl-worker.mjs?url';
	maplibregl.setWorkerUrl(maplibreWorkerUrl);
	import { onMount, untrack } from 'svelte';
	import { tracks } from '#lib/state/tracks.svelte.js';
	import { selection } from '#lib/state/selection.svelte.js';
	import { addSprites, droneVariant, spriteDataUrl, spriteFor } from '#lib/map/sprites.js';
	import { loadArcadeStyle } from '#lib/map/arcade-style.js';
	import { CENTER, ZONE_NAME, isTrackInZone, zoneFeature } from '#lib/shared/zone.js';
	import { goToArea } from '#lib/map/set-area.js';
	import { ui } from '#lib/state/ui.svelte.js';

	let container: HTMLDivElement;
	let map: maplibregl.Map | undefined;
	let ready = $state(false);
	let popup: maplibregl.Popup | undefined;

	const STYLE = 'https://tiles.openfreemap.org/styles/dark';

	function trackGeoJSON(): GeoJSON.FeatureCollection {
		const sel = selection.selectedTrackId;
		return {
			type: 'FeatureCollection',
			features: tracks.list.map((t) => ({
				type: 'Feature',
				geometry: { type: 'Point', coordinates: [t.lon, t.lat] },
				properties: {
					id: t.id,
					kind: t.kind,
					variant: droneVariant(t.id), // stable saucer color per id
					heading: t.heading ?? 0,
					inZone: isTrackInZone(t),
					selected: t.id === sel,
					label: `${t.callsign}\n${t.altFt === null ? 'GND' : `${Math.round(t.altFt).toLocaleString()} ft`}`
				}
			}))
		};
	}

	function showPopup(id: string) {
		const t = tracks.byId.get(id);
		if (!t || !map) return;
		popup?.remove();
		// Build DOM with textContent (never innerHTML) so callsigns from the feed can't inject markup.
		const el = document.createElement('div');
		el.className = 'flex items-start gap-2 text-xs leading-5';
		const img = document.createElement('img');
		img.src = spriteDataUrl(spriteFor(t.kind, isTrackInZone(t), t.id));
		img.alt = t.kind;
		img.className = 'sprite mt-1 w-8';
		const text = document.createElement('div');
		const title = document.createElement('strong');
		title.className = 'font-arcade text-[10px]';
		title.textContent = t.callsign;
		text.append(title, document.createElement('br'));
		text.append(
			`${t.type || '?'} ${t.registration}`,
			document.createElement('br'),
			`Alt ${t.altFt === null ? 'GND' : Math.round(t.altFt)} ft · ${t.speedKt === null ? '?' : Math.round(t.speedKt)} kt · hdg ${t.heading === null ? '?' : Math.round(t.heading)}°`
		);
		el.append(img, text);
		popup = new maplibregl.Popup({ closeButton: true, offset: 12 })
			.setLngLat([t.lon, t.lat])
			.setDOMContent(el)
			.addTo(map);
	}

	onMount(() => {
		let destroyed = false;
		// onMount callbacks must return the cleanup synchronously, so the async style load runs in a helper.
		(async () => {
			// The arcade style is the OpenFreeMap style recolored in code (see arcade-style.ts).
			const style = await loadArcadeStyle(STYLE);
			if (destroyed) return;
			init(style);
		})();
		return () => {
			destroyed = true;
			popup?.remove();
			map?.remove();
			map = undefined;
			ready = false;
		};
	});

	function init(style: Awaited<ReturnType<typeof loadArcadeStyle>>) {
		map = new maplibregl.Map({
			container,
			style,
			center: [CENTER.lon, CENTER.lat],
			zoom: 9.3
		});
		map.addControl(new maplibregl.NavigationControl({ showCompass: false }), 'top-left');

		map.on('load', () => {
			const m = map!;
			addSprites(m); // pixel-art ships and saucers (see sprites.ts)

			// MapLibre concepts: a *source* holds data; a *layer* says how to draw a source.
			m.addSource('zone', { type: 'geojson', data: zoneFeature });
			m.addLayer({ id: 'zone-fill', type: 'fill', source: 'zone', paint: { 'fill-color': '#ff5a1f', 'fill-opacity': 0.06 } });
			m.addLayer({ id: 'zone-line', type: 'line', source: 'zone', paint: { 'line-color': '#ff5a1f', 'line-width': 2, 'line-dasharray': [3, 2] } });
			m.addLayer({
				id: 'zone-label',
				type: 'symbol',
				source: 'zone',
				layout: { 'text-field': ZONE_NAME, 'text-size': 11, 'text-font': ['Noto Sans Regular'] },
				paint: { 'text-color': '#ff5a1f', 'text-halo-color': '#000', 'text-halo-width': 1 }
			});

			// Tracks source: re-filled with setData on each snapshot (see the $effect below).
			m.addSource('tracks', { type: 'geojson', data: trackGeoJSON() });
			m.addLayer({
				id: 'track-selected-ring',
				type: 'circle',
				source: 'tracks',
				filter: ['==', ['get', 'selected'], true],
				paint: { 'circle-radius': 18, 'circle-color': 'rgba(0,0,0,0)', 'circle-stroke-color': '#f0f0f0', 'circle-stroke-width': 2.5 }
			});
			m.addLayer({
				id: 'tracks',
				type: 'symbol',
				source: 'tracks',
				layout: {
					// Data-driven: the sprite name is computed per feature from its properties.
					'icon-image': [
						'case',
						['==', ['get', 'kind'], 'drone'],
						['case', ['get', 'inZone'], 'drone-alert', ['get', 'variant']],
						['case', ['get', 'inZone'], 'ship-alert', 'ship']
					],
					'icon-size': 1,
					// Ship sprites point east, so rotate by heading - 90. Saucers don't rotate.
					'icon-rotate': ['case', ['==', ['get', 'kind'], 'drone'], 0, ['-', ['get', 'heading'], 90]],
					'icon-rotation-alignment': 'map',
					'icon-allow-overlap': true,
					'text-field': ['get', 'label'],
					'text-font': ['Noto Sans Regular'],
					'text-size': 10,
					'text-offset': [0, 1.4],
					'text-anchor': 'top',
					'text-optional': true
				},
				paint: {
					'text-color': ['case', ['get', 'inZone'], '#f2dc4a', ['==', ['get', 'kind'], 'drone'], '#5f9a5f', '#f0f0f0'],
					'text-halo-color': '#000',
					'text-halo-width': 1
				}
			});

			m.on('click', 'tracks', (e) => {
				const id = e.features?.[0]?.properties?.id as string | undefined;
				if (!id || ui.pickingArea) return; // while choosing an area, a click is never a track selection
				selection.selectedTrackId = id;
				showPopup(id);
			});
			// "SET AREA" mode: the next click anywhere on the map chooses the new area's center.
			m.on('click', (e) => {
				if (!ui.pickingArea) return;
				ui.pickingArea = false;
				goToArea(e.lngLat.lat, e.lngLat.lng);
			});
			m.on('mouseenter', 'tracks', () => (m.getCanvas().style.cursor = 'pointer'));
			m.on('mouseleave', 'tracks', () => (m.getCanvas().style.cursor = ''));
			ready = true;
		});
	}

	// Effects re-run whenever the reactive values they read change.
	$effect(() => {
		if (!ready) return;
		const data = trackGeoJSON(); // reads tracks.list + selectedTrackId
		(map!.getSource('tracks') as maplibregl.GeoJSONSource).setData(data);
	});

	// Follow mode: ease the camera to the followed track on every update.
	$effect(() => {
		const id = selection.followTrackId;
		void tracks.lastUpdate;
		if (!ready || !id) return;
		const t = untrack(() => tracks.byId.get(id));
		if (t) map!.easeTo({ center: [t.lon, t.lat], duration: 800 });
	});

	// Explicit selection (e.g. from an alert card): fly to it and open the popup.
	$effect(() => {
		void selection.focusTick;
		const id = untrack(() => selection.selectedTrackId);
		if (!ready || !id) return;
		const t = untrack(() => tracks.byId.get(id));
		if (!t) return;
		map!.flyTo({ center: [t.lon, t.lat], zoom: Math.max(map!.getZoom(), 10.5) });
		showPopup(id);
	});
</script>

<div bind:this={container} class="size-full"></div>
