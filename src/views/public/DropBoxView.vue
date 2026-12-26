<script setup lang="ts">
import { computed, onBeforeUnmount, onMounted, ref } from 'vue'
import { useRoute } from 'vue-router'
import { ArrowLeft, CheckCircle2, File as FileIcon, LoaderCircle, LockKeyhole, Plus, RotateCcw, ShieldCheck, Type, UploadCloud, X } from '@lucide/vue'
import LogoMark from '@/components/LogoMark.vue'
import FileGlyph from '@/components/FileGlyph.vue'
import { collect, type CollectBoxPublic } from '@/lib/api'
import { ApiError } from '@/lib/http'
import { bytes } from '@/lib/format'
import { limits } from '@/stores/site'
import { t } from '@/lib/i18n'

const route = useRoute()
const dropCode = computed(() => String(route.params.code || '').trim())

const box = ref<CollectBoxPublic | null>(null)
const loadError = ref('')
const loading = ref(true)

const mode = ref<'file' | 'text'>('file')
const picked = ref<File | null>(null)
const text = ref('')
const senderNote = ref('')
const submitting = ref(false)
const submitted = ref<{ name: string; size: number; remaining: number } | null>(null)
const error = ref('')
const progress = ref(0)
const picker = ref<HTMLInputElement>()
let ctrl: AbortController | null = null

const maxSize = computed(() => {
  const b = box.value?.max_file_size || 0
  return b > 0 ? Math.min(b, limits.value.uploadSize) : limits.value.uploadSize
})
const canDrop = computed(() => !!box.value && !box.value.is_closed && box.value.remaining_slots > 0)
const canSubmit = computed(() => {
  if (!canDrop.value || submitting.value) return false
  return mode.value === 'text' ? text.value.trim().length > 0 : !!picked.value
})

async function load() {
  loading.value = true
  loadError.value = ''
  try {
    box.value = await collect.info(dropCode.value)
  } catch (e) {
    loadError.value = e instanceof ApiError ? e.message : t('col.invalidBox')
  } finally {
    loading.value = false
  }
}

function onPick(e: Event) {
  const el = e.target as HTMLInputElement
  const f = el.files?.[0]
  if (f) {
    picked.value = f
    error.value = ''
  }
  el.value = ''
}

function onDrop(e: DragEvent) {
  const f = e.dataTransfer?.files?.[0]
  if (f && canDrop.value) {
    mode.value = 'file'
    picked.value = f
    error.value = ''
  }
}

async function submit() {
  if (!canSubmit.value || !box.value) return
  submitting.value = true
  error.value = ''
  progress.value = 0
  ctrl = new AbortController()
  try {
    const res =
      mode.value === 'text'
        ? await collect.submitText(box.value.drop_code, text.value, senderNote.value.trim())
        : await collect.submitFile(
            box.value.drop_code,
            picked.value!,
            picked.value!.name,
            senderNote.value.trim(),
            (loaded) => {
              progress.value = picked.value?.size ? Math.min(100, (loaded / picked.value.size) * 100) : 0
            },
            ctrl.signal,
          )
    submitted.value = { name: res.name, size: res.size, remaining: res.remaining_slots }
    box.value.submitted_count = res.submitted_count
    box.value.remaining_slots = res.remaining_slots
  } catch (e) {
    if ((e as Error)?.name !== 'AbortError') {
      error.value = e instanceof ApiError ? e.message : t('err.generic')
    }
  } finally {
    submitting.value = false
    ctrl = null
  }
}

function reset() {
  submitted.value = null
  picked.value = null
  text.value = ''
  senderNote.value = ''
  error.value = ''
  progress.value = 0
}

onMounted(load)
onBeforeUnmount(() => ctrl?.abort())
</script>

<template>
  <div class="min-h-dvh bg-paper px-4 pb-16 pt-[max(1rem,env(safe-area-inset-top))] sm:px-6" @dragover.prevent @drop.prevent="onDrop">
    <div class="mx-auto max-w-[560px]">
      <header class="mb-6 flex items-center justify-between gap-3">
        <RouterLink to="/" class="inline-flex h-10 items-center gap-2 rounded-full border border-line bg-panel px-4 text-[13px] font-medium text-ink-2 transition-colors hover:border-line-2 hover:text-ink">
          <ArrowLeft :size="15" />{{ t('col.back') }}
        </RouterLink>
        <LogoMark :size="26" />
      </header>

      <div class="rounded-[30px] border border-line bg-panel p-5 shadow-[var(--shadow)] sm:p-8">
        <div v-if="loading" class="grid place-items-center py-16">
          <LoaderCircle :size="24" class="animate-spin text-ink-3" />
        </div>

        <div v-else-if="loadError || !box" class="flex flex-col items-center gap-3 py-14 text-center">
          <p class="text-base font-semibold text-bad">{{ loadError || t('col.invalidBox') }}</p>
          <RouterLink to="/" class="btn btn-line btn-sm">{{ t('col.back') }}</RouterLink>
        </div>

        <template v-else>
          <div class="flex flex-wrap items-start justify-between gap-3">
            <div class="min-w-0">
              <p class="num text-[11px] font-semibold tracking-[0.2em] text-ink-3">{{ box.drop_code }}</p>
              <h1 class="mt-1 break-words text-[clamp(24px,4vw,30px)] font-bold leading-tight tracking-tight">{{ box.title }}</h1>
              <p v-if="box.description" class="mt-2 whitespace-pre-wrap break-words text-sm leading-relaxed text-ink-2">{{ box.description }}</p>
            </div>
            <div class="flex shrink-0 flex-wrap items-center gap-1.5">
              <span class="chip shrink-0 pointer-events-none">
                {{ box.is_closed ? t('col.statusClosed') : t('col.slots', { n: box.remaining_slots }) }}
              </span>
              <span class="inline-flex h-7 items-center gap-1 rounded-full bg-ok/12 px-2.5 text-[11px] font-semibold text-ok">
                <ShieldCheck :size="12" />{{ t('col.isolated') }}
              </span>
            </div>
          </div>

          <!-- closed / full -->
          <div v-if="!canDrop && !submitted" class="mt-6 flex flex-col items-center gap-3 rounded-[22px] border border-dashed border-line-2 py-12 text-center text-ink-2">
            <LockKeyhole :size="28" class="text-ink-3" />
            <p class="text-sm font-medium">{{ box.is_closed ? t('col.closed') : t('col.full') }}</p>
          </div>

          <!-- success -->
          <div v-else-if="submitted" class="mt-6 flex flex-col items-center gap-4 rounded-[24px] bg-ok/10 px-5 py-10 text-center animate-rise">
            <CheckCircle2 :size="40" class="text-ok" />
            <div>
              <p class="text-lg font-bold text-ink">{{ t('col.submitted') }}</p>
              <p class="num mt-1 text-sm text-ink-2">{{ submitted.name }} · {{ bytes(submitted.size) }}</p>
            </div>
            <button v-if="submitted.remaining > 0 && !box.is_closed" class="btn btn-line btn-sm" @click="reset">
              <RotateCcw :size="14" />{{ t('col.submitMore') }}
            </button>
          </div>

          <!-- submit form -->
          <form v-else class="mt-6 space-y-4" @submit.prevent="submit">
            <div class="flex w-fit rounded-full bg-sunk p-1">
              <button
                type="button"
                class="flex h-8 items-center gap-1.5 rounded-full px-4 text-[13px] font-medium transition-colors"
                :class="mode === 'file' ? 'bg-panel text-ink shadow-sm' : 'text-ink-3 hover:text-ink'"
                @click="mode = 'file'"
              >
                <FileIcon :size="14" />{{ t('send.file') }}
              </button>
              <button
                type="button"
                class="flex h-8 items-center gap-1.5 rounded-full px-4 text-[13px] font-medium transition-colors"
                :class="mode === 'text' ? 'bg-panel text-ink shadow-sm' : 'text-ink-3 hover:text-ink'"
                @click="mode = 'text'"
              >
                <Type :size="14" />{{ t('send.mode.text') }}
              </button>
            </div>

            <div v-if="mode === 'file'">
              <div v-if="picked" class="flex items-center gap-3 rounded-[20px] border border-line bg-paper p-3">
                <FileGlyph :name="picked.name" size="sm" />
                <div class="min-w-0 flex-1">
                  <p class="truncate text-sm font-medium">{{ picked.name }}</p>
                  <p class="num text-[12px] text-ink-3">{{ bytes(picked.size) }}</p>
                </div>
                <button type="button" class="icon-btn size-8" :aria-label="t('send.remove')" @click="picked = null"><X :size="15" /></button>
              </div>
              <button
                v-else
                type="button"
                class="flex w-full flex-col items-center gap-2 rounded-[22px] border-2 border-dashed border-line-2 py-10 text-ink-2 transition-colors hover:border-signal hover:text-ink"
                @click="picker?.click()"
              >
                <Plus :size="28" />
                <span class="text-sm font-medium">{{ t('send.drop') }}</span>
                <span class="num text-[12px] text-ink-3">≤ {{ bytes(maxSize) }}<template v-if="!box.allowed_exts.includes('*')"> · {{ box.allowed_exts.join(', ') }}</template></span>
              </button>
            </div>

            <textarea
              v-else
              v-model="text"
              rows="5"
              class="field resize-y py-3 font-mono text-sm"
              :placeholder="t('send.text')"
            />

            <input
              v-model="senderNote"
              maxlength="200"
              class="field"
              :placeholder="t('col.senderNote')"
            />

            <div v-if="submitting && mode === 'file'" class="h-1.5 overflow-hidden rounded-full bg-sunk">
              <div class="h-full bg-signal transition-[width] duration-200" :style="{ width: `${Math.max(progress, 4)}%` }" />
            </div>

            <p v-if="error" class="text-sm text-bad" role="alert">{{ error }}</p>

            <button type="submit" class="btn btn-signal h-12 w-full" :disabled="!canSubmit">
              <LoaderCircle v-if="submitting" :size="17" class="animate-spin" />
              <UploadCloud v-else :size="17" />
              {{ t('col.submit') }}
            </button>
          </form>
        </template>
      </div>
    </div>

    <input ref="picker" type="file" class="hidden" @change="onPick" />
  </div>
</template>
