<script setup lang="ts">
import { computed, onMounted, ref, watch } from 'vue'
import { useRoute, useRouter } from 'vue-router'
import { ArrowDown, ArrowUp, BookmarkPlus, Check, ChevronLeft, ChevronRight, Hash, Inbox, Infinity as InfinityIcon, LoaderCircle, LockKeyhole, LockOpen, Package, Search, Timer, Trash2, X } from '@lucide/vue'
import FileGlyph from '@/components/FileGlyph.vue'
import FileSheet from './FileSheet.vue'
import { admin, type AdminCollectBox, type AdminFile, type AdminParcel, type FileList, type FileQuery, type PolicyAction, type ViewPreset } from '@/lib/api'
import { bytes, parseDate, relative } from '@/lib/format'
import { copyText } from '@/lib/browser'
import { confirmDialog, promptDialog, toast } from '@/stores/ui'
import { t } from '@/lib/i18n'

const SIZES = [10, 20, 50, 100]
const DEF: FileQuery = { page: 1, size: 20, keyword: '', status: '', type: '', health: '', sort_by: 'created_at', sort_order: 'desc' }

const route = useRoute()
const router = useRouter()

const str = (k: string) => (typeof route.query[k] === 'string' ? (route.query[k] as string) : '')
const q = computed<FileQuery>(() => ({
  page: Math.max(1, Number(str('page')) || 1),
  size: SIZES.includes(Number(str('size'))) ? Number(str('size')) : DEF.size,
  keyword: str('keyword'),
  status: str('status'),
  type: str('type'),
  health: str('health'),
  sort_by: str('sort_by') || DEF.sort_by,
  sort_order: str('sort_order') === 'asc' ? 'asc' : 'desc',
}))
const openId = computed(() => (str('open') ? Number(str('open')) : null))

function push(patch: Partial<FileQuery>, keepPage = false) {
  const next: FileQuery = { ...q.value, ...(keepPage ? {} : { page: 1 }), ...patch }
  const query: Record<string, string> = {}
  for (const key of Object.keys(next) as (keyof FileQuery)[]) {
    const v = next[key]
    if (v !== '' && v !== DEF[key]) query[key] = String(v)
  }
  if (openId.value !== null) query.open = String(openId.value)
  router.replace({ query })
}

function openFile(id: number | null) {
  const query = { ...route.query }
  if (id === null) delete query.open
  else query.open = String(id)
  router.replace({ query })
}

/* ── data ── */
type FilesTab = 'single' | 'parcel' | 'collect'
const activeTab = ref<FilesTab>('single')
const list = ref<FileList | null>(null)
const parcelRows = ref<AdminParcel[]>([])
const parcelTotal = ref(0)
const collectRows = ref<AdminCollectBox[]>([])
const collectTotal = ref(0)
const loading = ref(false)
const selected = ref<number[]>([])
let seq = 0

async function loadParcels() {
  loading.value = true
  try {
    const res = await admin.parcels(1, 50)
    parcelRows.value = res.data
    parcelTotal.value = res.total
  } catch (e) {
    toast((e as Error).message, 'bad')
  } finally {
    loading.value = false
  }
}

async function loadCollects() {
  loading.value = true
  try {
    const res = await admin.collects(1, 50)
    collectRows.value = res.data
    collectTotal.value = res.total
  } catch (e) {
    toast((e as Error).message, 'bad')
  } finally {
    loading.value = false
  }
}

function switchTab(tab: FilesTab) {
  activeTab.value = tab
  selected.value = []
  if (tab === 'parcel') loadParcels()
  else if (tab === 'collect') loadCollects()
}

async function removeParcel(p: AdminParcel) {
  if (!(await confirmDialog({ title: `${t('act.parcel.delete')} · ${p.code}`, tone: 'danger', confirmLabel: t('delete') }))) return
  try {
    await admin.deleteParcel(p.id)
    toast(t('deleted'), 'ok')
    loadParcels()
  } catch (e) {
    toast((e as Error).message, 'bad')
  }
}

async function toggleCollect(b: AdminCollectBox) {
  try {
    const res = await admin.toggleCollect(b.id)
    b.is_closed = res.is_closed
  } catch (e) {
    toast((e as Error).message, 'bad')
  }
}

async function removeCollect(b: AdminCollectBox) {
  if (!(await confirmDialog({ title: `${t('act.collect.delete')} · ${b.drop_code}`, tone: 'danger', confirmLabel: t('delete') }))) return
  try {
    await admin.deleteCollect(b.id)
    toast(t('deleted'), 'ok')
    loadCollects()
  } catch (e) {
    toast((e as Error).message, 'bad')
  }
}

async function load() {
  const id = ++seq
  loading.value = true
  try {
    const res = await admin.files(q.value)
    if (id === seq) list.value = res
  } catch (e) {
    if (id === seq) toast((e as Error).message, 'bad')
  } finally {
    if (id === seq) loading.value = false
  }
}

watch(
  () => JSON.stringify(q.value),
  () => {
    selected.value = []
    load()
  },
  { immediate: true },
)

const rows = computed(() => list.value?.data ?? [])
const pages = computed(() => Math.max(1, Math.ceil((list.value?.total ?? 0) / q.value.size)))

/* ── search ── */
const keyword = ref(q.value.keyword)
let timer = 0
watch(
  () => q.value.keyword,
  (v) => {
    if (v !== keyword.value.trim()) keyword.value = v
  },
)
function onKeyword() {
  clearTimeout(timer)
  timer = window.setTimeout(() => push({ keyword: keyword.value.trim() }), 280)
}

/* ── filters ── */
const statusOpts = computed(() => [
  { v: '', label: t('all'), n: list.value?.summary.total_files },
  { v: 'active', label: t('f.active'), n: list.value?.summary.active_count },
  { v: 'expired', label: t('f.expired'), n: list.value?.summary.expired_count },
])
const typeOpts = computed(() => [
  { v: '', label: t('all') },
  { v: 'file', label: t('f.file'), n: list.value?.summary.file_count },
  { v: 'text', label: t('f.text'), n: list.value?.summary.text_count },
  { v: 'chunked', label: t('f.chunked'), n: list.value?.summary.chunked_count },
])
const healthOpts = computed(() => {
  const s = list.value?.summary
  return [
    { v: 'attention', label: t('h.attention'), n: s?.health_attention_count, dot: 'bg-warn' },
    { v: 'expiring_soon', label: t('h.expiring_soon'), n: s?.expiring_soon_count, dot: 'bg-warn' },
    { v: 'never_retrieved', label: t('h.never_retrieved'), n: s?.never_retrieved_count, dot: 'bg-ink-3' },
    { v: 'storage_issue', label: t('h.storage_issue'), n: s?.storage_issue_count, dot: 'bg-bad' },
    { v: 'permanent', label: t('h.permanent'), n: s?.permanent_count, dot: 'bg-ok' },
  ]
})

const columns = [
  { key: 'name', label: 'f.col.name' },
  { key: 'code', label: 'f.col.code' },
  { key: 'size', label: 'f.col.size' },
  { key: 'used_count', label: 'f.col.used' },
  { key: 'expired_at', label: 'f.col.expiry' },
  { key: 'created_at', label: 'f.col.created' },
]
function sortBy(key: string) {
  if (q.value.sort_by === key) push({ sort_order: q.value.sort_order === 'desc' ? 'asc' : 'desc' })
  else push({ sort_by: key, sort_order: key === 'name' || key === 'code' ? 'asc' : 'desc' })
}

/* ── presets ── */
const presets = ref<ViewPreset[]>([])
const norm = (v: string) => (v === 'all' ? '' : v)
async function loadPresets() {
  try {
    presets.value = (await admin.presets()).presets
  } catch {
    presets.value = []
  }
}
onMounted(loadPresets)

function isPreset(p: ViewPreset) {
  const f = p.filters
  const c = q.value
  return (
    f.keyword === c.keyword &&
    norm(f.status) === c.status &&
    norm(f.type) === c.type &&
    norm(f.health) === c.health &&
    f.sort_by === c.sort_by &&
    f.sort_order === c.sort_order
  )
}
function applyPreset(p: ViewPreset) {
  const f = p.filters
  keyword.value = f.keyword
  push({
    keyword: f.keyword,
    status: norm(f.status),
    type: norm(f.type),
    health: norm(f.health),
    sort_by: f.sort_by,
    sort_order: f.sort_order,
    size: SIZES.includes(f.size) ? f.size : DEF.size,
  })
}
async function savePreset() {
  const name = await promptDialog({ title: t('f.saveView'), placeholder: t('f.viewName'), confirmLabel: t('save') })
  if (!name) return
  const c = q.value
  try {
    await admin.savePreset({
      name,
      filters: {
        keyword: c.keyword,
        status: c.status || 'all',
        type: c.type || 'all',
        health: c.health || 'all',
        sort_by: c.sort_by,
        sort_order: c.sort_order,
        size: c.size,
      },
    })
    await loadPresets()
    toast(t('saved'), 'ok')
  } catch (e) {
    toast((e as Error).message, 'bad')
  }
}
async function removePreset(p: ViewPreset) {
  if (!(await confirmDialog({ title: `${t('f.deleteView')} · ${p.name}`, tone: 'danger', confirmLabel: t('delete') }))) return
  try {
    await admin.deletePreset(p.id)
    loadPresets()
  } catch (e) {
    toast((e as Error).message, 'bad')
  }
}

/* ── selection & bulk ── */
const allOn = computed(() => rows.value.length > 0 && rows.value.every((r) => selected.value.includes(r.id)))
function toggle(id: number) {
  selected.value = selected.value.includes(id) ? selected.value.filter((x) => x !== id) : [...selected.value, id]
}
function toggleAll() {
  selected.value = allOn.value ? [] : rows.value.map((r) => r.id)
}

async function bulk(action: PolicyAction) {
  let limit: number | undefined
  if (action === 'reset_download_limit') {
    const v = await promptDialog({ title: t('f.limit'), value: '5' })
    if (v === null) return
    limit = Math.round(Number(v))
    if (!(limit >= 1)) return
  }
  const n = selected.value.length
  try {
    await admin.batchPolicy(selected.value, action, limit)
    toast(t('f.updated', { n }), 'ok')
    selected.value = []
    load()
  } catch (e) {
    toast((e as Error).message, 'bad')
  }
}

async function bulkDelete() {
  const n = selected.value.length
  if (!(await confirmDialog({ title: t('f.confirmDelete', { n }), tone: 'danger', confirmLabel: t('delete') }))) return
  try {
    await admin.deleteFiles(selected.value)
    toast(t('deleted'), 'ok')
    selected.value = []
    load()
  } catch (e) {
    toast((e as Error).message, 'bad')
  }
}

/* ── row helpers ── */
async function copy(code: string) {
  if (await copyText(code)) toast(t('copied'), 'ok')
}
function expiry(f: AdminFile) {
  if (f.is_expired) return { text: t('f.expiredTag'), tone: 'text-bad' }
  const d = parseDate(f.expired_at)
  if (!d) return { text: '∞', tone: 'text-ink-3' }
  return { text: relative(d), tone: d.getTime() - Date.now() < 86400_000 ? 'text-warn' : 'text-ink-2' }
}
const edge = (f: AdminFile) => ({ danger: 'bg-bad', warning: 'bg-warn', success: '' })[f.status_insights?.severity || 'success']
const title = (f: AdminFile) => (f.is_text ? (f.text || '').trim().split('\n')[0] || t('f.text') : f.name)

const cols = 'grid-cols-[40px_minmax(0,1fr)_auto] md:grid-cols-[40px_minmax(0,1fr)_92px_80px_104px] lg:grid-cols-[40px_minmax(0,1fr)_96px_84px_92px_116px_96px]'
const seg = 'h-8 shrink-0 rounded-full px-3 text-[13px] font-medium transition-colors'
const bulkBtn = 'flex h-9 shrink-0 items-center gap-1.5 rounded-full px-3 text-[13px] font-medium transition-colors hover:bg-paper/12'
</script>

<template>
  <div>
    <!-- head -->
    <header class="flex flex-wrap items-end gap-x-6 gap-y-4">
      <h1 class="text-[clamp(36px,4.2vw,56px)] font-semibold leading-none tracking-tight">
        {{ t('a.files') }}<sup class="num ml-1.5 align-super text-[0.34em] font-medium tracking-normal text-ink-3">{{ activeTab === 'single' ? (list?.total ?? '') : activeTab === 'parcel' ? parcelTotal : collectTotal }}</sup>
      </h1>
      <label v-if="activeTab === 'single'" class="relative ml-auto w-full sm:w-[340px]">
        <span class="sr-only">{{ t('f.search') }}</span>
        <Search :size="17" class="pointer-events-none absolute left-4 top-1/2 -translate-y-1/2 text-ink-3" />
        <input v-model="keyword" type="search" class="field h-12 rounded-full pl-11 pr-10" :placeholder="t('f.search')" @input="onKeyword" />
        <LoaderCircle v-if="loading" :size="16" class="absolute right-4 top-1/2 -translate-y-1/2 animate-spin text-ink-3" />
      </label>
    </header>

    <!-- mode tabs -->
    <div class="mt-5 flex w-fit max-w-full gap-1 rounded-full bg-sunk p-1">
      <button
        v-for="tab in ([
          { id: 'single', label: t('f.tab.single') },
          { id: 'parcel', label: t('f.tab.parcel') },
          { id: 'collect', label: t('f.tab.collect') },
        ] as const)"
        :key="tab.id"
        type="button"
        class="h-9 shrink-0 rounded-full px-4 text-[13px] font-medium transition-colors"
        :class="activeTab === tab.id ? 'bg-panel text-ink shadow-[0_1px_3px_rgb(0_0_0/0.1)]' : 'text-ink-3 hover:text-ink'"
        @click="switchTab(tab.id)"
      >
        {{ tab.label }}
      </button>
    </div>

    <!-- parcels moderation -->
    <section v-if="activeTab === 'parcel'" class="mt-5 overflow-hidden rounded-[26px] border border-line bg-panel">
      <div v-if="loading && !parcelRows.length" class="grid place-items-center py-16"><LoaderCircle :size="20" class="animate-spin text-ink-3" /></div>
      <div v-else-if="!parcelRows.length" class="py-20 text-center">
        <p class="num text-[96px] font-black leading-none text-transparent [-webkit-text-stroke:1.5px_var(--line-2)]">0</p>
        <p class="mt-2 text-sm text-ink-3">{{ t('empty') }}</p>
      </div>
      <ul v-else class="divide-y divide-line">
        <li v-for="p in parcelRows" :key="p.id" class="flex flex-wrap items-center gap-3 px-4 py-3.5 sm:px-6">
          <span class="grid size-10 shrink-0 place-items-center rounded-xl bg-sunk text-ink-2"><Package :size="18" /></span>
          <div class="min-w-0 flex-1">
            <p class="truncate text-sm font-semibold">{{ p.title || t('parcel.badge', { n: p.file_count }) }}</p>
            <p class="num mt-1 flex flex-wrap items-center gap-1.5 text-[12px] text-ink-3">
              <button
                type="button"
                class="rounded-md bg-sunk px-1.5 py-0.5 font-semibold tracking-[0.12em] text-ink transition-colors hover:bg-ink hover:text-paper"
                :aria-label="t('send.copyCode')"
                @click="copy(p.code)"
              >{{ p.code }}</button>
              <span>{{ t('parcel.badge', { n: p.file_count }) }} · {{ bytes(p.total_size) }} · ×{{ p.used_count }} · {{ relative(parseDate(p.created_at)) }}</span>
            </p>
          </div>
          <span v-if="p.is_expired" class="rounded-full bg-bad/12 px-2.5 py-0.5 text-[11px] font-semibold text-bad">{{ t('f.expiredTag') }}</span>
          <button class="icon-btn size-9 hover:!text-bad" :aria-label="t('delete')" @click="removeParcel(p)"><Trash2 :size="15" /></button>
        </li>
      </ul>
    </section>

    <!-- collect boxes moderation -->
    <section v-else-if="activeTab === 'collect'" class="mt-5 overflow-hidden rounded-[26px] border border-line bg-panel">
      <div v-if="loading && !collectRows.length" class="grid place-items-center py-16"><LoaderCircle :size="20" class="animate-spin text-ink-3" /></div>
      <div v-else-if="!collectRows.length" class="py-20 text-center">
        <p class="num text-[96px] font-black leading-none text-transparent [-webkit-text-stroke:1.5px_var(--line-2)]">0</p>
        <p class="mt-2 text-sm text-ink-3">{{ t('empty') }}</p>
      </div>
      <ul v-else class="divide-y divide-line">
        <li v-for="b in collectRows" :key="b.id" class="flex flex-wrap items-center gap-3 px-4 py-3.5 sm:px-6">
          <span class="grid size-10 shrink-0 place-items-center rounded-xl bg-sunk text-ink-2"><Inbox :size="18" /></span>
          <div class="min-w-0 flex-1">
            <p class="truncate text-sm font-semibold">{{ b.title }}</p>
            <p class="num mt-1 flex flex-wrap items-center gap-1.5 text-[12px] text-ink-3">
              <button
                type="button"
                class="rounded-md bg-sunk px-1.5 py-0.5 font-semibold tracking-[0.12em] text-ink transition-colors hover:bg-ink hover:text-paper"
                :aria-label="t('col.copyDropCode')"
                @click="copy(b.drop_code)"
              >{{ b.drop_code }}</button>
              <span>{{ b.submitted_count }} / {{ b.max_files }} · {{ bytes(b.total_size) }} · {{ relative(parseDate(b.created_at)) }}</span>
            </p>
          </div>
          <span
            class="rounded-full px-2.5 py-0.5 text-[11px] font-semibold"
            :class="b.is_closed || b.is_expired ? 'bg-sunk text-ink-2' : 'bg-ok/15 text-ok'"
          >
            {{ b.is_expired ? t('f.expiredTag') : b.is_closed ? t('col.statusClosed') : t('col.open') }}
          </span>
          <button class="icon-btn size-9" :aria-label="b.is_closed ? t('col.reopenBox') : t('col.closeBox')" @click="toggleCollect(b)">
            <LockOpen v-if="b.is_closed" :size="15" />
            <LockKeyhole v-else :size="15" />
          </button>
          <button class="icon-btn size-9 hover:!text-bad" :aria-label="t('delete')" @click="removeCollect(b)"><Trash2 :size="15" /></button>
        </li>
      </ul>
    </section>

    <template v-else>
    <!-- views -->
    <div class="no-scrollbar mt-6 flex items-center gap-2 overflow-x-auto pb-1">
      <button
        v-for="p in presets"
        :key="p.id"
        class="group chip pr-1.5"
        :class="isPreset(p) ? 'is-on' : ''"
        @click="applyPreset(p)"
      >
        {{ p.name }}
        <span
          role="button"
          class="grid size-5 place-items-center rounded-full opacity-60 transition hover:bg-current/15 md:opacity-0 md:group-hover:opacity-60 md:group-focus-within:opacity-60"
          :aria-label="t('f.deleteView')"
          @click.stop="removePreset(p)"
        ><X :size="12" /></span>
      </button>
      <button class="chip border-dashed" @click="savePreset"><BookmarkPlus :size="14" />{{ t('f.saveView') }}</button>
    </div>

    <!-- filters -->
    <div class="mt-3 flex flex-wrap items-center gap-2">
      <div class="no-scrollbar flex max-w-full overflow-x-auto rounded-full bg-sunk p-1">
        <button
          v-for="o in statusOpts"
          :key="o.v"
          :class="[seg, q.status === o.v ? 'bg-panel text-ink shadow-[0_1px_3px_rgb(0_0_0/0.1)]' : 'text-ink-3 hover:text-ink']"
          @click="push({ status: o.v })"
        >
          {{ o.label }}<span v-if="o.n !== undefined" class="num ml-1.5 opacity-55">{{ o.n }}</span>
        </button>
      </div>
      <div class="no-scrollbar flex max-w-full overflow-x-auto rounded-full bg-sunk p-1">
        <button
          v-for="o in typeOpts"
          :key="o.v"
          :class="[seg, q.type === o.v ? 'bg-panel text-ink shadow-[0_1px_3px_rgb(0_0_0/0.1)]' : 'text-ink-3 hover:text-ink']"
          @click="push({ type: o.v })"
        >
          {{ o.label }}
        </button>
      </div>
      <button
        v-for="o in healthOpts"
        :key="o.v"
        class="chip"
        :aria-pressed="q.health === o.v"
        @click="push({ health: q.health === o.v ? '' : o.v })"
      >
        <span class="size-1.5 rounded-full" :class="o.dot" />{{ o.label }}<span class="num opacity-55">{{ o.n ?? '' }}</span>
      </button>
    </div>

    <!-- table -->
    <div class="mt-5 overflow-hidden rounded-[26px] border border-line bg-panel">
      <!-- mobile toolbar -->
      <div class="flex items-center gap-2 border-b border-line px-2 py-2 md:hidden">
        <button class="flex h-9 items-center gap-2 rounded-full pr-2 text-[13px] font-medium text-ink-2" :aria-pressed="allOn" :aria-label="t('all')" @click="toggleAll">
          <span class="grid size-9 place-items-center">
            <span class="grid size-[18px] place-items-center rounded-[6px] border transition-colors" :class="allOn ? 'border-signal bg-signal text-on-signal' : 'border-line-2'">
              <Check v-if="allOn" :size="13" stroke-width="3" />
            </span>
          </span>
          <span>{{ selected.length ? t('f.selected', { n: selected.length }) : t('all') }}</span>
        </button>
        <span class="flex-1" />
        <select
          class="field h-9 w-auto rounded-full pl-3 pr-8 text-[13px]"
          :value="q.sort_by"
          :aria-label="t('f.col.created')"
          @change="sortBy(($event.target as HTMLSelectElement).value)"
        >
          <option v-for="c in columns" :key="c.key" :value="c.key">{{ t(c.label) }}</option>
        </select>
        <button
          class="icon-btn size-9"
          :aria-label="q.sort_order === 'desc' ? 'desc' : 'asc'"
          @click="push({ sort_order: q.sort_order === 'desc' ? 'asc' : 'desc' })"
        >
          <ArrowDown v-if="q.sort_order === 'desc'" :size="16" />
          <ArrowUp v-else :size="16" />
        </button>
      </div>

      <div :class="cols" class="hidden items-center gap-x-3 border-b border-line px-2 py-2 text-[12px] text-ink-3 md:grid">
        <button class="grid size-9 place-items-center" :aria-pressed="allOn" :aria-label="t('all')" @click="toggleAll">
          <span class="grid size-[18px] place-items-center rounded-[6px] border transition-colors" :class="allOn ? 'border-signal bg-signal text-on-signal' : 'border-line-2'">
            <Check v-if="allOn" :size="13" stroke-width="3" />
          </span>
        </button>
        <button
          v-for="c in columns"
          :key="c.key"
          class="items-center gap-1 text-left font-medium transition-colors hover:text-ink"
          :class="[q.sort_by === c.key ? 'text-ink' : '', c.key === 'used_count' || c.key === 'created_at' ? 'hidden lg:flex' : 'flex']"
          @click="sortBy(c.key)"
        >
          {{ t(c.label) }}
          <ArrowDown v-if="q.sort_by === c.key && q.sort_order === 'desc'" :size="13" />
          <ArrowUp v-else-if="q.sort_by === c.key" :size="13" />
        </button>
      </div>

      <template v-if="!list">
        <div v-for="i in 6" :key="i" class="flex items-center gap-3 border-t border-line px-4 py-3.5 first:border-t-0">
          <span class="h-10 w-8 animate-pulse rounded-lg bg-sunk" />
          <span class="h-4 flex-1 animate-pulse rounded bg-sunk" />
        </div>
      </template>

      <div
        v-for="f in rows"
        :key="f.id"
        :class="[cols, selected.includes(f.id) ? 'bg-signal/[0.07]' : 'hover:bg-ink/[0.025]', openId === f.id ? '!bg-ink/[0.05]' : '']"
        class="group relative grid cursor-pointer items-center gap-x-3 border-t border-line px-2 py-2 transition-colors first:border-t-0 md:first:border-t-0"
        @click="openFile(f.id)"
      >
        <span v-if="edge(f)" class="absolute inset-y-2.5 left-0 w-[3px] rounded-r-full" :class="edge(f)" />
        <button class="grid size-9 place-items-center" :aria-pressed="selected.includes(f.id)" :aria-label="f.code" @click.stop="toggle(f.id)">
          <span
            class="grid size-[18px] place-items-center rounded-[6px] border transition-colors"
            :class="selected.includes(f.id) ? 'border-signal bg-signal text-on-signal' : 'border-line-2 group-hover:border-ink/40'"
          >
            <Check v-if="selected.includes(f.id)" :size="13" stroke-width="3" />
          </span>
        </button>
        <div class="flex min-w-0 items-center gap-3">
          <FileGlyph :name="f.name" :text="f.is_text" size="sm" />
          <div class="min-w-0">
            <p class="flex items-center gap-1.5 truncate text-[14px] font-medium" :class="f.is_expired ? 'text-ink-3 line-through decoration-ink-3/40' : ''">
              <span class="truncate">{{ f.is_encrypted ? (f.is_text ? t('f.text') : t('f.file')) : title(f) }}</span>
              <span v-if="f.is_encrypted" class="shrink-0 rounded-full bg-ok/15 px-1.5 py-0.5 text-[10px] font-semibold text-ok">E2EE</span>
              <span v-if="f.burn_after_view" class="shrink-0 rounded-full bg-signal/15 px-1.5 py-0.5 text-[10px] font-semibold text-signal">{{ t('e2ee.burn') }}</span>
            </p>
            <p class="num truncate text-[12px] text-ink-3 md:hidden">{{ f.code }} · {{ bytes(f.size) }} · {{ f.used_count }}</p>
          </div>
        </div>
        <button
          class="num hidden h-8 w-fit items-center rounded-lg bg-sunk px-2 text-[13px] font-semibold tracking-[0.14em] transition-colors hover:bg-ink hover:text-paper md:inline-flex"
          :aria-label="t('send.copyCode')"
          @click.stop="copy(f.code)"
        >
          {{ f.code }}
        </button>
        <span class="num hidden text-[13px] text-ink-2 md:block">{{ bytes(f.size) }}</span>
        <span class="num hidden text-[13px] lg:block">
          {{ f.used_count }}<span v-if="f.remaining_downloads !== null" class="text-ink-3"> · {{ t('f.left', { n: f.remaining_downloads }) }}</span>
        </span>
        <span class="num truncate pr-2 text-right text-[13px] md:pr-0 md:text-left" :class="expiry(f).tone">{{ expiry(f).text }}</span>
        <span class="num hidden text-[13px] text-ink-3 lg:block">{{ relative(f.created_at) }}</span>
      </div>

      <div v-if="list && !rows.length" class="grid place-items-center py-24 text-center">
        <span class="select-none text-[128px] font-black leading-none text-transparent [-webkit-text-stroke:1.5px_var(--line-2)]">0</span>
        <p class="mt-1 text-sm text-ink-3">{{ t('empty') }}</p>
      </div>
    </div>

    <!-- pagination -->
    <div v-if="list && list.total > 0" class="mt-4 flex items-center justify-between gap-3">
      <select
        class="field h-10 w-auto rounded-full pl-3.5 text-[13px] sm:h-9"
        :value="q.size"
        :aria-label="t('f.perPage')"
        @change="push({ size: Number(($event.target as HTMLSelectElement).value) })"
      >
        <option v-for="n in SIZES" :key="n" :value="n">{{ n }} / {{ t('f.perPage') }}</option>
      </select>
      <div class="flex items-center gap-1">
        <button class="icon-btn" :disabled="q.page <= 1" :aria-label="t('f.prev')" @click="push({ page: q.page - 1 }, true)"><ChevronLeft :size="18" /></button>
        <span class="num min-w-16 text-center text-[13px]">{{ q.page }} <span class="text-ink-3">/ {{ pages }}</span></span>
        <button class="icon-btn" :disabled="q.page >= pages" :aria-label="t('f.next')" @click="push({ page: q.page + 1 }, true)"><ChevronRight :size="18" /></button>
      </div>
    </div>

    <!-- bulk bar -->
    <Teleport to="body">
      <Transition name="pop">
        <div v-if="selected.length" class="fixed inset-x-0 bottom-[calc(5.25rem+env(safe-area-inset-bottom))] z-30 flex justify-center px-3 md:bottom-6 md:pl-[76px]">
          <div class="no-scrollbar flex max-w-full items-center gap-0.5 overflow-x-auto rounded-full bg-ink p-1.5 pl-4 pr-2 text-paper shadow-[var(--shadow)]">
            <span class="num shrink-0 pr-2 text-[13px] font-semibold">{{ t('f.selected', { n: selected.length }) }}</span>
            <button :class="bulkBtn" @click="bulk('extend_24h')"><Timer :size="15" />{{ t('f.ext24') }}</button>
            <button :class="bulkBtn" @click="bulk('extend_7d')"><Timer :size="15" />{{ t('f.ext7d') }}</button>
            <button :class="bulkBtn" @click="bulk('make_permanent')"><InfinityIcon :size="15" />{{ t('f.forever') }}</button>
            <button :class="bulkBtn" @click="bulk('reset_download_limit')"><Hash :size="15" />{{ t('f.limit') }}</button>
            <button class="ml-1 flex h-9 shrink-0 items-center gap-1.5 rounded-full bg-bad px-3.5 text-[13px] font-semibold text-white transition hover:brightness-110" @click="bulkDelete"><Trash2 :size="15" />{{ t('delete') }}</button>
            <button class="grid size-9 shrink-0 place-items-center rounded-full text-paper/60 hover:bg-paper/12 hover:text-paper" :aria-label="t('cancel')" @click="selected = []">
              <X :size="16" />
            </button>
          </div>
        </div>
      </Transition>
    </Teleport>

    <FileSheet :id="openId" @close="openFile(null)" @changed="load" />
    </template>
  </div>
</template>
