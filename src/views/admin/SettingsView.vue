<script setup lang="ts">
import { computed, onBeforeUnmount, onMounted, reactive, ref } from 'vue'
import { onBeforeRouteLeave, useRoute, useRouter } from 'vue-router'
import { Boxes, CheckCircle2, Cloud, Copy, Database, Eye, EyeOff, Globe, HardDrive, LoaderCircle, Plus, RotateCw, Send, ShieldCheck, X, XCircle } from '@lucide/vue'
import ToggleSwitch from '@/components/ToggleSwitch.vue'
import { admin, type AdminConfig, type WebhookTestResult } from '@/lib/api'
import type { ConfigFields } from '@/lib/config.generated'
import { ApiError } from '@/lib/http'
import { absApi, copyText } from '@/lib/browser'
import { session } from '@/stores/session'
import { loadSite } from '@/stores/site'
import { confirmDialog, toast } from '@/stores/ui'
import { t } from '@/lib/i18n'

type Kind = 'text' | 'secret' | 'area' | 'toggle' | 'int' | 'opacity' | 'bytes' | 'seconds' | 'days' | 'list' | 'styles' | 'events' | 'choice' | 'theme' | 'rate'
interface Field {
  key: keyof ConfigFields
  kind: Kind
  pair?: keyof ConfigFields
  label?: string
  hint?: string
  mono?: boolean
  placeholder?: string
  options?: { value: string; label: string }[]
  show?: (c: AdminConfig) => boolean
}

const SECTIONS = ['site', 'upload', 'storage', 'security', 'webhook', 'mcp', 'server'] as const
type Section = (typeof SECTIONS)[number]

const route = useRoute()
const router = useRouter()
const section = computed<Section>(() => {
  const s = String(route.params.section || 'site')
  return (SECTIONS as readonly string[]).includes(s) ? (s as Section) : 'site'
})

/* ── state ── */
const original = ref<AdminConfig | null>(null)
const draft = ref<AdminConfig>({})
const saving = ref(false)
const loadError = ref('')
const reveal = reactive<Record<string, boolean>>({})
const listInput = reactive<Record<string, string>>({})
const units = reactive<Record<string, number>>({})
const clearing = ref(new Set<string>())
const clearWebhookSecret = computed(() => clearing.value.has('webhook_secret'))
const hasSecret = (key: string) => Boolean(original.value?.[key === 'webhook_secret' ? 'webhook_has_secret' : `has_${key}`])
function toggleClear(key: string) {
  if (clearing.value.delete(key)) return
  clearing.value.add(key)
  set(key, '')
}
const testingWebhook = ref(false)
const webhookTestResult = ref<WebhookTestResult | null>(null)
const WEBHOOK_EVENTS = ['share.created', 'share.picked', 'collect.submitted'] as const

const BYTE_UNITS = [
  { label: 'KB', n: 1024 },
  { label: 'MB', n: 1024 ** 2 },
  { label: 'GB', n: 1024 ** 3 },
]
const TIME_UNITS = [
  { label: 'unit.minute', n: 60 },
  { label: 'unit.hour', n: 3600 },
  { label: 'unit.day', n: 86400 },
]
const STYLES = ['day', 'hour', 'minute', 'count', 'forever']

const clone = (v: AdminConfig) => JSON.parse(JSON.stringify(v)) as AdminConfig
const num = (k: string) => Number(draft.value[k] ?? 0) || 0
const str = (k: string) => String(draft.value[k] ?? '')
const arr = (k: string): string[] => {
  const v = draft.value[k]
  if (Array.isArray(v)) return v.map(String)
  return String(v ?? '')
    .split(',')
    .map((s) => s.trim())
    .filter(Boolean)
}
const set = (k: string, v: unknown) => (draft.value[k] = v)
const val = (e: Event) => (e.target as HTMLInputElement).value

function pickUnit(v: number, list: { n: number }[], fallback: number) {
  for (let i = list.length - 1; i >= 0; i--) if (v && v % list[i].n === 0) return list[i].n
  return list[fallback].n
}

async function load(saved?: AdminConfig) {
  try {
    const c = saved?.file_storage ? saved : await admin.config()
    original.value = c
    draft.value = clone(c)
    units.upload_size = pickUnit(Number(c.upload_size) || 0, BYTE_UNITS, 1)
    units.storage_limit = pickUnit(Number(c.storage_limit) || 0, BYTE_UNITS, 2)
    units.max_save_seconds = pickUnit(Number(c.max_save_seconds) || 0, TIME_UNITS, 2)
    clearing.value.clear()
    webhookTestResult.value = null
    loadError.value = ''
  } catch (e) {
    loadError.value = (e as Error).message
  }
}

/* ── schema ── */
const on = (b: string) => (c: AdminConfig) => c.file_storage === b
const fields = computed<Record<Section, Field[]>>(() => ({
  site: [
    { key: 'name', kind: 'text' },
    { key: 'description', kind: 'text' },
    { key: 'keywords', kind: 'text' },
    { key: 'notify_title', kind: 'text' },
    { key: 'notify_content', kind: 'area' },
    { key: 'page_explain', kind: 'area' },
    { key: 'footer_content', kind: 'area', placeholder: '<a href="https://github.com/vastsa/FileCodeBox">FileCodeBox</a>', show: (c) => 'footer_content' in c },
    { key: 'themes_select', kind: 'theme' },
    { key: 'background', kind: 'text', mono: true, placeholder: 'https://' },
    { key: 'opacity', kind: 'opacity', show: (c) => !!c.background },
    { key: 'show_admin_addr', kind: 'toggle' },
    { key: 'robots_text', kind: 'area', mono: true },
  ],
  upload: [
    { key: 'open_upload', kind: 'toggle' },
    { key: 'upload_size', kind: 'bytes' },
    { key: 'storage_limit', kind: 'bytes', placeholder: t('st.unlimited') },
    { key: 'expire_style', kind: 'styles' },
    { key: 'max_save_seconds', kind: 'seconds', placeholder: t('st.default7d') },
    { key: 'allowed_file_types', kind: 'list', placeholder: '.zip  image/*  *' },
    {
      key: 'code_generate_type',
      kind: 'choice',
      options: [
        { value: 'secret', label: 'A7K2Q' },
        { value: 'number', label: '48213' },
      ],
    },
    { key: 'enable_chunk', kind: 'toggle' },
    { key: 'chunk_expire_hours', kind: 'int', show: (c) => !!Number(c.enable_chunk) },
    { key: 'p2p_enabled', kind: 'toggle' },
    { key: 'p2p_ice_servers', kind: 'list', placeholder: 'stun:stun.l.google.com:19302', show: (c) => !!Number(c.p2p_enabled) },
    { key: 'upload_count', kind: 'rate', pair: 'upload_minute', label: 'upload_rate' },
    { key: 'error_count', kind: 'rate', pair: 'error_minute', label: 'error_rate' },
  ],
  storage: [
    { key: 'storage_path', kind: 'text', mono: true, placeholder: 'share/data' },
    { key: 's3_endpoint_url', kind: 'text', mono: true, placeholder: 'https://', show: on('s3') },
    { key: 's3_bucket_name', kind: 'text', mono: true, show: on('s3') },
    { key: 's3_access_key_id', kind: 'text', mono: true, show: on('s3') },
    { key: 's3_secret_access_key', kind: 'secret', show: on('s3') },
    { key: 's3_region_name', kind: 'text', mono: true, show: on('s3') },
    {
      key: 's3_signature_version',
      kind: 'choice',
      options: [
        { value: 's3v2', label: 'V2' },
        { value: 's3v4', label: 'V4' },
      ],
      show: on('s3'),
    },
    { key: 's3_addressing_style', kind: 'choice', options: ['auto', 'virtual', 'path'].map((v) => ({ value: v, label: v })), show: on('s3') },
    { key: 's3_hostname', kind: 'text', mono: true, show: on('s3') },
    { key: 'aws_session_token', kind: 'secret', show: on('s3') },
    { key: 's3_proxy', kind: 'toggle', show: on('s3') },
    { key: 'onedrive_domain', kind: 'text', mono: true, show: on('onedrive') },
    { key: 'onedrive_client_id', kind: 'text', mono: true, show: on('onedrive') },
    { key: 'onedrive_username', kind: 'text', show: on('onedrive') },
    { key: 'onedrive_password', kind: 'secret', show: on('onedrive') },
    { key: 'onedrive_root_path', kind: 'text', mono: true, show: on('onedrive') },
    { key: 'onedrive_proxy', kind: 'toggle', show: on('onedrive') },
    { key: 'webdav_url', kind: 'text', mono: true, placeholder: 'https://', show: on('webdav') },
    { key: 'webdav_username', kind: 'text', show: on('webdav') },
    { key: 'webdav_password', kind: 'secret', show: on('webdav') },
    { key: 'webdav_root_path', kind: 'text', mono: true, show: on('webdav') },
    { key: 'webdav_proxy', kind: 'toggle', show: on('webdav') },
    { key: 'opendal_scheme', kind: 'text', mono: true, show: on('opendal') },
  ],
  security: [
    { key: 'admin_token', kind: 'secret', placeholder: t('st.keepPassword') },
    { key: 'admin_session_expire', kind: 'days' },
    { key: 'login_count', kind: 'rate', pair: 'login_minute', label: 'login_rate' },
    { key: 'trusted_proxies', kind: 'list', placeholder: '10.0.0.0/8' },
  ],
  webhook: [
    { key: 'webhook_enabled', kind: 'toggle' },
    { key: 'webhook_url', kind: 'text', mono: true, placeholder: 'https://open.feishu.cn/open-apis/bot/v2/hook/...' },
    {
      key: 'webhook_format',
      kind: 'choice',
      options: [
        { value: 'auto', label: 'Auto' },
        { value: 'json', label: 'JSON' },
        { value: 'feishu', label: '飞书' },
        { value: 'dingtalk', label: '钉钉' },
        { value: 'bark', label: 'Bark' },
      ],
    },
    { key: 'webhook_events', kind: 'events' },
    {
      key: 'webhook_secret',
      kind: 'secret',
      placeholder: original.value?.webhook_has_secret && !clearWebhookSecret.value ? t('wh.secretSet') : t('wh.secretHint'),
    },
    { key: 'webhook_allow_private', kind: 'toggle' },
  ],
  mcp: [
    { key: 'mcp_require_token', kind: 'toggle' },
    { key: 'mcp_allow_pickup', kind: 'toggle' },
  ],
  server: [
    { key: 'server_host', kind: 'text', mono: true },
    { key: 'server_port', kind: 'int' },
  ],
}))

const visible = computed(() => fields.value[section.value].filter((f) => !f.show || f.show(draft.value)))

const BACKENDS = [
  { value: 'local', label: 'Local', icon: HardDrive },
  { value: 's3', label: 'S3', icon: Cloud },
  { value: 'onedrive', label: 'OneDrive', icon: Database },
  { value: 'webdav', label: 'WebDAV', icon: Globe },
  { value: 'opendal', label: 'OpenDAL', icon: Boxes },
]

const themeChoices = computed(() => {
  const raw = original.value?.themes_choices
  return Array.isArray(raw) ? (raw as { name: string; key: string }[]) : []
})

/* ── dirty tracking ── */
const READONLY_KEYS = new Set(['themes_choices', 'webhook_has_secret'])
const dirtyKeys = computed(() => {
  const o = original.value
  if (!o) return []
  const keys = Object.keys(draft.value).filter((k) => !READONLY_KEYS.has(k) && JSON.stringify(draft.value[k]) !== JSON.stringify(o[k]))
  for (const key of clearing.value) if (!keys.includes(key)) keys.push(key)
  return keys
})
const isDirty = (f: Field) => dirtyKeys.value.includes(f.key) || (!!f.pair && dirtyKeys.value.includes(f.pair))
function dirtyIn(s: Section) {
  const keys = new Set(fields.value[s].flatMap((f) => [f.key, f.pair].filter(Boolean) as string[]))
  if (s === 'storage') keys.add('file_storage')
  return dirtyKeys.value.some((k) => keys.has(k))
}

async function save() {
  if (!dirtyKeys.value.length || saving.value) return
  const patch: AdminConfig = {}
  for (const k of dirtyKeys.value) patch[k] = draft.value[k]
  for (const key of clearing.value) {
    patch[key === 'webhook_secret' ? 'webhook_clear_secret' : `clear_${key}`] = true
    delete patch[key]
  }
  if (Array.isArray(patch.expire_style) && !(patch.expire_style as unknown[]).length) {
    toast(t('expire_style'), 'bad')
    return
  }
  saving.value = true
  try {
    const saved = await admin.saveConfig(patch)
    if (typeof patch.admin_token === 'string' && patch.admin_token) {
      // 改密会轮换 jwt_secret，旧令牌立即失效
      draft.value = saved?.file_storage ? saved : clone(original.value!)
      original.value = clone(draft.value)
      clearing.value.clear()
      toast(t('st.relogin'), 'ok')
      session.clear()
      router.replace({ name: 'login' })
      return
    }
    toast(t('saved'), 'ok')
    await load(saved)
    loadSite(true)
  } catch (e) {
    toast(e instanceof ApiError ? e.message : t('err.generic'), 'bad')
  } finally {
    saving.value = false
  }
}

function discard() {
  if (original.value) draft.value = clone(original.value)
  clearing.value.clear()
  webhookTestResult.value = null
}

/* ── controls ── */
function setUnitValue(k: string, raw: string) {
  const n = Number(raw)
  if (!Number.isFinite(n) || n < 0) return
  set(k, Math.round(n * units[k]))
}
function setUnit(k: string, unit: number) {
  const shown = num(k) / units[k]
  units[k] = unit
  set(k, Math.round(shown * unit))
}
const shown = (k: string) => +(num(k) / (units[k] || 1)).toFixed(2)

function toggleStyle(s: string) {
  const cur = arr('expire_style')
  const next = cur.includes(s) ? cur.filter((x) => x !== s) : [...cur, s]
  if (next.length) set('expire_style', next)
}

function toggleWebhookEvent(ev: string) {
  const cur = arr('webhook_events')
  const next = cur.includes(ev) ? cur.filter((x) => x !== ev) : [...cur, ev]
  set('webhook_events', next)
}

async function runWebhookTest() {
  if (testingWebhook.value) return
  testingWebhook.value = true
  webhookTestResult.value = null
  try {
    const res = await admin.testWebhook({
      url: str('webhook_url'),
      format: str('webhook_format') || 'auto',
      secret: clearWebhookSecret.value ? '' : str('webhook_secret'),
      clear_secret: clearWebhookSecret.value,
      allow_private: !!num('webhook_allow_private'),
    })
    webhookTestResult.value = res
    toast(res.ok ? t('wh.testOk') : res.error || t('wh.testFail'), res.ok ? 'ok' : 'bad')
  } catch (e) {
    const msg = e instanceof ApiError ? e.message : t('err.generic')
    webhookTestResult.value = { ok: false, status_code: null, latency_ms: 0, format: str('webhook_format') || 'auto', error: msg }
    toast(msg, 'bad')
  } finally {
    testingWebhook.value = false
  }
}

function addItem(k: string) {
  const parts = (listInput[k] || '')
    .split(/[\s,，]+/)
    .map((s) => s.trim())
    .filter(Boolean)
  listInput[k] = ''
  if (!parts.length) return
  const cur = arr(k)
  set(k, [...cur, ...parts.filter((p) => !cur.includes(p))])
}

/* ── MCP ── */
const mcpUrl = computed(() => absApi('/mcp'))
const needsToken = computed(() => !!Number(draft.value.mcp_require_token) || !Number(draft.value.open_upload))
const showToken = ref(false)
function mcpConfig(masked: boolean) {
  const server: Record<string, unknown> = { type: 'http', url: mcpUrl.value }
  if (needsToken.value) server.headers = { Authorization: `Bearer ${masked ? '•'.repeat(12) : session.token}` }
  return JSON.stringify({ mcpServers: { filecodebox: server } }, null, 2)
}
async function copy(v: string) {
  if (await copyText(v)) toast(t('copied'), 'ok')
}

/* ── guards & keys ── */
onBeforeRouteLeave(async () => {
  if (!dirtyKeys.value.length) return true
  return confirmDialog({ title: `${t('st.discard')} · ${t('st.changes', { n: dirtyKeys.value.length })}`, tone: 'danger', confirmLabel: t('st.discard') })
})

function onKey(e: KeyboardEvent) {
  if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === 's') {
    e.preventDefault()
    save()
  }
}
onMounted(() => {
  load()
  window.addEventListener('keydown', onKey)
})
onBeforeUnmount(() => window.removeEventListener('keydown', onKey))

const seg = 'h-8 shrink-0 rounded-full px-3 text-[13px] font-medium transition-colors'
const segOn = 'bg-panel text-ink shadow-[0_1px_3px_rgb(0_0_0/0.1)]'
const segOff = 'text-ink-3 hover:text-ink'
</script>

<template>
  <div class="pb-24">
    <header>
      <h1 class="text-[clamp(36px,4.2vw,56px)] font-semibold leading-none tracking-tight">{{ t('a.settings') }}</h1>
    </header>

    <nav class="no-scrollbar mt-6 flex w-fit max-w-full gap-1 overflow-x-auto rounded-full bg-sunk p-1">
      <RouterLink
        v-for="s in SECTIONS"
        :key="s"
        :to="{ name: 'settings', params: { section: s } }"
        replace
        class="relative flex h-9 shrink-0 items-center rounded-full px-3 text-[13px] font-medium transition-colors sm:px-4"
        :class="section === s ? segOn : segOff"
      >
        {{ t(`st.${s}`) }}
        <span v-if="dirtyIn(s)" class="ml-1.5 size-1.5 rounded-full bg-signal" />
      </RouterLink>
    </nav>

    <p v-if="loadError" class="mt-6 rounded-2xl bg-bad/10 px-4 py-3 text-sm text-bad">{{ loadError }}</p>

    <div v-if="!original && !loadError" class="mt-6 space-y-3">
      <div v-for="i in 5" :key="i" class="h-16 animate-pulse rounded-2xl bg-sunk" />
    </div>

    <section v-else-if="original" :key="section" class="mt-6 animate-rise">
      <!-- storage backend picker -->
      <div v-if="section === 'storage'" class="mb-6 grid grid-cols-2 gap-2 sm:grid-cols-5">
        <button
          v-for="b in BACKENDS"
          :key="b.value"
          class="flex h-24 flex-col items-start justify-between rounded-[22px] border p-4 text-left transition-colors last:max-sm:col-span-2 sm:h-28"
          :class="draft.file_storage === b.value ? 'border-ink bg-ink text-paper' : 'border-line bg-panel hover:border-ink/30'"
          :aria-pressed="draft.file_storage === b.value"
          @click="set('file_storage', b.value)"
        >
          <component :is="b.icon" :size="22" :class="draft.file_storage === b.value ? 'text-signal' : 'text-ink-2'" />
          <span class="text-[15px] font-semibold tracking-tight">{{ b.label }}</span>
        </button>
      </div>

      <!-- server: restart hint -->
      <div v-if="section === 'server'" class="mb-4 flex flex-wrap items-center gap-2">
        <p class="inline-flex items-center gap-2 rounded-full bg-warn/14 px-3 py-1.5 text-[13px] font-medium">
          <RotateCw :size="14" />{{ t('st.restart') }}
        </p>
        <span class="chip h-8 pointer-events-none">{{ t('st.singleWorker') }}</span>
      </div>

      <div class="rounded-[26px] border border-line bg-panel px-4 sm:px-7">
        <div
          v-for="f in visible"
          :key="f.key"
          class="grid gap-2.5 border-t border-line py-4 first:border-t-0 sm:grid-cols-[230px_minmax(0,1fr)] sm:gap-8"
          :class="f.kind === 'area' || f.kind === 'list' ? 'sm:items-start' : 'sm:items-center'"
        >
          <label :for="`f-${f.key}`" class="flex items-center gap-2 text-[14px] font-medium text-ink-2" :class="f.kind === 'area' ? 'sm:pt-3' : ''">
            {{ t(f.label || f.key) }}
            <span v-if="isDirty(f)" class="size-1.5 rounded-full bg-signal" />
          </label>

          <output v-if="section === 'server'" :id="`f-${f.key}`" class="break-all font-mono text-[14px]">{{ str(f.key) }}</output>
          <input
            v-else-if="f.kind === 'text'"
            :id="`f-${f.key}`"
            :value="str(f.key)"
            class="field max-w-xl"
            :class="f.mono ? 'font-mono text-[14px]' : ''"
            :placeholder="f.placeholder"
            @input="set(f.key, val($event))"
          />

          <!-- secret -->
          <div v-else-if="f.kind === 'secret'" class="max-w-xl space-y-2">
            <div class="relative">
              <input
                :id="`f-${f.key}`"
                :value="str(f.key)"
                :type="reveal[f.key] ? 'text' : 'password'"
                autocomplete="new-password"
                class="field pr-12 font-mono text-[14px]"
                :placeholder="hasSecret(f.key) && !clearing.has(f.key) ? t('wh.secretSet') : f.placeholder"
                :disabled="clearing.has(f.key)"
                @input="set(f.key, val($event))"
              />
              <button
                type="button"
                class="icon-btn absolute right-1 top-1/2 size-9 -translate-y-1/2"
                :aria-label="t('st.reveal')"
                @click="reveal[f.key] = !reveal[f.key]"
              >
                <EyeOff v-if="reveal[f.key]" :size="16" /><Eye v-else :size="16" />
              </button>
            </div>
            <div v-if="hasSecret(f.key)" class="flex flex-wrap items-center gap-2 text-[12px]">
              <span v-if="clearing.has(f.key)" class="text-warn">{{ t('wh.clearingSecret') }}</span>
              <button
                type="button"
                class="font-medium text-ink-2 underline underline-offset-4 hover:text-ink"
                @click="toggleClear(f.key)"
              >
                {{ clearing.has(f.key) ? t('wh.undoClear') : t('wh.clearSecret') }}
              </button>
            </div>
          </div>

          <!-- textarea -->
          <textarea
            v-else-if="f.kind === 'area'"
            :id="`f-${f.key}`"
            :value="str(f.key)"
            rows="3"
            class="field max-w-xl resize-y"
            :class="f.mono ? 'font-mono text-[13px]' : 'text-[14px]'"
            :placeholder="f.placeholder"
            @input="set(f.key, val($event))"
          />

          <!-- toggle -->
          <div v-else-if="f.kind === 'toggle'" class="space-y-1.5">
            <ToggleSwitch :model-value="!!num(f.key)" :label="t(f.key)" @update:model-value="set(f.key, $event ? 1 : 0)" />
            <p v-if="f.hint" class="max-w-xl text-[12px] leading-relaxed text-ink-3">{{ f.hint }}</p>
          </div>

          <!-- int -->
          <input
            v-else-if="f.kind === 'int'"
            :id="`f-${f.key}`"
            :value="num(f.key)"
            type="number"
            min="0"
            class="field num w-40"
            @change="set(f.key, Math.max(0, Math.round(Number(val($event)) || 0)))"
          />

          <!-- days -->
          <div v-else-if="f.kind === 'days'" class="flex items-center gap-2">
            <input
              :id="`f-${f.key}`"
              :value="Math.round(num(f.key) / 86400)"
              type="number"
              min="1"
              max="365"
              class="field num w-28"
              @change="set(f.key, Math.min(365, Math.max(1, Math.round(Number(val($event)) || 1))) * 86400)"
            />
            <span class="text-[13px] text-ink-3">{{ t('unit.day.long') }}</span>
          </div>

          <!-- bytes / seconds -->
          <div v-else-if="f.kind === 'bytes' || f.kind === 'seconds'" class="flex flex-wrap items-center gap-2">
            <input
              :id="`f-${f.key}`"
              :value="shown(f.key) || ''"
              type="number"
              min="0"
              step="any"
              class="field num w-32"
              :placeholder="f.placeholder || '0'"
              @change="setUnitValue(f.key, val($event) || '0')"
            />
            <div class="flex rounded-full bg-sunk p-1">
              <button
                v-for="u in f.kind === 'bytes' ? BYTE_UNITS : TIME_UNITS"
                :key="u.n"
                type="button"
                :class="[seg, units[f.key] === u.n ? segOn : segOff]"
                @click="setUnit(f.key, u.n)"
              >
                {{ f.kind === 'bytes' ? u.label : t(u.label) }}
              </button>
            </div>
            <span v-if="f.placeholder && !num(f.key)" class="text-[12px] text-ink-3">{{ f.placeholder }}</span>
          </div>

          <!-- opacity -->
          <div v-else-if="f.kind === 'opacity'" class="flex items-center gap-4">
            <input
              :id="`f-${f.key}`"
              type="range"
              min="0"
              max="1"
              step="0.05"
              :value="num(f.key)"
              class="min-w-0 max-w-56 flex-1 accent-[var(--signal)]"
              @input="set(f.key, Number(val($event)))"
            />
            <span class="num w-12 text-[13px]">{{ Math.round(num(f.key) * 100) }}%</span>
          </div>

          <!-- styles -->
          <div v-else-if="f.kind === 'styles'" class="flex flex-wrap gap-2">
            <button
              v-for="s in STYLES"
              :key="s"
              type="button"
              class="chip h-9 px-4"
              :aria-pressed="arr(f.key).includes(s)"
              @click="toggleStyle(s)"
            >
              {{ t(`unit.${s}`) }}
            </button>
          </div>

          <!-- webhook events -->
          <div v-else-if="f.kind === 'events'" class="flex flex-wrap gap-2">
            <button
              v-for="ev in WEBHOOK_EVENTS"
              :key="ev"
              type="button"
              class="chip h-9 px-4"
              :aria-pressed="arr(f.key).includes(ev)"
              @click="toggleWebhookEvent(ev)"
            >
              {{ t(`wh.event.${ev}`) }}
            </button>
          </div>

          <!-- choice -->
          <div v-else-if="f.kind === 'choice'" class="flex w-fit max-w-full flex-wrap rounded-2xl bg-sunk p-1 sm:rounded-full">
            <button
              v-for="o in f.options"
              :key="o.value"
              type="button"
              class="num"
              :class="[seg, 'px-4', str(f.key) === o.value ? segOn : segOff]"
              @click="set(f.key, o.value)"
            >
              {{ o.label }}
            </button>
          </div>

          <!-- list -->
          <div v-else-if="f.kind === 'list'" class="flex max-w-xl flex-wrap items-center gap-1.5">
            <span
              v-for="item in arr(f.key)"
              :key="item"
              class="num inline-flex h-9 items-center gap-1 rounded-full bg-ink pl-3 pr-1 text-[13px] text-paper sm:h-8"
            >
              {{ item }}
              <button
                type="button"
                class="grid size-6 place-items-center rounded-full opacity-60 hover:bg-paper/15 hover:opacity-100"
                :aria-label="t('delete')"
                @click="set(f.key, arr(f.key).filter((x) => x !== item))"
              >
                <X :size="12" />
              </button>
            </span>
            <span class="relative">
              <input
                :id="`f-${f.key}`"
                v-model="listInput[f.key]"
                class="num h-9 w-40 rounded-full border border-dashed border-line-2 bg-transparent pl-3 pr-8 text-base outline-none focus:border-ink/40 sm:h-8 sm:text-[13px]"
                :placeholder="f.placeholder"
                @keydown.enter.prevent="addItem(f.key)"
                @blur="addItem(f.key)"
              />
              <Plus :size="14" class="pointer-events-none absolute right-2.5 top-1/2 -translate-y-1/2 text-ink-3" />
            </span>
          </div>

          <!-- rate -->
          <div v-else-if="f.kind === 'rate' && f.pair" class="flex flex-wrap items-center gap-2 text-[13px] text-ink-3">
            <input
              :id="`f-${f.key}`"
              :value="num(f.key)"
              type="number"
              min="1"
              class="field num w-20 sm:w-24"
              @change="set(f.key, Math.max(1, Math.round(Number(val($event)) || 1)))"
            />
            <span>{{ t('unit.times') }} /</span>
            <input
              :value="num(f.pair)"
              type="number"
              min="1"
              class="field num w-20 sm:w-24"
              :aria-label="t('unit.minute.long')"
              @change="set(f.pair, Math.max(1, Math.round(Number(val($event)) || 1)))"
            />
            <span>{{ t('unit.minute.long') }}</span>
          </div>

          <!-- theme -->
          <div v-else-if="f.kind === 'theme'" class="flex flex-wrap items-center gap-2">
            <button
              v-for="th in themeChoices"
              :key="th.key"
              type="button"
              class="chip h-9 px-4"
              :aria-pressed="str(f.key) === th.key"
              @click="set(f.key, th.key)"
            >
              {{ th.name }}
              <span v-if="th.key === 'themes/2023' || th.key === 'themes/2024'" class="text-[11px] opacity-55">{{ t('st.legacy') }}</span>
            </button>
            <input
              :id="`f-${f.key}`"
              :value="str(f.key)"
              class="field num h-9 w-full rounded-full text-[13px] sm:w-44"
              placeholder="themes/2026"
              :aria-label="t('st.custom')"
              @change="set(f.key, val($event).trim())"
            />
          </div>
        </div>
      </div>

      <!-- Webhook test & security note -->
      <div v-if="section === 'webhook'" class="mt-4 space-y-3">
        <div class="flex flex-wrap items-center justify-between gap-3 rounded-[22px] border border-line bg-panel px-4 py-3.5 sm:px-5">
          <div class="flex flex-wrap items-center gap-2">
            <ShieldCheck :size="16" class="shrink-0 text-ink-3" />
            <span class="num inline-flex h-7 items-center rounded-full bg-sunk px-2.5 text-[12px] font-medium text-ink-2">HMAC-SHA256</span>
            <span class="inline-flex h-7 items-center rounded-full bg-sunk px-2.5 text-[12px] font-medium text-ink-2">Metadata</span>
          </div>
          <button
            type="button"
            class="btn btn-ink h-10 shrink-0 px-4 text-[13px]"
            :disabled="testingWebhook || !str('webhook_url').trim()"
            @click="runWebhookTest"
          >
            <LoaderCircle v-if="testingWebhook" :size="15" class="animate-spin" />
            <Send v-else :size="15" />
            {{ testingWebhook ? t('wh.testing') : t('wh.test') }}
          </button>
        </div>

        <div
          v-if="webhookTestResult"
          class="flex flex-wrap items-center gap-2 rounded-[18px] px-4 py-3 text-[13px]"
          :class="webhookTestResult.ok ? 'bg-ok/12 text-ok' : 'bg-bad/10 text-bad'"
          role="status"
        >
          <CheckCircle2 v-if="webhookTestResult.ok" :size="16" class="shrink-0" />
          <XCircle v-else :size="16" class="shrink-0" />
          <span class="font-medium">{{ webhookTestResult.ok ? t('wh.testOk') : t('wh.testFail') }}</span>
          <span class="num opacity-80">
            <template v-if="webhookTestResult.status_code">HTTP {{ webhookTestResult.status_code }} · </template>
            {{ webhookTestResult.latency_ms }}ms · {{ webhookTestResult.format }}
          </span>
          <span v-if="webhookTestResult.error" class="min-w-0 break-all opacity-90">· {{ webhookTestResult.error }}</span>
        </div>
      </div>

      <!-- MCP -->
      <div v-if="section === 'mcp'" class="mt-4 space-y-3">
        <div class="flex flex-wrap items-center gap-2 rounded-[22px] border border-line bg-panel px-4 py-3.5 sm:px-5">
          <span class="shrink-0 text-[12px] font-semibold text-ink-3">{{ t('mcp.toolsTitle') }}</span>
          <span
            v-for="tool in ['share_text', 'share_file', 'share_parcel', 'pickup_code', 'create_drop_slot', 'check_drop_slot', 'create_upload_ticket']"
            :key="tool"
            class="num inline-flex h-7 items-center rounded-full bg-sunk px-3 text-[12px] font-medium text-ink-2"
          >
            {{ tool }}
          </span>
        </div>
        <div class="flex items-center gap-3 rounded-[22px] border border-line bg-panel p-3 pl-4 sm:pl-5">
          <span class="shrink-0 text-[13px] font-medium text-ink-2">{{ t('mcp.endpoint') }}</span>
          <code class="num min-w-0 flex-1 truncate text-[14px]">{{ mcpUrl }}</code>
          <button class="icon-btn size-9" :aria-label="t('copy')" @click="copy(mcpUrl)"><Copy :size="16" /></button>
        </div>
        <div class="relative overflow-hidden rounded-[22px] bg-door text-on-door">
          <div class="flex items-center justify-between border-b border-white/8 px-5 py-3">
            <span class="text-[13px] font-medium text-on-door/60">{{ t('mcp.client') }}</span>
            <div class="flex items-center gap-1">
              <button
                v-if="needsToken"
                class="grid size-9 place-items-center rounded-full text-on-door/60 hover:bg-white/8 hover:text-on-door"
                :aria-label="t('st.reveal')"
                @click="showToken = !showToken"
              >
                <EyeOff v-if="showToken" :size="16" /><Eye v-else :size="16" />
              </button>
              <button class="flex h-9 items-center gap-1.5 rounded-full px-3 text-[13px] text-on-door/80 hover:bg-white/8 hover:text-on-door" @click="copy(mcpConfig(false))">
                <Copy :size="15" />{{ t('st.copy') }}
              </button>
            </div>
          </div>
          <pre class="overflow-x-auto p-5 font-mono text-[13px] leading-relaxed">{{ mcpConfig(!showToken) }}</pre>
        </div>
      </div>
    </section>

    <!-- save bar -->
    <Teleport to="body">
      <Transition name="pop">
        <div v-if="dirtyKeys.length" class="fixed inset-x-0 bottom-[calc(5.25rem+env(safe-area-inset-bottom))] z-30 flex justify-center px-3 md:bottom-6 md:pl-[76px]">
          <div class="flex max-w-full items-center gap-1 rounded-full bg-ink p-1.5 pl-3.5 text-paper shadow-[var(--shadow)] sm:pl-5">
            <span class="num shrink-0 pr-2 text-[13px] font-semibold">{{ t('st.changes', { n: dirtyKeys.length }) }}</span>
            <button class="h-9 shrink-0 rounded-full px-4 text-[13px] text-paper/75 transition-colors hover:bg-paper/12 hover:text-paper" @click="discard">
              {{ t('st.discard') }}
            </button>
            <button
              class="flex h-9 shrink-0 items-center gap-1.5 rounded-full bg-signal px-5 text-[13px] font-semibold text-on-signal transition active:scale-95 disabled:opacity-60"
              :disabled="saving"
              @click="save"
            >
              <LoaderCircle v-if="saving" :size="15" class="animate-spin" />{{ t('save') }}
              <span class="kbd hidden !border-black/20 !text-black/50 sm:inline-grid">⌘S</span>
            </button>
          </div>
        </div>
      </Transition>
    </Teleport>
  </div>
</template>
