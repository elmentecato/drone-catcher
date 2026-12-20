<script lang="ts">
	import { ScrollArea } from '#lib/components/ui/scroll-area/index.js';
	import { alerts } from '#lib/state/alerts.svelte.js';
	import AlertCard from './AlertCard.svelte';
</script>

<aside class="flex min-h-0 flex-col bg-background">
	<h2 class="panel-head border-b-2 border-arcade-blue px-4 py-3 font-arcade text-[10px] uppercase text-arcade-lavender">Alerts ({alerts.list.length})</h2>
	<ScrollArea class="min-h-0 flex-1">
		<div class="flex flex-col gap-2 p-3">
			{#each alerts.sorted as alert (alert.id)}
				<AlertCard {alert} />
			{:else}
				<p class="p-4 text-center text-sm text-muted-foreground">No alerts yet. Waiting for aircraft to enter the zone.</p>
			{/each}
		</div>
	</ScrollArea>
</aside>
