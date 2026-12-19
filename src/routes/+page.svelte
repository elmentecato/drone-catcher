<script lang="ts">
	import { onMount } from 'svelte';
	import AlertList from '#lib/components/AlertList.svelte';
	import EventLog from '#lib/components/EventLog.svelte';
	import MapView from '#lib/components/MapView.svelte';
	import StatusBar from '#lib/components/StatusBar.svelte';
	import { startHub, stopHub } from '#lib/state/hub.js';

	// onMount runs once in the browser; returning a function registers cleanup.
	onMount(() => {
		startHub();
		return stopHub;
	});
</script>

<!-- Blue bezel: the grid gap shows the blue background between black panels, and padding makes the outer frame. -->
<div class="bezel grid h-screen grid-rows-[auto_1fr_auto] p-[6px] text-foreground">
	<StatusBar />
	<div class="bezel grid min-h-0 grid-cols-[1fr_360px]">
		<main class="relative min-h-0 bg-background"><MapView /></main>
		<AlertList />
	</div>
	<EventLog />
</div>
