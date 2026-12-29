<script lang="ts">
	import type Hls from 'hls.js';
	import Volume2 from '@lucide/svelte/icons/volume-2';
	import VolumeX from '@lucide/svelte/icons/volume-x';
	import { untrack } from 'svelte';
	import { rtc } from '#lib/state/rtc.svelte.js';
	import { selection } from '#lib/state/selection.svelte.js';
	import { tracks } from '#lib/state/tracks.svelte.js';

	// We have no real drone camera, so every track "opens" the same sample clip: real aerial footage
	// ("Tree covered mountains", Mixkit free license; see static/camera/CREDITS.txt) that we converted to HLS
	// with ffmpeg: a master playlist plus 360p and 720p renditions. It is served from our own origin, so no CORS.
	// Override with VITE_HLS_URL to try any other .m3u8.
	const STREAM = (import.meta.env.VITE_HLS_URL as string | undefined) || '/camera/master.m3u8';

	type Status = 'loading' | 'playing' | 'buffering' | 'error';

	// The camera belongs to the selected track. A selected id with no track means the track left coverage.
	const selectedId = $derived(selection.selectedTrackId);
	const track = $derived(selectedId ? tracks.byId.get(selectedId) : undefined);
	// Only mount <video> (and fetch video) while a camera is open: saves bandwidth when nobody is looking.
	const live = $derived(!!track);

	let video = $state<HTMLVideoElement>();
	let status = $state<Status>('loading');
	let errorText = $state('');
	let muted = $state(true); // browsers only autoplay muted video
	let attempt = $state(0); // bump to rebuild the player (RETRY button)

	// Attach hls.js to the <video> element whenever it appears; the cleanup tears everything down when it goes.
	$effect(() => {
		const el = video;
		void attempt;
		if (!el) return;

		let hls: Hls | undefined;
		let cancelled = false;
		status = 'loading';
		errorText = '';

		(async () => {
			// hls.js is only downloaded the first time a camera is opened (separate chunk).
			const { default: HlsLib } = await import('hls.js');
			if (cancelled) return;

			if (HlsLib.isSupported()) {
				// Chrome, Firefox, Edge: hls.js downloads the playlist (.m3u8) and the video chunks itself and feeds
				// them to the <video> element through the browser's Media Source Extensions (MSE).
				hls = new HlsLib();
				let networkRetries = 0;
				hls.on(HlsLib.Events.MANIFEST_PARSED, () => void el.play().catch(() => {}));
				hls.on(HlsLib.Events.ERROR, (_event, data) => {
					if (!data.fatal) return; // hls.js recovers from minor errors (a slow chunk, a gap) by itself
					if (data.type === HlsLib.ErrorTypes.NETWORK_ERROR && networkRetries++ < 3) {
						hls?.startLoad();
					} else if (data.type === HlsLib.ErrorTypes.MEDIA_ERROR) {
						hls?.recoverMediaError();
					} else {
						status = 'error';
						errorText = `${data.type}: ${data.details}`;
					}
				});
				hls.loadSource(STREAM);
				hls.attachMedia(el);
			} else if (el.canPlayType('application/vnd.apple.mpegurl')) {
				// Safari (and iOS) play HLS natively, so no library is needed.
				el.src = STREAM;
				void el.play().catch(() => {});
			} else {
				status = 'error';
				errorText = 'This browser cannot play HLS video.';
			}
		})();

		return () => {
			cancelled = true;
			hls?.destroy();
			el.removeAttribute('src');
			el.load();
		};
	});

	// --- WEBCAM source (WebRTC): see state/rtc.svelte.ts ---
	let webcamVideo = $state<HTMLVideoElement>();
	// Show the stream (our own camera, or the remote one) in the <video>.
	$effect(() => {
		if (webcamVideo) webcamVideo.srcObject = rtc.stream;
	});
	// While the WEBCAM tab is open (and we are not the one sharing), ask the broadcaster for its video.
	$effect(() => {
		if (rtc.source !== 'webcam') return;
		untrack(() => rtc.startWatching());
		return () => rtc.stopWatching();
	});
	const webcamLabel = $derived(
		rtc.error
			? rtc.error
			: rtc.isMine
				? 'SHARING YOUR CAMERA'
				: rtc.state === 'connecting'
					? 'CONNECTING…'
					: rtc.remoteAvailable
						? 'CONNECTING…'
						: 'NO WEBCAM IS BEING SHARED'
	);

	const hud = $derived(
		track
			? `ALT ${track.altFt === null ? 'GND' : Math.round(track.altFt) + ' FT'}  HDG ${track.heading === null ? '?' : Math.round(track.heading) + '°'}  GS ${track.speedKt === null ? '?' : Math.round(track.speedKt) + ' KT'}`
			: ''
	);
</script>

<section class="flex h-full min-h-0 flex-col bg-background">
	<div class="panel-head flex items-center justify-between gap-2 border-b-2 border-arcade-blue px-3 py-1.5">
		<h2 class="font-arcade text-[10px] uppercase text-arcade-lavender">Camera</h2>
		<!-- Source switch: the sample HLS clip (needs a selected track) or the live WebRTC webcam. -->
		<div class="flex border-2 border-primary font-arcade text-[7px]" role="group" aria-label="Camera source">
			{#each [['sample', 'SAMPLE'], ['webcam', 'WEBCAM']] as [id, label] (id)}
				<button
					type="button"
					aria-pressed={rtc.source === id}
					class="px-1.5 py-1 {rtc.source === id ? 'bg-primary text-primary-foreground' : 'text-muted-foreground hover:bg-accent'}"
					onclick={() => (rtc.source = id as 'sample' | 'webcam')}>{label}</button
				>
			{/each}
		</div>
	</div>

	<div class="relative flex min-h-0 flex-1 items-center justify-center bg-black">
		{#if rtc.source === 'webcam'}
			<div class="relative aspect-video max-h-full w-full max-w-full">
				{#if rtc.stream}
					<!-- Your own preview is mirrored like a mirror; the remote stream is shown as sent. -->
					<video bind:this={webcamVideo} class="size-full object-contain {rtc.isMine ? '-scale-x-100' : ''}" autoplay playsinline muted></video>
					<div class="pointer-events-none absolute inset-0 bg-[repeating-linear-gradient(to_bottom,transparent_0,transparent_2px,rgba(0,0,0,0.15)_3px)]"></div>
					<div class="pointer-events-none absolute inset-x-0 top-0 flex items-center justify-between gap-2 bg-black/60 px-1.5 py-1 font-arcade text-[7px] text-arcade-white">
						<span class="flex items-center gap-1"><span class="size-1.5 animate-pulse rounded-full bg-red-500"></span>{track ? `CAM-${track.callsign}` : 'WEBCAM'}</span>
						<span class="text-arcade-yellow">{rtc.isMine ? 'YOU ARE SHARING' : 'LIVE WEBCAM'}</span>
					</div>
					{#if track}
						<div class="pointer-events-none absolute inset-x-0 bottom-0 bg-black/60 px-1.5 py-1 font-arcade text-[7px] text-arcade-green">{hud}</div>
					{/if}
					{#if rtc.isMine}
						<button type="button" class="absolute right-1 bottom-6 border-2 border-primary bg-black px-1.5 py-1 font-arcade text-[7px] hover:bg-accent" onclick={() => rtc.stopBroadcast()}>STOP</button>
					{/if}
				{:else}
					<div class="flex size-full flex-col items-center justify-center gap-2 p-2 text-center">
						<span class="font-arcade text-[8px] leading-4 {rtc.error ? 'text-arcade-magenta' : 'text-arcade-lavender'}">{webcamLabel}</span>
						{#if !rtc.remoteAvailable}
							<button type="button" class="border-2 border-primary px-2 py-1 font-arcade text-[8px] hover:bg-accent" onclick={() => rtc.startBroadcast()}>
								{rtc.state === 'starting' ? 'STARTING…' : 'SHARE MY WEBCAM'}
							</button>
							<span class="text-[9px] text-muted-foreground">Other viewers of this area will see it.</span>
						{/if}
					</div>
				{/if}
			</div>
		{:else if track}
			<div class="relative aspect-video max-h-full w-full max-w-full">
				<!-- muted + playsinline are required for autoplay; loop because the sample stream is a short movie. -->
				<video
					bind:this={video}
					bind:muted
					class="size-full object-contain"
					playsinline
					loop
					onplaying={() => (status = 'playing')}
					onwaiting={() => (status = 'buffering')}
				></video>

				<!-- CRT scanlines over the picture. pointer-events-none so they never block clicks. -->
				<div class="pointer-events-none absolute inset-0 bg-[repeating-linear-gradient(to_bottom,transparent_0,transparent_2px,rgba(0,0,0,0.15)_3px)]"></div>

				<!-- HUD: camera name, sample-feed notice, and the track's live numbers. -->
				<div class="pointer-events-none absolute inset-x-0 top-0 flex items-center justify-between gap-2 bg-black/60 px-1.5 py-1 font-arcade text-[7px] text-arcade-white">
					<span class="flex items-center gap-1"><span class="size-1.5 animate-pulse rounded-full bg-red-500"></span>CAM-{track.callsign}</span>
					<span class="text-arcade-yellow">SAMPLE FEED</span>
				</div>
				<div class="pointer-events-none absolute inset-x-0 bottom-0 bg-black/60 px-1.5 py-1 font-arcade text-[7px] text-arcade-green">{hud}</div>

				<button
					type="button"
					class="arcade-close absolute right-1 bottom-6 border-2 border-primary bg-black"
					aria-label={muted ? 'Unmute' : 'Mute'}
					title={muted ? 'Unmute' : 'Mute'}
					onclick={() => (muted = !muted)}
				>
					{#if muted}<VolumeX size={14} />{:else}<Volume2 size={14} />{/if}
				</button>

				{#if status === 'loading' || status === 'buffering'}
					<div class="absolute inset-0 flex items-center justify-center bg-black/50 font-arcade text-[8px] text-arcade-lavender">
						{status === 'loading' ? 'CONNECTING…' : 'BUFFERING…'}
					</div>
				{:else if status === 'error'}
					<div class="absolute inset-0 flex flex-col items-center justify-center gap-2 bg-black/80 p-2 text-center">
						<span class="font-arcade text-[8px] text-arcade-magenta">SIGNAL LOST</span>
						<span class="text-[10px] text-muted-foreground">{errorText}</span>
						<button type="button" class="border-2 border-primary px-2 py-1 font-arcade text-[8px] hover:bg-accent" onclick={() => attempt++}>RETRY</button>
					</div>
				{/if}
			</div>
		{:else if selectedId}
			<span class="px-3 text-center font-arcade text-[8px] leading-4 text-arcade-magenta">SIGNAL LOST<br />TRACK LEFT COVERAGE</span>
		{:else}
			<span class="px-3 text-center font-arcade text-[8px] leading-4 text-arcade-lavender">NO SIGNAL<br /><span class="text-muted-foreground">SELECT A TRACK TO OPEN ITS CAMERA</span></span>
		{/if}
	</div>
</section>
