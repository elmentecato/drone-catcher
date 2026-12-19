<script lang="ts">
	import { Badge } from '#lib/components/ui/badge/index.js';
	import { connection } from '#lib/state/connection.svelte.js';
	import { tracks } from '#lib/state/tracks.svelte.js';
	import Scanner from './Scanner.svelte';
	import { spriteDataUrl } from '#lib/map/sprites.js';

	// Legend rows: the same sprites the map draws. Sprite canvases are 3x the grid size;
	// showing them at 2x keeps the pixels crisp (see the .sprite rule in layout.css).
	const legend = [
		{ label: 'PLANE', src: spriteDataUrl('ship'), w: 32, h: 10 },
		{ label: 'DRONE', src: spriteDataUrl('drone-legend'), w: 22, h: 16 }
	];

	const statusStyle = {
		open: 'bg-arcade-green text-black',
		connecting: 'bg-arcade-yellow text-black',
		closed: 'bg-arcade-magenta text-black'
	} as const;

	const time = $derived(tracks.lastUpdate ? new Date(tracks.lastUpdate).toLocaleTimeString() : '--');
</script>

<header class="flex items-center gap-5 bg-background px-4 py-2">
	<div class="flex flex-col gap-2">
		<!-- font-arcade = the pixel font (Press Start 2P) -->
		<h1 class="font-arcade text-xl tracking-wider text-arcade-white">SKYWATCH</h1>
		<div class="flex gap-2">
			<Badge class="font-arcade rounded-none text-[8px] uppercase {statusStyle[connection.status]}">{connection.status}</Badge>
			{#if tracks.source === 'live'}
				<Badge class="font-arcade rounded-none bg-arcade-blue text-[8px] text-arcade-white">LIVE · ADSB.LOL</Badge>
			{:else if tracks.source === 'simulated'}
				<Badge class="font-arcade rounded-none bg-arcade-lavender text-[8px] text-black">SIMULATED</Badge>
			{/if}
		</div>
	</div>

	<!-- Legend: one icon per line, next to the title -->
	<ul class="flex flex-col gap-1.5" aria-label="Legend">
		{#each legend as item}
			<li class="flex items-center gap-2">
				<span class="flex w-8 justify-center"><img src={item.src} alt="" width={item.w} height={item.h} class="sprite" /></span>
				<span class="font-arcade text-[8px] text-arcade-lavender">{item.label}</span>
			</li>
		{/each}
	</ul>
	<!-- Arcade score readout: lavender label over a big blue pixel number -->
	<div class="ml-auto flex gap-6">
		{#each [['TRACKS', tracks.count, 'text-arcade-blue'], ['IN ZONE', tracks.inZoneCount, 'text-arcade-blue'], ['DRONES', tracks.droneCount, 'text-arcade-blue']] as [label, value, color]}
			<div class="flex flex-col items-end gap-2">
				<span class="font-arcade text-[8px] text-arcade-lavender">{label}</span>
				<span class="font-arcade text-lg tabular-nums {color}">{String(value).padStart(3, '0')}</span>
			</div>
		{/each}
		<div class="flex flex-col items-end gap-2">
			<span class="font-arcade text-[8px] text-arcade-lavender">UPDATED</span>
			<span class="font-arcade text-xs text-arcade-white">{time}</span>
		</div>
	</div>
	<Scanner />
</header>
