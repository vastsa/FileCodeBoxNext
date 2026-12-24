import { request, upload, fetchBlob } from './http'

/* ───────────── Types ───────────── */
export type ExpireStyle = 'day' | 'hour' | 'minute' | 'forever' | 'count'

export interface PublicConfig {
  name: string
  description: string
  explain: string
  upload_size: number
  allowed_file_types: string[] | string
  expire_style: ExpireStyle[]
  enable_chunk: number
  open_upload: number
  notify_title: string
  notify_content: string
  show_admin_address: number
  max_save_seconds: number
  background: string
  /** 后端若提供则作为页脚 HTML（可点击链接） */
  footer_content?: string
}

export interface PublicMeta {
  version: string
}

export interface Health {
  status: string
  version: string
  storage: string
  theme: string
}

export interface ShareDetail {
  code: string
  name: string
  size: number
  type: 'text' | 'file'
  is_text: boolean
  created_at: string
  expired_at: string | null
  expired_count: number
  used_count: number
  remaining_downloads: number | null
  content: string | null
  download_url: string | null
}

export interface Expire {
  value: number
  style: ExpireStyle
}

export type Severity = 'success' | 'warning' | 'danger'

export interface StatusInsights {
  severity: Severity
  state: 'available' | 'expired' | 'storage_incomplete' | 'expiring_soon' | 'permanent'
  next_action: string
  reasons: string[]
  metrics: {
    age_seconds: number
    seconds_until_expiration: number | null
    remaining_downloads: number | null
    used_count: number
  }
}

export interface AdminFile {
  id: number
  code: string
  prefix: string
  suffix: string
  name: string
  size: number
  text: string | null
  type: 'text' | 'file'
  status: 'active' | 'expired'
  is_text: boolean
  is_expired: boolean
  is_chunked: boolean
  is_local_ref: boolean
  expired_at: string | null
  expired_count: number
  used_count: number
  remaining_downloads: number | null
  created_at: string
  file_hash: string | null
  file_path: string | null
  uuid_file_name: string | null
  upload_id: string | null
  status_insights: StatusInsights
}

export interface TimelineItem {
  key: string
  status: string
  severity: string
  timestamp: string | null
  value?: number | null
  detail?: string
}

export interface AdminFileDetail extends AdminFile {
  is_permanent: boolean
  has_download_limit: boolean
  can_download: boolean
  storage_backend: string
  timeline: TimelineItem[]
  note: string
  tags: string[]
  metadata_updated_at: string | null
}

export interface FileSummary {
  total_files: number
  active_count: number
  expired_count: number
  text_count: number
  file_count: number
  chunked_count: number
  health_attention_count: number
  health_danger_count: number
  health_warning_count: number
  expiring_soon_count: number
  storage_issue_count: number
  never_retrieved_count: number
  healthy_count: number
  permanent_count: number
  storage_used: number
  used_count: number
}

export interface FileQuery {
  page: number
  size: number
  keyword: string
  status: string
  type: string
  health: string
  sort_by: string
  sort_order: 'asc' | 'desc'
}

export interface FileList {
  page: number
  size: number
  total: number
  data: AdminFile[]
  summary: FileSummary
}

export interface Activity {
  id: string
  action: string
  target_type: string
  target_id: string | number | null
  target_name: string
  count: number
  meta: Record<string, unknown>
  created_at: string
}

export interface ActivityResult {
  activities: Activity[]
  total: number
  action_options: { value: string; label: string; count: number }[]
  target_type_options: { value: string; label: string; count: number }[]
}

export interface Dashboard extends Omit<FileSummary, 'storage_used' | 'total_files'> {
  total_files: number
  storage_used: string
  sys_uptime: number | null
  yesterday_count: number
  yesterday_size: string
  today_count: number
  today_size: string
  storage_backend: string
  upload_size_limit: number
  open_upload: number
  enable_chunk: number
  max_save_seconds: number
  top_suffixes: { suffix: string; count: number }[]
  recent_files: {
    id: number
    code: string
    name: string
    suffix: string
    size: number
    text: boolean
    expired_at: string | null
    expired_count: number
    used_count: number
    created_at: string
    is_expired: boolean
  }[]
  recent_activities: Activity[]
}

export interface ViewPreset {
  id: string
  name: string
  filters: Omit<FileQuery, 'page'>
}

export interface LocalItem {
  name: string
  path: string
  type: 'dir' | 'file'
  ctime: string
  size: number | null
}

export interface LocalListing {
  path: string
  parent: string
  truncated: boolean
  items: LocalItem[]
}

export type AdminConfig = Record<string, unknown>

export type PolicyAction = 'extend_24h' | 'extend_7d' | 'make_permanent' | 'reset_download_limit'

/* ───────────── Public ───────────── */
export const pub = {
  config: () => request<{ config: PublicConfig; meta: PublicMeta }>('/api/v1/config'),
  health: () => request<Health>('/health'),
  pickup: (code: string) => request<ShareDetail>('/share/select/', { json: { code } }),
  shareText: (text: string, e: Expire) =>
    request<{ code: string }>('/share/text/', {
      form: { text, expire_value: e.value, expire_style: e.style },
    }),
  shareFile: (file: Blob, name: string, e: Expire, onProgress: (n: number) => void, signal: AbortSignal) => {
    const fd = new FormData()
    fd.append('expire_value', String(e.value))
    fd.append('expire_style', e.style)
    fd.append('file', file, name)
    return upload<{ code: string; name: string }>({
      url: '/share/file/',
      body: fd,
      signal,
      onProgress: (l) => onProgress(l),
    })
  },
  chunkInit: (b: { file_name: string; file_size: number; chunk_size: number; file_hash: string }, signal: AbortSignal) =>
    request<{ upload_id: string; chunk_size: number; total_chunks: number; uploaded_chunks: number[] }>(
      '/chunk/upload/init/',
      { json: b, signal },
    ),
  chunkPut: (id: string, index: number, blob: Blob, onProgress: (n: number) => void, signal: AbortSignal) => {
    const fd = new FormData()
    fd.append('chunk', blob, `chunk-${index}`)
    return upload({ url: `/chunk/upload/chunk/${id}/${index}`, body: fd, signal, onProgress: (l) => onProgress(l) })
  },
  chunkComplete: (id: string, e: Expire, signal: AbortSignal) =>
    request<{ code: string; name: string }>(`/chunk/upload/complete/${id}`, {
      json: { expire_value: e.value, expire_style: e.style },
      signal,
    }),
  chunkCancel: (id: string) => request(`/chunk/upload/${id}`, { method: 'DELETE' }),
  presignInit: (b: { file_name: string; file_size: number; expire_value: number; expire_style: string }) =>
    request<{ upload_id: string; upload_url: string; mode: 'direct' | 'proxy' }>('/presign/upload/init', { json: b }),
  presignConfirm: (id: string) => request<{ code: string; name: string }>(`/presign/upload/confirm/${id}`, { method: 'POST' }),
  presignCancel: (id: string) => request(`/presign/upload/${id}`, { method: 'DELETE' }),
}

/* ───────────── Admin ───────────── */
export const admin = {
  login: (password: string) =>
    request<{ token: string; expires_at: number; expires_in: number }>('/admin/login', { json: { password } }),
  verify: () => request<{ expires_at: number }>('/admin/verify'),
  logout: () => request('/admin/logout', { method: 'POST' }),
  dashboard: () => request<Dashboard>('/admin/dashboard'),
  activities: (q: { limit?: number; action?: string; target_type?: string; keyword?: string }) =>
    request<ActivityResult>('/admin/activities', { query: q }),

  files: (q: FileQuery) => request<FileList>('/admin/file/list', { query: { ...q } }),
  file: (id: number) => request<AdminFileDetail>('/admin/file/detail', { query: { id } }),
  updateFile: (b: {
    id: number
    code?: string
    prefix?: string
    suffix?: string
    expired_at?: string
    expired_count?: number
  }) => request('/admin/file/update', { method: 'PATCH', json: b }),
  deleteFile: (id: number) => request('/admin/file/delete', { method: 'DELETE', json: { id } }),
  deleteFiles: (ids: number[]) => request<{ deleted_count: number }>('/admin/file/batch-delete', { json: { ids } }),
  policy: (id: number, action: PolicyAction, download_limit?: number) =>
    request<AdminFileDetail>('/admin/file/policy-action', { json: { id, action, download_limit } }),
  batchPolicy: (ids: number[], action: PolicyAction, download_limit?: number) =>
    request<{ updated_count?: number }>('/admin/file/batch-policy-action', { json: { ids, action, download_limit } }),
  metadata: (id: number, patch: { note?: string; tags?: string[] }) =>
    request<AdminFileDetail>('/admin/file/metadata', { json: { id, ...patch } }),
  preview: (id: number, max_chars = 20000) =>
    request<{ content: string; length: number; truncated: boolean }>('/admin/file/preview', { query: { id, max_chars } }),
  download: (id: number) => fetchBlob('/admin/file/download', { id }),

  presets: () => request<{ presets: ViewPreset[] }>('/admin/file/view-presets'),
  savePreset: (p: { id?: string; name: string; filters: Omit<FileQuery, 'page'> }) =>
    request<ViewPreset>('/admin/file/view-presets', { json: p }),
  deletePreset: (id: string) => request('/admin/file/view-presets/delete', { json: { id } }),

  config: () => request<AdminConfig>('/admin/config/get'),
  saveConfig: (patch: AdminConfig) => request('/admin/config/update', { method: 'PATCH', json: patch }),

  local: (path: string) => request<LocalListing>('/admin/local/lists', { query: { path } }),
  localDelete: (filename: string) => request('/admin/local/delete', { method: 'DELETE', json: { filename } }),
  localShare: (filename: string, e: Expire) =>
    request<{ code: string; name: string; id: number }>('/admin/local/share', {
      json: { filename, expire_value: e.value, expire_style: e.style },
    }),
}
