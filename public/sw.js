/* Minimal privacy-first Service Worker for PWA Web Share Target only.
 * Never caches API responses, auth tokens, or user downloads.
 */
const SHARE_CACHE = 'fcb-share-target-v1'
const MAX_SHARED_FILES = 20
const MAX_SHARED_BYTES = 100 * 1024 * 1024

self.addEventListener('install', () => {
  self.skipWaiting()
})

self.addEventListener('activate', (event) => {
  event.waitUntil(self.clients.claim())
})

self.addEventListener('fetch', (event) => {
  const url = new URL(event.request.url)
  if (event.request.method !== 'POST' || url.pathname !== '/share-target') {
    return
  }

  event.respondWith(
    (async () => {
      try {
        const formData = await event.request.formData()
        const title = String(formData.get('title') || '').trim()
        const text = String(formData.get('text') || '').trim()
        const sharedUrl = String(formData.get('url') || '').trim()

        const rawFiles = formData.getAll('files')
        const files = []
        let totalBytes = 0
        for (const item of rawFiles) {
          if (!(item instanceof File) || files.length >= MAX_SHARED_FILES) continue
          if (totalBytes + item.size > MAX_SHARED_BYTES) break
          totalBytes += item.size
          files.push(item)
        }

        await caches.delete(SHARE_CACHE)
        const cache = await caches.open(SHARE_CACHE)
        const meta = {
          title,
          text,
          url: sharedUrl,
          files: files.map((f, i) => ({
            key: `/__shared__/file/${i}`,
            name: f.name || `shared-${i}`,
            type: f.type || 'application/octet-stream',
            size: f.size,
          })),
        }
        await cache.put(
          '/__shared__/meta',
          new Response(JSON.stringify(meta), {
            headers: { 'Content-Type': 'application/json' },
          }),
        )
        for (let i = 0; i < files.length; i++) {
          await cache.put(
            `/__shared__/file/${i}`,
            new Response(files[i], {
              headers: { 'Content-Type': files[i].type || 'application/octet-stream' },
            }),
          )
        }
        return Response.redirect('/#/send?shared=1', 303)
      } catch {
        return Response.redirect('/#/send', 303)
      }
    })(),
  )
})
