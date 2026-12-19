import tailwindcss from '@tailwindcss/vite';
import adapter from '@sveltejs/adapter-static';
import { sveltekit } from '@sveltejs/kit/vite';
import { defineConfig } from 'vite';

export default defineConfig({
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
