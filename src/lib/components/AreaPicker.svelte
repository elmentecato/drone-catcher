<script lang="ts">
	import { toast } from 'svelte-sonner';
	import { goToArea } from '#lib/map/set-area.js';
	import { PRESETS } from '#lib/shared/area.js';
	import { area } from '#lib/shared/zone.js';
	import { ui } from '#lib/state/ui.svelte.js';

	let open = $state(false);

	function pickOnMap() {
		open = false;
		ui.pickingArea = true;
	}

	async function copyLink() {
		try {
			await navigator.clipboard.writeText(location.href);
			toast.success('Link copied');
		} catch {
			toast.error('Could not copy. Copy the address bar instead.');
		}
		open = false;
	}

	// Escape cancels picking, or closes the menu.
	function onKey(e: KeyboardEvent) {
		if (e.key !== 'Escape') return;
		if (ui.pickingArea) ui.pickingArea = false;
		else open = false;
	}
</script>

<svelte:window onkeydown={onKey} />

<!-- Button + menu, top-right under the 2D/3D toggle. -->
<div class="absolute top-11 right-2 z-10 flex flex-col items-end gap-1 font-arcade text-[9px]">
	<button
		type="button"
		class="max-w-[200px] truncate border-2 border-primary bg-black px-2 py-1.5 text-arcade-lavender hover:bg-accent"
		aria-expanded={open}
		onclick={() => (open = !open)}
	>AREA: {area.place.toUpperCase()}</button>

	{#if open}
		<div class="w-52 border-2 border-primary bg-black p-2 text-arcade-white">
			<p class="mb-2 leading-3 text-arcade-lavender">WATCH AREA</p>
			<button type="button" class="mb-2 w-full border-2 border-primary px-2 py-1.5 text-left hover:bg-accent" onclick={pickOnMap}>PICK ON MAP…</button>
			<p class="mb-1 leading-3 text-muted-foreground">PRESETS</p>
			<ul class="mb-2 flex flex-col">
				{#each PRESETS as p (p.name)}
					<li>
						<button type="button" class="w-full px-2 py-1 text-left hover:bg-accent" onclick={() => goToArea(p.lat, p.lon)}>
							{p.name.toUpperCase()}{p.name === 'Salt Lake City' ? ' (DEFAULT)' : ''}
						</button>
					</li>
				{/each}
			</ul>
			<button type="button" class="w-full border-2 border-primary px-2 py-1.5 text-left hover:bg-accent" onclick={copyLink}>COPY LINK</button>
		</div>
	{/if}
</div>

<!-- Shown while the next click chooses the center. -->
{#if ui.pickingArea}
	<div class="absolute top-2 left-1/2 z-20 flex -translate-x-1/2 items-center gap-2 border-2 border-arcade-yellow bg-black px-2 py-1.5 font-arcade text-[8px] text-arcade-yellow">
		<span>CLICK THE MAP TO SET THE AREA CENTER</span>
		<button type="button" class="border-2 border-primary px-1.5 py-1 text-arcade-white hover:bg-accent" onclick={() => (ui.pickingArea = false)}>CANCEL</button>
	</div>
{/if}
