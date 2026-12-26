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
  p2p_enabled?: number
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

export interface ParcelItemDetail {
  id: number
  name: string
  size: number
  content_type: string
  download_url: string
}

export interface CollectBoxPublic {
  drop_code: string
  title: string
  description: string
  max_files: number
  submitted_count: number
  remaining_slots: number
  max_file_size: number
  allowed_exts: string[]
  expires_at: string | null
  is_closed: boolean
}

export interface CollectBoxCreated extends CollectBoxPublic {
  id: number
  manage_token: string
}

export interface CollectSubmission {
  id: number
  name: string
  kind: 'file' | 'text'
  size: number
  content_type: string
  sender_note: string
  text: string | null
  created_at: string
  download_url: string | null
}

export interface CollectManageDetail extends CollectBoxPublic {
  total_size: number
  created_at: string
  zip_url: string
  submissions: CollectSubmission[]
}

export interface AdminParcel {
  id: number
  code: string
  title: string
  file_count: number
  total_size: number
  used_count: number
  expired_at: string | null
  expired_count: number
  is_expired: boolean
  created_at: string
}

export interface AdminCollectBox {
  id: number
  drop_code: string
  title: string
  submitted_count: number
  max_files: number
  total_size: number
  is_closed: boolean
  is_expired: boolean
  expires_at: string | null
  created_at: string
}

export interface P2PFileInfo {
  name: string
  size: number
  type: string
}

export interface ShareDetail {
  code: string
  name: string
  size: number
  type: 'text' | 'file' | 'parcel' | 'collect_box' | 'p2p'
  is_text: boolean
  is_parcel?: boolean
  is_encrypted?: boolean
  enc_meta?: string | null
  burn_after_view?: boolean
  created_at: string
  expired_at: string | null
  expired_count: number
  used_count: number
  remaining_downloads: number | null
  content: string | null
  download_url: string | null
  // parcel
  title?: string
  note?: string | null
  file_count?: number
  zip_url?: string
  items?: ParcelItemDetail[]
  // collect_box
  drop_code?: string
  description?: string
  max_files?: number
  submitted_count?: number
  remaining_slots?: number
  is_closed?: boolean
  // p2p
  p2p_state?: 'waiting' | 'paired' | 'fallback' | 'closed'
  fallback_code?: string | null
  files?: P2PFileInfo[]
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
  is_encrypted?: boolean
  burn_after_view?: boolean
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

export interface WebhookTestResult {
  ok: boolean
  status_code: number | null
  latency_ms: number
  format: string
  error: string | null
}

export type PolicyAction = 'extend_24h' | 'extend_7d' | 'make_permanent' | 'reset_download_limit'

/* ───────────── Public ───────────── */
export const pub = {
  config: () => request<{ config: PublicConfig; meta: PublicMeta }>('/api/v1/config'),
  health: () => request<Health>('/health'),
  pickup: (code: string) => request<ShareDetail>('/share/select/', { json: { code } }),
  shareText: (
    text: string,
    e: Expire,
    opts?: { is_encrypted?: boolean; enc_meta?: string; burn_after_view?: boolean },
  ) =>
    request<{ code: string }>('/share/text/', {
      form: {
        text,
        expire_value: e.value,
        expire_style: e.style,
        ...(opts?.is_encrypted ? { is_encrypted: 'true', enc_meta: opts.enc_meta || '' } : {}),
        ...(opts?.burn_after_view ? { burn_after_view: 'true' } : {}),
      },
    }),
  shareFile: (
    file: Blob,
    name: string,
    e: Expire,
    onProgress: (n: number) => void,
    signal: AbortSignal,
    opts?: { is_encrypted?: boolean; enc_meta?: string; burn_after_view?: boolean },
  ) => {
    const fd = new FormData()
    fd.append('expire_value', String(e.value))
    fd.append('expire_style', e.style)
    if (opts?.is_encrypted) {
      fd.append('is_encrypted', 'true')
      fd.append('enc_meta', opts.enc_meta || '')
    }
    if (opts?.burn_after_view) {
      fd.append('burn_after_view', 'true')
    }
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

/* ───────────── Parcels ───────────── */
export const parcel = {
  init: (b: { title?: string; note?: string; expire_value: number; expire_style: string }, signal?: AbortSignal) =>
    request<{ parcel_id: number; draft_token: string; max_files: number }>('/parcel/init', { json: b, signal }),
  uploadItem: (
    parcelId: number,
    draftToken: string,
    file: Blob,
    name: string,
    onProgress: (loaded: number) => void,
    signal: AbortSignal,
  ) => {
    const fd = new FormData()
    fd.append('file', file, name)
    return upload<{ item_id: number; name: string; size: number; file_count: number; total_size: number }>({
      url: `/parcel/${parcelId}/item`,
      body: fd,
      headers: { 'X-Parcel-Token': draftToken },
      signal,
      onProgress: (l) => onProgress(l),
    })
  },
  complete: (
    parcelId: number,
    draftToken: string,
    b: { title?: string; note?: string; expire_value?: number; expire_style?: string },
    signal?: AbortSignal,
  ) =>
    request<{ code: string; title: string; file_count: number; size: number }>(`/parcel/${parcelId}/complete`, {
      json: b,
      headers: { 'X-Parcel-Token': draftToken },
      signal,
    }),
  cancel: (parcelId: number, draftToken: string) =>
    request(`/parcel/${parcelId}`, {
      method: 'DELETE',
      headers: { 'X-Parcel-Token': draftToken },
    }),
}

/* ───────────── Collect Boxes ───────────── */
export const collect = {
  create: (b: {
    title: string
    description?: string
    max_files?: number
    max_file_size?: number
    allowed_exts?: string[]
    expire_value: number
    expire_style: string
  }) => request<CollectBoxCreated>('/collect/create', { json: b }),
  info: (dropCode: string) => request<CollectBoxPublic>(`/collect/${encodeURIComponent(dropCode)}`),
  submitFile: (
    dropCode: string,
    file: Blob,
    name: string,
    senderNote: string,
    onProgress: (loaded: number) => void,
    signal: AbortSignal,
  ) => {
    const fd = new FormData()
    fd.append('file', file, name)
    if (senderNote) fd.append('sender_note', senderNote)
    return upload<{ ok: boolean; name: string; size: number; submitted_count: number; remaining_slots: number }>({
      url: `/collect/${encodeURIComponent(dropCode)}/submit`,
      body: fd,
      signal,
      onProgress: (l) => onProgress(l),
    })
  },
  submitText: (dropCode: string, text: string, senderNote: string) =>
    request<{ ok: boolean; name: string; size: number; submitted_count: number; remaining_slots: number }>(
      `/collect/${encodeURIComponent(dropCode)}/submit`,
      { form: { text, sender_note: senderNote } },
    ),
  manageInfo: (token: string) =>
    request<CollectManageDetail>('/collect/manage/info', {
      headers: { 'X-Collect-Token': token },
    }),
  manageToggle: (token: string, is_closed?: boolean) =>
    request<{ is_closed: boolean }>('/collect/manage/toggle', {
      json: is_closed === undefined ? {} : { is_closed },
      headers: { 'X-Collect-Token': token },
    }),
  manageDelete: (token: string) =>
    request('/collect/manage', {
      method: 'DELETE',
      headers: { 'X-Collect-Token': token },
    }),
}

/* ───────────── P2P Signaling ───────────── */
export const p2p = {
  createRoom: (files: P2PFileInfo[]) =>
    request<{
      code: string
      sender_token: string
      expires_in: number
      ice_servers: RTCIceServer[]
    }>('/p2p/room', { json: { files } }),
  joinRoom: (code: string) =>
    request<{
      mode: 'p2p' | 'fallback'
      code: string
      fallback_code?: string
      receiver_token?: string
      files?: P2PFileInfo[]
      total_size?: number
      ice_servers?: RTCIceServer[]
    }>(`/p2p/room/${encodeURIComponent(code)}/join`, { method: 'POST' }),
  sendSignal: (code: string, token: string, type: 'offer' | 'answer' | 'ice' | 'done' | 'reject', payload: Record<string, unknown>) =>
    request<{ ok: boolean }>(`/p2p/room/${encodeURIComponent(code)}/signal`, {
      json: { type, payload },
      headers: { 'X-P2P-Token': token },
    }),
  notifyFallback: (code: string, token: string, fallback_code: string) =>
    request<{ ok: boolean; fallback_code: string }>(`/p2p/room/${encodeURIComponent(code)}/fallback`, {
      json: { fallback_code },
      headers: { 'X-P2P-Token': token },
    }),
  closeRoom: (code: string, token: string) =>
    request<{ ok: boolean }>(`/p2p/room/${encodeURIComponent(code)}`, {
      method: 'DELETE',
      headers: { 'X-P2P-Token': token },
    }),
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
  saveConfig: (patch: AdminConfig) => request<AdminConfig>('/admin/config/update', { method: 'PATCH', json: patch }),
  testWebhook: (payload: {
    url?: string
    format?: string
    secret?: string
    clear_secret?: boolean
    allow_private?: boolean
  } = {}) => request<WebhookTestResult>('/admin/webhook/test', { json: payload }),

  local: (path: string) => request<LocalListing>('/admin/local/lists', { query: { path } }),
  localDelete: (filename: string) => request('/admin/local/delete', { method: 'DELETE', json: { filename } }),
  localShare: (filename: string, e: Expire) =>
    request<{ code: string; name: string; id: number }>('/admin/local/share', {
      json: { filename, expire_value: e.value, expire_style: e.style },
    }),

  parcels: (page = 1, size = 20) =>
    request<{ page: number; size: number; total: number; data: AdminParcel[] }>('/admin/parcel/list', {
      query: { page, size },
    }),
  deleteParcel: (id: number) => request('/admin/parcel/delete', { method: 'DELETE', json: { id } }),
  collects: (page = 1, size = 20) =>
    request<{ page: number; size: number; total: number; data: AdminCollectBox[] }>('/admin/collect/list', {
      query: { page, size },
    }),
  toggleCollect: (id: number) => request<{ is_closed: boolean }>('/admin/collect/toggle', { json: { id } }),
  deleteCollect: (id: number) => request('/admin/collect/delete', { method: 'DELETE', json: { id } }),
}
