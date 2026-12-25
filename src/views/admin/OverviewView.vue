<script setup lang="ts">
import { computed, onMounted, ref } from 'vue'
import { ArrowDownRight, ArrowUpRight, Minus, RefreshCw } from '@lucide/vue'
import FileGlyph from '@/components/FileGlyph.vue'
import { admin, type Dashboard } from '@/lib/api'
import { bytes, bytesParts, compact, duration, relative } from '@/lib/format'
import { activityDetail, activityLabel, activityTone } from './activity'
import { site } from '@/stores/site'
import { toast } from '@/stores/ui'
import { t } from '@/lib/i18n'

const d = ref<Dashboard | null>(null)
const loading = ref(false)

async function load() {
  loading.value = true
  try {
    d.value = await admin.dashboard()
  } catch (e) {
    toast((e as Error).message, 'bad')
  } finally {
    loading.value = false
  }
}
onMounted(load)

const storage = computed(() => bytesParts(d.value?.storage_used))
const todaySize = computed(() => bytes(d.value?.today_size))
const delta = computed(() => (d.value ? d.value.today_count - d.value.yesterday_count : 0))
const activePct = computed(() => (d.value?.total_files ? (d.value.active_count / d.value.total_files) * 100 : 0))
const uptime = computed(() => (d.value?.sys_uptime ? duration((Date.now() - Number(d.value.sys_uptime)) / 1000) : '—'))

const severity = computed(() => {
  const x = d.value
  if (!x) return []
  return [
    { key: 'danger', n: x.health_danger_count, cls: 'bg-bad', label: t('h.danger') },
    { key: 'warning', n: x.health_warning_count, cls: 'bg-warn', label: t('h.warning') },
    { key: 'healthy', n: x.healthy_count, cls: 'bg-ok', label: t('h.healthy') },
  ].filter((s) => s.n > 0)
})

const tiles = computed(() => {
  const x = d.value
  if (!x) return []
  return [
    { query: { health: 'expiring_soon' }, n: x.expiring_soon_count, label: t('h.expiring_soon'), dot: 'bg-warn' },
    { query: { health: 'never_retrieved' }, n: x.never_retrieved_count, label: t('h.never_retrieved'), dot: 'bg-ink-3' },
    { query: { health: 'storage_issue' }, n: x.storage_issue_count, label: t('h.storage_issue'), dot: 'bg-bad' },
    { query: { status: 'expired' }, n: x.expired_count, label: t('h.expired'), dot: 'bg-bad' },
    { query: { health: 'permanent' }, n: x.permanent_count, label: t('h.permanent'), dot: 'bg-ok' },
  ]
})

const maxSuffix = computed(() => Math.max(1, ...(d.value?.top_suffixes.map((s) => s.count) ?? [])))

const toneDot: Record<string, string> = { bad: 'bg-bad', signal: 'bg-signal', ink: 'bg-ink/50' }
</script>

<template>
  <div>
    <header class="flex items-end gap-3">
      <h1 class="text-[clamp(36px,4.2vw,56px)] font-semibold leading-none tracking-tight">{{ t('a.overview') }}</h1>
      <button class="icon-btn mb-0.5" :aria-label="t('refresh')" @click="load">
        <RefreshCw :size="18" :class="loading ? 'animate-spin' : ''" />
      </button>
    </header>

    <div v-if="!d" class="mt-8 grid grid-cols-2 gap-3 lg:grid-cols-4">
      <div v-for="i in 7" :key="i" class="h-48 animate-pulse rounded-[28px] bg-sunk" :class="i === 1 || i === 4 ? 'col-span-2' : ''" />
    </div>

    <div v-else class="mt-8 grid grid-cols-2 gap-3 lg:grid-cols-4">
      <!-- shares -->
      <RouterLink
        :to="{ name: 'files' }"
        class="group col-span-2 flex min-h-[196px] animate-rise flex-col justify-between rounded-[28px] bg-door p-5 text-on-door sm:min-h-[236px] sm:p-7"
      >
        <div class="flex items-center justify-between">
          <span class="eyebrow !text-on-door/45">{{ t('o.shares') }}</span>
          <ArrowUpRight :size="20" class="opacity-30 transition group-hover:translate-x-0.5 group-hover:opacity-100" />
        </div>
        <div>
          <p class="num text-[clamp(48px,12vw,108px)] font-semibold leading-[0.85] tracking-[-0.04em] md:text-[clamp(64px,7.4vw,108px)]">
            {{ d.active_count }}<span class="ml-2 text-[0.32em] tracking-normal text-on-door/35">/ {{ d.total_files }}</span>
          </p>
          <div class="mt-6 flex h-1.5 overflow-hidden rounded-full bg-white/8">
            <span class="rounded-full bg-signal transition-[width] duration-700" :style="{ width: `${activePct}%` }" />
          </div>
          <div class="num mt-3 flex flex-wrap gap-x-5 gap-y-1 text-[12px] text-on-door/50">
            <span>{{ t('o.files') }} <b class="font-semibold text-on-door/85">{{ d.file_count }}</b></span>
            <span>{{ t('o.texts') }} <b class="font-semibold text-on-door/85">{{ d.text_count }}</b></span>
            <span>{{ t('f.chunked') }} <b class="font-semibold text-on-door/85">{{ d.chunked_count }}</b></span>
          </div>
        </div>
      </RouterLink>

      <!-- storage -->
      <section class="card flex min-h-[148px] animate-rise flex-col justify-between p-4 [animation-delay:60ms] sm:min-h-[210px] sm:p-6 lg:min-h-[236px]">
        <span class="eyebrow">{{ t('o.storage') }}</span>
        <div>
          <p class="num text-[clamp(32px,8vw,68px)] font-semibold leading-none tracking-[-0.03em] md:text-[clamp(46px,4.8vw,68px)]">
            {{ storage[0] }}<span class="ml-1 text-[0.36em] tracking-normal text-ink-3">{{ storage[1] }}</span>
          </p>
          <p class="num mt-3 text-[12px] uppercase tracking-wider text-ink-3">{{ d.storage_backend }}</p>
        </div>
      </section>

      <!-- today -->
      <section class="card flex min-h-[148px] animate-rise flex-col justify-between p-4 [animation-delay:120ms] sm:min-h-[210px] sm:p-6 lg:min-h-[236px]">
        <span class="eyebrow">{{ t('o.today') }}</span>
        <div>
          <p class="num text-[clamp(32px,8vw,68px)] font-semibold leading-none tracking-[-0.03em] md:text-[clamp(46px,4.8vw,68px)]">{{ d.today_count }}</p>
          <p
            class="num mt-3 flex flex-wrap items-center gap-1 text-[12px]"
            :class="delta > 0 ? 'text-ok' : delta < 0 ? 'text-bad' : 'text-ink-3'"
            :title="t('o.vsYesterday')"
          >
            <ArrowUpRight v-if="delta > 0" :size="14" />
            <ArrowDownRight v-else-if="delta < 0" :size="14" />
            <Minus v-else :size="14" />
            {{ Math.abs(delta) }}
            <span class="ml-1 text-ink-3">· {{ todaySize }}</span>
          </p>
        </div>
      </section>

      <!-- health -->
      <section class="card col-span-2 animate-rise p-6 [animation-delay:180ms]">
        <div class="flex items-center justify-between gap-3">
          <span class="eyebrow">{{ t('o.health') }}</span>
          <RouterLink
            :to="{ name: 'files', query: { health: 'attention' } }"
            class="num inline-flex items-center gap-1 rounded-full px-2 py-1 text-[12px] text-ink-2 transition-colors hover:bg-ink/5 hover:text-ink"
          >
            {{ t('h.attention') }} <b class="font-semibold">{{ d.health_attention_count }}</b><ArrowUpRight :size="13" />
          </RouterLink>
        </div>
        <div class="mt-5 flex h-3 gap-1">
          <span
            v-for="s in severity"
            :key="s.key"
            class="tip rounded-full transition-[flex-grow] duration-700"
            :class="s.cls"
            :style="{ flexGrow: s.n }"
            :data-tip="`${s.label} ${s.n}`"
          />
          <span v-if="!severity.length" class="flex-1 rounded-full bg-sunk" />
        </div>
        <div v-if="severity.length" class="mt-2.5 flex flex-wrap gap-x-4 gap-y-1 text-[12px] text-ink-2">
          <span v-for="s in severity" :key="s.key" class="inline-flex items-center gap-1.5">
            <span class="size-1.5 rounded-full" :class="s.cls" />
            <span>{{ s.label }}</span>
            <b class="num font-semibold text-ink">{{ s.n }}</b>
          </span>
        </div>
        <div class="mt-5 grid grid-cols-2 gap-2 sm:grid-cols-5">
          <RouterLink
            v-for="tile in tiles"
            :key="tile.label"
            :to="{ name: 'files', query: tile.query }"
            class="group rounded-2xl bg-sunk/70 p-3.5 transition-colors last:max-sm:col-span-2 hover:bg-sunk"
          >
            <span class="flex items-center gap-1.5 text-[12px] text-ink-2">
              <span class="size-1.5 rounded-full" :class="tile.dot" />{{ tile.label }}
            </span>
            <span class="num mt-2 block text-[26px] font-semibold leading-none" :class="tile.n ? '' : 'text-ink-3'">{{ tile.n }}</span>
          </RouterLink>
        </div>
      </section>

      <!-- pickups -->
      <section class="card flex min-h-[148px] animate-rise flex-col justify-between p-4 [animation-delay:240ms] sm:min-h-[200px] sm:p-6">
        <span class="eyebrow">{{ t('o.pickups') }}</span>
        <p class="num text-[clamp(32px,8vw,68px)] font-semibold leading-none tracking-[-0.03em] md:text-[clamp(46px,4.8vw,68px)]">{{ compact(d.used_count) }}</p>
      </section>

      <!-- types -->
      <section class="card min-h-[148px] animate-rise p-4 [animation-delay:300ms] sm:min-h-[200px] sm:p-6">
        <span class="eyebrow">{{ t('o.types') }}</span>
        <ul class="mt-4 space-y-2.5">
          <li v-for="s in d.top_suffixes.slice(0, 5)" :key="s.suffix" class="flex items-center gap-2 sm:gap-3">
            <span class="num w-10 shrink-0 truncate text-[12px] text-ink-2 sm:w-12">{{ (s.suffix || '—').replace(/^\./, '') }}</span>
            <span class="h-2 flex-1 overflow-hidden rounded-full bg-sunk">
              <span class="block h-full rounded-full bg-ink transition-[width] duration-700" :style="{ width: `${(s.count / maxSuffix) * 100}%` }" />
            </span>
            <span class="num w-6 text-right text-[12px] text-ink-3">{{ s.count }}</span>
          </li>
          <li v-if="!d.top_suffixes.length" class="text-sm text-ink-3">{{ t('empty') }}</li>
        </ul>
      </section>

      <!-- recent files -->
      <section class="card col-span-2 animate-rise p-2 [animation-delay:360ms]">
        <div class="flex items-center justify-between px-4 pb-1 pt-3.5">
          <span class="eyebrow">{{ t('o.recent') }}</span>
          <RouterLink :to="{ name: 'files' }" class="icon-btn size-8" :aria-label="t('a.files')"><ArrowUpRight :size="16" /></RouterLink>
        </div>
        <RouterLink
          v-for="f in d.recent_files"
          :key="f.id"
          :to="{ name: 'files', query: { open: String(f.id) } }"
          class="flex items-center gap-3 rounded-2xl px-3 py-2 transition-colors hover:bg-ink/[0.04]"
        >
          <FileGlyph :name="f.name" :text="f.text" size="sm" />
          <span class="min-w-0 flex-1">
            <span class="block truncate text-[14px] font-medium" :class="f.is_expired ? 'text-ink-3 line-through decoration-ink-3/40' : ''">
              {{ f.text ? t('f.text') : f.name }}
            </span>
            <span class="num block text-[12px] text-ink-3">{{ bytes(f.size) }} · {{ relative(f.created_at) }}</span>
          </span>
          <span class="num rounded-lg bg-sunk px-2 py-1 text-[12px] font-semibold tracking-[0.14em]">{{ f.code }}</span>
        </RouterLink>
        <p v-if="!d.recent_files.length" class="px-4 py-10 text-center text-sm text-ink-3">{{ t('empty') }}</p>
      </section>

      <!-- activity -->
      <section class="card col-span-2 animate-rise p-2 [animation-delay:420ms]">
        <div class="flex items-center justify-between px-4 pb-1 pt-3.5">
          <span class="eyebrow">{{ t('a.activity') }}</span>
          <RouterLink :to="{ name: 'activity' }" class="icon-btn size-8" :aria-label="t('a.activity')"><ArrowUpRight :size="16" /></RouterLink>
        </div>
        <div v-for="a in d.recent_activities" :key="a.id" class="flex items-center gap-3 rounded-2xl px-3 py-2.5">
          <span class="ml-1 size-2 shrink-0 rounded-full" :class="toneDot[activityTone(a.action)]" />
          <span class="min-w-0 flex-1">
            <span class="block truncate text-[14px]">
              <b class="font-medium">{{ activityLabel(a.action) }}</b>
              <span v-if="a.target_name" class="ml-1.5 text-ink-2">{{ a.target_name }}</span>
            </span>
            <span v-if="activityDetail(a)" class="block truncate text-[12px] text-ink-3">{{ activityDetail(a) }}</span>
          </span>
          <span v-if="a.count > 1" class="num rounded-md bg-sunk px-1.5 text-[11px] font-semibold">×{{ a.count }}</span>
          <span class="num shrink-0 text-[12px] text-ink-3">{{ relative(a.created_at) }}</span>
        </div>
        <p v-if="!d.recent_activities.length" class="px-4 py-10 text-center text-sm text-ink-3">{{ t('empty') }}</p>
      </section>

      <!-- system -->
      <section class="col-span-2 flex animate-rise flex-wrap gap-2 pt-2 [animation-delay:480ms] lg:col-span-4">
        <RouterLink :to="{ name: 'settings', params: { section: 'storage' } }" class="chip">
          {{ t('o.backend') }} <b class="num font-semibold text-ink">{{ d.storage_backend }}</b>
        </RouterLink>
        <RouterLink :to="{ name: 'settings', params: { section: 'upload' } }" class="chip">
          {{ t('o.limit') }} <b class="num font-semibold text-ink">{{ bytes(d.upload_size_limit) }}</b>
        </RouterLink>
        <RouterLink :to="{ name: 'settings', params: { section: 'upload' } }" class="chip">
          {{ t('o.guest') }}
          <span class="size-2 rounded-full" :class="d.open_upload ? 'bg-ok' : 'bg-ink-3'" />
        </RouterLink>
        <RouterLink :to="{ name: 'settings', params: { section: 'upload' } }" class="chip">
          {{ t('o.chunk') }}
          <span class="size-2 rounded-full" :class="d.enable_chunk ? 'bg-ok' : 'bg-ink-3'" />
        </RouterLink>
        <span class="chip pointer-events-none">{{ t('o.uptime') }} <b class="num font-semibold text-ink">{{ uptime }}</b></span>
        <span v-if="site.version" class="chip pointer-events-none num">v{{ site.version }}</span>
      </section>
    </div>
  </div>
</template>
