import { extOf } from './format'

export type PreviewKind = 'image' | 'video' | 'audio' | 'pdf' | 'markdown' | 'json' | 'csv' | 'html' | 'code' | 'text'

const MAP: Record<string, PreviewKind> = {}
const add = (kind: PreviewKind, exts: string) => exts.split(' ').forEach((e) => (MAP[e] = kind))

add('image', 'png jpg jpeg gif webp bmp svg avif ico')
add('video', 'mp4 webm mov m4v ogv')
add('audio', 'mp3 wav ogg m4a flac aac opus')
add('pdf', 'pdf')
add('markdown', 'md markdown mdx')
add('json', 'json jsonc')
add('csv', 'csv tsv')
add('html', 'html htm')
add(
  'code',
  'js ts tsx jsx vue py go rs java c cpp h hpp cs rb php sh bash zsh yaml yml toml ini conf xml css scss less sql dockerfile makefile gitignore',
)
add('text', 'txt log')

export const MAX_AUTO_IMAGE_PUBLIC = 15 * 1024 * 1024
export const MAX_AUTO_IMAGE_ADMIN = 5 * 1024 * 1024
export const MAX_AUTO_TEXT_PUBLIC = 512 * 1024
export const MAX_AUTO_TEXT_ADMIN = 256 * 1024
export const MAX_MANUAL_BLOB = 50 * 1024 * 1024
export const MAX_TEXT_CHARS = 100_000

export function previewKindOf(name: string, isText = false): PreviewKind | null {
  if (isText) return 'text'
  const base = name.split('/').pop()?.toLowerCase() || ''
  if (base === 'dockerfile' || base === 'makefile') return 'code'
  return MAP[extOf(name)] || null
}

export function isTextPreviewKind(kind: PreviewKind | null): boolean {
  return (
    kind === 'markdown' ||
    kind === 'json' ||
    kind === 'csv' ||
    kind === 'html' ||
    kind === 'code' ||
    kind === 'text'
  )
}

export async function decodeTextBlob(
  blob: Blob,
  maxChars = MAX_TEXT_CHARS,
): Promise<{ text: string; truncated: boolean }> {
  const maxBytes = maxChars * 4
  const sliceTruncated = blob.size > maxBytes
  const raw = await (sliceTruncated ? blob.slice(0, maxBytes) : blob).text()
  if (raw.length > maxChars) {
    return { text: raw.slice(0, maxChars), truncated: true }
  }
  return { text: raw, truncated: sliceTruncated }
}

export function looksLikeMarkdown(text: string): boolean {
  const sample = text.slice(0, 8000)
  return (
    /^#{1,6}\s+\S/m.test(sample) ||
    /```[\s\S]*?```/.test(sample) ||
    /^[-*]\s+\S/m.test(sample) ||
    /\[[^\]]+\]\(https?:\/\/[^)\s]+\)/.test(sample) ||
    /\*\*[^*\n]+\*\*/.test(sample)
  )
}

export function tryFormatJson(text: string): string | null {
  const trimmed = text.trim()
  if (!trimmed || (trimmed[0] !== '{' && trimmed[0] !== '[')) return null
  try {
    const parsed = JSON.parse(trimmed)
    if (parsed && typeof parsed === 'object') {
      return JSON.stringify(parsed, null, 2)
    }
    return null
  } catch {
    return null
  }
}

function escapeHtml(s: string): string {
  return s
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;')
}

function renderInline(escaped: string): string {
  const codeTokens: string[] = []
  let out = escaped.replace(/`([^`\n]+)`/g, (_, code: string) => {
    const idx = codeTokens.push(`<code>${code}</code>`) - 1
    return `\u0000C${idx}\u0000`
  })
  // Links: escaped string still contains raw () and [], safe URL check strictly http(s) / mailto
  out = out.replace(/\[([^\]]+)\]\(([^)\s]+)\)/g, (full, label: string, rawUrl: string) => {
    const url = rawUrl.replace(/&amp;/g, '&')
    if (!/^(https?:\/\/|mailto:)/i.test(url)) return full
    return `<a href="${escapeHtml(url)}" target="_blank" rel="noopener noreferrer">${label}</a>`
  })
  out = out.replace(/\*\*([^*\n]+)\*\*/g, '<strong>$1</strong>')
  out = out.replace(/~~([^~\n]+)~~/g, '<del>$1</del>')
  out = out.replace(/(^|[^*])\*([^*\n]+)\*(?!\*)/g, '$1<em>$2</em>')
  out = out.replace(/\u0000C(\d+)\u0000/g, (_, i: string) => codeTokens[Number(i)])
  return out
}

/** XSS-safe lightweight Markdown renderer: escapes all HTML before parsing. */
export function renderMarkdown(src: string): string {
  const escaped = escapeHtml(src.replace(/\r\n?/g, '\n'))
  const blocks: string[] = []
  const withPlaceholders = escaped.replace(/```([a-zA-Z0-9_+-]*)\n?([\s\S]*?)```/g, (_, _lang: string, code: string) => {
    const idx = blocks.push(`<pre><code>${code.replace(/\n$/, '')}</code></pre>`) - 1
    return `\n\u0000B${idx}\u0000\n`
  })

  const lines = withPlaceholders.split('\n')
  const html: string[] = []
  let listType: 'ul' | 'ol' | null = null
  let quoteLines: string[] = []
  let paraLines: string[] = []

  const flushPara = () => {
    if (!paraLines.length) return
    html.push(`<p>${paraLines.map(renderInline).join('<br>')}</p>`)
    paraLines = []
  }
  const flushList = () => {
    if (!listType) return
    html.push(`</${listType}>`)
    listType = null
  }
  const flushQuote = () => {
    if (!quoteLines.length) return
    html.push(`<blockquote>${quoteLines.map(renderInline).join('<br>')}</blockquote>`)
    quoteLines = []
  }
  const flushAll = () => {
    flushPara()
    flushList()
    flushQuote()
  }

  for (const line of lines) {
    const trimmed = line.trim()
    const blockMatch = /^\u0000B(\d+)\u0000$/.exec(trimmed)
    if (blockMatch) {
      flushAll()
      html.push(blocks[Number(blockMatch[1])])
      continue
    }
    if (!trimmed) {
      flushAll()
      continue
    }
    if (/^(-{3,}|\*{3,}|_{3,})$/.test(trimmed)) {
      flushAll()
      html.push('<hr>')
      continue
    }
    const heading = /^(#{1,6})\s+(.*)$/.exec(trimmed)
    if (heading) {
      flushAll()
      const lvl = heading[1].length
      html.push(`<h${lvl}>${renderInline(heading[2])}</h${lvl}>`)
      continue
    }
    const quote = /^&gt;\s?(.*)$/.exec(trimmed)
    if (quote) {
      flushPara()
      flushList()
      quoteLines.push(quote[1])
      continue
    }
    const ul = /^[-*+]\s+(.*)$/.exec(trimmed)
    if (ul) {
      flushPara()
      flushQuote()
      if (listType !== 'ul') {
        flushList()
        html.push('<ul>')
        listType = 'ul'
      }
      html.push(`<li>${renderInline(ul[1])}</li>`)
      continue
    }
    const ol = /^\d+\.\s+(.*)$/.exec(trimmed)
    if (ol) {
      flushPara()
      flushQuote()
      if (listType !== 'ol') {
        flushList()
        html.push('<ol>')
        listType = 'ol'
      }
      html.push(`<li>${renderInline(ol[1])}</li>`)
      continue
    }
    flushList()
    flushQuote()
    paraLines.push(line)
  }

  flushAll()
  return html.join('')
}

export function parseCsv(
  src: string,
  delimiter: ',' | '\t' = ',',
  maxRows = 100,
  maxCols = 30,
): { rows: string[][]; truncated: boolean } {
  const rows: string[][] = []
  let row: string[] = []
  let field = ''
  let inQuotes = false
  let truncated = false
  const text = src.replace(/^\uFEFF/, '')

  const pushField = () => {
    if (row.length < maxCols) row.push(field)
    else truncated = true
    field = ''
  }

  const pushRow = () => {
    if (row.length === 1 && row[0] === '' && !inQuotes) {
      row = []
      return
    }
    rows.push(row)
    row = []
  }

  for (let i = 0; i < text.length; i++) {
    const ch = text[i]
    if (inQuotes) {
      if (ch === '"') {
        if (text[i + 1] === '"') {
          field += '"'
          i++
        } else {
          inQuotes = false
        }
      } else {
        field += ch
      }
      continue
    }
    if (ch === '"' && field === '') {
      inQuotes = true
    } else if (ch === delimiter) {
      pushField()
    } else if (ch === '\r' || ch === '\n') {
      if (ch === '\r' && text[i + 1] === '\n') i++
      pushField()
      pushRow()
      if (rows.length >= maxRows) {
        if (i < text.length - 1) truncated = true
        break
      }
    } else {
      field += ch
    }
  }

  if (rows.length < maxRows && (field !== '' || row.length > 0)) {
    pushField()
    pushRow()
  }

  return { rows, truncated }
}
