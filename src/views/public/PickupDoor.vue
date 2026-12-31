<script setup lang="ts">
import { computed, nextTick, onBeforeUnmount, ref } from 'vue'
import { ArrowRight, CheckCircle2, Copy, Download, ExternalLink, Eye, FileDown, Flame, Inbox, LoaderCircle, Package, Radio, Shield, X } from '@lucide/vue'
import FileGlyph from '@/components/FileGlyph.vue'
import FilePreview from '@/components/FilePreview.vue'
import HistoryShelf from './HistoryShelf.vue'
import { pub, type P2PFileInfo, type ParcelItemDetail, type ShareDetail } from '@/lib/api'
import { createP2PReceiver, type P2PReceiverHandle, type P2PReceivedFile } from '@/lib/p2p'
import { decryptFile, decryptText, parseE2EEMeta, type E2EEMeta } from '@/lib/crypto'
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
const p2pState = ref<'connecting' | 'receiving' | 'done' | 'fallback' | 'error' | 'closed'>('connecting')
const p2pFilesMeta = ref<P2PFileInfo[]>([])
const p2pReceived = ref<P2PReceivedFile[]>([])
const p2pProgress = ref({ loaded: 0, total: 0, speed: 0 })
const p2pTimeout = ref(false)
const p2pPct = computed(() => (p2pProgress.value.total ? Math.min(100, (p2pProgress.value.loaded / p2pProgress.value.total) * 100) : 0))
const e2eeMeta = ref<E2EEMeta | null>(null)
const e2eeLocked = ref(false)
const e2eeUnlockInput = ref('')
const e2eeDecrypting = ref(false)
const e2eeError = ref('')
const e2eeUrlKey = ref<string | undefined>(undefined)
const decryptedBlob = ref<Blob | null>(null)
const decryptedName = ref('')
let previewSeq = 0
let autoTimer = 0
let p2pHandle: P2PReceiverHandle | null = null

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
  const keyMatch = /[?&]k=([^&#\s]+)/.exec(text)
  const v = normalize(fromLink ? decodeURIComponent(fromLink[1]) : text)
  if (!v) return
  e.preventDefault()
  e2eeUrlKey.value = keyMatch ? decodeURIComponent(keyMatch[1]) : undefined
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
    if (detail.type === 'p2p') {
      if (detail.p2p_state === 'fallback' && detail.fallback_code) {
        loading.value = false
        open(detail.fallback_code)
        return
      }
      result.value = detail
      startP2PReceive(detail.code)
      return
    }
    result.value = detail
    if (detail.is_encrypted) {
      const meta = parseE2EEMeta(detail.enc_meta)
      e2eeMeta.value = meta
      e2eeError.value = ''
      if (meta && meta.kdf === 'none' && e2eeUrlKey.value) {
        await attemptDecrypt({ urlKey: e2eeUrlKey.value })
      } else {
        e2eeLocked.value = true
      }
      return
    }
    if (detail.type !== 'collect_box') {
      history.addGot({
        code: detail.code,
        name: detail.name,
        kind: detail.type === 'parcel' ? 'parcel' : detail.is_text ? 'text' : 'file',
        size: detail.size,
        at: Date.now(),
      })
      autoPreview(detail)
    }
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

const parcelPreviewName = ref('')
const parcelPreviewUrl = ref('')

function downloadParcelPreview() {
  if (parcelPreviewUrl.value) window.location.href = absApi(parcelPreviewUrl.value)
}

async function previewParcelItem(item: ParcelItemDetail) {
  if (parcelPreviewUrl.value && parcelPreviewName.value === item.name) {
    clearPreview()
    parcelPreviewName.value = ''
    parcelPreviewUrl.value = ''
    return
  }
  clearPreview()
  const kind = previewKindOf(item.name)
  if (!kind || item.size > MAX_MANUAL_BLOB) {
    window.location.href = absApi(item.download_url)
    return
  }
  const id = ++previewSeq
  previewLoading.value = true
  previewError.value = ''
  parcelPreviewName.value = item.name
  parcelPreviewUrl.value = item.download_url
  try {
    const res = await fetch(absApi(item.download_url))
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

/** 无次数限制的文件自动预览；同源拉取会缓存 Blob，下载时直接复用避免重复计数。 */
async function autoPreview(d: ShareDetail) {
  clearPreview()
  if (d.is_text || d.type === 'parcel' || d.type === 'collect_box' || d.remaining_downloads !== null || !d.download_url) return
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

function clearP2P() {
  if (p2pHandle) {
    p2pHandle.cancel()
    p2pHandle = null
  }
  p2pFilesMeta.value = []
  p2pReceived.value = []
  p2pProgress.value = { loaded: 0, total: 0, speed: 0 }
  p2pTimeout.value = false
  p2pState.value = 'connecting'
}

async function startP2PReceive(roomCode: string) {
  clearP2P()
  try {
    p2pHandle = await createP2PReceiver(roomCode, {
      onFilesMeta: (files, total) => {
        p2pFilesMeta.value = files
        p2pProgress.value = { loaded: 0, total, speed: 0 }
      },
      onState: (s) => (p2pState.value = s),
      onProgress: (p) => (p2pProgress.value = { loaded: p.loaded, total: p.total, speed: p.speed }),
      onComplete: (files) => {
        // No auto-download: show the received files and let the user
        // save each one manually.
        p2pReceived.value = files
      },
      onFallbackReady: (fbCode) => {
        clearP2P()
        open(fbCode)
      },
      onTimeout: () => (p2pTimeout.value = true),
      onError: (msg) => (previewError.value = msg),
    })
  } catch (e) {
    p2pState.value = 'error'
    previewError.value = e instanceof ApiError ? e.message : t('err.network')
  }
}

async function attemptDecrypt(override?: { urlKey?: string; passphrase?: string }) {
  const d = result.value
  const meta = e2eeMeta.value
  if (!d || !meta || e2eeDecrypting.value) return
  const secret = override ?? { passphrase: e2eeUnlockInput.value, urlKey: e2eeUrlKey.value }
  e2eeDecrypting.value = true
  e2eeError.value = ''
  try {
    if (d.is_text) {
      const plain = await decryptText(d.content || '', meta, secret)
      d.content = plain
      e2eeLocked.value = false
    } else if (d.download_url) {
      const res = await fetch(apiUrl(d.download_url))
      if (!res.ok) throw new Error('download failed')
      const cipherBlob = await res.blob()
      const dec = await decryptFile(cipherBlob, meta, secret)
      decryptedBlob.value = dec.blob
      decryptedName.value = dec.name
      d.name = dec.name
      d.size = dec.blob.size
      e2eeLocked.value = false
      const kind = previewKindOf(dec.name)
      if (kind && isTextPreviewKind(kind) && dec.blob.size <= MAX_MANUAL_BLOB) {
        const decoded = await decodeTextBlob(dec.blob)
        preview.value = { kind, blob: dec.blob, text: decoded.text, truncated: decoded.truncated }
      } else if (kind && (kind === 'image' || kind === 'video' || kind === 'audio' || kind === 'pdf')) {
        preview.value = { kind, blob: dec.blob, url: URL.createObjectURL(dec.blob) }
      }
    }
  } catch {
    e2eeError.value = t('e2ee.wrongKey')
    e2eeLocked.value = true
  } finally {
    e2eeDecrypting.value = false
  }
}

function reset() {
  clearP2P()
  clearPreview()
  e2eeMeta.value = null
  e2eeLocked.value = false
  e2eeUnlockInput.value = ''
  e2eeError.value = ''
  e2eeUrlKey.value = undefined
  decryptedBlob.value = null
  decryptedName.value = ''
  parcelPreviewName.value = ''
  parcelPreviewUrl.value = ''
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
  if (decryptedBlob.value && result.value) saveBlob(decryptedBlob.value, decryptedName.value || result.value.name)
  else if (preview.value?.blob && result.value) saveBlob(preview.value.blob, result.value.name)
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

function open(item: GotItem | string, urlKey?: string) {
  const v = typeof item === 'string' ? item : item.code
  if (result.value) reset()
  e2eeUrlKey.value = urlKey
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
  clearP2P()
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
                    : 'border-white/14 bg-white/[0.04]',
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
          class="mt-10 grid size-16 place-items-center rounded-full bg-signal text-on-signal shadow-[0_10px_40px_-10px_var(--signal)] transition-[transform,opacity] duration-200 hover:scale-105 active:scale-95 disabled:scale-100 disabled:bg-white/[0.08] disabled:text-on-door/30 disabled:shadow-none"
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

      <div v-if="result.burn_after_view || result.is_encrypted" class="mt-3 flex flex-wrap items-center gap-2">
        <span v-if="result.is_encrypted" class="inline-flex h-6 items-center gap-1 rounded-full bg-ok/15 px-2.5 text-[11px] font-semibold text-ok">
          <Shield :size="12" />{{ t('e2ee.toggle') }}
        </span>
        <span v-if="result.burn_after_view" class="inline-flex h-6 items-center gap-1 rounded-full bg-signal/20 px-2.5 text-[11px] font-semibold text-signal">
          <Flame :size="12" />{{ t('e2ee.burned') }}
        </span>
      </div>

      <!-- E2EE unlock gate -->
      <div v-if="result.is_encrypted && e2eeLocked" class="flex min-h-0 flex-1 flex-col items-center justify-center gap-5 py-8 text-center">
        <span class="grid size-20 place-items-center rounded-full bg-white/8 text-ok"><Shield :size="34" /></span>
        <h2 class="text-xl font-semibold tracking-tight">{{ t('e2ee.lockedTitle') }}</h2>
        <form class="flex w-full max-w-sm flex-col gap-2.5" @submit.prevent="attemptDecrypt()">
          <input
            v-model="e2eeUnlockInput"
            type="password"
            autocomplete="off"
            class="h-12 w-full rounded-full border border-white/15 bg-white/[0.06] px-5 text-center text-sm text-on-door outline-none placeholder:text-on-door/35 focus:border-signal"
            :placeholder="t('e2ee.keyPlaceholder')"
          />
          <button type="submit" class="btn btn-signal h-12 w-full" :disabled="e2eeDecrypting">
            <LoaderCircle v-if="e2eeDecrypting" :size="16" class="animate-spin" />
            <Shield v-else :size="16" />
            {{ e2eeDecrypting ? t('e2ee.decrypting') : t('e2ee.unlock') }}
          </button>
          <p v-if="e2eeError" class="text-xs text-bad" role="alert">{{ e2eeError }}</p>
        </form>
      </div>

      <!-- E2EE decrypting state -->
      <div v-else-if="result.is_encrypted && e2eeDecrypting" class="flex min-h-0 flex-1 flex-col items-center justify-center gap-3 py-12">
        <LoaderCircle :size="28" class="animate-spin text-ok" />
        <p class="text-sm text-on-door/65">{{ t('e2ee.decrypting') }}</p>
      </div>

      <!-- P2P direct receive -->
      <div v-else-if="result.type === 'p2p'" class="flex min-h-0 flex-1 flex-col items-center justify-center gap-5 py-8 text-center">
        <span class="inline-flex h-7 items-center gap-1.5 rounded-full bg-white/10 px-3 text-[12px] font-semibold">
          <Radio :size="13" class="text-signal" :class="p2pState !== 'done' ? 'animate-pulse' : ''" />
          {{ t('p2p.badge') }}
        </span>

        <p class="text-base font-semibold">
          {{ p2pState === 'fallback' ? t('p2p.switching') : t(`p2p.${p2pState === 'error' ? 'closed' : p2pState}`) }}
          <span v-if="p2pState === 'receiving'" class="num ml-1.5 text-signal">{{ Math.floor(p2pPct) }}% · {{ bytes(p2pProgress.speed) }}/s</span>
        </p>

        <div v-if="p2pState === 'receiving' || p2pState === 'done'" class="h-1.5 w-full max-w-xs overflow-hidden rounded-full bg-white/10">
          <div class="h-full bg-signal transition-[width] duration-200" :style="{ width: `${p2pState === 'done' ? 100 : Math.max(p2pPct, 3)}%` }" />
        </div>

        <ul v-if="p2pReceived.length" class="w-full max-w-md space-y-2 text-left">
          <li v-for="(f, i) in p2pReceived" :key="i" class="flex items-center gap-3 rounded-2xl bg-white/[0.06] p-3">
            <FileGlyph :name="f.name" size="sm" />
            <div class="min-w-0 flex-1">
              <p class="truncate text-sm font-medium">{{ f.name }}</p>
              <p class="num flex items-center gap-1.5 text-[11px] text-on-door/50">
                <span>{{ bytes(f.size) }}</span>
                <span v-if="f.verified === true" class="inline-flex items-center gap-0.5 text-ok"><CheckCircle2 :size="11" />{{ t('p2p.verified') }}</span>
                <span v-else-if="f.verified === false" class="text-bad">{{ t('p2p.mismatch') }}</span>
              </p>
            </div>
            <button class="btn btn-signal btn-sm" @click="saveBlob(f.blob, f.name)"><Download :size="14" />{{ t('p2p.save') }}</button>
          </li>
        </ul>

        <p v-else-if="p2pTimeout" class="max-w-[38ch] text-xs leading-relaxed text-warn">
          {{ t('p2p.timeout') }}
        </p>
        <p v-if="previewError" class="text-xs text-bad" role="alert">{{ previewError }}</p>
      </div>

      <!-- collect box shortcut -->
      <div v-else-if="result.type === 'collect_box'" class="flex min-h-0 flex-1 flex-col items-center justify-center gap-5 py-8 text-center">
        <span class="grid size-20 place-items-center rounded-full bg-white/8 text-signal"><Inbox :size="34" /></span>
        <div class="max-w-[36ch]">
          <h2 class="text-[clamp(22px,2.8vw,30px)] font-semibold tracking-tight">{{ result.title || result.name }}</h2>
          <p v-if="result.description" class="mt-2 whitespace-pre-wrap text-sm leading-relaxed text-on-door/65">{{ result.description }}</p>
          <p class="num mt-3 text-xs text-on-door/45">
            {{ result.is_closed ? t('col.statusClosed') : t('col.slots', { n: result.remaining_slots ?? 0 }) }}
          </p>
        </div>
        <RouterLink :to="{ name: 'drop', params: { code: result.drop_code || result.code } }" class="btn btn-signal h-13 px-8 text-[15px]">
          {{ t('col.goDrop') }}<ArrowRight :size="18" />
        </RouterLink>
      </div>

      <!-- multi-file parcel -->
      <div v-else-if="result.type === 'parcel'" class="mt-5 flex min-h-0 flex-1 flex-col">
        <div class="flex flex-wrap items-center gap-2">
          <span class="inline-flex h-7 items-center gap-1.5 rounded-full bg-white/10 px-3 text-[12px] font-semibold">
            <Package :size="13" class="text-signal" />{{ t('parcel.badge', { n: result.file_count || result.items?.length || 0 }) }}
          </span>
        </div>
        <p v-if="result.note" class="mt-3 whitespace-pre-wrap break-words rounded-2xl bg-white/[0.05] px-4 py-3 text-sm leading-relaxed text-on-door/85">
          {{ result.note }}
        </p>
        <div v-if="preview" class="mt-3">
          <FilePreview
            :name="parcelPreviewName"
            :kind="preview.kind"
            :url="preview.url"
            :text="preview.text"
            :truncated="preview.truncated"
            dark
            can-download
            @download="downloadParcelPreview"
          />
        </div>
        <ul class="mt-3 min-h-0 flex-1 space-y-1.5 overflow-y-auto overscroll-contain pr-1">
          <li
            v-for="item in result.items || []"
            :key="item.id"
            class="flex items-center gap-3 rounded-2xl bg-white/[0.05] py-2 pl-2.5 pr-2"
          >
            <FileGlyph :name="item.name" size="sm" />
            <div class="min-w-0 flex-1">
              <p class="truncate text-sm font-medium">{{ item.name }}</p>
              <p class="num text-[11px] text-on-door/50">{{ bytes(item.size) }}</p>
            </div>
            <button
              v-if="previewKindOf(item.name)"
              class="grid size-8 shrink-0 place-items-center rounded-full border border-white/12 text-on-door/75 hover:bg-white/10 hover:text-on-door"
              :aria-label="t('pv.preview')"
              @click="previewParcelItem(item)"
            >
              <Eye :size="14" />
            </button>
            <a
              :href="absApi(item.download_url)"
              class="grid size-8 shrink-0 place-items-center rounded-full border border-white/12 text-on-door/75 hover:bg-white/10 hover:text-on-door"
              :aria-label="t('download')"
            >
              <Download :size="14" />
            </a>
          </li>
        </ul>
        <div class="mt-4 flex flex-wrap gap-2">
          <a v-if="result.zip_url" :href="absApi(result.zip_url)" class="btn btn-signal h-12 px-6">
            <Download :size="17" />{{ t('parcel.downloadZip') }}
          </a>
        </div>
        <p v-if="previewError" class="mt-2 text-xs text-bad" role="alert">{{ previewError }}</p>
      </div>

      <!-- text -->
      <template v-else-if="result.is_text">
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
