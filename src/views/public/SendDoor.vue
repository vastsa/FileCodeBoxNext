<script setup lang="ts">
import { computed, onBeforeUnmount, ref, watch } from 'vue'
import { ArrowUpRight, Copy, File as FileIcon, Link2, LockKeyhole, Plus, RotateCcw, ShieldCheck, SquareTerminal, Type, X } from '@lucide/vue'
import ExpiryPicker from '@/components/ExpiryPicker.vue'
import FileGlyph from '@/components/FileGlyph.vue'
import FlapText from '@/components/FlapText.vue'
import QrCode from '@/components/QrCode.vue'
import HistoryShelf from './HistoryShelf.vue'
import { pub, type Expire } from '@/lib/api'
import { ApiError } from '@/lib/http'
import { bundle, fromFileList, type Picked } from '@/lib/files'
import { uploadFile } from '@/lib/uploader'
import { cliCommand, copyText, pickupLink } from '@/lib/browser'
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
type Phase = 'idle' | 'packing' | 'uploading' | 'done'

const mode = ref<'file' | 'text'>('file')
const staged = ref<Picked[]>([])
const text = ref('')
const expire = ref<Expire>({ style: 'day', value: 1 })
const phase = ref<Phase>('idle')
const error = ref('')
const receipt = ref<SentItem | null>(null)
const progress = ref({ loaded: 0, total: 0, speed: 0 })
const picker = ref<HTMLInputElement>()
const noticeOpen = ref(false)
const notice = computed(() => (site.config?.explain || '').trim())
let ctrl: AbortController | null = null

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
  if (stagedBytes.value > limits.value.uploadSize) return t('err.size', { max: bytes(limits.value.uploadSize) })
  const names = willBundle.value ? ['bundle.zip'] : [staged.value[0].file.name]
  const mimes = willBundle.value ? ['application/zip'] : [staged.value[0].file.type]
  return names.every((n, i) => isTypeAllowed(n, mimes[i])) ? '' : t('err.type')
})

const canSend = computed(() => {
  if (phase.value !== 'idle' || problem.value) return false
  return mode.value === 'text' ? text.value.trim().length > 0 : staged.value.length > 0
})

const link = computed(() => (receipt.value ? pickupLink(receipt.value.code) : ''))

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
}

function message(e: unknown) {
  if (e instanceof ApiError) return e.status === 0 ? t('err.network') : e.message
  return (e as Error)?.message || t('err.generic')
}

async function send() {
  if (!canSend.value) return
  error.value = ''
  ctrl = new AbortController()
  const exp = { ...expire.value }
  try {
    let item: SentItem
    if (mode.value === 'text') {
      phase.value = 'uploading'
      progress.value = { loaded: 0, total: 1, speed: 0 }
      const { code } = await pub.shareText(text.value, exp)
      const first = text.value.trim().split('\n')[0].slice(0, 40)
      item = { code, name: first || 'Text', kind: 'text', size: textBytes.value, at: Date.now(), expire: expireLabel(exp) }
    } else {
      let file = staged.value[0].file
      if (willBundle.value) {
        phase.value = 'packing'
        file = await bundle(staged.value)
        if (file.size > limits.value.uploadSize) throw new Error(t('err.size', { max: bytes(limits.value.uploadSize) }))
      }
      phase.value = 'uploading'
      let lastT = performance.now()
      let lastL = 0
      progress.value = { loaded: 0, total: file.size, speed: 0 }
      const res = await uploadFile(
        file,
        exp,
        (loaded, total) => {
          const now = performance.now()
          const dt = (now - lastT) / 1000
          const speed = dt > 0.25 ? (loaded - lastL) / dt : progress.value.speed
          if (dt > 0.25) {
            lastT = now
            lastL = loaded
          }
          progress.value = { loaded, total, speed: progress.value.speed ? progress.value.speed * 0.6 + speed * 0.4 : speed }
        },
        ctrl.signal,
      )
      item = { code: res.code, name: file.name, kind: 'file', size: file.size, at: Date.now(), expire: expireLabel(exp) }
    }
    history.addSent(item)
    receipt.value = item
    phase.value = 'done'
  } catch (e) {
    phase.value = 'idle'
    if ((e as Error)?.name !== 'AbortError') error.value = message(e)
  } finally {
    ctrl = null
  }
}

function cancel() {
  ctrl?.abort()
}

function reset() {
  receipt.value = null
  staged.value = []
  text.value = ''
  error.value = ''
  phase.value = 'idle'
}

function showReceipt(item: SentItem) {
  receipt.value = item
  phase.value = 'done'
}

async function copy(value: string) {
  if (await copyText(value)) toast(t('copied'), 'ok')
}

defineExpose({ stage, stageText, pick: () => picker.value?.click() })
onBeforeUnmount(() => {
  ctrl?.abort()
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
    <div v-if="phase !== 'done' && !locked" class="relative z-10 flex justify-end p-3.5">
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
      <!-- receipt -->
      <div v-if="phase === 'done' && receipt" class="flex flex-1 animate-rise flex-col items-center justify-center gap-7 py-8 text-center">
        <button class="group" :aria-label="t('send.copyCode')" @click="copy(receipt.code)">
          <FlapText
            :text="receipt.code"
            cell="h-[clamp(64px,8vw,100px)] w-[clamp(46px,5.8vw,74px)] rounded-[clamp(10px,1.2vw,16px)] bg-ink text-paper text-[clamp(32px,4.4vw,56px)] transition-transform group-hover:-translate-y-0.5"
          />
        </button>
        <p class="num -mt-2 max-w-full truncate text-[13px] text-ink-2">
          {{ receipt.name }} <span class="text-ink-3">·</span> {{ receipt.expire }}
        </p>
        <div class="flex flex-wrap items-center justify-center gap-5">
          <div class="rounded-[22px] bg-white p-2.5 shadow-[var(--shadow)] ring-1 ring-black/5">
            <QrCode :value="link" :size="128" />
          </div>
          <div class="flex flex-col gap-2 max-sm:w-full max-sm:max-w-[240px]">
            <button class="btn btn-ink justify-start" @click="copy(receipt.code)"><Copy :size="16" />{{ t('send.copyCode') }}</button>
            <button class="btn btn-line justify-start" @click="copy(link)"><Link2 :size="16" />{{ t('send.copyLink') }}</button>
            <button v-if="receipt.kind === 'file'" class="btn btn-ghost justify-start" @click="copy(cliCommand(receipt.code))">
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
          @keydown.meta.enter="send"
          @keydown.ctrl.enter="send"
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
        <div class="flex items-center gap-2 pt-3">
          <span class="inline-flex h-7 items-center gap-1.5 rounded-full bg-ink px-2.5 font-mono text-[11px] font-semibold text-paper">
            ZIP · {{ staged.length }}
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
        </div>
        <p v-if="noticeOpen" class="mt-3 max-w-[48ch] animate-fade text-center text-[12px] leading-relaxed text-ink-3">{{ notice }}</p>
      </div>

      <p v-if="(error || problem) && phase !== 'done'" class="pb-2 text-center text-sm text-bad" role="alert">{{ error || problem }}</p>
    </div>

    <!-- footer -->
    <div v-if="phase !== 'done' && !locked" class="relative z-10 border-t border-line px-3.5 py-3 sm:px-5">
      <ExpiryPicker v-model="expire">
        <template #action>
          <button class="btn btn-signal h-12 w-full px-6 text-[15px] sm:px-7" :disabled="!canSend" @click="send">
            {{ t('send.go') }}<ArrowUpRight :size="18" stroke-width="2.25" />
          </button>
        </template>
      </ExpiryPicker>
    </div>

    <HistoryShelf v-if="phase !== 'done' && !locked" :items="history.sent" class="pt-3" @open="showReceipt" @clear="history.clear('sent')" />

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
              <template v-if="phase === 'packing'">{{ t('send.packing') }}</template>
              <template v-else>{{ bytes(progress.loaded) }} / {{ bytes(progress.total) }} · {{ bytes(progress.speed) }}/s</template>
            </p>
            <button class="btn mt-8 bg-[#121211] text-[#efeee9] ring-1 ring-white/15 hover:bg-[#222220]" @click="cancel"><X :size="16" />{{ t('cancel') }}</button>
          </div>
        </div>
      </div>
    </Transition>

    <input ref="picker" type="file" multiple class="hidden" @change="onPick" />
  </section>
</template>
