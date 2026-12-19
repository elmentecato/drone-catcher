<script lang="ts">
	import { CENTER, isTrackInZone, zoneFeature } from '#lib/shared/zone.js';
	import { selection } from '#lib/state/selection.svelte.js';
	import { tracks } from '#lib/state/tracks.svelte.js';

	// A radar-style minimap in plain SVG (no second map instance). The viewBox is 280x60 user units.
	const W = 280;
	const H = 60;
	// Arcade-style scanner: the tracked circle (2 x radius) is stretched to fill the whole
	// wide panel, so x and y use different scales (squashed vertically, like old arcade radars).
	const SPAN_DEG = (CENTER.radiusNm * 2) / 60; // 1 degree latitude = 60 nm
	const COS = Math.cos((CENTER.lat * Math.PI) / 180);
	const X_PER_DEG = (W - 8) / SPAN_DEG;
	const Y_PER_DEG = (H - 6) / SPAN_DEG;

	/** lat/lon -> SVG x/y (equirectangular, longitude shrunk by cos(lat)). */
	function project(lat: number, lon: number): [number, number] {
		return [W / 2 + (lon - CENTER.lon) * COS * X_PER_DEG, H / 2 - (lat - CENTER.lat) * Y_PER_DEG];
	}

	const zonePath = $derived(
		// zoneFeature coordinates are [lon, lat]
		zoneFeature.geometry.coordinates[0]
			.map(([lon, lat], i) => `${i ? 'L' : 'M'}${project(lat, lon).map((n) => n.toFixed(1)).join(',')}`)
			.join(' ') + 'Z'
	);

	const dots = $derived(
		tracks.list.map((t) => {
			const [x, y] = project(t.lat, t.lon);
			const fill = isTrackInZone(t) ? '#f2dc4a' : t.kind === 'drone' ? '#c23a7d' : '#f0f0f0';
			return { id: t.id, x, y, fill };
		})
	);

	const selected = $derived.by(() => {
		const t = selection.selectedTrackId ? tracks.byId.get(selection.selectedTrackId) : undefined;
		return t ? project(t.lat, t.lon) : null;
	});
</script>

<svg
	viewBox="0 0 {W} {H}"
	width={W}
	height={H}
	class="block shrink-0 border-2 border-arcade-blue bg-black"
	role="img"
	aria-label="Scanner minimap of all tracks"
>
	<!-- clipPath keeps far-away tracks from drawing outside the panel -->
	<clipPath id="scanner-clip"><rect width={W} height={H} /></clipPath>
	<g clip-path="url(#scanner-clip)">
		<ellipse cx={W / 2} cy={H / 2} rx={(W - 8) / 2} ry={(H - 6) / 2} fill="none" stroke="#2541ff" stroke-opacity="0.5" stroke-dasharray="2 3" />
		<path d={zonePath} fill="none" stroke="#ff5a1f" stroke-width="1" />
		{#each dots as d (d.id)}
			<rect x={d.x - 1} y={d.y - 1} width="2" height="2" fill={d.fill} />
		{/each}
		{#if selected}
			<path d="M{selected[0] - 4},{selected[1]} h8 M{selected[0]},{selected[1] - 4} v8" stroke="#f0f0f0" stroke-width="1" />
		{/if}
	</g>
</svg>
