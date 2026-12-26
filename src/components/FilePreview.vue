<script setup lang="ts">
import { computed, onBeforeUnmount, ref, watch } from 'vue'
import { Copy, Download, ExternalLink, Maximize2, Music, Shield, WrapText, X, ZoomIn, ZoomOut } from '@lucide/vue'
import { extOf } from '@/lib/format'
import { copyText } from '@/lib/browser'
import {
  isTextPreviewKind,
  looksLikeMarkdown,
  parseCsv,
  renderMarkdown,
  tryFormatJson,
  type PreviewKind,
} from '@/lib/preview'
import { toast } from '@/stores/ui'
import { t } from '@/lib/i18n'

const props = withDefaults(
  defineProps<{
    name: string
    kind: PreviewKind
    url?: string
    text?: string | null
    truncated?: boolean
    dark?: boolean
    compact?: boolean
    canDownload?: boolean
  }>(),
  {
    url: '',
    text: null,
    truncated: false,
    dark: false,
    compact: false,
    canDownload: false,
  },
)

const emit = defineEmits<{ download: [] }>()

const textValue = computed(() => props.text ?? '')
const isTextKind = computed(() => isTextPreviewKind(props.kind))
const jsonFormatted = computed(() =>
  props.kind === 'json' || props.kind === 'text' ? tryFormatJson(textValue.value) : null,
)
const canRenderMarkdown = computed(
  () => props.kind === 'markdown' || (props.kind === 'text' && looksLikeMarkdown(textValue.value)),
)
const isCsv = computed(() => props.kind === 'csv')
const isHtml = computed(() => props.kind === 'html')
const csvData = computed(() => {
  if (!isCsv.value) return { rows: [] as string[][], truncated: false }
  const delim = extOf(props.name) === 'tsv' ? '\t' : ','
  return parseCsv(textValue.value, delim, 100, 30)
})

type ViewMode = 'rendered' | 'formatted' | 'table' | 'sandbox' | 'raw'
const viewMode = ref<ViewMode>('raw')
const wrap = ref(true)
const expanded = ref(false)
const zoomed = ref(false)

function pickDefaultMode(): ViewMode {
  if (props.kind === 'markdown') return 'rendered'
  if (props.kind === 'json' && jsonFormatted.value) return 'formatted'
  if (props.kind === 'csv') return 'table'
  return 'raw'
}

watch(
  () => [props.name, props.kind],
  () => {
    viewMode.value = pickDefaultMode()
    zoomed.value = false
  },
  { immediate: true },
)

const badge = computed(() => {
  if (props.kind === 'markdown') return 'MD'
  if (props.kind === 'json') return 'JSON'
  if (props.kind === 'csv') return extOf(props.name).toUpperCase() || 'CSV'
  if (props.kind === 'pdf') return 'PDF'
  if (props.kind === 'text') return 'TXT'
  return extOf(props.name).slice(0, 5).toUpperCase() || props.kind.toUpperCase()
})

const modeTabs = computed<{ id: ViewMode; label: string }[]>(() => {
  const tabs: { id: ViewMode; label: string }[] = []
  if (canRenderMarkdown.value) tabs.push({ id: 'rendered', label: t('pv.rendered') })
  if (jsonFormatted.value) tabs.push({ id: 'formatted', label: t('pv.formatted') })
  if (isCsv.value) tabs.push({ id: 'table', label: t('pv.table') })
  if (isHtml.value) tabs.push({ id: 'sandbox', label: t('pv.sandbox') })
  if (tabs.length) tabs.push({ id: 'raw', label: t('pv.raw') })
  return tabs
})

const renderedHtml = computed(() => (viewMode.value === 'rendered' ? renderMarkdown(textValue.value) : ''))
const shownText = computed(() =>
  viewMode.value === 'formatted' && jsonFormatted.value ? jsonFormatted.value : textValue.value,
)

const surfaceCls = computed(() =>
  props.dark
    ? 'bg-white/[0.04] text-on-door ring-1 ring-white/10'
    : 'bg-panel text-ink ring-1 ring-line',
)
const barBorderCls = computed(() => (props.dark ? 'border-white/8' : 'border-line'))
const mutedCls = computed(() => (props.dark ? 'text-on-door/55' : 'text-ink-3'))
const iconBtnCls = computed(() =>
  props.dark
    ? 'grid size-8 shrink-0 place-items-center rounded-full text-on-door/65 transition-colors hover:bg-white/10 hover:text-on-door'
    : 'grid size-8 shrink-0 place-items-center rounded-full text-ink-2 transition-colors hover:bg-ink/7 hover:text-ink',
)
const tabTrackCls = computed(() => (props.dark ? 'bg-white/[0.08]' : 'bg-sunk'))
const tabOnCls = computed(() => (props.dark ? 'bg-on-door text-door' : 'bg-panel text-ink shadow-[0_1px_3px_rgb(0_0_0/0.12)]'))
const tabOffCls = computed(() => (props.dark ? 'text-on-door/60 hover:text-on-door' : 'text-ink-3 hover:text-ink'))

async function copyCurrent() {
  if (await copyText(shownText.value)) toast(t('copied'), 'ok')
}

let prevOverflow = ''
function onKey(e: KeyboardEvent) {
  if (e.key === 'Escape' && expanded.value) {
    e.preventDefault()
    expanded.value = false
  }
}

watch(expanded, (v) => {
  if (v) {
    prevOverflow = document.body.style.overflow
    document.body.style.overflow = 'hidden'
    window.addEventListener('keydown', onKey)
  } else {
    document.body.style.overflow = prevOverflow
    window.removeEventListener('keydown', onKey)
    zoomed.value = false
  }
})

onBeforeUnmount(() => {
  if (expanded.value) {
    document.body.style.overflow = prevOverflow
    window.removeEventListener('keydown', onKey)
  }
})
</script>

<template>
  <div class="w-full min-w-0">
    <!-- image -->
    <div v-if="kind === 'image' && url" class="group relative mx-auto w-fit max-w-full">
      <button
        type="button"
        class="block overflow-hidden rounded-2xl ring-1 transition"
        :class="dark ? 'ring-white/12 hover:ring-white/30' : 'ring-line hover:ring-ink/30'"
        :aria-label="t('pv.expand')"
        @click="expanded = true"
      >
        <img
          :src="url"
          :alt="name"
          class="block max-w-full animate-fade object-contain"
          :class="compact ? 'max-h-60' : 'max-h-[36vh]'"
        />
      </button>
      <button
        type="button"
        class="absolute bottom-2.5 right-2.5 grid size-8 place-items-center rounded-full bg-black/60 text-white backdrop-blur-sm transition hover:bg-black/80"
        :aria-label="t('pv.expand')"
        @click="expanded = true"
      >
        <Maximize2 :size="14" />
      </button>
    </div>

    <!-- video -->
    <div v-else-if="kind === 'video' && url" class="overflow-hidden rounded-2xl bg-black ring-1" :class="dark ? 'ring-white/12' : 'ring-line'">
      <video
        :src="url"
        controls
        playsinline
        preload="metadata"
        class="block w-full object-contain"
        :class="compact ? 'max-h-64' : 'max-h-[38vh]'"
      />
    </div>

    <!-- audio -->
    <div v-else-if="kind === 'audio' && url" class="rounded-2xl p-4" :class="surfaceCls">
      <div class="mb-3 flex items-center gap-3">
        <span class="grid size-10 shrink-0 place-items-center rounded-xl bg-signal text-on-signal">
          <Music :size="18" />
        </span>
        <p class="min-w-0 flex-1 truncate text-sm font-medium">{{ name }}</p>
      </div>
      <audio :src="url" controls preload="metadata" class="block h-10 w-full" />
    </div>

    <!-- pdf -->
    <div v-else-if="kind === 'pdf' && url" class="overflow-hidden rounded-2xl" :class="surfaceCls">
      <div class="flex items-center gap-2 border-b px-3 py-2" :class="barBorderCls">
        <span class="num rounded-md bg-signal/15 px-2 py-0.5 text-[11px] font-semibold text-signal">{{ badge }}</span>
        <span class="min-w-0 flex-1 truncate text-xs" :class="mutedCls">{{ name }}</span>
        <a :href="url" target="_blank" rel="noopener noreferrer" :class="iconBtnCls" :aria-label="t('pv.openTab')">
          <ExternalLink :size="14" />
        </a>
        <button type="button" :class="iconBtnCls" :aria-label="t('pv.expand')" @click="expanded = true">
          <Maximize2 :size="14" />
        </button>
      </div>
      <iframe
        :src="url"
        :title="name"
        class="block w-full bg-white"
        :class="compact ? 'h-72' : 'h-[42vh] min-h-[280px]'"
      />
    </div>

    <!-- text / code / markdown / json / csv -->
    <div v-else-if="isTextKind" class="flex min-h-0 flex-col overflow-hidden rounded-2xl" :class="surfaceCls">
      <div class="flex shrink-0 flex-wrap items-center gap-2 border-b px-3 py-2" :class="barBorderCls">
        <span class="num shrink-0 rounded-md px-1.5 py-0.5 text-[11px] font-semibold" :class="dark ? 'bg-white/10 text-on-door/80' : 'bg-sunk text-ink-2'">
          {{ badge }}
        </span>

        <div v-if="modeTabs.length" class="flex shrink-0 rounded-full p-0.5" :class="tabTrackCls" role="tablist">
          <button
            v-for="tab in modeTabs"
            :key="tab.id"
            type="button"
            role="tab"
            :aria-selected="viewMode === tab.id"
            class="inline-flex h-7 items-center gap-1 rounded-full px-2.5 text-[12px] font-medium transition-colors"
            :class="viewMode === tab.id ? tabOnCls : tabOffCls"
            @click="viewMode = tab.id"
          >
            <Shield v-if="tab.id === 'sandbox'" :size="12" />{{ tab.label }}
          </button>
        </div>

        <span class="flex-1" />

        <button
          v-if="viewMode === 'raw' || viewMode === 'formatted'"
          type="button"
          :class="[iconBtnCls, wrap ? (dark ? '!bg-white/15 !text-on-door' : '!bg-ink !text-paper') : '']"
          :aria-label="t('pv.wrap')"
          :aria-pressed="wrap"
          @click="wrap = !wrap"
        >
          <WrapText :size="14" />
        </button>
        <button type="button" :class="iconBtnCls" :aria-label="t('copy')" @click="copyCurrent">
          <Copy :size="14" />
        </button>
        <button type="button" :class="iconBtnCls" :aria-label="t('pv.expand')" @click="expanded = true">
          <Maximize2 :size="14" />
        </button>
      </div>

      <!-- sandboxed html -->
      <iframe
        v-if="viewMode === 'sandbox' && isHtml"
        :srcdoc="textValue"
        :title="name"
        sandbox="allow-scripts"
        referrerpolicy="no-referrer"
        class="block w-full bg-white"
        :class="compact ? 'h-72' : 'h-[42vh] min-h-[260px]'"
      />

      <!-- rendered markdown -->
      <div
        v-else-if="viewMode === 'rendered'"
        class="pv-md overflow-auto overscroll-contain p-4 text-sm leading-relaxed"
        :class="[dark ? 'pv-md-dark' : 'pv-md-light', compact ? 'max-h-72' : 'max-h-[46vh]']"
        v-html="renderedHtml"
      />

      <!-- csv table -->
      <div
        v-else-if="viewMode === 'table'"
        class="overflow-auto overscroll-contain"
        :class="compact ? 'max-h-72' : 'max-h-[46vh]'"
      >
        <table v-if="csvData.rows.length" class="w-full border-collapse text-left text-[12.5px]">
          <thead class="sticky top-0 z-10" :class="dark ? 'bg-[#1c1c1a]' : 'bg-sunk'">
            <tr>
              <th
                v-for="(cell, ci) in csvData.rows[0]"
                :key="ci"
                class="whitespace-nowrap border-b px-3 py-2 font-semibold"
                :class="dark ? 'border-white/10 text-on-door' : 'border-line text-ink'"
              >
                {{ cell }}
              </th>
            </tr>
          </thead>
          <tbody>
            <tr
              v-for="(row, ri) in csvData.rows.slice(1)"
              :key="ri"
              class="border-b last:border-b-0"
              :class="dark ? 'border-white/6 hover:bg-white/[0.03]' : 'border-line hover:bg-ink/[0.025]'"
            >
              <td
                v-for="(cell, ci) in row"
                :key="ci"
                class="num max-w-[260px] truncate px-3 py-1.5"
                :class="dark ? 'text-on-door/85' : 'text-ink-2'"
                :title="cell"
              >
                {{ cell }}
              </td>
            </tr>
          </tbody>
        </table>
        <p v-if="csvData.truncated" class="border-t px-3 py-1.5 text-[11px]" :class="[barBorderCls, mutedCls]">
          {{ t('pv.rowsTruncated', { n: 100 }) }}
        </p>
      </div>

      <!-- code / json / raw -->
      <pre
        v-else
        class="overflow-auto overscroll-contain p-4 font-mono text-[13px] leading-relaxed"
        :class="[
          wrap ? 'whitespace-pre-wrap break-words [overflow-wrap:anywhere]' : 'whitespace-pre',
          dark ? 'text-on-door/90' : 'text-ink',
          compact ? 'max-h-72' : 'max-h-[46vh]',
        ]"
      >{{ shownText }}</pre>

      <p v-if="truncated" class="border-t px-3 py-1.5 text-[11px]" :class="[barBorderCls, mutedCls]">
        {{ t('f.truncated') }}
      </p>
    </div>

    <!-- fullscreen lightbox -->
    <Teleport to="body">
      <Transition name="fade">
        <div
          v-if="expanded"
          class="fixed inset-0 z-[75] flex flex-col bg-black/92 text-[#efeee9] backdrop-blur-md"
          role="dialog"
          aria-modal="true"
          :aria-label="name"
          @click.self="expanded = false"
        >
          <div class="flex shrink-0 items-center gap-2 border-b border-white/10 px-4 py-3 pt-[calc(0.75rem+env(safe-area-inset-top))]">
            <p class="min-w-0 flex-1 truncate text-sm font-medium">{{ name }}</p>
            <button
              v-if="kind === 'image'"
              type="button"
              class="grid size-9 shrink-0 place-items-center rounded-full text-white/75 hover:bg-white/12 hover:text-white"
              :aria-label="t('pv.zoom')"
              @click="zoomed = !zoomed"
            >
              <ZoomOut v-if="zoomed" :size="17" />
              <ZoomIn v-else :size="17" />
            </button>
            <a
              v-if="kind === 'pdf' && url"
              :href="url"
              target="_blank"
              rel="noopener noreferrer"
              class="grid size-9 shrink-0 place-items-center rounded-full text-white/75 hover:bg-white/12 hover:text-white"
              :aria-label="t('pv.openTab')"
            >
              <ExternalLink :size="16" />
            </a>
            <button
              v-if="isTextKind"
              type="button"
              class="grid size-9 shrink-0 place-items-center rounded-full text-white/75 hover:bg-white/12 hover:text-white"
              :aria-label="t('copy')"
              @click="copyCurrent"
            >
              <Copy :size="16" />
            </button>
            <button
              v-if="canDownload"
              type="button"
              class="grid size-9 shrink-0 place-items-center rounded-full text-white/75 hover:bg-white/12 hover:text-white"
              :aria-label="t('download')"
              @click="emit('download')"
            >
              <Download :size="17" />
            </button>
            <button
              type="button"
              class="grid size-9 shrink-0 place-items-center rounded-full text-white/75 hover:bg-white/12 hover:text-white"
              :aria-label="t('close')"
              @click="expanded = false"
            >
              <X :size="18" />
            </button>
          </div>

          <div
            class="flex min-h-0 flex-1 overflow-auto overscroll-contain p-4 pb-[calc(1rem+env(safe-area-inset-bottom))]"
            :class="kind === 'image' ? 'items-center justify-center' : 'flex-col'"
            @click.self="expanded = false"
          >
            <img
              v-if="kind === 'image' && url"
              :src="url"
              :alt="name"
              class="transition-transform duration-200 select-none"
              :class="zoomed ? 'max-w-none cursor-zoom-out scale-100' : 'max-h-full max-w-full cursor-zoom-in object-contain'"
              @click="zoomed = !zoomed"
            />
            <iframe v-else-if="kind === 'pdf' && url" :src="url" :title="name" class="h-full w-full flex-1 rounded-xl bg-white" />
            <div v-else-if="viewMode === 'rendered'" class="pv-md pv-md-dark mx-auto w-full max-w-3xl text-[15px] leading-relaxed" v-html="renderedHtml" />
            <div v-else-if="viewMode === 'table'" class="mx-auto w-full max-w-5xl overflow-auto rounded-2xl bg-[#151514] ring-1 ring-white/10">
              <table v-if="csvData.rows.length" class="w-full border-collapse text-left text-[13px]">
                <thead class="sticky top-0 z-10 bg-[#1f1f1d]">
                  <tr>
                    <th v-for="(cell, ci) in csvData.rows[0]" :key="ci" class="whitespace-nowrap border-b border-white/10 px-3 py-2.5 font-semibold text-white">
                      {{ cell }}
                    </th>
                  </tr>
                </thead>
                <tbody>
                  <tr v-for="(row, ri) in csvData.rows.slice(1)" :key="ri" class="border-b border-white/6 last:border-b-0">
                    <td v-for="(cell, ci) in row" :key="ci" class="num max-w-[360px] truncate px-3 py-2 text-white/85" :title="cell">
                      {{ cell }}
                    </td>
                  </tr>
                </tbody>
              </table>
            </div>
            <pre
              v-else
              class="mx-auto w-full max-w-4xl font-mono text-[13.5px] leading-relaxed text-[#efeee9]"
              :class="wrap ? 'whitespace-pre-wrap break-words [overflow-wrap:anywhere]' : 'whitespace-pre'"
            >{{ shownText }}</pre>
          </div>
        </div>
      </Transition>
    </Teleport>
  </div>
</template>

<style scoped>
.pv-md :deep(h1),
.pv-md :deep(h2),
.pv-md :deep(h3),
.pv-md :deep(h4),
.pv-md :deep(h5),
.pv-md :deep(h6) {
  font-weight: 600;
  letter-spacing: -0.02em;
  line-height: 1.3;
  margin-top: 1.1em;
  margin-bottom: 0.45em;
}
.pv-md :deep(h1) { font-size: 1.45em; }
.pv-md :deep(h2) { font-size: 1.25em; }
.pv-md :deep(h3) { font-size: 1.1em; }
.pv-md :deep(> :first-child) { margin-top: 0; }
.pv-md :deep(p) { margin: 0.55em 0; }
.pv-md :deep(ul),
.pv-md :deep(ol) {
  margin: 0.55em 0;
  padding-left: 1.4em;
}
.pv-md :deep(ul) { list-style: disc; }
.pv-md :deep(ol) { list-style: decimal; }
.pv-md :deep(li) { margin: 0.2em 0; }
.pv-md :deep(hr) {
  border: 0;
  border-top: 1px solid currentColor;
  opacity: 0.14;
  margin: 1em 0;
}
.pv-md :deep(blockquote) {
  margin: 0.7em 0;
  border-left: 3px solid var(--signal);
  padding: 0.15em 0.9em;
  opacity: 0.82;
}
.pv-md :deep(code) {
  font-family: var(--font-mono);
  font-size: 0.88em;
  border-radius: 6px;
  padding: 0.1em 0.35em;
}
.pv-md :deep(pre) {
  margin: 0.75em 0;
  overflow-x: auto;
  border-radius: 12px;
  padding: 0.75em 0.95em;
  font-size: 0.88em;
  line-height: 1.55;
}
.pv-md :deep(pre code) {
  background: transparent;
  padding: 0;
}
.pv-md :deep(a) {
  text-decoration: underline;
  text-decoration-color: var(--signal);
  text-underline-offset: 3px;
}
.pv-md-dark :deep(code),
.pv-md-dark :deep(pre) {
  background: rgb(255 255 255 / 0.08);
}
.pv-md-light :deep(code),
.pv-md-light :deep(pre) {
  background: var(--sunk);
}
</style>
