import type { Plugin } from "vite";
export function offlineShell(): Plugin {
  let base = "/";
  return {
    name: "recall-offline-shell",
    apply: "build",
    configResolved(config) {
      base = config.base;
    },
    generateBundle(_options, bundle) {
      const files = [
        base,
        base + "index.html",
        base + "favicon.svg",
        base + "manifest.webmanifest",
        base + "voice-capture-worklet.js",
        ...Object.keys(bundle)
          .filter((f) => /\.(js|css|woff2|mjs)$/.test(f))
          .map((f) => base + f),
      ];
      const prefix = "recall-shell-" + encodeURIComponent(base) + "-";
      const version = prefix + Date.now();
      this.emitFile({
        type: "asset",
        fileName: "sw.js",
        source: `const CACHE=${JSON.stringify(version)};const PREFIX=${JSON.stringify(prefix)};const BASE=${JSON.stringify(base)};const FILES=${JSON.stringify(files)};
self.addEventListener('install',e=>e.waitUntil(caches.open(CACHE).then(c=>c.addAll(FILES)).then(()=>self.skipWaiting())));
self.addEventListener('activate',e=>e.waitUntil(caches.keys().then(keys=>Promise.all(keys.filter(k=>k.startsWith(PREFIX)&&k!==CACHE).map(k=>caches.delete(k)))).then(()=>self.clients.claim())));
self.addEventListener('fetch',e=>{const u=new URL(e.request.url);if(e.request.method!=='GET'||u.origin!==self.location.origin||!u.pathname.startsWith(BASE)||u.pathname.startsWith(BASE+'api/'))return;if(e.request.mode==='navigate'){e.respondWith(fetch(e.request).then(r=>r.status===404?caches.open(CACHE).then(c=>c.match(BASE+'index.html',{ignoreVary:true})):r).catch(()=>caches.open(CACHE).then(c=>c.match(BASE+'index.html',{ignoreVary:true}))));return;}if(FILES.includes(u.pathname))e.respondWith(caches.open(CACHE).then(c=>c.match(e.request,{ignoreVary:true})).then(c=>c||fetch(e.request)));});`,
      });
      // Pages has no SPA rewrite support. Its 404 document returns through the real
      // index, which restores the path before Supabase processes any auth fragment.
      this.emitFile({
        type: "asset",
        fileName: "404.html",
        source: `<!doctype html><html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>Opening ReCall</title></head><body><p>Opening ReCall…</p><script>const base=${JSON.stringify(base)};if(location.pathname.startsWith(base)&&location.pathname!==base){try{sessionStorage.setItem('recall.pages.redirect:'+base,location.pathname+location.search+location.hash);location.replace(base);}catch{document.body.textContent='Open the ReCall home page to continue.';}}</script></body></html>`,
      });
    },
  };
}
