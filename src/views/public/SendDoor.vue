<script setup lang="ts">
import { computed, onBeforeUnmount, ref, watch } from 'vue'
import { ArrowUpRight, Copy, Eye, EyeOff, File as FileIcon, Flame, Link2, LockKeyhole, Plus, Radio, RotateCcw, Shield, ShieldCheck, SquareTerminal, Type, X } from '@lucide/vue'
import ExpiryPicker from '@/components/ExpiryPicker.vue'
import FileGlyph from '@/components/FileGlyph.vue'
import FlapText from '@/components/FlapText.vue'
import QrCode from '@/components/QrCode.vue'
import SideSheet from '@/components/SideSheet.vue'
import HistoryShelf from './HistoryShelf.vue'
import { parcel, pub, type Expire } from '@/lib/api'
import { ApiError } from '@/lib/http'
import { fromFileList, type Picked } from '@/lib/files'
import { uploadFile } from '@/lib/uploader'
import { createP2PSender, type P2PSenderHandle } from '@/lib/p2p'
import { encryptFile, encryptText, isWebCryptoAvailable } from '@/lib/crypto'
import { cliCommand, cliUploadCommands, copyText, pickupLink } from '@/lib/browser'
import { bytes } from '@/lib/format'
import { previewKindOf } from '@/lib/preview'
import { history, type SentItem } from '@/stores/history'
import { isTypeAllowed, limits, site } from '@/stores/site'
import { session } from '@/stores/session'
import { prefs } from '@/stores/prefs'
import { toast } from '@/stores/ui'
import { t } from '@/lib/i18n'

defineProps<{ dragging?: boolean }>()
const emit = defineEmits<{ engage: [] }>()

const TEXT_MAX = 222 * 1024
type Phase = 'idle' | 'packing' | 'uploading' | 'p2p' | 'done'

const mode = ref<'file' | 'text'>('file')
const delivery = ref<'locker' | 'p2p'>('locker')
const staged = ref<Picked[]>([])
const text = ref('')
const parcelNote = ref('')
const e2eeEnabled = ref(false)
const e2eePassphrase = ref('')
const burnAfterView = ref(false)
const receiptKey = ref<string | null>(null)
const receiptE2EE = ref(false)
const receiptBurn = ref(false)
const encrypting = ref(false)
const webCryptoOk = isWebCryptoAvailable()
const expire = ref<Expire>({ style: 'day', value: 1 })
const phase = ref<Phase>('idle')
const error = ref('')
const receipt = ref<SentItem | null>(null)
const progress = ref({ loaded: 0, total: 0, speed: 0 })
const parcelStatus = ref({ index: 0, total: 0 })
const p2pCode = ref('')
const p2pState = ref<'waiting' | 'connecting' | 'transferring' | 'done' | 'error' | 'closed'>('waiting')
const p2pSuggestFallback = ref(false)
const p2pProgress = ref({ loaded: 0, total: 0, speed: 0 })
const picker = ref<HTMLInputElement>()
const noticeOpen = ref(false)
const cliOpen = ref(false)
const showCliToken = ref(false)
const notice = computed(() => (site.config?.explain || '').trim())
const p2pAvailable = computed(() => site.config?.p2p_enabled !== 0)
const p2pLink = computed(() => (p2pCode.value ? pickupLink(p2pCode.value) : ''))
const p2pPct = computed(() => (p2pProgress.value.total ? Math.min(100, (p2pProgress.value.loaded / p2pProgress.value.total) * 100) : 0))
const cliNeedsToken = computed(() => !limits.value.open && session.active)
const cliCmds = computed(() =>
  cliUploadCommands(cliNeedsToken.value ? (showCliToken.value ? session.token : '••••••••••••') : null),
)
const cliCopyCmds = computed(() => cliUploadCommands(cliNeedsToken.value ? session.token : null))
let ctrl: AbortController | null = null
let activeDraft: { id: number; token: string } | null = null
let p2pHandle: P2PSenderHandle | null = null

const locked = computed(() => !limits.value.open && !session.active)
const textBytes = computed(() => new TextEncoder().encode(text.value).length)
const stagedBytes = computed(() => staged.value.reduce((a, p) => a + p.file.size, 0))
const willBundle = computed(() => staged.value.length > 1 || staged.value.some((p) => p.path.includes('/')))
const pct = computed(() => (progress.value.total ? Math.min(100, (progress.value.loaded / progress.value.total) * 100) : 0))

const stagedThumb = ref('')
watch(
  [staged, willBundle],
  ([items, bundling]) => {
    if (stagedThumb.value) {
      URL.revokeObjectURL(stagedThumb.value)
      stagedThumb.value = ''
    }
    if (!bundling && items.length === 1) {
      const f = items[0].file
      if (previewKindOf(f.name) === 'image' && f.size <= 20 * 1024 * 1024) {
        stagedThumb.value = URL.createObjectURL(f)
      }
    }
  },
  { flush: 'sync' },
)

const problem = computed(() => {
  if (mode.value === 'text') return textBytes.value > TEXT_MAX ? t('err.textSize') : ''
  if (!staged.value.length) return ''
  if (delivery.value === 'p2p') return ''
  if (stagedBytes.value > limits.value.uploadSize) return t('err.size', { max: bytes(limits.value.uploadSize) })
  if (e2eeEnabled.value && !willBundle.value) return ''
  const bad = staged.value.find((p) => !isTypeAllowed(p.file.name, p.file.type))
  return bad ? t('err.type') : ''
})

const showPrivacyOptions = computed(
  () =>
    delivery.value === 'locker' &&
    (mode.value === 'text' || (staged.value.length === 1 && !willBundle.value)),
)

const canSend = computed(() => {
  if (phase.value !== 'idle' || problem.value) return false
  return mode.value === 'text' ? text.value.trim().length > 0 : staged.value.length > 0
})

const link = computed(() => (receipt.value ? pickupLink(receipt.value.code, receiptKey.value) : ''))

function expireLabel(e: Expire) {
  if (e.style === 'forever') return t('unit.forever')
  const unit = t(`unit.${e.style}.long`)
  return `${e.value} ${e.value === 1 && prefs.lang === 'en' ? unit.replace(/s$/, '') : unit}`
}

function stage(items: Picked[]) {
  if (locked.value || phase.value === 'uploading' || phase.value === 'packing') return
  if (phase.value === 'done') reset()
  mode.value = 'file'
  const seen = new Set(staged.value.map((p) => p.path))
  staged.value = [...staged.value, ...items.filter((p) => !seen.has(p.path))]
  error.value = ''
}

function stageText(value: string) {
  if (locked.value || phase.value !== 'idle') return
  mode.value = 'text'
  text.value = text.value ? `${text.value}\n${value}` : value
}

function onPick(e: Event) {
  const el = e.target as HTMLInputElement
  if (el.files?.length) stage(fromFileList(el.files))
  el.value = ''
}

function removeAt(i: number) {
  staged.value = staged.value.filter((_, idx) => idx !== i)
  if (!staged.value.length) delivery.value = 'locker'
}

function message(e: unknown) {
  if (e instanceof ApiError) return e.status === 0 ? t('err.network') : e.message
  return (e as Error)?.message || t('err.generic')
}

async function startP2P() {
  error.value = ''
  p2pSuggestFallback.value = false
  p2pState.value = 'waiting'
  p2pCode.value = ''
  p2pProgress.value = { loaded: 0, total: stagedBytes.value, speed: 0 }
  phase.value = 'p2p'
  try {
    p2pHandle = await createP2PSender(
      staged.value.map((p) => p.file),
      {
        onCode: (c) => (p2pCode.value = c),
        onState: (s) => (p2pState.value = s),
        onProgress: (p) => (p2pProgress.value = { loaded: p.loaded, total: p.total, speed: p.speed }),
        onFallbackSuggested: () => (p2pSuggestFallback.value = true),
        onError: (m) => (error.value = m),
      },
    )
  } catch (e) {
    phase.value = 'idle'
    error.value = message(e)
  }
}

async function fallbackToLocker() {
  const prevHandle = p2pHandle
  p2pHandle = null
  delivery.value = 'locker'
  phase.value = 'idle'
  error.value = ''
  if (stagedBytes.value > limits.value.uploadSize) {
    error.value = t('err.size', { max: bytes(limits.value.uploadSize) })
    return
  }
  await send(prevHandle)
}

async function send(pendingFallback?: P2PSenderHandle | null) {
  if (!pendingFallback && !canSend.value) return
  if (!pendingFallback && mode.value === 'file' && delivery.value === 'p2p' && p2pAvailable.value) {
    await startP2P()
    return
  }
  error.value = ''
  receiptKey.value = null
  receiptE2EE.value = false
  receiptBurn.value = false
  ctrl = new AbortController()
  const exp = burnAfterView.value && showPrivacyOptions.value ? { style: 'count' as const, value: 1 } : { ...expire.value }
  try {
    let item: SentItem
    if (mode.value === 'text') {
      const useE2EE = e2eeEnabled.value && webCryptoOk
      const useBurn = burnAfterView.value
      let payloadText = text.value
      let encMetaJson: string | undefined
      let urlKey: string | null = null
      if (useE2EE) {
        encrypting.value = true
        phase.value = 'packing'
        const encrypted = await encryptText(text.value, e2eePassphrase.value)
        payloadText = encrypted.ciphertextEnvelope
        encMetaJson = JSON.stringify(encrypted.encMeta)
        urlKey = encrypted.urlKey
        encrypting.value = false
      }
      phase.value = 'uploading'
      progress.value = { loaded: 0, total: 1, speed: 0 }
      const { code } = await pub.shareText(
        payloadText,
        exp,
        useE2EE || useBurn
          ? { is_encrypted: useE2EE, enc_meta: encMetaJson, burn_after_view: useBurn }
          : undefined,
      )
      const first = useE2EE ? t('e2ee.toggle') : text.value.trim().split('\n')[0].slice(0, 40)
      receiptKey.value = urlKey
      receiptE2EE.value = useE2EE
      receiptBurn.value = useBurn
      item = { code, name: first || 'Text', kind: 'text', size: textBytes.value, at: Date.now(), expire: useBurn ? t('e2ee.burn') : expireLabel(exp) }
    } else if (willBundle.value) {
      // Multi-file native Parcel upload (no client-side zipping!)
      const items = [...staged.value]
      const totalBytes = stagedBytes.value
      phase.value = 'uploading'
      parcelStatus.value = { index: 0, total: items.length }
      progress.value = { loaded: 0, total: totalBytes, speed: 0 }
      const draft = await parcel.init(
        { title: '', note: parcelNote.value.trim(), expire_value: exp.value, expire_style: exp.style },
        ctrl.signal,
      )
      activeDraft = { id: draft.parcel_id, token: draft.draft_token }
      let uploadedBase = 0
      let lastT = performance.now()
      let lastL = 0
      for (let i = 0; i < items.length; i++) {
        parcelStatus.value = { index: i + 1, total: items.length }
        const f = items[i].file
        await parcel.uploadItem(
          draft.parcel_id,
          draft.draft_token,
          f,
          f.name,
          (itemLoaded) => {
            const loaded = uploadedBase + itemLoaded
            const now = performance.now()
            const dt = (now - lastT) / 1000
            const speed = dt > 0.25 ? (loaded - lastL) / dt : progress.value.speed
            if (dt > 0.25) {
              lastT = now
              lastL = loaded
            }
            progress.value = {
              loaded,
              total: totalBytes,
              speed: progress.value.speed ? progress.value.speed * 0.6 + speed * 0.4 : speed,
            }
          },
          ctrl.signal,
        )
        uploadedBase += f.size
      }
      phase.value = 'packing'
      const completed = await parcel.complete(
        draft.parcel_id,
        draft.draft_token,
        { note: parcelNote.value.trim(), expire_value: exp.value, expire_style: exp.style },
        ctrl.signal,
      )
      activeDraft = null
      item = {
        code: completed.code,
        name: t('parcel.badge', { n: completed.file_count }),
        kind: 'parcel',
        size: completed.size,
        at: Date.now(),
        expire: expireLabel(exp),
      }
    } else {
      const file = staged.value[0].file
      const useE2EE = e2eeEnabled.value && webCryptoOk
      const useBurn = burnAfterView.value
      let uploadBlob: Blob = file
      let uploadName = file.name
      let encMetaJson: string | undefined
      let urlKey: string | null = null
      if (useE2EE) {
        encrypting.value = true
        phase.value = 'packing'
        const encrypted = await encryptFile(file, { name: file.name, type: file.type }, e2eePassphrase.value)
        uploadBlob = encrypted.encryptedBlob
        uploadName = 'encrypted.fcbenc'
        encMetaJson = JSON.stringify(encrypted.encMeta)
        urlKey = encrypted.urlKey
        encrypting.value = false
      }
      phase.value = 'uploading'
      let lastT = performance.now()
      let lastL = 0
      progress.value = { loaded: 0, total: uploadBlob.size, speed: 0 }
      const onProg = (loaded: number, total: number) => {
        const now = performance.now()
        const dt = (now - lastT) / 1000
        const speed = dt > 0.25 ? (loaded - lastL) / dt : progress.value.speed
        if (dt > 0.25) {
          lastT = now
          lastL = loaded
        }
        progress.value = { loaded, total, speed: progress.value.speed ? progress.value.speed * 0.6 + speed * 0.4 : speed }
      }
      const res =
        useE2EE || useBurn
          ? await pub.shareFile(
              uploadBlob,
              uploadName,
              exp,
              (loaded) => onProg(loaded, uploadBlob.size),
              ctrl.signal,
              { is_encrypted: useE2EE, enc_meta: encMetaJson, burn_after_view: useBurn },
            )
          : await uploadFile(file, exp, onProg, ctrl.signal)
      receiptKey.value = urlKey
      receiptE2EE.value = useE2EE
      receiptBurn.value = useBurn
      item = { code: res.code, name: useE2EE ? t('e2ee.toggle') : file.name, kind: 'file', size: file.size, at: Date.now(), expire: useBurn ? t('e2ee.burn') : expireLabel(exp) }
    }
    history.addSent(item)
    receipt.value = item
    if (pendingFallback) {
      await pendingFallback.markFallback(item.code)
    }
    phase.value = 'done'
  } catch (e) {
    if (pendingFallback) {
      await pendingFallback.cancel()
    }
    if (activeDraft) {
      const draft = activeDraft
      activeDraft = null
      parcel.cancel(draft.id, draft.token).catch(() => undefined)
    }
    phase.value = 'idle'
    if ((e as Error)?.name !== 'AbortError') error.value = message(e)
  } finally {
    encrypting.value = false
    ctrl = null
    parcelStatus.value = { index: 0, total: 0 }
  }
}

function cancel() {
  ctrl?.abort()
  if (p2pHandle) {
    const h = p2pHandle
    p2pHandle = null
    h.cancel()
  }
  if (phase.value === 'p2p') phase.value = 'idle'
}

function reset() {
  if (p2pHandle) {
    const h = p2pHandle
    p2pHandle = null
    h.cancel()
  }
  receipt.value = null
  receiptKey.value = null
  receiptE2EE.value = false
  receiptBurn.value = false
  staged.value = []
  text.value = ''
  parcelNote.value = ''
  e2eePassphrase.value = ''
  p2pCode.value = ''
  p2pSuggestFallback.value = false
  delivery.value = 'locker'
  error.value = ''
  phase.value = 'idle'
}

function showReceipt(item: SentItem) {
  receiptKey.value = null
  receiptE2EE.value = false
  receiptBurn.value = false
  receipt.value = item
  phase.value = 'done'
}

async function copy(value: string) {
  if (await copyText(value)) toast(t('copied'), 'ok')
}

defineExpose({ stage, stageText, pick: () => picker.value?.click() })
onBeforeUnmount(() => {
  ctrl?.abort()
  if (p2pHandle) {
    p2pHandle.cancel()
    p2pHandle = null
  }
  if (stagedThumb.value) URL.revokeObjectURL(stagedThumb.value)
})
</script>

<template>
  <section
    class="relative flex min-h-0 flex-col overflow-hidden rounded-[28px] border bg-panel transition-[border-color,box-shadow] duration-300 dark:border-dashed dark:border-line-2 dark:bg-transparent sm:rounded-[32px]"
    :class="dragging ? 'border-signal shadow-[0_0_0_6px_color-mix(in_oklab,var(--signal)_18%,transparent)]' : 'border-line'"
    @pointerdown="emit('engage')"
    @focusin="emit('engage')"
  >
    <span
      class="pointer-events-none absolute -right-[0.04em] -top-[0.2em] select-none text-[clamp(150px,19vw,280px)] font-black leading-none text-transparent [-webkit-text-stroke:1.5px_var(--line)]"
      aria-hidden="true"
    >{{ t('door.send') }}</span>
    <span class="num pointer-events-none absolute left-5 top-6 text-[11px] tracking-[0.2em] text-ink-3/70 sm:left-6" aria-hidden="true">
      B—02
    </span>

    <!-- mode -->
    <div v-if="phase !== 'done' && phase !== 'p2p' && !locked" class="relative z-10 flex justify-end p-3.5">
      <div class="flex rounded-full bg-sunk p-1" role="tablist">
        <button
          v-for="m in (['file', 'text'] as const)"
          :key="m"
          role="tab"
          :aria-selected="mode === m"
          class="tip tip-b grid h-9 w-11 place-items-center rounded-full transition-colors"
          :class="[mode === m ? 'bg-panel text-ink shadow-[0_1px_4px_rgb(0_0_0/0.12)]' : 'text-ink-3 hover:text-ink', m === 'text' ? 'tip-r' : '']"
          :data-tip="m === 'file' ? t('send.file') : t('send.mode.text')"
          :aria-label="m === 'file' ? t('send.file') : t('send.mode.text')"
          @click="mode = m"
        >
          <FileIcon v-if="m === 'file'" :size="17" />
          <Type v-else :size="17" />
        </button>
      </div>
    </div>

    <!-- body -->
    <div class="relative flex min-h-0 flex-1 flex-col px-4 sm:px-7">
      <!-- P2P waiting / transferring -->
      <div v-if="phase === 'p2p'" class="flex flex-1 animate-rise flex-col items-center justify-center gap-5 py-8 text-center">
        <span class="inline-flex h-7 items-center gap-1.5 rounded-full bg-signal/15 px-3 text-[12px] font-semibold text-signal">
          <Radio :size="13" class="animate-pulse" />{{ t('p2p.badge') }}
        </span>
        <button v-if="p2pCode" class="group" :aria-label="t('send.copyCode')" @click="copy(p2pCode)">
          <FlapText
            :text="p2pCode"
            cell="h-[clamp(60px,7.5vw,92px)] w-[clamp(44px,5.4vw,68px)] rounded-[clamp(10px,1.2vw,16px)] bg-ink text-paper text-[clamp(30px,4vw,50px)] transition-transform group-hover:-translate-y-0.5"
          />
        </button>
        <div v-if="p2pCode" class="flex flex-wrap items-center justify-center gap-4">
          <div class="rounded-[20px] bg-white p-2 shadow-sm ring-1 ring-black/5">
            <QrCode :value="p2pLink" :size="112" />
          </div>
          <div class="flex flex-col gap-2">
            <button class="btn btn-ink btn-sm justify-start" @click="copy(p2pCode)"><Copy :size="14" />{{ t('send.copyCode') }}</button>
            <button class="btn btn-line btn-sm justify-start" @click="copy(p2pLink)"><Link2 :size="14" />{{ t('send.copyLink') }}</button>
          </div>
        </div>
        <p class="text-sm font-medium text-ink-2">
          {{ t(`p2p.${p2pState === 'error' ? 'closed' : p2pState}`) }}
          <span v-if="p2pState === 'transferring'" class="num ml-1 text-ink">
            {{ Math.floor(p2pPct) }}% · {{ bytes(p2pProgress.speed) }}/s
          </span>
        </p>
        <div v-if="p2pState === 'transferring' || p2pState === 'done'" class="h-1.5 w-full max-w-xs overflow-hidden rounded-full bg-sunk">
          <div class="h-full bg-signal transition-[width] duration-200" :style="{ width: `${p2pState === 'done' ? 100 : Math.max(p2pPct, 3)}%` }" />
        </div>
        <div class="flex flex-wrap items-center justify-center gap-2">
          <button
            v-if="p2pState !== 'done'"
            class="btn btn-sm"
            :class="p2pSuggestFallback ? 'btn-signal' : 'btn-line'"
            @click="fallbackToLocker"
          >
            <ArrowUpRight :size="15" />{{ t('p2p.fallback') }}
          </button>
          <button class="btn btn-ghost btn-sm" @click="p2pState === 'done' ? reset() : cancel()">
            <RotateCcw v-if="p2pState === 'done'" :size="14" />
            <X v-else :size="14" />
            {{ p2pState === 'done' ? t('send.again') : t('cancel') }}
          </button>
        </div>
      </div>

      <!-- receipt -->
      <div v-else-if="phase === 'done' && receipt" class="flex flex-1 animate-rise flex-col items-center justify-center gap-7 py-8 text-center">
        <button class="group" :aria-label="t('send.copyCode')" @click="copy(receipt.code)">
          <FlapText
            :text="receipt.code"
            cell="h-[clamp(64px,8vw,100px)] w-[clamp(46px,5.8vw,74px)] rounded-[clamp(10px,1.2vw,16px)] bg-ink text-paper text-[clamp(32px,4.4vw,56px)] transition-transform group-hover:-translate-y-0.5"
          />
        </button>
        <p class="num -mt-2 max-w-full truncate text-[13px] text-ink-2">
          {{ receipt.name }} <span class="text-ink-3">·</span> {{ receipt.expire }}
        </p>
        <div v-if="receiptE2EE || receiptBurn" class="-mt-4 flex flex-wrap items-center justify-center gap-2">
          <span v-if="receiptE2EE" class="inline-flex h-7 items-center gap-1.5 rounded-full bg-ok/15 px-3 text-[12px] font-semibold text-ok">
            <Shield :size="13" />{{ t('e2ee.badge') }}
          </span>
          <span v-if="receiptBurn" class="inline-flex h-7 items-center gap-1.5 rounded-full bg-signal/15 px-3 text-[12px] font-semibold text-signal">
            <Flame :size="13" />{{ t('e2ee.burn') }}
          </span>
        </div>
        <div class="flex flex-wrap items-center justify-center gap-5">
          <div class="rounded-[22px] bg-white p-2.5 shadow-[var(--shadow)] ring-1 ring-black/5">
            <QrCode :value="link" :size="128" />
          </div>
          <div class="flex flex-col gap-2 max-sm:w-full max-sm:max-w-[240px]">
            <button class="btn btn-ink justify-start" @click="copy(receipt.code)"><Copy :size="16" />{{ t('send.copyCode') }}</button>
            <button class="btn btn-line justify-start" @click="copy(link)"><Link2 :size="16" />{{ t('send.copyLink') }}</button>
            <button class="btn btn-ghost justify-start" @click="copy(cliCommand(receipt.code, receipt.kind))">
              <SquareTerminal :size="16" />{{ t('send.copyCmd') }}
            </button>
          </div>
        </div>
        <button class="btn btn-ghost" @click="reset"><RotateCcw :size="16" />{{ t('send.again') }}</button>
      </div>

      <!-- locked -->
      <div v-else-if="locked" class="grid flex-1 place-items-center py-10 text-center">
        <div class="flex flex-col items-center gap-5">
          <span class="grid size-24 place-items-center rounded-full bg-sunk"><LockKeyhole :size="34" class="text-ink-2" /></span>
          <p class="text-ink-2">{{ t('send.locked') }}</p>
          <RouterLink :to="{ name: 'login', query: { next: '/' } }" class="btn btn-ink">{{ t('send.login') }}</RouterLink>
        </div>
      </div>

      <!-- text -->
      <div v-else-if="mode === 'text'" class="relative flex flex-1 flex-col pb-6">
        <textarea
          v-model="text"
          class="min-h-[200px] flex-1 resize-none bg-transparent py-2 font-mono text-base leading-relaxed text-ink outline-none sm:text-[15px]"
          :placeholder="t('send.text')"
          :aria-label="t('send.mode.text')"
          @keydown.meta.enter="send()"
          @keydown.ctrl.enter="send()"
        />
        <div class="absolute inset-x-0 bottom-2 flex items-center gap-3">
          <span class="h-[3px] flex-1 overflow-hidden rounded-full bg-line">
            <span
              class="block h-full rounded-full transition-[width]"
              :class="textBytes > TEXT_MAX ? 'bg-bad' : 'bg-ink/50'"
              :style="{ width: `${Math.min(100, (textBytes / TEXT_MAX) * 100)}%` }"
            />
          </span>
          <span class="num text-[11px] text-ink-3">{{ bytes(textBytes) }}</span>
        </div>
      </div>

      <!-- staged: one -->
      <div v-else-if="staged.length === 1 && !willBundle" class="flex flex-1 animate-rise flex-col items-center justify-center gap-5 py-8 text-center">
        <div class="relative">
          <img
            v-if="stagedThumb"
            :src="stagedThumb"
            :alt="staged[0].file.name"
            class="block max-h-40 max-w-[220px] rounded-2xl object-contain shadow ring-1 ring-line"
          />
          <FileGlyph v-else :name="staged[0].file.name" size="lg" />
          <button
            class="absolute -right-3 -top-3 grid size-9 place-items-center rounded-full border border-line bg-panel text-ink-2 shadow hover:text-ink"
            :aria-label="t('send.remove')"
            @click="removeAt(0)"
          >
            <X :size="14" />
          </button>
        </div>
        <div class="max-w-full">
          <p class="line-clamp-2 break-all text-xl font-semibold tracking-tight">{{ staged[0].file.name }}</p>
          <p class="num mt-1.5 text-[13px] text-ink-3">{{ bytes(stagedBytes) }} / {{ bytes(limits.uploadSize) }}</p>
        </div>
        <button class="btn btn-sm btn-ghost" @click="picker?.click()"><Plus :size="15" />{{ t('send.add') }}</button>
      </div>

      <!-- staged: many -->
      <div v-else-if="staged.length" class="flex min-h-0 flex-1 flex-col py-2">
        <ul class="min-h-0 max-h-[45dvh] flex-1 space-y-1.5 overflow-auto overscroll-contain pr-1 md:max-h-none">
          <li
            v-for="(p, i) in staged"
            :key="p.path"
            class="flex animate-rise items-center gap-3 rounded-2xl border border-line bg-paper/70 py-2 pl-2.5 pr-1.5"
          >
            <FileGlyph :name="p.file.name" size="sm" />
            <div class="min-w-0 flex-1">
              <p class="truncate text-sm font-medium">{{ p.path }}</p>
              <p class="num text-[11px] text-ink-3">{{ bytes(p.file.size) }}</p>
            </div>
            <button class="icon-btn size-8" :aria-label="t('send.remove')" @click="removeAt(i)"><X :size="15" /></button>
          </li>
        </ul>
        <input
          v-model="parcelNote"
          maxlength="300"
          class="field mt-3 h-10 rounded-xl text-[13px]"
          :placeholder="t('parcel.notePlaceholder')"
        />
        <div class="flex items-center gap-2 pt-3">
          <span class="inline-flex h-7 items-center gap-1.5 rounded-full bg-ink px-2.5 font-mono text-[11px] font-semibold text-paper">
            {{ t('parcel.badge', { n: staged.length }) }}
          </span>
          <span class="num text-[12px] text-ink-3">{{ bytes(stagedBytes) }} / {{ bytes(limits.uploadSize) }}</span>
          <span class="flex-1" />
          <button class="btn btn-sm btn-ghost" @click="picker?.click()"><Plus :size="15" />{{ t('send.add') }}</button>
        </div>
      </div>

      <!-- drop zone -->
      <div v-else class="flex flex-1 flex-col items-center justify-center py-10">
        <button class="group flex flex-col items-center gap-6" @click="picker?.click()">
          <span
            class="grid size-[clamp(104px,11vw,148px)] place-items-center rounded-full border-2 border-dashed transition-all duration-300"
            :class="
              dragging
                ? 'scale-110 border-signal bg-signal text-on-signal'
                : 'border-ink/15 text-ink group-hover:scale-105 group-hover:border-signal group-hover:text-signal'
            "
          >
            <Plus :size="46" stroke-width="1.6" class="transition-transform duration-300" :class="dragging ? 'rotate-90' : 'group-hover:rotate-90'" />
          </span>
          <span class="text-[15px] font-medium text-ink-2">{{ dragging ? t('send.release') : t('send.drop') }}</span>
        </button>
        <div class="mt-3 flex items-center gap-1">
          <span class="num text-[12px] text-ink-3">≤ {{ bytes(limits.uploadSize) }}</span>
          <button
            v-if="notice"
            class="tip tip-b grid size-9 place-items-center rounded-full transition-colors"
            :class="noticeOpen ? 'bg-ink text-paper' : 'text-ink-3 hover:bg-ink/6 hover:text-ink'"
            :data-tip="noticeOpen ? '' : t('send.notice')"
            :aria-label="t('send.notice')"
            :aria-expanded="noticeOpen"
            @click="noticeOpen = !noticeOpen"
          >
            <ShieldCheck :size="15" />
          </button>
          <button
            class="tip tip-b grid size-9 place-items-center rounded-full text-ink-3 transition-colors hover:bg-ink/6 hover:text-ink"
            :data-tip="t('cli.title')"
            :aria-label="t('cli.title')"
            @click="cliOpen = true"
          >
            <SquareTerminal :size="15" />
          </button>
        </div>
        <p v-if="noticeOpen" class="mt-3 max-w-[48ch] animate-fade text-center text-[12px] leading-relaxed text-ink-3">{{ notice }}</p>
      </div>

      <p v-if="(error || problem) && phase !== 'done'" class="pb-2 text-center text-sm text-bad" role="alert">{{ error || problem }}</p>
    </div>

    <!-- footer -->
    <div v-if="phase !== 'done' && phase !== 'p2p' && !locked" class="relative z-10 border-t border-line px-3.5 py-3 sm:px-5">
      <div v-if="(mode === 'file' && staged.length && p2pAvailable) || showPrivacyOptions" class="mb-2.5 space-y-2">
        <div class="flex flex-wrap items-center gap-2">
          <div v-if="mode === 'file' && staged.length && p2pAvailable" class="flex w-fit rounded-full bg-sunk p-0.5">
            <button
              type="button"
              class="h-7 rounded-full px-3 text-[12px] font-medium transition-colors"
              :class="delivery === 'locker' ? 'bg-panel text-ink shadow-sm' : 'text-ink-3 hover:text-ink'"
              @click="delivery = 'locker'"
            >
              {{ t('p2p.mode.locker') }}
            </button>
            <button
              type="button"
              class="flex h-7 items-center gap-1 rounded-full px-3 text-[12px] font-medium transition-colors"
              :class="delivery === 'p2p' ? 'bg-panel text-ink shadow-sm' : 'text-ink-3 hover:text-ink'"
              @click="delivery = 'p2p'"
            >
              <Radio :size="12" />{{ t('p2p.mode.direct') }}
            </button>
          </div>
          <div v-if="showPrivacyOptions" class="flex flex-wrap items-center gap-1.5">
            <button
              type="button"
              class="chip h-7 gap-1 px-2.5 text-[12px]"
              :aria-pressed="e2eeEnabled"
              :disabled="!webCryptoOk"
              :title="!webCryptoOk ? t('e2ee.unsupported') : ''"
              @click="e2eeEnabled = !e2eeEnabled"
            >
              <Shield :size="12" />{{ t('e2ee.toggle') }}
            </button>
            <button
              type="button"
              class="chip h-7 gap-1 px-2.5 text-[12px]"
              :aria-pressed="burnAfterView"
              @click="burnAfterView = !burnAfterView"
            >
              <Flame :size="12" />{{ t('e2ee.burn') }}
            </button>
          </div>
        </div>
        <input
          v-if="showPrivacyOptions && e2eeEnabled && webCryptoOk"
          v-model="e2eePassphrase"
          type="password"
          autocomplete="new-password"
          class="field h-9 rounded-xl text-[13px]"
          :placeholder="t('e2ee.passphrase')"
        />
      </div>
      <div v-if="mode === 'file' && staged.length && delivery === 'p2p' && p2pAvailable">
        <button class="btn btn-signal h-12 w-full px-6 text-[15px]" :disabled="!staged.length" @click="send()">
          <Radio :size="17" />{{ t('p2p.start') }}
        </button>
      </div>
      <ExpiryPicker v-else v-model="expire">
        <template #action>
          <button class="btn btn-signal h-12 w-full px-6 text-[15px] sm:px-7" :disabled="!canSend" @click="send()">
            {{ t('send.go') }}<ArrowUpRight :size="18" stroke-width="2.25" />
          </button>
        </template>
      </ExpiryPicker>
    </div>

    <HistoryShelf v-if="phase !== 'done' && phase !== 'p2p' && !locked" :items="history.sent" class="pt-3" @open="showReceipt" @clear="history.clear('sent')" />

    <!-- progress: the door fills up -->
    <Transition name="fade">
      <div v-if="phase === 'uploading' || phase === 'packing'" class="absolute inset-0 z-30 overflow-hidden rounded-[28px] bg-paper/90 backdrop-blur-sm sm:rounded-[32px]">
        <div
          class="absolute inset-x-0 bottom-0 bg-signal transition-[height] duration-300 ease-out"
          :style="{ height: `${phase === 'packing' ? 6 : Math.max(pct, 2)}%` }"
        />
        <div class="relative grid h-full place-items-center">
          <div class="text-center">
            <p
              class="num text-[clamp(64px,9vw,120px)] font-semibold leading-none tracking-tight transition-colors duration-200"
              :class="phase === 'uploading' && pct >= 50 ? 'text-on-signal' : 'text-ink'"
            >
              {{ phase === 'packing' ? '···' : Math.floor(pct) }}<span v-if="phase !== 'packing'" class="text-[0.4em] align-top">%</span>
            </p>
            <p
              class="num mt-4 text-sm transition-colors duration-200"
              :class="phase === 'uploading' && pct >= 42 ? 'text-on-signal/80' : 'text-ink/70'"
            >
              <template v-if="phase === 'packing'">{{ encrypting ? t('e2ee.encrypting') : parcelStatus.total ? t('parcel.sealing') : t('send.packing') }}</template>
              <template v-else>
                <span v-if="parcelStatus.total" class="mr-2">{{ t('parcel.uploading', { i: parcelStatus.index, n: parcelStatus.total }) }} ·</span>
                {{ bytes(progress.loaded) }} / {{ bytes(progress.total) }} · {{ bytes(progress.speed) }}/s
              </template>
            </p>
            <button class="btn mt-8 bg-[#121211] text-[#efeee9] ring-1 ring-white/15 hover:bg-[#222220]" @click="cancel"><X :size="16" />{{ t('cancel') }}</button>
          </div>
        </div>
      </div>
    </Transition>

    <input ref="picker" type="file" multiple class="hidden" @change="onPick" />

    <SideSheet v-model="cliOpen" :title="t('cli.title')">
      <div class="flex-1 space-y-4 overflow-y-auto p-5 sm:p-6">
        <div v-if="cliNeedsToken" class="flex justify-end">
          <button
            type="button"
            class="btn btn-sm btn-ghost"
            @click="showCliToken = !showCliToken"
          >
            <EyeOff v-if="showCliToken" :size="14" />
            <Eye v-else :size="14" />
            {{ showCliToken ? t('cli.hideToken') : t('cli.revealToken') }}
          </button>
        </div>

        <div
          v-for="row in ([
            { label: t('cli.uploadFile'), shown: cliCmds.file, raw: cliCopyCmds.file },
            { label: t('cli.pipeText'), shown: cliCmds.text, raw: cliCopyCmds.text },
            { label: t('cli.pickup'), shown: cliCmds.pickup, raw: cliCopyCmds.pickup },
          ])"
          :key="row.label"
          class="overflow-hidden rounded-[20px] bg-door text-on-door"
        >
          <div class="flex items-center justify-between border-b border-white/8 px-4 py-2.5">
            <span class="text-[12px] font-medium text-on-door/65">{{ row.label }}</span>
            <button
              type="button"
              class="flex h-8 items-center gap-1.5 rounded-full px-3 text-[12px] text-on-door/80 hover:bg-white/10 hover:text-on-door"
              @click="copy(row.raw)"
            >
              <Copy :size="13" />{{ t('copy') }}
            </button>
          </div>
          <pre class="whitespace-pre-wrap break-all px-4 py-3.5 font-mono text-[12.5px] leading-relaxed">{{ row.shown }}</pre>
        </div>

        <div class="flex flex-wrap gap-1.5 pt-1">
          <code class="num rounded-full bg-sunk px-2.5 py-1 text-[11px] text-ink-2">X-FCB-Expire-Style</code>
          <code class="num rounded-full bg-sunk px-2.5 py-1 text-[11px] text-ink-2">X-FCB-Expire-Value</code>
          <code class="num rounded-full bg-sunk px-2.5 py-1 text-[11px] text-ink-2">?format=code|url|raw|json</code>
        </div>
      </div>
    </SideSheet>
  </section>
</template>
