<script lang="ts">
	import type * as CesiumNS from 'cesium';
	import { onMount, untrack } from 'svelte';
	import { tracks } from '#lib/state/tracks.svelte.js';
	import { selection } from '#lib/state/selection.svelte.js';
	import { spriteDataUrl, spriteFor } from '#lib/map/sprites.js';
	import { CENTER, ZONE_NAME, area, isTrackInZone, zoneFeature } from '#lib/shared/zone.js';
	import { goToArea } from '#lib/map/set-area.js';
	import { ui } from '#lib/state/ui.svelte.js';
	import type { Track } from '#lib/shared/types.js';

	type Cesium = typeof CesiumNS;

	// Optional free Cesium ion token (real terrain). Vite exposes VITE_* vars to client code.
	const ION_TOKEN = import.meta.env.VITE_CESIUM_ION_TOKEN as string | undefined;

	const FT_TO_M = 0.3048;
	const ZONE_TOP_M = 10_000 * FT_TO_M; // 3,048 m
	const MAX_SAMPLES = 20;

	interface Entry {
		entity: CesiumNS.Entity;
		pos: CesiumNS.SampledPositionProperty;
		times: number[]; // epoch ms of the samples we added (so we can drop old ones)
		heading: number;
		kind: Track['kind'];
		inZone: boolean;
		ground: boolean;
		last?: CesiumNS.Cartesian3; // newest known position: shown when the samples are too old to extrapolate
	}

	let container: HTMLDivElement;
	let C: Cesium | undefined;
	let viewer: CesiumNS.Viewer | undefined;
	const entries = new Map<string, Entry>();
	let ready = $state(false);
	let holdTimer: ReturnType<typeof setInterval> | undefined;

	// Popup: an HTML overlay (not a Cesium object) pinned above the picked entity every frame.
	let popupId = $state<string | null>(null);
	let popupEl: HTMLDivElement | undefined = $state();
	const popupTrack = $derived(popupId ? tracks.byId.get(popupId) : undefined);

	const hex = (css: string, alpha = 1) => C!.Color.fromCssColorString(css).withAlpha(alpha);

	function colors(kind: Track['kind'], inZone: boolean) {
		if (inZone) return { main: hex('#f2dc4a'), dim: hex('#f2dc4a', 0.45), label: hex('#f2dc4a') };
		if (kind === 'drone') return { main: hex('#c23a7d'), dim: hex('#c23a7d', 0.4), label: hex('#5f9a5f') };
		return { main: hex('#2541ff'), dim: hex('#2541ff', 0.5), label: hex('#f0f0f0') };
	}

	function labelText(t: Track) {
		return `${t.callsign}\n${t.altFt === null ? 'GND' : `${Math.round(t.altFt).toLocaleString()} ft`}`;
	}

	onMount(() => {
		let destroyed = false;
		(async () => {
			// Cesium is huge, so it is only fetched now, when the 3D view is opened (separate chunk).
			const [cesium] = await Promise.all([
				import('cesium'),
				import('cesium/Build/Cesium/Widgets/widgets.css')
			]);
			if (destroyed) return;
			C = cesium;
			init(cesium);
		})();
		return () => {
			destroyed = true;
			clearInterval(holdTimer);
			entries.clear();
			ready = false;
			if (viewer && !viewer.isDestroyed()) viewer.destroy();
			viewer = undefined;
		};
	});

	function init(c: Cesium) {
		// An ion token unlocks real terrain; without one we never touch ion (flat ellipsoid + OSM tiles).
		if (ION_TOKEN) c.Ion.defaultAccessToken = ION_TOKEN;

		// An ImageryLayer wraps an imagery provider (a tile source) and can be tinted. We darken OSM
		// and shift it toward blue to match the arcade look.
		const osm = new c.ImageryLayer(
			new c.OpenStreetMapImageryProvider({ url: 'https://tile.openstreetmap.org/', credit: '© OpenStreetMap contributors' }),
			{ brightness: 0.35, saturation: 0.3, contrast: 1.2, hue: 3.6 }
		);

		// The Viewer is Cesium's main widget: it owns the canvas, scene, camera and clock.
		const v = new c.Viewer(container, {
			baseLayer: osm, // explicit, so Cesium never asks ion for default imagery
			terrain: ION_TOKEN ? c.Terrain.fromWorldTerrain() : undefined,
			animation: false,
			timeline: false,
			baseLayerPicker: false,
			geocoder: false,
			homeButton: false,
			sceneModePicker: false,
			navigationHelpButton: false,
			fullscreenButton: false,
			infoBox: false,
			selectionIndicator: false,
			requestRenderMode: false // render every frame so entities glide smoothly
		});
		viewer = v;

		// Black space, no sun/moon/atmosphere.
		const scene = v.scene;
		scene.backgroundColor = c.Color.BLACK;
		scene.globe.baseColor = c.Color.BLACK;
		scene.globe.showGroundAtmosphere = false;
		if (scene.skyBox) scene.skyBox.show = false;
		if (scene.sun) scene.sun.show = false;
		if (scene.moon) scene.moon.show = false;
		if (scene.skyAtmosphere) scene.skyAtmosphere.show = false;
		if (ION_TOKEN) scene.globe.depthTestAgainstTerrain = true; // mountains hide things behind them

		// The clock drives time-dependent properties (like SampledPositionProperty): run it in real time.
		v.clock.currentTime = c.JulianDate.now();
		v.clock.clockStep = c.ClockStep.SYSTEM_CLOCK_MULTIPLIER;
		v.clock.multiplier = 1;
		v.clock.shouldAnimate = true;

		// Entities are Cesium's high-level API: an object with optional graphics (billboard, label,
		// polygon, polyline, path...). Cartesian3 is an x/y/z point in Earth-centered meters;
		// Cartesian3.fromDegrees converts lon/lat/height into one.
		addZone(c, v);

		// Initial camera: look at the zone from the south-west (heading 45 = looking north-east),
		// tilted down 35 degrees, 25 km away. lookAt() locks the camera to a point, so release it after.
		const target = c.Cartesian3.fromDegrees(area.zoneCenter.lon, area.zoneCenter.lat, 1500);
		v.camera.lookAt(target, new c.HeadingPitchRange(c.Math.toRadians(45), c.Math.toRadians(-35), 25_000));
		v.camera.lookAtTransform(c.Matrix4.IDENTITY);

		// Remove Cesium's default double-click-to-track; clicks select a track like the 2D map.
		v.screenSpaceEventHandler.removeInputAction(c.ScreenSpaceEventType.LEFT_DOUBLE_CLICK);
		v.screenSpaceEventHandler.setInputAction((e: { position: CesiumNS.Cartesian2 }) => {
			// "SET AREA" mode: the click chooses the new area's center instead of selecting a track.
			if (ui.pickingArea) {
				const hit = v.camera.pickEllipsoid(e.position, v.scene.globe.ellipsoid);
				if (hit) {
					const g = c.Cartographic.fromCartesian(hit);
					ui.pickingArea = false;
					goToArea(c.Math.toDegrees(g.latitude), c.Math.toDegrees(g.longitude));
				}
				return;
			}
			const picked = v.scene.pick(e.position);
			const id = picked?.id instanceof c.Entity ? picked.id.id : undefined;
			if (id && entries.has(id)) {
				selection.selectedTrackId = id;
				popupId = id;
			}
		}, c.ScreenSpaceEventType.LEFT_CLICK);

		// Every frame, move the popup to the entity's current screen position (the camera and entity both move).
		v.scene.postRender.addEventListener(() => {
			if (!popupEl) return;
			const entry = popupId ? entries.get(popupId) : undefined;
			const world = entry?.entity.position?.getValue(v.clock.currentTime);
			const px = world ? c.SceneTransforms.worldToWindowCoordinates(v.scene, world) : undefined;
			if (!px) {
				popupEl.style.visibility = 'hidden';
				return;
			}
			popupEl.style.visibility = 'visible';
			// Centered above the sprite, 18px clear of it.
			popupEl.style.transform = `translate(${Math.round(px.x)}px, ${Math.round(px.y)}px) translate(-50%, calc(-100% - 18px))`;
		});

		// Stale-data guard: a sampled position becomes undefined (the track vanishes) once its newest sample is
		// older than the 45 s extrapolation window. That happens when data stalls, the tab was hidden (polling
		// pauses), or the snapshot came from the server's cache. Add a "hold here" sample so the track stays
		// at its last known position, as on the 2D map, until fresh data arrives.
		holdTimer = setInterval(() => {
			const now = Date.now();
			for (const entry of entries.values()) {
				const newest = entry.times[entry.times.length - 1];
				if (entry.last && newest !== undefined && now - newest > 40_000) {
					entry.pos.addSample(c.JulianDate.fromDate(new Date(now)), entry.last);
					entry.times.push(now);
				}
			}
		}, 5_000);

		ready = true;
	}

	function addZone(c: Cesium, v: CesiumNS.Viewer) {
		const ring = zoneFeature.geometry.coordinates[0] as [number, number][];
		const flat = ring.flatMap(([lon, lat]) => [lon, lat]);
		const orange = hex('#ff5a1f');
		v.entities.add({
			id: 'zone',
			polygon: {
				hierarchy: c.Cartesian3.fromDegreesArray(flat),
				height: 0,
				extrudedHeight: ZONE_TOP_M, // extruding a polygon turns it into a 3D volume
				material: orange.withAlpha(0.12),
				outline: true,
				outlineColor: orange
			}
		});
		// Polyline loop at the top edge (the polygon outline isn't drawn on every GPU/browser).
		v.entities.add({
			polyline: {
				positions: c.Cartesian3.fromDegreesArrayHeights(ring.flatMap(([lon, lat]) => [lon, lat, ZONE_TOP_M])),
				width: 2,
				material: orange
			}
		});
		const lon = ring.reduce((s, p) => s + p[0], 0) / ring.length;
		const lat = ring.reduce((s, p) => s + p[1], 0) / ring.length;
		v.entities.add({
			position: c.Cartesian3.fromDegrees(lon, lat, ZONE_TOP_M),
			label: {
				text: ZONE_NAME.toUpperCase(),
				font: '12px monospace',
				fillColor: orange,
				outlineColor: c.Color.BLACK,
				outlineWidth: 3,
				style: c.LabelStyle.FILL_AND_OUTLINE,
				disableDepthTestDistance: Number.POSITIVE_INFINITY
			}
		});
	}

	function heightOf(t: Track) {
		// ADS-B altitude is above sea level, which is what the ellipsoid height approximates.
		return t.altFt === null ? 0 : t.altFt * FT_TO_M;
	}

	function createEntry(c: Cesium, v: CesiumNS.Viewer, t: Track): Entry {
		// SampledPositionProperty stores (time, position) samples and interpolates between them,
		// so tracks glide between the 15 s updates instead of jumping.
		const pos = new c.SampledPositionProperty();
		pos.setInterpolationOptions({ interpolationDegree: 1, interpolationAlgorithm: c.LinearApproximation });
		pos.forwardExtrapolationType = c.ExtrapolationType.EXTRAPOLATE; // keep moving past the last sample...
		pos.forwardExtrapolationDuration = 45; // ...for up to 45 s (updates arrive every 15 s)
		pos.backwardExtrapolationType = c.ExtrapolationType.HOLD;

		const entry: Entry = { entity: undefined as unknown as CesiumNS.Entity, pos, times: [], heading: 0, kind: t.kind, inZone: false, ground: false };
		const col = colors(t.kind, false);
		entry.entity = v.entities.add({
			id: t.id,
			position: pos,
			billboard: {
				image: spriteDataUrl(spriteFor(t.kind, false, t.id)),
				scale: 1,
				// Rotation is counter-clockwise on screen. Ship sprites point east (screen right) and
				// the camera heading is subtracted so the nose follows the compass heading even when the
				// view is rotated: rot = -(heading - camHeading - 90). With the camera facing north this
				// equals -(heading - 90) like the 2D map. Drones are not rotated.
				rotation:
					t.kind === 'drone'
						? 0
						: new c.CallbackProperty(
								() => -(entry.heading - c.Math.toDegrees(v.camera.heading) - 90) * (Math.PI / 180),
								false
							),
				verticalOrigin: c.VerticalOrigin.CENTER,
				disableDepthTestDistance: Number.POSITIVE_INFINITY
			},
			label: {
				text: '',
				font: '10px monospace',
				fillColor: col.label,
				outlineColor: c.Color.BLACK,
				outlineWidth: 3,
				style: c.LabelStyle.FILL_AND_OUTLINE,
				verticalOrigin: c.VerticalOrigin.TOP,
				pixelOffset: new c.Cartesian2(0, 14),
				// Labels hide beyond 60 km so a zoomed-out view stays readable.
				distanceDisplayCondition: new c.DistanceDisplayCondition(0, 60_000),
				disableDepthTestDistance: Number.POSITIVE_INFINITY
			},
			// Vertical line from the track down to the ground so altitude is readable.
			polyline: {
				positions: new c.CallbackProperty((time) => {
					const p = pos.getValue(time ?? v.clock.currentTime);
					if (!p || entry.ground) return [];
					const g = c.Cartographic.fromCartesian(p);
					return [p, c.Cartesian3.fromRadians(g.longitude, g.latitude, 0)];
				}, false),
				width: 1,
				material: col.dim
			},
			// Trail: the last 2 minutes of the entity's path.
			path: {
				leadTime: 0,
				trailTime: 120,
				resolution: 5,
				width: 1,
				material: col.dim
			}
		});
		return entry;
	}

	function sync(c: Cesium, v: CesiumNS.Viewer, byId: Map<string, Track>, sel: string | null) {
		for (const [id, entry] of entries) {
			if (!byId.has(id)) {
				v.entities.remove(entry.entity);
				entries.delete(id);
				if (selection.followTrackId === id) v.trackedEntity = undefined;
			}
		}
		for (const t of byId.values()) {
			let entry = entries.get(t.id);
			if (!entry) {
				entry = createEntry(c, v, t);
				entries.set(t.id, entry);
				// First sample slightly in the past so interpolation has a start (zero velocity at first).
				addSample(c, entry, t, t.updatedAt - 1000);
			}
			if (!entry.times.includes(t.updatedAt)) addSample(c, entry, t, t.updatedAt);

			const inZone = isTrackInZone(t);
			const selected = t.id === sel;
			entry.heading = t.heading ?? 0;
			const col = colors(t.kind, inZone);
			const e = entry.entity;
			e.billboard!.image = new c.ConstantProperty(spriteDataUrl(spriteFor(t.kind, inZone, t.id)));
			e.billboard!.scale = new c.ConstantProperty(selected ? 1.6 : 1);
			e.billboard!.heightReference = new c.ConstantProperty(
				t.altFt === null ? c.HeightReference.CLAMP_TO_GROUND : c.HeightReference.NONE
			);
			e.label!.text = new c.ConstantProperty(labelText(t));
			e.label!.fillColor = new c.ConstantProperty(selected ? c.Color.WHITE : col.label);
			e.label!.outlineColor = new c.ConstantProperty(selected ? c.Color.WHITE.withAlpha(0.9) : c.Color.BLACK);
			e.polyline!.material = new c.ColorMaterialProperty(col.dim);
			e.path!.material = new c.ColorMaterialProperty(col.dim);
			entry.ground = t.altFt === null;
			entry.inZone = inZone;
		}
	}

	function addSample(c: Cesium, entry: Entry, t: Track, at: number) {
		const p = c.Cartesian3.fromDegrees(t.lon, t.lat, heightOf(t));
		entry.pos.addSample(c.JulianDate.fromDate(new Date(at)), p);
		entry.last = p;
		entry.times.push(at);
		// Bound memory: keep only the newest MAX_SAMPLES samples.
		while (entry.times.length > MAX_SAMPLES) {
			entry.pos.removeSample(c.JulianDate.fromDate(new Date(entry.times.shift()!)));
		}
	}

	// Re-sync entities on every snapshot or selection change.
	$effect(() => {
		if (!ready) return;
		const byId = tracks.byId;
		const sel = selection.selectedTrackId;
		untrack(() => sync(C!, viewer!, byId, sel));
		untrack(applyFollow);
	});

	// Chase camera: trackedEntity makes Cesium keep the camera locked on that entity.
	function applyFollow() {
		const v = viewer;
		if (!v) return;
		const id = selection.followTrackId;
		const entry = id ? entries.get(id) : undefined;
		if (entry) {
			if (v.trackedEntity !== entry.entity) v.trackedEntity = entry.entity;
		} else if (v.trackedEntity) {
			v.trackedEntity = undefined;
		}
	}
	$effect(() => {
		void selection.followTrackId;
		if (!ready) return;
		untrack(applyFollow);
	});

	// Explicit selection (e.g. alert card click): fly the camera to it unless we are already following.
	$effect(() => {
		void selection.focusTick;
		const id = untrack(() => selection.selectedTrackId);
		if (!ready || !id) return;
		popupId = id; // open the popup even when following (as the 2D map does)
		if (untrack(() => selection.followTrackId)) return;
		const entry = entries.get(id);
		if (entry && viewer) {
			viewer.flyTo(entry.entity, { duration: 1.5, offset: new C!.HeadingPitchRange(0, C!.Math.toRadians(-35), 8000) });
		}
	});
</script>

<div class="relative size-full overflow-hidden">
	<div bind:this={container} class="size-full"></div>
	<!-- Shown while Cesium (a large script) downloads and the viewer starts. -->
	{#if !ready}
		<div class="absolute inset-0 z-20 flex items-center justify-center bg-black font-arcade text-[9px] text-arcade-lavender">LOADING GLOBE…</div>
	{/if}
	{#if popupTrack}
		<!-- Same look as the 2D map's popup (see .globe-popup in layout.css). Text is rendered by Svelte, so feed data can't inject markup. -->
		<div bind:this={popupEl} class="globe-popup absolute top-0 left-0 z-10" style="visibility: hidden">
			<div class="flex items-start gap-2 text-xs leading-5">
				<img src={spriteDataUrl(spriteFor(popupTrack.kind, isTrackInZone(popupTrack), popupTrack.id))} alt={popupTrack.kind} class="sprite mt-1 w-8" />
				<div>
					<strong class="font-arcade text-[10px]">{popupTrack.callsign}</strong><br />
					{popupTrack.type || '?'} {popupTrack.registration}<br />
					Alt {popupTrack.altFt === null ? 'GND' : Math.round(popupTrack.altFt)} ft · {popupTrack.speedKt === null ? '?' : Math.round(popupTrack.speedKt)} kt · hdg {popupTrack.heading === null ? '?' : Math.round(popupTrack.heading)}°
				</div>
			</div>
			<button type="button" class="globe-popup-close" aria-label="Close popup" onclick={() => (popupId = null)}>×</button>
		</div>
	{/if}
</div>
