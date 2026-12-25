<script setup lang="ts">
import { computed, nextTick, onBeforeUnmount, ref, watch } from 'vue'
import { useRouter } from 'vue-router'
import {
  Activity,
  ArrowRight,
  CornerDownLeft,
  FolderTree,
  HardDrive,
  Languages,
  LayoutGrid,
  LoaderCircle,
  LogOut,
  Monitor,
  Search,
  Settings2,
  Store,
  X,
} from '@lucide/vue'
import FileGlyph from '@/components/FileGlyph.vue'
import { admin, type AdminFile } from '@/lib/api'
import { bytes } from '@/lib/format'
import { prefs } from '@/stores/prefs'
import { ui } from '@/stores/ui'
import { t } from '@/lib/i18n'

const emit = defineEmits<{ logout: [] }>()
const router = useRouter()

const q = ref('')
const index = ref(0)
const input = ref<HTMLInputElement>()
const found = ref<AdminFile[]>([])
const searching = ref(false)
let timer = 0
let seq = 0

interface Cmd {
  id: string
  label: string
  hint?: string
  icon: unknown
  run: () => void
  file?: AdminFile
}

const go = (to: Parameters<typeof router.push>[0]) => () => router.push(to)

const commands = computed<Cmd[]>(() => [
  { id: 'overview', label: t('a.overview'), icon: LayoutGrid, run: go({ name: 'overview' }) },
  { id: 'files', label: t('a.files'), icon: FolderTree, run: go({ name: 'files' }) },
  { id: 'attention', label: `${t('a.files')} · ${t('h.attention')}`, icon: FolderTree, run: go({ name: 'files', query: { health: 'attention' } }) },
  { id: 'expired', label: `${t('a.files')} · ${t('h.expired')}`, icon: FolderTree, run: go({ name: 'files', query: { status: 'expired' } }) },
  { id: 'local', label: t('a.local'), icon: HardDrive, run: go({ name: 'local' }) },
  { id: 'activity', label: t('a.activity'), icon: Activity, run: go({ name: 'activity' }) },
  ...(['site', 'upload', 'storage', 'security', 'mcp', 'server'] as const).map((s) => ({
    id: `settings-${s}`,
    label: `${t('a.settings')} · ${t(`st.${s}`)}`,
    icon: Settings2,
    run: go({ name: 'settings', params: { section: s } }),
  })),
  { id: 'theme', label: t(`theme.${prefs.theme}`), hint: '→', icon: Monitor, run: () => prefs.cycleTheme() },
  { id: 'lang', label: t('lang'), icon: Languages, run: () => prefs.toggleLang() },
  { id: 'site', label: t('a.site'), icon: Store, run: () => window.open(router.resolve('/').href, '_blank') },
  { id: 'logout', label: t('a.logout'), icon: LogOut, run: () => emit('logout') },
])

const results = computed<Cmd[]>(() => {
  const needle = q.value.trim().toLowerCase()
  const cmds = needle ? commands.value.filter((c) => c.label.toLowerCase().includes(needle) || c.id.includes(needle)) : commands.value
  const files: Cmd[] = found.value.map((f) => ({
    id: `file-${f.id}`,
    label: f.name || f.code,
    hint: f.code,
    icon: null,
    file: f,
    run: go({ name: 'files', query: { open: String(f.id) } }),
  }))
  return [...files, ...cmds]
})

watch(q, (v) => {
  index.value = 0
  clearTimeout(timer)
  const keyword = v.trim()
  if (!keyword) {
    found.value = []
    searching.value = false
    return
  }
  searching.value = true
  const id = ++seq
  timer = window.setTimeout(async () => {
    try {
      const res = await admin.files({ page: 1, size: 6, keyword, status: '', type: '', health: '', sort_by: 'created_at', sort_order: 'desc' })
      if (id === seq) found.value = res.data
    } catch {
      if (id === seq) found.value = []
    } finally {
      if (id === seq) searching.value = false
    }
  }, 220)
})

let prevOverflow = ''

function lockScroll() {
  prevOverflow = document.body.style.overflow
  document.body.style.overflow = 'hidden'
}

function unlockScroll() {
  document.body.style.overflow = prevOverflow
}

watch(
  () => ui.palette,
  async (open) => {
    if (!open) {
      unlockScroll()
      return
    }
    lockScroll()
    q.value = ''
    found.value = []
    index.value = 0
    await nextTick()
    input.value?.focus()
  },
)

function run(cmd?: Cmd) {
  if (!cmd) return
  ui.palette = false
  cmd.run()
}

function onKey(e: KeyboardEvent) {
  if (e.key === 'ArrowDown') {
    e.preventDefault()
    index.value = (index.value + 1) % Math.max(1, results.value.length)
  } else if (e.key === 'ArrowUp') {
    e.preventDefault()
    index.value = (index.value - 1 + results.value.length) % Math.max(1, results.value.length)
  } else if (e.key === 'Enter') {
    e.preventDefault()
    run(results.value[index.value])
  } else if (e.key === 'Escape') {
    ui.palette = false
  }
}

watch(index, async () => {
  await nextTick()
  document.querySelector('[data-cmd-active="true"]')?.scrollIntoView({ block: 'nearest' })
})

onBeforeUnmount(() => {
  clearTimeout(timer)
  if (ui.palette) unlockScroll()
})
</script>

<template>
  <Teleport to="body">
    <Transition name="fade">
      <div v-if="ui.palette" class="fixed inset-0 z-[60] bg-black/30 backdrop-blur-[3px]" @click="ui.palette = false" />
    </Transition>
    <Transition name="pop">
      <div
        v-if="ui.palette"
        class="fixed inset-x-3 top-[calc(1rem+env(safe-area-inset-top))] z-[61] mx-auto flex max-h-[calc(100dvh-2rem-env(safe-area-inset-top)-env(safe-area-inset-bottom))] max-w-[620px] flex-col overflow-hidden rounded-[26px] border border-line bg-paper shadow-[var(--shadow)] dark:border-line-2 sm:top-[12vh] sm:max-h-[70vh]"
        role="dialog"
        aria-modal="true"
        :aria-label="t('a.search')"
      >
        <label class="flex h-16 shrink-0 items-center gap-3 border-b border-line px-5">
          <LoaderCircle v-if="searching" :size="20" class="animate-spin text-ink-3" />
          <Search v-else :size="20" class="text-ink-3" />
          <input
            ref="input"
            v-model="q"
            class="h-full flex-1 bg-transparent text-[17px] outline-none"
            :placeholder="t('a.search')"
            role="combobox"
            aria-expanded="true"
            @keydown="onKey"
          />
          <span class="kbd hidden sm:inline-grid">esc</span>
          <button type="button" class="icon-btn -mr-2 size-9 sm:hidden" :aria-label="t('close')" @click.prevent="ui.palette = false">
            <X :size="18" />
          </button>
        </label>
        <ul class="min-h-0 flex-1 overflow-auto overscroll-contain p-2" role="listbox">
          <li
            v-for="(cmd, i) in results"
            :key="cmd.id"
            role="option"
            :aria-selected="i === index"
            :data-cmd-active="i === index"
            class="flex h-12 cursor-pointer items-center gap-3 rounded-2xl px-3 transition-colors"
            :class="i === index ? 'bg-ink text-paper' : 'text-ink hover:bg-ink/5'"
            @mousemove="index = i"
            @click="run(cmd)"
          >
            <FileGlyph v-if="cmd.file" :name="cmd.file.name" :text="cmd.file.is_text" size="sm" class="!h-8 !w-[26px]" />
            <component :is="cmd.icon" v-else :size="18" class="shrink-0 opacity-60" />
            <span class="min-w-0 flex-1 truncate text-[14px] font-medium">{{ cmd.label }}</span>
            <span v-if="cmd.file" class="num shrink-0 text-[12px] opacity-60">{{ bytes(cmd.file.size) }}</span>
            <span v-if="cmd.hint" class="num shrink-0 rounded-md px-1.5 py-0.5 text-[12px] font-semibold tracking-widest" :class="i === index ? 'bg-paper/15' : 'bg-sunk'">
              {{ cmd.hint }}
            </span>
            <CornerDownLeft v-if="i === index" :size="15" class="shrink-0 opacity-60" />
            <ArrowRight v-else :size="15" class="shrink-0 opacity-0" />
          </li>
          <li v-if="!results.length" class="py-10 text-center text-sm text-ink-3">{{ t('empty') }}</li>
        </ul>
      </div>
    </Transition>
  </Teleport>
</template>
