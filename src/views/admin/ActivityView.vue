<script setup lang="ts">
import { computed, onBeforeUnmount, onMounted, ref, watch } from 'vue'
import { useRouter } from 'vue-router'
import { Activity as ActivityIcon, ArrowUpRight, Bookmark, FileText, HardDrive, Inbox, LoaderCircle, Package, Search, Settings2 } from '@lucide/vue'
import { admin, type Activity, type ActivityResult } from '@/lib/api'
import { clock, parseDate } from '@/lib/format'
import { activityDetail, activityLabel, activityTone } from './activity'
import { toast } from '@/stores/ui'
import { has, t } from '@/lib/i18n'

const router = useRouter()
const res = ref<ActivityResult | null>(null)
const action = ref('')
const target = ref('')
const keyword = ref('')
const loading = ref(false)
let timer = 0
let seq = 0

async function load() {
  const id = ++seq
  loading.value = true
  try {
    const r = await admin.activities({
      limit: 80,
      action: action.value || undefined,
      target_type: target.value || undefined,
      keyword: keyword.value.trim() || undefined,
    })
    if (id === seq) res.value = r
  } catch (e) {
    if (id === seq) toast((e as Error).message, 'bad')
  } finally {
    if (id === seq) loading.value = false
  }
}

onMounted(load)
watch([action, target], load)
watch(keyword, () => {
  clearTimeout(timer)
  timer = window.setTimeout(load, 280)
})
onBeforeUnmount(() => clearTimeout(timer))

const groups = computed(() => {
  const out: { key: string; label: string; items: Activity[] }[] = []
  const today = new Date()
  today.setHours(0, 0, 0, 0)
  for (const a of res.value?.activities ?? []) {
    const d = parseDate(a.created_at)
    if (!d) continue
    const day = new Date(d)
    day.setHours(0, 0, 0, 0)
    const diff = Math.round((today.getTime() - day.getTime()) / 86400000)
    const key = String(day.getTime())
    const label =
      diff === 0 ? t('act.today') : diff === 1 ? t('act.yesterday') : `${String(day.getMonth() + 1).padStart(2, '0')}·${String(day.getDate()).padStart(2, '0')}`
    let g = out.find((x) => x.key === key)
    if (!g) out.push((g = { key, label, items: [] }))
    g.items.push(a)
  }
  return out
})

const icons: Record<string, unknown> = { file: FileText, config: Settings2, local_file: HardDrive, view_preset: Bookmark, parcel: Package, collect: Inbox }
const tones: Record<string, string> = {
  bad: 'bg-bad/12 text-bad',
  signal: 'bg-signal/15 text-[color-mix(in_oklab,var(--signal)_75%,var(--ink))]',
  ink: 'bg-sunk text-ink-2',
}
const targetLabel = (v: string) => ({ file: t('a.files'), config: t('a.settings'), local_file: t('a.local'), view_preset: t('f.saveView'), parcel: t('f.tab.parcel'), collect: t('f.tab.collect') })[v] || v

function open(a: Activity) {
  if (a.target_type === 'file' && a.target_id !== null && a.target_id !== undefined && !a.action.includes('delete')) {
    router.push({ name: 'files', query: { open: String(a.target_id) } })
  } else if (a.target_type === 'config') {
    router.push({ name: 'settings' })
  }
}
const clickable = (a: Activity) => (a.target_type === 'file' && a.target_id != null && !a.action.includes('delete')) || a.target_type === 'config'
</script>

<template>
  <div>
    <header class="flex flex-wrap items-end gap-x-6 gap-y-4">
      <h1 class="text-[clamp(36px,4.2vw,56px)] font-semibold leading-none tracking-tight">
        {{ t('a.activity') }}<sup class="num ml-1.5 align-super text-[0.34em] font-medium tracking-normal text-ink-3">{{ res?.total ?? '' }}</sup>
      </h1>
      <label class="relative ml-auto w-full sm:w-[300px]">
        <span class="sr-only">{{ t('act.search') }}</span>
        <Search :size="17" class="pointer-events-none absolute left-4 top-1/2 -translate-y-1/2 text-ink-3" />
        <input v-model="keyword" type="search" class="field h-12 rounded-full pl-11 pr-10" :placeholder="t('act.search')" />
        <LoaderCircle v-if="loading" :size="16" class="absolute right-4 top-1/2 -translate-y-1/2 animate-spin text-ink-3" />
      </label>
    </header>

    <div class="no-scrollbar mt-6 flex items-center gap-2 overflow-x-auto pb-1">
      <button class="chip" :aria-pressed="!action" @click="action = ''">{{ t('all') }}</button>
      <button v-for="o in res?.action_options ?? []" :key="o.value" class="chip" :aria-pressed="action === o.value" @click="action = action === o.value ? '' : o.value">
        {{ activityLabel(o.value) }}<span class="num opacity-55">{{ o.count }}</span>
      </button>
    </div>
    <div v-if="(res?.target_type_options.length ?? 0) > 1" class="no-scrollbar mt-2 flex items-center gap-2 overflow-x-auto pb-1">
      <button
        v-for="o in res?.target_type_options ?? []"
        :key="o.value"
        class="chip h-7 text-[12px]"
        :aria-pressed="target === o.value"
        @click="target = target === o.value ? '' : o.value"
      >
        <component :is="icons[o.value] || ActivityIcon" :size="13" />{{ targetLabel(o.value) }}
      </button>
    </div>

    <div v-if="!res && loading" class="mt-8 overflow-hidden rounded-[24px] border border-line bg-panel">
      <div v-for="i in 5" :key="i" class="flex items-center gap-3 border-t border-line px-4 py-3.5 first:border-t-0">
        <span class="h-3.5 w-11 shrink-0 animate-pulse rounded bg-sunk" />
        <span class="size-8 shrink-0 animate-pulse rounded-full bg-sunk sm:size-9" />
        <span class="h-4 flex-1 animate-pulse rounded bg-sunk" />
      </div>
    </div>

    <div v-else class="mt-8 space-y-10">
      <section v-for="g in groups" :key="g.key" class="grid gap-4 md:grid-cols-[140px_minmax(0,1fr)]">
        <h2 class="num text-[clamp(22px,2.2vw,30px)] font-semibold leading-none tracking-tight md:sticky md:top-6 md:self-start">{{ g.label }}</h2>
        <ol class="overflow-hidden rounded-[24px] border border-line bg-panel">
          <li
            v-for="a in g.items"
            :key="a.id"
            class="flex items-center gap-2.5 border-t border-line px-3 py-3 first:border-t-0 sm:gap-3.5 sm:px-4"
            :class="clickable(a) ? 'cursor-pointer transition-colors hover:bg-ink/[0.03]' : ''"
            @click="open(a)"
          >
            <span class="num w-11 shrink-0 text-[12px] text-ink-3">{{ clock(a.created_at) }}</span>
            <span class="grid size-8 shrink-0 place-items-center rounded-full sm:size-9" :class="tones[activityTone(a.action)]">
              <component :is="icons[a.target_type] || ActivityIcon" :size="16" />
            </span>
            <span class="min-w-0 flex-1">
              <span class="block truncate text-[14px]">
                <b class="font-semibold">{{ activityLabel(a.action) }}</b>
                <span v-if="a.target_name" class="ml-1.5 text-ink-2">{{ a.target_name }}</span>
              </span>
              <span v-if="activityDetail(a)" class="block truncate text-[12px] text-ink-3">{{ activityDetail(a) }}</span>
            </span>
            <span v-if="a.count > 1" class="num shrink-0 rounded-md bg-sunk px-1.5 py-0.5 text-[11px] font-semibold">×{{ a.count }}</span>
            <ArrowUpRight v-if="clickable(a)" :size="15" class="shrink-0 text-ink-3" />
          </li>
        </ol>
      </section>
    </div>

    <div v-if="res && !groups.length" class="grid place-items-center py-24 text-center">
      <span class="select-none text-[128px] font-black leading-none text-transparent [-webkit-text-stroke:1.5px_var(--line-2)]">0</span>
      <p class="mt-1 text-sm text-ink-3">{{ has('empty') ? t('empty') : '' }}</p>
    </div>
  </div>
</template>
