<script lang="ts">
	import { Dialog } from 'bits-ui';
	import X from '@lucide/svelte/icons/x';
	import AlertList from './AlertList.svelte';
	import CameraPanel from './CameraPanel.svelte';
	import EventLog from './EventLog.svelte';
	import { ui } from '#lib/state/ui.svelte.js';

	// top = pixels from the viewport top to the bottom of the header (so the header stays visible).
	let { top }: { top: number } = $props();
</script>

<!-- Slide-in drawer built on bits-ui's Dialog (the primitive behind shadcn's Sheet).
     No overlay and non-blocking outside clicks: the header tabs and the map stay usable
     "below" the drawer, which covers 80% of the width on small screens, a fixed 600px on desktop. -->
<Dialog.Root open={ui.panel !== null} onOpenChange={(o) => !o && (ui.panel = null)}>
	<Dialog.Portal>
		<Dialog.Content
			interactOutsideBehavior="ignore"
			trapFocus={false}
			preventScroll={false}
			style="top: {top}px"
			class="fixed right-0 bottom-0 z-50 w-[80vw] lg:w-[600px] lg:max-w-[80vw] border-l-[6px] border-arcade-blue bg-background text-foreground
				data-open:animate-in data-open:slide-in-from-right data-closed:animate-out data-closed:slide-out-to-right
				[&_.panel-head]:pr-12"
		>
			<Dialog.Title class="sr-only">{ui.panel}</Dialog.Title>
			<Dialog.Description class="sr-only">Side panel</Dialog.Description>
			{#if ui.panel === 'alerts'}
				<AlertList />
			{:else if ui.panel === 'events'}
				<EventLog />
			{:else if ui.panel === 'camera'}
				<CameraPanel />
			{/if}
			<Dialog.Close class="arcade-close absolute top-1.5 right-1.5" aria-label="Close panel"><X size={16} /></Dialog.Close>
		</Dialog.Content>
	</Dialog.Portal>
</Dialog.Root>
