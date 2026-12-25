<script setup lang="ts">
import { computed, nextTick, onBeforeUnmount, ref } from 'vue'
import { ArrowRight, Copy, Download, ExternalLink, Eye, FileDown, LoaderCircle, X } from '@lucide/vue'
import FileGlyph from '@/components/FileGlyph.vue'
import FilePreview from '@/components/FilePreview.vue'
import HistoryShelf from './HistoryShelf.vue'
import { pub, type ShareDetail } from '@/lib/api'
import { ApiError, apiUrl } from '@/lib/http'
import { absApi, copyText, saveBlob } from '@/lib/browser'
import { bytes, duration, parseDate } from '@/lib/format'
import {
  decodeTextBlob,
  isTextPreviewKind,
  MAX_AUTO_IMAGE_PUBLIC,
  MAX_AUTO_TEXT_PUBLIC,
  MAX_MANUAL_BLOB,
  previewKindOf,
  type PreviewKind,
} from '@/lib/preview'
import { history, type GotItem } from '@/stores/history'
import { toast } from '@/stores/ui'
import { t } from '@/lib/i18n'

const emit = defineEmits<{ engage: [] }>()

const MAX = 24
const code = ref('')
const input = ref<HTMLInputElement>()
const focused = ref(false)
const loading = ref(false)
const error = ref('')
const shaking = ref(false)
const result = ref<ShareDetail | null>(null)
const preview = ref<{ kind: PreviewKind; url?: string; blob?: Blob; text?: string; truncated?: boolean } | null>(null)
const previewLoading = ref(false)
const previewError = ref('')
let previewSeq = 0
let autoTimer = 0

const cells = computed(() => Math.max(5, code.value.length))
const cellSize = computed(() => {
  const n = cells.value
  if (n <= 5) return 'size-[clamp(44px,16cqw,88px)] text-[clamp(22px,8.5cqw,48px)] rounded-[clamp(12px,3.6cqw,22px)]'
  if (n === 6) return 'size-[clamp(38px,13.5cqw,76px)] text-[clamp(20px,7cqw,40px)] rounded-[clamp(10px,3cqw,18px)]'
  if (n <= 10) return 'size-[clamp(34px,11cqw,58px)] text-[clamp(18px,5.5cqw,30px)] rounded-[12px]'
  return 'size-[clamp(30px,9cqw,44px)] text-[clamp(15px,4.5cqw,22px)] rounded-[10px]'
})

function normalize(v: string) {
  return v.replace(/\s+/g, '').toUpperCase().slice(0, MAX)
}

function onInput(e: Event) {
  const el = e.target as HTMLInputElement
  code.value = normalize(el.value)
  el.value = code.value
  error.value = ''
  clearTimeout(autoTimer)
  // 默认取件码 5 位；停顿后自动开柜，继续输入（自定义长码）会取消
  if (code.value.length === 5) autoTimer = window.setTimeout(submit, 520)
}

function onPaste(e: ClipboardEvent) {
  const text = e.clipboardData?.getData('text') || ''
  const fromLink = /[?&]code=([^&#\s]+)/.exec(text)
  const v = normalize(fromLink ? decodeURIComponent(fromLink[1]) : text)
  if (!v) return
  e.preventDefault()
  code.value = v
  if (input.value) input.value.value = v
  submit()
}

function fail(msg: string) {
  error.value = msg
  shaking.value = false
  requestAnimationFrame(() => (shaking.value = true))
}

async function submit() {
  clearTimeout(autoTimer)
  if (loading.value) return
  if (!code.value) return fail(t('get.code'))
  loading.value = true
  error.value = ''
  try {
    const detail = await pub.pickup(code.value)
    result.value = detail
    history.addGot({
      code: detail.code,
      name: detail.name,
      kind: detail.is_text ? 'text' : 'file',
      size: detail.size,
      at: Date.now(),
    })
    autoPreview(detail)
  } catch (e) {
    fail(e instanceof ApiError && e.status !== 0 ? e.message : t('err.network'))
  } finally {
    loading.value = false
  }
}

function clearPreview() {
  previewSeq++
  if (preview.value?.url && preview.value.blob) URL.revokeObjectURL(preview.value.url)
  preview.value = null
  previewLoading.value = false
  previewError.value = ''
}

const previewKind = computed(() => (result.value ? previewKindOf(result.value.name, result.value.is_text) : null))
const canManualPreview = computed(() => {
  const r = result.value
  const k = previewKind.value
  if (!r || r.is_text || !k || !r.download_url || preview.value) return false
  const sameOrigin = r.download_url.startsWith('/share/download')
  if (sameOrigin) return r.size <= MAX_MANUAL_BLOB
  return k === 'image' || k === 'video' || k === 'audio' || k === 'pdf'
})

/** 无次数限制的文件自动预览；同源拉取会缓存 Blob，下载时直接复用避免重复计数。 */
async function autoPreview(d: ShareDetail) {
  clearPreview()
  if (d.is_text || d.remaining_downloads !== null || !d.download_url) return
  const kind = previewKindOf(d.name)
  if (!kind) return
  const sameOrigin = d.download_url.startsWith('/share/download')

  if (kind === 'video' || kind === 'audio') {
    preview.value = { kind, url: absApi(d.download_url) }
    return
  }
  if (kind === 'image' && !sameOrigin) {
    preview.value = { kind, url: absApi(d.download_url) }
    return
  }
  if (!sameOrigin) return
  if (kind === 'image' && d.size > MAX_AUTO_IMAGE_PUBLIC) return
  if (isTextPreviewKind(kind) && d.size > MAX_AUTO_TEXT_PUBLIC) return
  if (kind === 'pdf') return

  const id = ++previewSeq
  previewLoading.value = true
  try {
    const res = await fetch(apiUrl(d.download_url))
    if (!res.ok || id !== previewSeq) return
    const blob = await res.blob()
    if (id !== previewSeq) return
    if (isTextPreviewKind(kind)) {
      const decoded = await decodeTextBlob(blob)
      if (id !== previewSeq) return
      preview.value = { kind, blob, text: decoded.text, truncated: decoded.truncated }
    } else {
      preview.value = { kind, blob, url: URL.createObjectURL(blob) }
    }
  } catch {
    /* 预览失败不影响下载 */
  } finally {
    if (id === previewSeq) previewLoading.value = false
  }
}

async function loadManualPreview() {
  const d = result.value
  const kind = previewKind.value
  if (!d || d.is_text || !kind || !d.download_url || previewLoading.value) return
  const sameOrigin = d.download_url.startsWith('/share/download')
  if (!sameOrigin) {
    preview.value = { kind, url: absApi(d.download_url) }
    return
  }
  if (d.size > MAX_MANUAL_BLOB) {
    previewError.value = t('pv.failed')
    return
  }
  const id = ++previewSeq
  previewLoading.value = true
  previewError.value = ''
  try {
    const res = await fetch(apiUrl(d.download_url))
    if (!res.ok) throw new Error('preview failed')
    const blob = await res.blob()
    if (id !== previewSeq) return
    if (isTextPreviewKind(kind)) {
      const decoded = await decodeTextBlob(blob)
      if (id !== previewSeq) return
      preview.value = { kind, blob, text: decoded.text, truncated: decoded.truncated }
    } else {
      preview.value = { kind, blob, url: URL.createObjectURL(blob) }
    }
  } catch {
    if (id === previewSeq) previewError.value = t('pv.failed')
  } finally {
    if (id === previewSeq) previewLoading.value = false
  }
}

function reset() {
  clearPreview()
  result.value = null
  code.value = ''
  error.value = ''
  nextTick(() => input.value?.focus())
}

const downloadHref = computed(() => (result.value?.download_url ? absApi(result.value.download_url) : ''))
const isLink = computed(() => /^https?:\/\/\S+$/i.test((result.value?.content || '').trim()))

const meta = computed(() => {
  const r = result.value
  if (!r) return []
  const parts = [bytes(r.size)]
  if (r.remaining_downloads !== null) parts.push(t('get.left', { n: r.remaining_downloads }))
  const exp = parseDate(r.expired_at)
  if (exp) parts.push(t('get.until', { t: duration((exp.getTime() - Date.now()) / 1000) }))
  else if (r.remaining_downloads === null) parts.push(t('get.forever'))
  return parts
})

function download() {
  if (preview.value?.blob && result.value) saveBlob(preview.value.blob, result.value.name)
  else if (downloadHref.value) window.location.href = downloadHref.value
}

async function copy(text: string) {
  if (await copyText(text)) toast(t('copied'), 'ok')
}

function saveTxt() {
  const r = result.value
  if (!r?.content) return
  saveBlob(new Blob([r.content], { type: 'text/plain;charset=utf-8' }), `${r.code}.txt`)
}

function open(item: GotItem | string) {
  const v = typeof item === 'string' ? item : item.code
  if (result.value) reset()
  code.value = normalize(v)
  if (input.value) input.value.value = code.value
  submit()
}

function focusWith(ch: string) {
  if (result.value) return
  input.value?.focus()
  code.value = normalize(code.value + ch)
  if (input.value) input.value.value = code.value
  clearTimeout(autoTimer)
  if (code.value.length === 5) autoTimer = window.setTimeout(submit, 520)
}

defineExpose({ open, focusWith, focus: () => input.value?.focus() })
onBeforeUnmount(() => {
  clearTimeout(autoTimer)
  clearPreview()
})
</script>

<template>
  <section
    class="relative flex min-h-0 flex-col overflow-hidden rounded-[28px] bg-door text-on-door sm:rounded-[32px]"
    @pointerdown="emit('engage')"
    @focusin="emit('engage')"
  >
    <!-- giant outline glyph -->
    <span
      class="pointer-events-none absolute -left-[0.06em] -top-[0.2em] select-none text-[clamp(150px,19vw,280px)] font-black leading-none text-transparent [-webkit-text-stroke:1.5px_rgb(255_255_255/0.07)]"
      aria-hidden="true"
    >{{ t('door.get') }}</span>
    <span v-if="!result" class="num pointer-events-none absolute right-6 top-5 text-[11px] tracking-[0.2em] text-on-door/30" aria-hidden="true">
      A—01
    </span>

    <!-- ── input ── -->
    <div v-if="!result" class="relative flex flex-1 flex-col items-center justify-center px-5 py-10">
      <form class="@container flex w-full flex-col items-center" @submit.prevent="submit">
        <label class="relative block max-w-full cursor-text" :class="shaking ? 'animate-shake' : ''" @animationend="shaking = false">
          <input
            ref="input"
            :value="code"
            :maxlength="MAX"
            autocomplete="one-time-code"
            autocapitalize="characters"
            autocorrect="off"
            spellcheck="false"
            enterkeyhint="go"
            :aria-label="t('get.code')"
            :aria-invalid="!!error"
            class="absolute inset-0 z-10 w-full cursor-text bg-transparent text-[16px] text-transparent caret-transparent opacity-0 outline-none selection:bg-transparent"
            @input="onInput"
            @paste="onPaste"
            @focus="focused = true"
            @blur="focused = false"
          />
          <span
            class="flex max-w-full justify-center gap-[clamp(5px,1.6cqw,12px)]"
            :class="cells <= 6 ? 'flex-nowrap' : 'flex-wrap'"
            aria-hidden="true"
          >
            <span
              v-for="i in cells"
              :key="i"
              class="relative grid place-items-center border font-mono font-semibold transition-[background-color,border-color,transform] duration-200"
              :class="[
                cellSize,
                code[i - 1]
                  ? 'animate-pop border-transparent bg-on-door text-door'
                  : focused && i - 1 === code.length
                    ? 'border-signal bg-white/[0.04]'
                    : 'border-white/12 bg-white/[0.03]',
                error ? (code[i - 1] ? '!bg-bad !text-white' : '!border-bad/60') : '',
              ]"
            >
              {{ code[i - 1] || '' }}
              <span
                v-if="focused && i - 1 === code.length"
                class="absolute bottom-[22%] h-[3px] w-[34%] animate-blink rounded-full bg-signal"
              />
            </span>
          </span>
        </label>

        <button
          type="submit"
          class="mt-10 grid size-16 place-items-center rounded-full bg-signal text-on-signal shadow-[0_10px_40px_-10px_var(--signal)] transition-[transform,opacity] duration-200 hover:scale-105 active:scale-95 disabled:scale-100 disabled:bg-white/[0.06] disabled:text-on-door/25 disabled:shadow-none"
          :disabled="!code || loading"
          :aria-label="t('get.go')"
        >
          <LoaderCircle v-if="loading" :size="24" class="animate-spin" />
          <ArrowRight v-else :size="26" stroke-width="2.25" />
        </button>

        <p class="mt-5 min-h-5 max-w-[36ch] text-center text-sm leading-snug text-bad" role="alert">{{ error }}</p>
      </form>
    </div>

    <!-- ── parcel ── -->
    <div v-else class="relative flex min-h-0 flex-1 animate-rise flex-col px-5 pb-5 pt-5 sm:px-8 sm:pt-6">
      <div class="flex flex-wrap items-center justify-between gap-3">
        <button
          class="group flex h-10 shrink-0 items-center gap-2 rounded-full bg-signal pl-4 pr-2.5 text-on-signal"
          :aria-label="t('get.reset')"
          @click="reset"
        >
          <span class="num text-[15px] font-semibold tracking-[0.18em]">{{ result.code }}</span>
          <X :size="16" class="opacity-60 transition group-hover:opacity-100" />
        </button>
        <span class="num truncate text-xs text-on-door/50">{{ meta.join(' · ') }}</span>
      </div>

      <!-- text -->
      <template v-if="result.is_text">
        <div class="mt-5 min-h-[180px] flex-1">
          <FilePreview :name="`${result.code}.txt`" kind="text" :text="result.content || ''" dark />
        </div>
        <div class="mt-4 flex flex-wrap gap-2">
          <button class="btn btn-signal" @click="copy(result.content || '')">
            <Copy :size="16" />{{ t('get.copyText') }}
          </button>
          <a v-if="isLink" class="btn border border-white/15 text-on-door hover:bg-white/8" :href="(result.content || '').trim()" target="_blank" rel="noopener noreferrer">
            <ExternalLink :size="16" />{{ t('open') }}
          </a>
          <button class="btn text-on-door/70 hover:bg-white/8 hover:text-on-door" @click="saveTxt">
            <FileDown :size="16" />{{ t('get.saveTxt') }}
          </button>
        </div>
      </template>

      <!-- file -->
      <div v-else class="flex min-h-0 flex-1 flex-col items-center justify-center py-6 text-center">
        <div v-if="preview" class="mb-5 w-full">
          <FilePreview
            :name="result.name"
            :kind="preview.kind"
            :url="preview.url"
            :text="preview.text"
            :truncated="preview.truncated"
            dark
            can-download
            @download="download"
          />
        </div>
        <div v-else-if="previewLoading" class="mb-5 flex h-28 w-full flex-col items-center justify-center gap-2 rounded-2xl bg-white/[0.04] ring-1 ring-white/8">
          <LoaderCircle :size="20" class="animate-spin text-signal" />
          <span class="text-xs text-on-door/60">{{ t('pv.loading') }}</span>
        </div>
        <FileGlyph v-else :name="result.name" size="lg" />

        <h2
          class="line-clamp-3 max-w-[34ch] break-all font-semibold leading-tight tracking-tight"
          :class="preview ? 'text-[clamp(16px,2vw,22px)]' : 'mt-6 text-[clamp(20px,2.4vw,30px)]'"
        >
          {{ result.name }}
        </h2>

        <div class="mt-7 flex flex-wrap items-center justify-center gap-2">
          <button class="btn btn-signal h-14 px-8 text-base" @click="download">
            <Download :size="19" stroke-width="2.25" />{{ t('download') }}
          </button>
          <button
            v-if="canManualPreview"
            class="btn h-14 border border-white/15 px-5 text-on-door hover:bg-white/8"
            :disabled="previewLoading"
            @click="loadManualPreview"
          >
            <LoaderCircle v-if="previewLoading" :size="18" class="animate-spin" />
            <Eye v-else :size="18" />{{ t('pv.preview') }}
          </button>
          <button
            class="tip tip-r grid size-14 place-items-center rounded-full border border-white/15 text-on-door/80 transition hover:bg-white/8 hover:text-on-door"
            :data-tip="t('get.copyLink')"
            :aria-label="t('get.copyLink')"
            @click="copy(downloadHref)"
          >
            <Copy :size="18" />
          </button>
        </div>

        <p v-if="canManualPreview && result.remaining_downloads !== null" class="mt-3 max-w-[40ch] text-xs text-on-door/45">
          {{ t('pv.countNote') }}
        </p>
        <p v-if="previewError" class="mt-2 text-xs text-bad" role="alert">{{ previewError }}</p>
      </div>
    </div>

    <HistoryShelf v-if="!result" :items="history.got" dark @open="open" @clear="history.clear('got')" />
  </section>
</template>
