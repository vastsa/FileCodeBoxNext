import { API_BASE } from './http'

export async function copyText(text: string): Promise<boolean> {
  try {
    if (navigator.clipboard && window.isSecureContext) {
      await navigator.clipboard.writeText(text)
      return true
    }
  } catch {
    /* fall through */
  }
  // 局域网 http 部署没有 Clipboard API
  const ta = document.createElement('textarea')
  ta.value = text
  ta.setAttribute('readonly', '')
  ta.style.cssText = 'position:fixed;top:-1000px;opacity:0'
  document.body.appendChild(ta)
  ta.select()
  let ok = false
  try {
    ok = document.execCommand('copy')
  } catch {
    ok = false
  }
  ta.remove()
  return ok
}

/** API 绝对地址：同源部署用当前 origin，分离部署用 VITE_API_BASE。 */
export function absApi(path: string): string {
  if (/^https?:\/\//i.test(path)) return path
  if (/^https?:\/\//i.test(API_BASE)) return API_BASE + path
  return window.location.origin + API_BASE + path
}

export function pickupLink(code: string): string {
  return `${window.location.origin}${window.location.pathname}#/?code=${encodeURIComponent(code)}`
}

export function cliCommand(code: string): string {
  return `curl -fJLO '${absApi(`/share/select/?code=${encodeURIComponent(code)}`)}'`
}

export function saveBlob(blob: Blob, name: string) {
  const url = URL.createObjectURL(blob)
  const a = document.createElement('a')
  a.href = url
  a.download = name
  document.body.appendChild(a)
  a.click()
  a.remove()
  setTimeout(() => URL.revokeObjectURL(url), 4000)
}

const ALLOWED = new Set(['A', 'B', 'STRONG', 'I', 'EM', 'U', 'BR', 'P', 'SPAN', 'CODE', 'UL', 'OL', 'LI', 'SMALL'])

/** 公告允许少量 HTML：白名单标签 + 仅 http(s)/mailto 链接。 */
export function sanitizeHtml(html: string): string {
  const doc = new DOMParser().parseFromString(`<div>${html}</div>`, 'text/html')
  const root = doc.body.firstElementChild as HTMLElement
  const walk = (node: Element) => {
    for (const child of Array.from(node.children)) {
      if (!ALLOWED.has(child.tagName)) {
        child.replaceWith(doc.createTextNode(child.textContent || ''))
        continue
      }
      for (const attr of Array.from(child.attributes)) {
        const keep = child.tagName === 'A' && attr.name === 'href' && /^(https?:|mailto:)/i.test(attr.value.trim())
        if (!keep) child.removeAttribute(attr.name)
      }
      if (child.tagName === 'A') {
        child.setAttribute('target', '_blank')
        child.setAttribute('rel', 'noopener noreferrer')
      }
      walk(child)
    }
  }
  walk(root)
  return root.innerHTML
}
