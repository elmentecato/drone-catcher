<script lang="ts">
	import { onMount } from 'svelte';
	import AlertList from '#lib/components/AlertList.svelte';
	import AreaPicker from '#lib/components/AreaPicker.svelte';
	import CameraPanel from '#lib/components/CameraPanel.svelte';
	import EventLog from '#lib/components/EventLog.svelte';
	import PanelDrawer from '#lib/components/PanelDrawer.svelte';
	import Maximize from '@lucide/svelte/icons/maximize';
	import Minimize from '@lucide/svelte/icons/minimize';
	import GlobeView from '#lib/components/GlobeView.svelte';
	import MapView from '#lib/components/MapView.svelte';
	import StatusBar from '#lib/components/StatusBar.svelte';
	import { prefetchGlobe } from '#lib/map/prefetch-globe.js';
	import { startHub, stopHub } from '#lib/state/hub.js';
	import { ui } from '#lib/state/ui.svelte.js';

	type View = '2d' | '3d';
	const VIEW_KEY = 'skywatch.view';
	let view = $state<View>('2d');
	let headerH = $state(0); // header height, so the drawer can sit just below it

	function setView(v: View) {
		view = v;
		localStorage.setItem(VIEW_KEY, v);
	}

	// onMount runs once in the browser; returning a function registers cleanup.
	onMount(() => {
		const saved = localStorage.getItem(VIEW_KEY);
		if (saved === '2d' || saved === '3d') view = saved;
		const stopViewport = ui.watchViewport();
		startHub();
		// Desktop only: phones and tablets skip the ~1 MB download until someone opens the globe.
		// (When the saved view is already 3D, GlobeView loads Cesium itself.)
		if (!ui.small && view === '2d') prefetchGlobe();
		return () => {
			stopViewport();
			stopHub();
		};
	});
</script>

<!-- Blue bezel: the grid gap shows the blue background between black panels, and padding makes the outer frame.
     Compact mode (small screen or map full-screen): only header + map; the other panels go in the drawer. -->
<div class="bezel grid h-dvh {ui.compact ? 'grid-rows-[auto_1fr]' : 'grid-rows-[auto_1fr_auto]'} p-[6px] text-foreground">
	<div bind:clientHeight={headerH}><StatusBar /></div>
	<div class="bezel grid min-h-0 {ui.compact ? 'grid-cols-1' : 'grid-cols-[1fr_360px]'}">
		<main class="relative min-h-0 bg-background {ui.pickingArea ? 'picking-area' : ''}">
			<!-- Only one view is mounted at a time to save GPU and memory. Selection/follow state is shared. -->
			{#if view === '2d'}<MapView />{:else}<GlobeView />{/if}
			<!-- Top-right: clear of MapLibre's zoom buttons (top-left) and attributions (bottom). -->
			<div class="absolute top-2 right-2 z-10 flex border-2 border-primary bg-black font-arcade text-[9px]">
				{#each [['2d', '2D MAP'], ['3d', '3D GLOBE']] as [v, label] (v)}
					<button
						type="button"
						class="px-2 py-1.5 {view === v ? 'bg-primary text-primary-foreground' : 'text-muted-foreground hover:bg-accent'}"
						aria-pressed={view === v}
						onclick={() => setView(v as View)}>{label}</button
					>
				{/each}
			</div>
			<AreaPicker />
			{#if !ui.small}
				<!-- Bottom-right, on the same row as the attribution text (which is shifted left to make room, see layout.css). Hidden on small screens, where compact mode is automatic. -->
				<button
					type="button"
					class="arcade-close absolute right-1 bottom-1 z-10 border-2 border-primary bg-black"
					aria-label={ui.fullscreen ? 'Exit full screen' : 'Full screen'}
					title={ui.fullscreen ? 'Exit full screen' : 'Full screen'}
					onclick={() => ui.toggleFullscreen()}
				>
					{#if ui.fullscreen}<Minimize size={16} />{:else}<Maximize size={16} />{/if}
				</button>
			{/if}
		</main>
		{#if !ui.compact}<AlertList />{/if}
	</div>
	{#if !ui.compact}
		<!-- Event log + camera slot, separated by the same 6px bezel gap. -->
		<div class="bezel grid h-48 grid-cols-[1fr_320px]">
			<EventLog />
			<CameraPanel />
		</div>
	{/if}
</div>
{#if ui.compact}<PanelDrawer top={headerH + 12} />{/if}
