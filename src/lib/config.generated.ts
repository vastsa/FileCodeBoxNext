// From FileCodeBox: python -m scripts.export_config_types > ../FileCodeBoxNext/src/lib/config.generated.ts
export interface ConfigFields {
  server_host: string
  server_port: number
  server_workers: number
  mcp_require_token: number
  mcp_allow_pickup: number
  webhook_enabled: number
  webhook_url: string
  webhook_format: string
  webhook_events: Array<string>
  webhook_secret: string
  webhook_allow_private: number
  p2p_enabled: number
  p2p_ice_servers: Array<string>
  admin_token: string
  admin_session_expire: number
  error_minute: number
  error_count: number
  login_count: number
  login_minute: number
  show_admin_addr: number
  trusted_proxies: Array<string>
  file_storage: string
  storage_path: string
  storage_limit: number
  s3_access_key_id: string
  s3_secret_access_key: string
  s3_bucket_name: string
  s3_endpoint_url: string
  s3_region_name: string
  s3_signature_version: "s3v2" | "s3v4"
  s3_hostname: string
  s3_addressing_style: "auto" | "path" | "virtual"
  s3_proxy: number
  aws_session_token: string
  onedrive_domain: string
  onedrive_client_id: string
  onedrive_username: string
  onedrive_password: string
  onedrive_root_path: string
  onedrive_proxy: number
  webdav_root_path: string
  webdav_proxy: number
  webdav_url: string
  webdav_password: string
  webdav_username: string
  opendal_scheme: string
  open_upload: number
  upload_size: number
  allowed_file_types: Array<string>
  expire_style: Array<"day" | "hour" | "minute" | "forever" | "count">
  code_generate_type: "number" | "secret"
  upload_minute: number
  upload_count: number
  enable_chunk: number
  chunk_expire_hours: number
  max_save_seconds: number
  name: string
  description: string
  notify_title: string
  notify_content: string
  footer_content: string
  page_explain: string
  keywords: string
  robots_text: string
  opacity: number
  background: string
  themes_select: string
  themes_choices: Array<Record<string, string>>
}
