<script setup lang="ts">
import { computed, onBeforeUnmount, ref, watch } from 'vue'
import {
  ChevronRight,
  Download,
  Eye,
  HardDrive,
  Hash,
  Infinity as InfinityIcon,
  Link2,
  LoaderCircle,
  Pencil,
  QrCode as QrIcon,
  Shield,
  Timer,
  Trash2,
  Users,
  X,
} from '@lucide/vue'
import SideSheet from '@/components/SideSheet.vue'
import FileGlyph from '@/components/FileGlyph.vue'
import FilePreview from '@/components/FilePreview.vue'
import QrCode from '@/components/QrCode.vue'
import { admin, type AdminFileDetail, type PolicyAction, type TimelineItem } from '@/lib/api'
import { bytes, duration, parseDate, stamp, toLocalInput, toShanghaiISO } from '@/lib/format'
import {
  decodeTextBlob,
  isTextPreviewKind,
  MAX_AUTO_IMAGE_ADMIN,
  MAX_AUTO_TEXT_ADMIN,
  MAX_MANUAL_BLOB,
  previewKindOf,
  type PreviewKind,
} from '@/lib/preview'
import { copyText, pickupLink, saveBlob } from '@/lib/browser'
import { confirmDialog, promptDialog, toast } from '@/stores/ui'
import { has, t } from '@/lib/i18n'

const props = defineProps<{ id: number | null }>()
const emit = defineEmits<{ close: []; changed: [] }>()

const open = computed({
  get: () => props.id !== null,
  set: (v: boolean) => {
    if (!v) emit('close')
  },
})

const d = ref<AdminFileDetail | null>(null)
const preview = ref<{ content: string; truncated: boolean } | null>(null)
const filePreview = ref<{ kind: PreviewKind; url?: string; blob: Blob; text?: string; truncated?: boolean } | null>(null)
const previewLoading = ref(false)
const previewError = ref('')
let previewSeq = 0
const busy = ref('')

function clearFilePreview() {
  previewSeq++
  if (filePreview.value?.url) URL.revokeObjectURL(filePreview.value.url)
  filePreview.value = null
  previewLoading.value = false
  previewError.value = ''
}

const filePreviewKind = computed(() => (d.value && !d.value.is_text && d.value.can_download ? previewKindOf(d.value.name) : null))

async function fetchFilePreview(detail: AdminFileDetail) {
  const kind = previewKindOf(detail.name)
  if (!kind || !detail.can_download || detail.size > MAX_MANUAL_BLOB) {
    previewError.value = t('pv.failed')
    return
  }
  const id = ++previewSeq
  previewLoading.value = true
  previewError.value = ''
  try {
    const { blob } = await admin.download(detail.id)
    if (id !== previewSeq || detail.id !== props.id) return
    if (isTextPreviewKind(kind)) {
      const decoded = await decodeTextBlob(blob)
      if (id !== previewSeq || detail.id !== props.id) return
      filePreview.value = { kind, blob, text: decoded.text, truncated: decoded.truncated }
    } else {
      filePreview.value = { kind, blob, url: URL.createObjectURL(blob) }
    }
  } catch {
    if (id === previewSeq) previewError.value = t('pv.failed')
  } finally {
    if (id === previewSeq) previewLoading.value = false
  }
}

async function autoFilePreview(detail: AdminFileDetail) {
  if (detail.is_text || detail.is_encrypted || !detail.can_download) return
  const kind = previewKindOf(detail.name)
  if (!kind) return
  if (kind === 'image' && detail.size <= MAX_AUTO_IMAGE_ADMIN) {
    await fetchFilePreview(detail)
  } else if (isTextPreviewKind(kind) && detail.size <= MAX_AUTO_TEXT_ADMIN) {
    await fetchFilePreview(detail)
  }
}
const showQr = ref(false)
const editing = ref(false)
const form = ref({ code: '', prefix: '', suffix: '', expired_at: '', expired_count: -1 })
const note = ref('')
const tagInput = ref('')

function apply(detail: AdminFileDetail) {
  d.value = detail
  note.value = detail.note || ''
  form.value = {
    code: detail.code,
    prefix: detail.prefix,
    suffix: detail.suffix,
    expired_at: toLocalInput(parseDate(detail.expired_at)),
    expired_count: detail.expired_count,
  }
}

async function load(id: number) {
  try {
    const detail = await admin.file(id)
    if (id !== props.id) return
    apply(detail)
    if (detail.is_text && !detail.is_encrypted) {
      preview.value = await admin.preview(id).catch(() => null)
    } else if (!detail.is_encrypted) {
      autoFilePreview(detail)
    }
  } catch (e) {
    toast((e as Error).message, 'bad')
    emit('close')
  }
}

watch(
  () => props.id,
  (id) => {
    clearFilePreview()
    d.value = null
    preview.value = null
    editing.value = false
    showQr.value = false
    if (id !== null) load(id)
  },
  { immediate: true },
)

onBeforeUnmount(clearFilePreview)

const fail = (e: unknown) => toast((e as Error).message || t('err.generic'), 'bad')

async function copy(v: string) {
  if (await copyText(v)) toast(t('copied'), 'ok')
}

async function policy(action: PolicyAction) {
  if (!d.value) return
  let limit: number | undefined
  if (action === 'reset_download_limit') {
    const v = await promptDialog({ title: t('f.limit'), value: String(d.value.remaining_downloads ?? 5) })
    if (v === null) return
    limit = Math.round(Number(v))
    if (!(limit >= 1)) return
  }
  busy.value = action
  try {
    apply(await admin.policy(d.value.id, action, limit))
    emit('changed')
    toast(t('saved'), 'ok')
  } catch (e) {
    fail(e)
  } finally {
    busy.value = ''
  }
}

async function saveEdit() {
  const cur = d.value
  if (!cur) return
  const f = form.value
  const patch: Parameters<typeof admin.updateFile>[0] = { id: cur.id }
  if (f.code.trim() && f.code.trim() !== cur.code) patch.code = f.code.trim()
  if (f.prefix !== cur.prefix) patch.prefix = f.prefix
  if (f.suffix !== cur.suffix) patch.suffix = f.suffix
  if (f.expired_at && f.expired_at !== toLocalInput(parseDate(cur.expired_at))) patch.expired_at = toShanghaiISO(new Date(f.expired_at))
  if (Math.round(Number(f.expired_count)) !== cur.expired_count) patch.expired_count = Math.round(Number(f.expired_count))
  if (Object.keys(patch).length === 1) {
    editing.value = false
    return
  }
  busy.value = 'edit'
  try {
    await admin.updateFile(patch)
    await load(cur.id)
    emit('changed')
    editing.value = false
    toast(t('saved'), 'ok')
  } catch (e) {
    fail(e)
  } finally {
    busy.value = ''
  }
}

async function saveNote() {
  if (!d.value || note.value === (d.value.note || '')) return
  try {
    apply(await admin.metadata(d.value.id, { note: note.value }))
    toast(t('saved'), 'ok')
  } catch (e) {
    fail(e)
  }
}

async function setTags(tags: string[]) {
  if (!d.value) return
  const keepNote = note.value
  try {
    apply(await admin.metadata(d.value.id, { tags }))
    note.value = keepNote
  } catch (e) {
    fail(e)
  }
}

function addTag() {
  const v = tagInput.value.trim().replace(/[,，]$/, '').slice(0, 24)
  tagInput.value = ''
  if (!v || !d.value || d.value.tags.some((x) => x.toLowerCase() === v.toLowerCase())) return
  setTags([...d.value.tags, v].slice(0, 12))
}

async function download() {
  if (!d.value) return
  if (filePreview.value?.blob) {
    saveBlob(filePreview.value.blob, d.value.name)
    return
  }
  busy.value = 'dl'
  try {
    const { blob, name } = await admin.download(d.value.id)
    saveBlob(blob, name || (d.value.is_text ? `${d.value.code}.txt` : d.value.name))
  } catch (e) {
    fail(e)
  } finally {
    busy.value = ''
  }
}

async function remove() {
  if (!d.value) return
  const ok = await confirmDialog({ title: t('f.confirmDelete', { n: 1 }), body: d.value.name, tone: 'danger', confirmLabel: t('delete') })
  if (!ok) return
  try {
    await admin.deleteFile(d.value.id)
    toast(t('deleted'), 'ok')
    emit('changed')
    emit('close')
  } catch (e) {
    fail(e)
  }
}

const tone = computed(() => d.value?.status_insights.severity || 'success')
const band = computed(() => ({ success: 'bg-ok/10', warning: 'bg-warn/14', danger: 'bg-bad/10' })[tone.value])
const dot = (s: string) => ({ success: 'bg-ok', warning: 'bg-warn', danger: 'bg-bad', info: 'bg-ink/60' })[s] || 'bg-ink/25'
const reason = (r: string) => (has(`r.${r}`) ? t(`r.${r}`) : r)

const expiresIn = computed(() => {
  const x = parseDate(d.value?.expired_at)
  return x ? (x.getTime() - Date.now()) / 1000 : null
})

function tlValue(it: TimelineItem): string {
  if (it.status === 'unlimited') return '∞'
  if (it.key === 'expiration_policy') return it.status === 'expired' ? t('h.expired') : duration(Number(it.value || 0))
  if (it.key === 'download_limit') return String(it.value ?? '')
  if (it.key === 'retrieved') return `× ${it.value ?? 0}`
  if (it.key === 'content_ready') return it.detail === 'text' ? t('f.text') : t('f.file')
  return it.detail ? String(it.detail).slice(0, 12) : ''
}

const title = computed(() => {
  const x = d.value
  if (!x) return ''
  return x.is_text ? (x.text || '').trim().split('\n')[0].slice(0, 60) || t('f.text') : x.name
})

const actionBtn = 'flex h-10 items-center gap-1.5 rounded-full border border-line-2 px-3.5 text-[13px] font-medium transition-colors hover:border-ink/40 disabled:opacity-40'
</script>

<template>
  <SideSheet v-model="open">
    <div v-if="!d" class="grid flex-1 place-items-center"><LoaderCircle :size="22" class="animate-spin text-ink-3" /></div>

    <div v-else class="flex min-h-0 flex-1 flex-col overflow-y-auto overscroll-contain pb-8">
      <!-- head -->
      <div class="px-5 pb-5 pt-6 sm:px-7">
        <div class="flex items-start gap-4 pr-10">
          <FileGlyph :name="d.name" :text="d.is_text" size="lg" />
          <div class="min-w-0 flex-1 pt-0.5">
            <h2 class="line-clamp-3 break-all text-[21px] font-semibold leading-snug tracking-tight">{{ title }}</h2>
            <p class="num mt-1 text-[12px] text-ink-3">{{ bytes(d.size) }} · {{ stamp(d.created_at, true) }}</p>
            <div class="mt-3 flex flex-wrap items-center gap-1.5">
              <button
                class="num h-9 rounded-full bg-ink px-3.5 text-[14px] font-semibold tracking-[0.18em] text-paper transition active:scale-95"
                :aria-label="t('send.copyCode')"
                @click="copy(d.code)"
              >
                {{ d.code }}
              </button>
              <button class="icon-btn tip size-9" :data-tip="t('f.copyLink')" :aria-label="t('f.copyLink')" @click="copy(pickupLink(d.code))">
                <Link2 :size="16" />
              </button>
              <button class="icon-btn tip size-9" :class="showQr ? '!bg-ink !text-paper' : ''" :data-tip="t('f.qr')" :aria-label="t('f.qr')" @click="showQr = !showQr">
                <QrIcon :size="16" />
              </button>
            </div>
          </div>
        </div>
        <div v-if="showQr" class="mt-4 inline-block animate-pop rounded-2xl bg-white p-2.5 ring-1 ring-black/5">
          <QrCode :value="pickupLink(d.code)" :size="136" />
        </div>
      </div>

      <!-- status -->
      <div class="mx-5 flex flex-wrap items-center gap-2 rounded-2xl px-4 py-3 sm:mx-7" :class="band">
        <span class="size-2 rounded-full" :class="dot(tone)" />
        <span class="text-[14px] font-semibold">{{ t(`s.${d.status_insights.state}`) }}</span>
        <span
          v-for="r in d.status_insights.reasons"
          :key="r"
          class="rounded-full bg-paper/70 px-2 py-0.5 text-[12px] text-ink-2 ring-1 ring-line"
        >{{ reason(r) }}</span>
      </div>

      <!-- metrics -->
      <div class="mx-5 mt-2 grid grid-cols-3 gap-2 sm:mx-7">
        <div class="rounded-2xl bg-sunk/70 p-3.5">
          <span class="flex items-center gap-1.5 text-[11px] text-ink-3"><Users :size="13" />{{ t('f.col.used') }}</span>
          <p class="num mt-2 text-[20px] font-semibold leading-none sm:text-[24px]">{{ d.used_count }}</p>
        </div>
        <div class="rounded-2xl bg-sunk/70 p-3.5">
          <span class="flex items-center gap-1.5 text-[11px] text-ink-3"><Hash :size="13" />{{ t('f.limit') }}</span>
          <p class="num mt-2 text-[20px] font-semibold leading-none sm:text-[24px]">
            <InfinityIcon v-if="d.remaining_downloads === null" :size="24" />
            <template v-else>{{ d.remaining_downloads }}</template>
          </p>
        </div>
        <div class="rounded-2xl bg-sunk/70 p-3.5">
          <span class="flex items-center gap-1.5 text-[11px] text-ink-3"><Timer :size="13" />{{ t('f.col.expiry') }}</span>
          <p class="num mt-2 truncate text-[20px] font-semibold leading-none sm:text-[24px]" :class="d.is_expired ? 'text-bad' : ''">
            <InfinityIcon v-if="expiresIn === null" :size="24" />
            <template v-else-if="expiresIn <= 0 || d.is_expired">—</template>
            <template v-else>{{ duration(expiresIn) }}</template>
          </p>
        </div>
      </div>

      <!-- actions -->
      <div class="mx-5 mt-3 flex flex-wrap gap-2 sm:mx-7">
        <button :class="actionBtn" :disabled="!!busy" @click="policy('extend_24h')">
          <LoaderCircle v-if="busy === 'extend_24h'" :size="15" class="animate-spin" />{{ t('f.ext24') }}
        </button>
        <button :class="actionBtn" :disabled="!!busy" @click="policy('extend_7d')">
          <LoaderCircle v-if="busy === 'extend_7d'" :size="15" class="animate-spin" />{{ t('f.ext7d') }}
        </button>
        <button :class="actionBtn" :disabled="!!busy || d.is_permanent" @click="policy('make_permanent')">
          <InfinityIcon :size="15" />{{ t('f.forever') }}
        </button>
        <button :class="actionBtn" :disabled="!!busy" @click="policy('reset_download_limit')"><Hash :size="15" />{{ t('f.limit') }}</button>
        <span class="flex-1" />
        <button class="icon-btn tip size-10 border border-line-2" :data-tip="t('download')" :aria-label="t('download')" :disabled="!d.can_download || !!busy" @click="download">
          <LoaderCircle v-if="busy === 'dl'" :size="17" class="animate-spin" /><Download v-else :size="17" />
        </button>
        <button class="icon-btn tip tip-r size-10 border border-line-2 hover:!border-bad hover:!bg-bad/10 hover:!text-bad" :data-tip="t('delete')" :aria-label="t('delete')" @click="remove">
          <Trash2 :size="17" />
        </button>
      </div>

      <!-- text / file preview -->
      <section v-if="d.is_encrypted" class="mx-5 mt-6 sm:mx-7">
        <div class="flex items-center gap-2 rounded-2xl bg-ok/10 px-4 py-3 text-[13px] font-medium text-ok">
          <Shield :size="15" class="shrink-0" />
          <span>{{ t('e2ee.adminBlocked') }}</span>
        </div>
      </section>

      <section v-else-if="d.is_text && preview" class="mx-5 mt-6 sm:mx-7">
        <FilePreview :name="d.name || `${d.code}.txt`" kind="text" :text="preview.content" :truncated="preview.truncated" compact />
      </section>

      <section v-else-if="!d.is_text && filePreviewKind" class="mx-5 mt-6 sm:mx-7">
        <FilePreview
          v-if="filePreview"
          :name="d.name"
          :kind="filePreview.kind"
          :url="filePreview.url"
          :text="filePreview.text"
          :truncated="filePreview.truncated"
          compact
          can-download
          @download="download"
        />
        <div
          v-else-if="previewLoading"
          class="flex h-24 items-center justify-center gap-2 rounded-2xl border border-line bg-sunk/40 text-xs text-ink-3"
        >
          <LoaderCircle :size="16" class="animate-spin text-signal" />
          {{ t('pv.loading') }}
        </div>
        <button
          v-else-if="d.size <= MAX_MANUAL_BLOB"
          type="button"
          class="flex h-12 w-full items-center justify-center gap-2 rounded-2xl border border-dashed border-line-2 text-[13px] font-medium text-ink-2 transition-colors hover:border-ink/40 hover:bg-ink/[0.03] hover:text-ink"
          @click="fetchFilePreview(d)"
        >
          <Eye :size="16" />{{ t('pv.preview') }}
        </button>
        <p v-if="previewError" class="mt-2 text-xs text-bad" role="alert">{{ previewError }}</p>
      </section>

      <!-- tags & note -->
      <section class="mx-5 mt-6 sm:mx-7">
        <div class="flex flex-wrap items-center gap-1.5">
          <span
            v-for="tag in d.tags"
            :key="tag"
            class="group inline-flex h-8 items-center gap-1 rounded-full bg-ink pl-2.5 pr-1 text-[12px] font-medium text-paper sm:h-7"
          >
            {{ tag }}
            <button class="grid size-5 place-items-center rounded-full opacity-60 hover:bg-paper/15 hover:opacity-100" :aria-label="t('delete')" @click="setTags(d.tags.filter((x) => x !== tag))">
              <X :size="11" />
            </button>
          </span>
          <input
            v-if="d.tags.length < 12"
            v-model="tagInput"
            class="h-8 w-24 rounded-full border border-dashed border-line-2 bg-transparent px-2.5 text-base outline-none focus:w-36 focus:border-ink/40 sm:h-7 sm:text-[12px]"
            :placeholder="t('f.addTag')"
            :aria-label="t('f.tags')"
            maxlength="24"
            @keydown.enter.prevent="addTag"
            @blur="addTag"
          />
        </div>
        <textarea
          v-model="note"
          rows="2"
          maxlength="2000"
          class="field mt-3 resize-y text-base sm:text-[14px]"
          :placeholder="t('f.note')"
          :aria-label="t('f.note')"
          @blur="saveNote"
        />
      </section>

      <!-- edit -->
      <section class="mx-5 mt-4 sm:mx-7">
        <button v-if="!editing" class="btn btn-sm btn-ghost -ml-2" @click="editing = true"><Pencil :size="14" />{{ t('f.edit') }}</button>
        <form v-else class="animate-rise space-y-3 rounded-2xl border border-line p-4" @submit.prevent="saveEdit">
          <div class="grid grid-cols-1 gap-3 sm:grid-cols-2">
            <label class="block">
              <span class="mb-1.5 block text-[12px] text-ink-2">{{ t('f.col.code') }}</span>
              <input v-model="form.code" class="field num h-10 tracking-[0.12em]" maxlength="64" />
            </label>
            <label class="block">
              <span class="mb-1.5 block text-[12px] text-ink-2">{{ t('f.maxPicks') }}</span>
              <input v-model.number="form.expired_count" type="number" min="-1" class="field num h-10" />
            </label>
            <template v-if="!d.is_text">
              <label class="block">
                <span class="mb-1.5 block text-[12px] text-ink-2">{{ t('f.filename') }}</span>
                <input v-model="form.prefix" class="field h-10" />
              </label>
              <label class="block">
                <span class="mb-1.5 block text-[12px] text-ink-2">{{ t('f.suffix') }}</span>
                <input v-model="form.suffix" class="field num h-10" />
              </label>
            </template>
            <label class="block sm:col-span-2">
              <span class="mb-1.5 block text-[12px] text-ink-2">{{ t('f.expiresAt') }}</span>
              <input v-model="form.expired_at" type="datetime-local" class="field num h-10" />
            </label>
          </div>
          <div class="flex justify-end gap-2 pt-1">
            <button type="button" class="btn btn-sm btn-ghost" @click="(editing = false), apply(d)">{{ t('cancel') }}</button>
            <button type="submit" class="btn btn-sm btn-ink" :disabled="busy === 'edit'">
              <LoaderCircle v-if="busy === 'edit'" :size="14" class="animate-spin" />{{ t('save') }}
            </button>
          </div>
        </form>
      </section>

      <!-- timeline -->
      <section class="mx-5 mt-6 sm:mx-7">
        <ol class="relative ml-1 border-l border-line pl-6">
          <li v-for="it in d.timeline" :key="it.key" class="relative pb-4 last:pb-0">
            <span class="absolute -left-[29px] top-1.5 size-2.5 rounded-full ring-4 ring-paper" :class="dot(it.severity)" />
            <p class="flex items-baseline gap-2 text-[14px]">
              <span class="font-medium">{{ t(`tl.${it.key}`) }}</span>
              <span class="num text-[13px] text-ink-2">{{ tlValue(it) }}</span>
            </p>
            <p v-if="it.timestamp" class="num text-[12px] text-ink-3">{{ stamp(it.timestamp, true) }}</p>
          </li>
        </ol>
      </section>

      <!-- storage -->
      <details class="group mx-5 mt-6 sm:mx-7">
        <summary class="flex cursor-pointer list-none items-center gap-2 rounded-xl py-1 text-[13px] font-medium text-ink-2 hover:text-ink">
          <HardDrive :size="15" />{{ t('f.storage') }}
          <span class="num ml-auto text-[12px] uppercase text-ink-3">{{ d.storage_backend }}</span>
          <ChevronRight :size="15" class="shrink-0 text-ink-3 transition-transform group-open:rotate-90" />
        </summary>
        <dl class="mt-3 space-y-2.5 rounded-2xl bg-sunk/70 p-4 font-mono text-[12px]">
          <div v-for="[k, v] in [['path', d.file_path], ['name', d.uuid_file_name], ['hash', d.file_hash], ['upload', d.upload_id]]" :key="String(k)">
            <template v-if="v">
              <dt class="text-ink-3">{{ k }}</dt>
              <dd class="break-all text-ink">{{ v }}</dd>
            </template>
          </div>
        </dl>
      </details>
    </div>
  </SideSheet>
</template>
