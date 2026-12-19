<script lang="ts">
	import './layout.css';
	import favicon from '#lib/assets/favicon.svg';
	import { Toaster } from '#lib/components/ui/sonner/index.js';
	import type { LayoutProps } from './$types';

	// $props() is the Svelte 5 rune for reading component inputs; `children` is the page content.
	let { children }: LayoutProps = $props();
</script>

<svelte:head>
	<link rel="icon" href={favicon} />
	<title>SkyWatch</title>
</svelte:head>

{@render children()}
<Toaster theme="dark" position="top-center" />
