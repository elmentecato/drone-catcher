<script lang="ts">
	import { Badge } from '#lib/components/ui/badge/index.js';
	import * as Tooltip from '#lib/components/ui/tooltip/index.js';
	import { connection } from '#lib/state/connection.svelte.js';
	import { tracks } from '#lib/state/tracks.svelte.js';
	import { alerts } from '#lib/state/alerts.svelte.js';
	import { ui, type PanelId } from '#lib/state/ui.svelte.js';
	import Scanner from './Scanner.svelte';
	import { spriteDataUrl } from '#lib/map/sprites.js';

	// Legend rows: the same sprites the map draws. Sprite canvases are 3x the grid size;
	// showing them at 2x keeps the pixels crisp (see the .sprite rule in layout.css).
	const legend = [
		{ label: 'PLANE', src: spriteDataUrl('ship'), w: 32, h: 10 },
		{ label: 'DRONE', src: spriteDataUrl('drone-legend'), w: 22, h: 16 }
	];

	const tabs: [PanelId, string][] = [
		['alerts', 'ALERTS'],
		['events', 'EVENTS'],
		['camera', 'CAM']
	];

	// Arcade-styled tooltip: black box, blue border, square corners.
	const tipClass = 'flex-col items-start gap-1 rounded-none border-2 border-arcade-blue bg-black px-3 py-2 text-arcade-white';

	// Text shown for each connection state (the state names themselves stay open/connecting/closed).
	const statusLabel = { open: 'connected', connecting: 'connecting', closed: 'disconnected' } as const;

	const statusStyle = {
		open: 'bg-arcade-green text-black',
		connecting: 'bg-arcade-yellow text-black',
		closed: 'bg-arcade-magenta text-black'
	} as const;

	const time = $derived(tracks.lastUpdate ? new Date(tracks.lastUpdate).toLocaleTimeString() : '--');
</script>

<Tooltip.Provider delayDuration={150}>
<header class="flex flex-wrap items-center gap-x-3 gap-y-2 bg-background px-2 py-2 lg:gap-5 lg:px-4 {ui.compact ? '' : 'lg:flex-nowrap'}">
	<div class="flex flex-col gap-2">
		<!-- font-arcade = the pixel font (Press Start 2P) -->
		<h1 class="font-arcade text-sm tracking-wider lg:text-xl text-arcade-white">SKYWATCH</h1>
		<div class="flex gap-2">
			<Badge class="font-arcade rounded-none text-[8px] uppercase {statusStyle[connection.status]}">{statusLabel[connection.status]}</Badge>
			<!-- Source badge with an explanatory tooltip (hover, or keyboard focus). -->
			{#if tracks.source === 'live'}
				<Tooltip.Root>
					<Tooltip.Trigger tabindex={0}>
						{#snippet child({ props })}
							<Badge {...props} class="font-arcade cursor-help rounded-none bg-arcade-blue text-[8px] text-arcade-white">LIVE · ADSB.LOL</Badge>
						{/snippet}
					</Tooltip.Trigger>
					<Tooltip.Content collisionPadding={8} class={tipClass} arrowClasses="bg-arcade-blue fill-arcade-blue">
						<b class="font-arcade text-[8px]">LIVE DATA</b>
						Aircraft positions are real, from adsb.lol: a free, community-run network of ADS-B receivers (the signal planes broadcast with their GPS position, altitude and speed). Refreshed every 15 s while this page is open. Drones are always simulated.
					</Tooltip.Content>
				</Tooltip.Root>
			{:else if tracks.source === 'simulated'}
				<Tooltip.Root>
					<Tooltip.Trigger tabindex={0}>
						{#snippet child({ props })}
							<Badge {...props} class="font-arcade cursor-help rounded-none bg-arcade-lavender text-[8px] text-black">SIMULATED</Badge>
						{/snippet}
					</Tooltip.Trigger>
					<Tooltip.Content collisionPadding={8} class={tipClass} arrowClasses="bg-arcade-blue fill-arcade-blue">
						<b class="font-arcade text-[8px]">SIMULATED DATA</b>
						These aircraft are made up, not real. The live feed (adsb.lol) is unavailable: either it is down or unreachable, or the free daily request limit (500 per day) has almost been used up. The app switches back to live data automatically once the feed recovers. Drones are always simulated.
					</Tooltip.Content>
				</Tooltip.Root>
			{/if}
		</div>
	</div>

	<!-- Legend: one icon per line, next to the title -->
	<ul class="hidden flex-col gap-1.5 lg:flex" aria-label="Legend">
		{#each legend as item}
			<li class="flex items-center gap-2">
				<span class="flex w-8 justify-center"><img src={item.src} alt="" width={item.w} height={item.h} class="sprite" /></span>
				<span class="font-arcade text-[8px] text-arcade-lavender">{item.label}</span>
			</li>
		{/each}
	</ul>
	<!-- Arcade score readout: lavender label over a big blue pixel number -->
	<div class="ml-auto flex gap-3 lg:gap-6">
		{#each [['TRACKS', tracks.count, 'text-arcade-blue'], ['IN ZONE', tracks.inZoneCount, 'text-arcade-blue'], ['DRONES', tracks.droneCount, 'text-arcade-blue']] as [label, value, color]}
			<div class="flex flex-col items-end gap-2">
				<span class="font-arcade text-[6px] text-arcade-lavender lg:text-[8px]">{label}</span>
				<span class="font-arcade text-xs lg:text-lg tabular-nums {color}">{String(value).padStart(3, '0')}</span>
			</div>
		{/each}
		<div class="flex flex-col items-end gap-2">
			<span class="font-arcade text-[6px] text-arcade-lavender lg:text-[8px]">UPDATED</span>
			<span class="font-arcade text-[9px] lg:text-xs text-arcade-white">{time}</span>
		</div>
	</div>
	<!-- Right-hand column: the minimap with the panel tabs right under it, both right-aligned.
	     On large screens the counters' own ml-auto pushes this column to the right edge; on small
	     screens the column wraps to its own row and aligns itself right (max-lg:ml-auto). -->
	<div class="flex flex-col items-end gap-2 max-lg:ml-auto">
		<!-- The zoomed-out minimap is dropped on small screens. -->
		<div class="hidden lg:block"><Scanner /></div>
		<!-- Compact mode (small screen or map full-screen): tabs that open the other panels in the drawer. -->
		{#if ui.compact}
			<nav class="flex gap-1" aria-label="Panels">
				{#each tabs as [id, label] (id)}
					<button
						type="button"
						aria-pressed={ui.panel === id}
						class="border-2 border-primary px-2 py-1.5 font-arcade text-[8px] {ui.panel === id ? 'bg-primary text-primary-foreground' : 'bg-black text-arcade-lavender hover:bg-accent'}"
						onclick={() => ui.togglePanel(id)}
					>{label}{id === 'alerts' && alerts.list.length ? ` ${alerts.list.length}` : ''}</button>
				{/each}
			</nav>
		{/if}
	</div>
</header>
</Tooltip.Provider>
