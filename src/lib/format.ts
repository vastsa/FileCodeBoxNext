import { prefs } from '@/stores/prefs'

const UNITS = ['B', 'KB', 'MB', 'GB', 'TB']

export function bytesParts(n: number | string | null | undefined): [string, string] {
  let v = Number(n) || 0
  let i = 0
  while (v >= 1024 && i < UNITS.length - 1) {
    v /= 1024
    i++
  }
  const digits = i === 0 ? 0 : v >= 100 ? 0 : v >= 10 ? 1 : 2
  return [v.toFixed(digits), UNITS[i]]
}

export function bytes(n: number | string | null | undefined): string {
  const [v, u] = bytesParts(n)
  return `${v} ${u}`
}

/** 后端 use_tz=False：无时区后缀的时间是 Asia/Shanghai 墙上时间。 */
export function parseDate(s: string | number | null | undefined): Date | null {
  if (s === null || s === undefined || s === '') return null
  if (typeof s === 'number') return new Date(s > 1e12 ? s : s * 1000)
  const iso = s.includes('T') ? s : s.replace(' ', 'T')
  const d = new Date(/[zZ]|[+-]\d\d:?\d\d$/.test(iso) ? iso : `${iso}+08:00`)
  return Number.isNaN(d.getTime()) ? null : d
}

/** 本地时间 → 后端期望的 UTC+8 ISO。 */
export function toShanghaiISO(d: Date): string {
  return new Date(d.getTime() + 8 * 3600_000).toISOString().slice(0, 19) + '+08:00'
}

/** Date → <input type="datetime-local"> 值（本地时区）。 */
export function toLocalInput(d: Date | null): string {
  if (!d) return ''
  const p = (n: number) => String(n).padStart(2, '0')
  return `${d.getFullYear()}-${p(d.getMonth() + 1)}-${p(d.getDate())}T${p(d.getHours())}:${p(d.getMinutes())}`
}

export function duration(seconds: number): string {
  const s = Math.max(0, Math.round(seconds))
  const zh = prefs.lang === 'zh'
  const d = Math.floor(s / 86400)
  const h = Math.floor((s % 86400) / 3600)
  const m = Math.floor((s % 3600) / 60)
  const U = zh ? { d: '天', h: '小时', m: '分钟', s: '秒' } : { d: 'd', h: 'h', m: 'm', s: 's' }
  if (d) return zh ? `${d}${U.d}${h ? h + U.h : ''}` : `${d}d${h ? ` ${h}h` : ''}`
  if (h) return zh ? `${h}${U.h}${m ? m + U.m : ''}` : `${h}h${m ? ` ${m}m` : ''}`
  if (m) return zh ? `${m}${U.m}` : `${m}m`
  return zh ? `${s}${U.s}` : `${s}s`
}

export function relative(input: string | Date | null | undefined): string {
  const d = input instanceof Date ? input : parseDate(input ?? null)
  if (!d) return '—'
  const diff = (d.getTime() - Date.now()) / 1000
  const abs = Math.abs(diff)
  const rtf = new Intl.RelativeTimeFormat(prefs.lang === 'zh' ? 'zh-CN' : 'en', { numeric: 'auto', style: 'short' })
  if (abs < 45) return rtf.format(Math.round(diff), 'second')
  if (abs < 2700) return rtf.format(Math.round(diff / 60), 'minute')
  if (abs < 79200) return rtf.format(Math.round(diff / 3600), 'hour')
  if (abs < 2592000) return rtf.format(Math.round(diff / 86400), 'day')
  return stamp(d, true)
}

export function stamp(input: string | Date | null | undefined, withYear = false): string {
  const d = input instanceof Date ? input : parseDate(input ?? null)
  if (!d) return '—'
  const p = (n: number) => String(n).padStart(2, '0')
  const date = `${p(d.getMonth() + 1)}-${p(d.getDate())}`
  const time = `${p(d.getHours())}:${p(d.getMinutes())}`
  return withYear || d.getFullYear() !== new Date().getFullYear()
    ? `${d.getFullYear()}-${date} ${time}`
    : `${date} ${time}`
}

export function clock(input: string | Date | null | undefined): string {
  const d = input instanceof Date ? input : parseDate(input ?? null)
  if (!d) return '—'
  return d.toLocaleTimeString(prefs.lang === 'zh' ? 'zh-CN' : 'en', { hour: '2-digit', minute: '2-digit', hour12: false })
}

export function compact(n: number): string {
  return new Intl.NumberFormat(prefs.lang === 'zh' ? 'zh-CN' : 'en', { notation: 'compact', maximumFractionDigits: 1 }).format(n)
}

export function extOf(name: string): string {
  const i = name.lastIndexOf('.')
  return i > 0 ? name.slice(i + 1).toLowerCase() : ''
}

export type FileKind = 'image' | 'video' | 'audio' | 'archive' | 'code' | 'doc' | 'text' | 'file'

const KIND: Record<string, FileKind> = {}
const add = (k: FileKind, list: string) => list.split(' ').forEach((e) => (KIND[e] = k))
add('image', 'png jpg jpeg gif webp bmp svg avif heic ico')
add('video', 'mp4 mov mkv webm avi m4v')
add('audio', 'mp3 wav flac aac ogg m4a')
add('archive', 'zip rar 7z gz tgz tar bz2 xz apk dmg iso')
add('code', 'js ts tsx jsx vue py go rs java c cpp h json yaml yml toml sh html css sql md')
add('doc', 'pdf doc docx xls xlsx ppt pptx key pages numbers csv')
add('text', 'txt log')

export function kindOf(name: string, isText = false): FileKind {
  if (isText) return 'text'
  return KIND[extOf(name)] || 'file'
}
