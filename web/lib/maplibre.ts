import { setWorkerUrl } from 'maplibre-gl'

// The bundler moves MapLibre, so it can no longer find its own worker file. Point it there.
setWorkerUrl(new URL('maplibre-gl/dist/maplibre-gl-worker.mjs', import.meta.url).href)
