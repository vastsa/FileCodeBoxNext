const SHARE_CACHE = 'fcb-share-target-v1'

interface SharedMeta {
  title?: string
  text?: string
  url?: string
  files?: { key: string; name: string; type: string; size: number }[]
}

export async function consumeSharedTarget(): Promise<{ files: File[]; text: string } | null> {
  if (typeof caches === 'undefined') return null
  try {
    const cache = await caches.open(SHARE_CACHE)
    const metaResp = await cache.match('/__shared__/meta')
    if (!metaResp) return null
    const meta = (await metaResp.json()) as SharedMeta

    const files: File[] = []
    for (const item of meta.files || []) {
      const resp = await cache.match(item.key)
      if (!resp) continue
      const blob = await resp.blob()
      files.push(new File([blob], item.name, { type: item.type || blob.type || 'application/octet-stream' }))
    }

    const parts = [meta.title, meta.text, meta.url].map((s) => (s || '').trim()).filter(Boolean)
    const deduped: string[] = []
    for (const p of parts) {
      if (!deduped.includes(p)) deduped.push(p)
    }

    // Wipe immediately so shared payloads never linger on disk.
    await caches.delete(SHARE_CACHE)
    if (!files.length && !deduped.length) return null
    return { files, text: deduped.join('\n') }
  } catch {
    try {
      await caches.delete(SHARE_CACHE)
    } catch {
      /* ignore */
    }
    return null
  }
}
