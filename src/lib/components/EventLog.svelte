<script lang="ts">
	import Download from '@lucide/svelte/icons/download';
	import { Button } from '#lib/components/ui/button/index.js';
	import { ScrollArea } from '#lib/components/ui/scroll-area/index.js';
	import { alerts } from '#lib/state/alerts.svelte.js';
	import { localLog } from '#lib/state/eventlog.svelte.js';

	// The shared log = every alert's creation + history entries, from all viewers.
	const entries = $derived(
		alerts.list
			.flatMap((a) => [
				{ at: a.createdAt, callsign: a.callsign, text: a.trackKind === 'drone' ? 'zone entry (drone)' : 'zone entry' },
				...a.history.map((h) => ({ at: h.at, callsign: a.callsign, text: h.action }))
			])
			.sort((x, y) => y.at - x.at)
	);
</script>

<!-- Two panels separated by the same 6px blue bezel gap as the rest of the page. -->
<div class="bezel grid h-48 grid-cols-[1fr_320px]">
	<section class="flex min-h-0 flex-col bg-background">
		<div class="flex items-center justify-between border-b-2 border-arcade-blue px-3 py-1.5">
			<span class="font-arcade text-[10px] uppercase text-arcade-lavender">Event log</span>
			<Button size="xs" variant="outline" onclick={() => localLog.exportCsv()} disabled={localLog.entries.length === 0}>
				<Download /> Export CSV (my actions)
			</Button>
		</div>
		<ScrollArea class="min-h-0 flex-1">
			<ul class="p-2 font-mono text-xs">
				{#each entries as e}
					<li>{new Date(e.at).toLocaleTimeString()} · {e.callsign} · {e.text}</li>
				{:else}
					<li class="text-muted-foreground">No events yet.</li>
				{/each}
			</ul>
		</ScrollArea>
		<!-- Decoration only: a dotted orange "terrain" line with a mountain peak, arcade style.
		     preserveAspectRatio="none" stretches it to any width; non-scaling-stroke keeps the
		     dots the same size however wide the panel is. -->
		<svg class="block h-6 w-full shrink-0" viewBox="0 0 1000 24" preserveAspectRatio="none" aria-hidden="true">
			<polyline
				points="0,20 560,20 620,4 650,12 1000,12"
				fill="none"
				stroke="#ff5a1f"
				stroke-width="3"
				stroke-dasharray="3 4"
				vector-effect="non-scaling-stroke"
			/>
		</svg>
	</section>
	<!-- Slot reserved for the camera feed (step 8). -->
	<section class="flex flex-col items-center justify-center gap-2 bg-background">
		<span class="font-arcade text-[10px] uppercase text-arcade-lavender">Camera</span>
		<span class="text-sm text-muted-foreground">Feed coming in step 8</span>
	</section>
</div>
