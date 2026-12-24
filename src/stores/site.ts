import { computed, reactive } from 'vue'
import { pub, type ExpireStyle, type PublicConfig } from '@/lib/api'

const STYLES: ExpireStyle[] = ['day', 'hour', 'minute', 'count', 'forever']

function readMeta(name: string): string {
  const v = document.querySelector<HTMLMetaElement>(`meta[name="${name}"]`)?.content || ''
  return v.startsWith('{{') ? '' : v
}

export const site = reactive({
  ready: false,
  failed: false,
  config: null as PublicConfig | null,
  version: '',
  storage: '',
  opacity: Number(readMeta('fcb:opacity')) || 0.9,
})

export async function loadSite(force = false) {
  if (site.ready && !force) return
  try {
    const [{ config, meta }, health] = await Promise.all([pub.config(), pub.health().catch(() => null)])
    site.config = config
    site.version = meta?.version || health?.version || ''
    site.storage = health?.storage || ''
    site.failed = false
    if (config.name) document.title = config.name
  } catch {
    site.failed = true
  } finally {
    site.ready = true
  }
}

export const limits = computed(() => {
  const c = site.config
  const maxSeconds = c && c.max_save_seconds > 0 ? c.max_save_seconds : 7 * 86400
  const allowed = (Array.isArray(c?.allowed_file_types) ? c!.allowed_file_types : String(c?.allowed_file_types || '*').split(','))
    .map((s) => s.trim().toLowerCase())
    .filter(Boolean)
  const styles = STYLES.filter((s) => (c?.expire_style || ['day']).includes(s)).filter((s) => {
    if (s === 'day') return maxSeconds >= 86400
    if (s === 'hour') return maxSeconds >= 3600
    if (s === 'minute') return maxSeconds >= 60
    return true
  })
  return {
    uploadSize: c?.upload_size || 10 * 1024 * 1024,
    maxSeconds,
    styles: styles.length ? styles : (['day'] as ExpireStyle[]),
    allowed: allowed.length ? allowed : ['*'],
    chunk: !!c?.enable_chunk,
    open: c ? !!c.open_upload : true,
  }
})

export function maxFor(style: ExpireStyle): number {
  const s = limits.value.maxSeconds
  if (style === 'day') return Math.max(1, Math.floor(s / 86400))
  if (style === 'hour') return Math.max(1, Math.floor(s / 3600))
  if (style === 'minute') return Math.max(1, Math.floor(s / 60))
  if (style === 'count') return 999
  return 1
}

export function isTypeAllowed(name: string, mime: string): boolean {
  const rules = limits.value.allowed
  if (rules.some((r) => r === '*' || r === '*/*')) return true
  const n = name.toLowerCase()
  const m = (mime || '').toLowerCase()
  return rules.some((r) => {
    if (r.includes('/')) {
      const re = new RegExp('^' + r.replace(/[.+?^${}()|[\]\\]/g, '\\$&').replace(/\*/g, '.*') + '$')
      return re.test(m)
    }
    return n.endsWith(r.startsWith('.') ? r : `.${r}`)
  })
}
