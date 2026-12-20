<script lang="ts">
	import Crosshair from '@lucide/svelte/icons/crosshair';
	import Check from '@lucide/svelte/icons/check';
	import NotebookPen from '@lucide/svelte/icons/notebook-pen';
	import X from '@lucide/svelte/icons/x';
	import Flag from '@lucide/svelte/icons/flag';
	import { Badge } from '#lib/components/ui/badge/index.js';
	import { Button } from '#lib/components/ui/button/index.js';
	import * as Card from '#lib/components/ui/card/index.js';
	import { spriteDataUrl, spriteFor } from '#lib/map/sprites.js';
	import type { Alert, AlertStatus } from '#lib/shared/types.js';
	import { act } from '#lib/state/hub.js';
	import { selection } from '#lib/state/selection.svelte.js';
	import { ui } from '#lib/state/ui.svelte.js';

	let { alert }: { alert: Alert } = $props();

	const dismissed = $derived(alert.status === 'dismissed');
	const selected = $derived(selection.selectedTrackId === alert.trackId);
	// Alerts are raised inside the zone, so show the yellow "alert" variant of the sprite.
	// (trackKind may be missing on alerts stored before drones existed.)
	const sprite = $derived(spriteDataUrl(spriteFor(alert.trackKind ?? 'aircraft', true, alert.trackId)));

	const statusColor: Record<AlertStatus, string> = {
		new: 'bg-arcade-yellow text-black',
		tracking: 'bg-arcade-blue text-arcade-white',
		acknowledged: 'bg-arcade-green text-black',
		logged: 'bg-arcade-lavender text-black',
		dismissed: 'bg-neutral-500 text-black',
		flagged: 'bg-arcade-magenta text-black'
	};
</script>

<Card.Root
	class="cursor-pointer gap-2 py-3 ring-2 ring-arcade-blue {dismissed ? 'opacity-50' : ''} {selected ? 'ring-arcade-white' : ''}"
	onclick={() => { selection.select(alert.trackId); ui.panel = null; }}
>
	<Card.Header class="px-3">
		<Card.Title class="flex items-center justify-between gap-2">
			<span class="flex items-center gap-2">
				<img src={sprite} alt={alert.trackKind ?? 'aircraft'} class="sprite w-8" />
				<span class="font-arcade text-[10px] uppercase">{alert.callsign}</span>
			</span>
			<Badge class="font-arcade rounded-none text-[8px] uppercase {statusColor[alert.status]}">{alert.status}</Badge>
		</Card.Title>
		<Card.Description class="text-xs">
			{new Date(alert.createdAt).toLocaleTimeString()} · {alert.altFt === null ? 'GND' : `${Math.round(alert.altFt)} ft`} ·
			{alert.speedKt === null ? '?' : Math.round(alert.speedKt)} kt
		</Card.Description>
	</Card.Header>
	<Card.Content class="flex flex-wrap gap-1 px-3">
		<!-- stopPropagation: clicking a button shouldn't also trigger the card's select handler -->
		<Button size="xs" variant="outline" onclick={(e) => { e.stopPropagation(); act(alert, 'track'); ui.panel = null; }}><Crosshair /> Track</Button>
		<Button size="xs" variant="outline" onclick={(e) => { e.stopPropagation(); act(alert, 'acknowledge'); }}><Check /> Acknowledge</Button>
		<Button size="xs" variant="outline" onclick={(e) => { e.stopPropagation(); act(alert, 'log'); }}><NotebookPen /> Log</Button>
		<Button size="xs" variant="outline" onclick={(e) => { e.stopPropagation(); act(alert, 'dismiss'); }}><X /> Dismiss</Button>
		<Button size="xs" variant="outline" onclick={(e) => { e.stopPropagation(); act(alert, 'flag'); }}><Flag /> Flag for review</Button>
	</Card.Content>
</Card.Root>
