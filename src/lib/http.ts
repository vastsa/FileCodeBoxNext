import { session } from '@/stores/session'

export const API_BASE = (import.meta.env.VITE_API_BASE || '').replace(/\/$/, '')

export class ApiError extends Error {
  constructor(
    message: string,
    public status: number,
  ) {
    super(message)
  }
}

type Query = Record<string, string | number | boolean | undefined | null>

export interface RequestOptions {
  method?: 'GET' | 'POST' | 'PUT' | 'PATCH' | 'DELETE'
  json?: unknown
  form?: Record<string, string | number | Blob>
  query?: Query
  headers?: Record<string, string>
  signal?: AbortSignal
}

export function apiUrl(path: string, query?: Query): string {
  const url = /^https?:\/\//i.test(path) ? path : API_BASE + path
  if (!query) return url
  const qs = Object.entries(query)
    .filter(([, v]) => v !== undefined && v !== null && v !== '')
    .map(([k, v]) => `${encodeURIComponent(k)}=${encodeURIComponent(String(v))}`)
    .join('&')
  return qs ? `${url}${url.includes('?') ? '&' : '?'}${qs}` : url
}

/** 把 FastAPI / APIResponse 的各种 detail 形态压成一句人话。 */
export function readDetail(body: unknown): string {
  if (body == null) return ''
  if (typeof body === 'string') return body
  if (Array.isArray(body)) {
    return body
      .map((item) => (typeof item === 'object' && item && 'msg' in item ? String(item.msg) : readDetail(item)))
      .filter(Boolean)
      .join('；')
  }
  if (typeof body === 'object') {
    const o = body as Record<string, unknown>
    if ('detail' in o) return readDetail(o.detail)
    if (typeof o.message === 'string' && o.message !== 'ok') return o.message
    if (typeof o.msg === 'string') return o.msg
  }
  return ''
}

function authHeaders(): Record<string, string> {
  return session.token ? { Authorization: `Bearer ${session.token}` } : {}
}

function handleStatus(status: number) {
  if (status === 428) {
    window.location.href = API_BASE + '/setup'
  }
  if (status === 401 && session.token) {
    session.clear()
    window.dispatchEvent(new CustomEvent('locker:unauthorized'))
  }
}

function buildBody(opts: RequestOptions): { body?: BodyInit; headers: Record<string, string> } {
  if (opts.json !== undefined) {
    return { body: JSON.stringify(opts.json), headers: { 'Content-Type': 'application/json' } }
  }
  if (opts.form) {
    const fd = new FormData()
    for (const [k, v] of Object.entries(opts.form)) fd.append(k, v instanceof Blob ? v : String(v))
    return { body: fd, headers: {} }
  }
  return { headers: {} }
}

export async function request<T = unknown>(path: string, opts: RequestOptions = {}): Promise<T> {
  const { body, headers } = buildBody(opts)
  let res: Response
  try {
    res = await fetch(apiUrl(path, opts.query), {
      method: opts.method || (body ? 'POST' : 'GET'),
      headers: { Accept: 'application/json', ...headers, ...(opts.headers || {}), ...authHeaders() },
      body,
      signal: opts.signal,
    })
  } catch (err) {
    if ((err as Error).name === 'AbortError') throw err
    throw new ApiError('network', 0)
  }
  handleStatus(res.status)

  const type = res.headers.get('content-type') || ''
  const data: unknown = type.includes('json') ? await res.json().catch(() => null) : await res.text()

  if (!res.ok) throw new ApiError(readDetail(data) || res.statusText || 'error', res.status)
  // APIResponse 可能以 HTTP 200 携带业务错误码（如 404 取件码不存在）
  if (data && typeof data === 'object' && 'code' in data) {
    const code = Number((data as { code: unknown }).code)
    if (code && code !== 200) throw new ApiError(readDetail(data) || 'error', code)
    return (data as unknown as { detail: T }).detail
  }
  return data as T
}

export interface UploadOptions {
  url: string
  method?: 'POST' | 'PUT'
  body: XMLHttpRequestBodyInit
  headers?: Record<string, string>
  withAuth?: boolean
  onProgress?: (loaded: number, total: number) => void
  signal?: AbortSignal
}

/** XHR 上传：fetch 拿不到上行进度。 */
export function upload<T = unknown>(opts: UploadOptions): Promise<T> {
  return new Promise((resolve, reject) => {
    const xhr = new XMLHttpRequest()
    xhr.open(opts.method || 'POST', apiUrl(opts.url))
    const headers = { ...(opts.headers || {}), ...(opts.withAuth === false ? {} : authHeaders()) }
    for (const [k, v] of Object.entries(headers)) xhr.setRequestHeader(k, v)
    xhr.upload.onprogress = (e) => opts.onProgress?.(e.loaded, e.total)
    xhr.onerror = () => reject(new ApiError('network', 0))
    xhr.onabort = () => reject(new DOMException('aborted', 'AbortError'))
    xhr.onload = () => {
      handleStatus(xhr.status)
      let data: unknown = xhr.responseText
      try {
        data = xhr.responseText ? JSON.parse(xhr.responseText) : null
      } catch {
        /* 直传 S3 返回 XML/空串 */
      }
      if (xhr.status < 200 || xhr.status >= 300) {
        return reject(new ApiError(readDetail(data) || xhr.statusText || 'error', xhr.status))
      }
      if (data && typeof data === 'object' && 'code' in data) {
        const code = Number((data as { code: unknown }).code)
        if (code && code !== 200) return reject(new ApiError(readDetail(data), code))
        return resolve((data as unknown as { detail: T }).detail)
      }
      resolve(data as T)
    }
    opts.signal?.addEventListener('abort', () => xhr.abort(), { once: true })
    xhr.send(opts.body)
  })
}

/** 带鉴权拉取二进制（管理端下载 / 预览）。文本分享会以 JSON detail 返回。 */
export async function fetchBlob(path: string, query?: Query): Promise<{ blob: Blob; name: string | null }> {
  const res = await fetch(apiUrl(path, query), { headers: authHeaders() })
  handleStatus(res.status)
  if (!res.ok) {
    const data = await res.json().catch(() => null)
    throw new ApiError(readDetail(data) || res.statusText, res.status)
  }
  const type = res.headers.get('content-type') || ''
  if (type.includes('application/json')) {
    const data = await res.json()
    return { blob: new Blob([String(data?.detail ?? '')], { type: 'text/plain;charset=utf-8' }), name: null }
  }
  const cd = res.headers.get('content-disposition') || ''
  const star = /filename\*=(?:UTF-8'')?([^;]+)/i.exec(cd)
  const plain = /filename="?([^";]+)"?/i.exec(cd)
  const name = star ? decodeURIComponent(star[1].trim()) : plain ? plain[1] : null
  return { blob: await res.blob(), name }
}
