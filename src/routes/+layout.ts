// Map libraries need the browser (window, WebGL), so no server-side rendering.
// prerender = true emits a static index.html for the adapter-static build.
export const ssr = false;
export const prerender = true;
