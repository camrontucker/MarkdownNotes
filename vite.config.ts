import react from '@vitejs/plugin-react'
import { defineConfig, type Plugin } from 'vite'

/**
 * Writes sw.js, the offline service worker, with the list of every built file baked in, so after the first
 * visit the whole app (including parts loaded on first use, like diagrams) is cached and works offline.
 * The list changes with each build, which is also what tells browsers there's a new version.
 */
function serviceWorker(): Plugin {
  return {
    name: 'service-worker',
    apply: 'build',
    generateBundle(_options, bundle) {
      // Very large files (the handwriting engine) are left out of the install, so everyone doesn't download
      // them up front; the handwriting reader fetches and caches them the first time it's used.
      const size = (f: string) => {
        const item = bundle[f]
        return item.type === 'asset' ? (typeof item.source === 'string' ? item.source.length : item.source.byteLength) : item.code.length
      }
      const files = ['./', ...Object.keys(bundle).filter((f) => size(f) < 2_000_000).map((f) => `./${f}`)]
      const version = Object.keys(bundle).filter((f) => f.startsWith('assets/')).sort().join('|')
      this.emitFile({
        type: 'asset',
        fileName: 'sw.js',
        source: SW_TEMPLATE.replace('__FILES__', JSON.stringify(files)).replace('__VERSION__', JSON.stringify(hash(version + SW_TEMPLATE))),
      })
    },
  }
}

function hash(s: string) {
  let h = 0
  for (let i = 0; i < s.length; i++) h = (Math.imul(31, h) + s.charCodeAt(i)) | 0
  return (h >>> 0).toString(36)
}

const SW_TEMPLATE = `// Generated at build time (see vite.config.ts).
const FILES = __FILES__;
const CACHE = 'mdnotes-' + __VERSION__;
self.addEventListener('install', (event) => {
  event.waitUntil(caches.open(CACHE).then((c) => c.addAll(FILES)).then(() => self.skipWaiting()));
});

self.addEventListener('activate', (event) => {
  // Drop older versions' caches once this one is ready.
  event.waitUntil(
    caches.keys()
      .then((keys) => Promise.all(keys.filter((k) => k.startsWith('mdnotes-') && k !== CACHE).map((k) => caches.delete(k))))
      .then(() => self.clients.claim())
  );
});

self.addEventListener('fetch', (event) => {
  const req = event.request;
  if (req.method !== 'GET' || new URL(req.url).origin !== self.location.origin) return;
  if (req.mode === 'navigate') {
    // The page: fresh when online (so updates arrive), cached when offline.
    event.respondWith(
      fetch(req).then((res) => {
        const copy = res.clone();
        caches.open(CACHE).then((c) => c.put('./', copy));
        return res;
      }).catch(() => caches.match('./'))
    );
    return;
  }
  // Built files have content hashes in their names, so a cached copy is always right.
  // ignoreVary: files were cached from plain requests, but the page's module scripts are requested with an
  // Origin header, and a server's "Vary: Origin" would otherwise make every lookup miss.
  // (The large files left out at install, the handwriting engine, are cached by the handwriting reader itself.)
  event.respondWith(caches.match(req, { ignoreVary: true }).then((hit) => hit || fetch(req)));
});
`

// https://vite.dev/config/
// Hosted only (GitHub Pages): a small main bundle, with heavy parts such as diagrams split into files
// loaded on first use. Relative paths so it works under the repo's sub-path.
export default defineConfig({
  base: './',
  plugins: [react(), serviceWorker()],
})
