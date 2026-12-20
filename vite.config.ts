import tailwindcss from '@tailwindcss/vite';
import adapter from '@sveltejs/adapter-static';
import { sveltekit } from '@sveltejs/kit/vite';
import { defineConfig } from 'vite';
import { viteStaticCopy } from 'vite-plugin-static-copy';

// Cesium loads Web Workers, images and widget assets at runtime from CESIUM_BASE_URL.
// We copy those folders to /cesium in the build output (and vite-plugin-static-copy serves them
// from the same URL in `vite dev`), then tell Cesium where they live via `define` below.
const cesiumDir = 'node_modules/cesium/Build/Cesium';

export default defineConfig({
	// Replaced at build time in the code; Cesium reads the global CESIUM_BASE_URL.
	define: { CESIUM_BASE_URL: JSON.stringify('/cesium') },
	// In dev the browser talks to vite (5173); /ws is proxied to `wrangler dev` (8787),
	// so the client can always use same-origin /ws, in dev and in production.
	// MapLibre loads its web worker from a URL next to its own file; Vite's dependency
	// pre-bundling moves the file and breaks that URL, so serve MapLibre as-is.
	optimizeDeps: { exclude: ['maplibre-gl'] },
	server: {
		proxy: { '/ws': { target: 'ws://localhost:8787', ws: true } }
	},
	plugins: [
		tailwindcss(),
		viteStaticCopy({
			targets: ['Workers', 'Assets', 'Widgets', 'ThirdParty'].map((d) => ({ src: `${cesiumDir}/${d}`, dest: 'cesium', rename: { stripBase: 4 } }))
		}),
		sveltekit({
			compilerOptions: {
				// Force runes mode for the project, except for libraries. Can be removed in svelte 6.
				runes: ({ filename }) =>
					filename.split(/[/\\]/).includes('node_modules') ? undefined : true
			},

			// adapter-auto only supports some environments, see https://svelte.dev/docs/kit/adapter-auto for a list.
			// If your environment is not supported, or you settled on a specific environment, switch out the adapter.
			// See https://svelte.dev/docs/kit/adapters for more information about adapters.
			adapter: adapter({ fallback: 'index.html' })
		})
	]
});
