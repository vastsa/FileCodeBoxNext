<script setup lang="ts">
import { computed, ref, watch } from 'vue'
import { useRoute, useRouter } from 'vue-router'
import { ArrowUpRight, ChevronRight, Copy, CornerLeftUp, Folder, Link2, LoaderCircle, RefreshCw, Share2, Trash2 } from '@lucide/vue'
import ExpiryPicker from '@/components/ExpiryPicker.vue'
import FileGlyph from '@/components/FileGlyph.vue'
import FlapText from '@/components/FlapText.vue'
import QrCode from '@/components/QrCode.vue'
import SideSheet from '@/components/SideSheet.vue'
import { admin, type Expire, type LocalItem, type LocalListing } from '@/lib/api'
import { bytes, relative } from '@/lib/format'
import { copyText, pickupLink } from '@/lib/browser'
import { confirmDialog, toast } from '@/stores/ui'
import { t } from '@/lib/i18n'

const route = useRoute()
const router = useRouter()

const path = computed(() => (typeof route.query.path === 'string' ? route.query.path : ''))
const data = ref<LocalListing | null>(null)
const loading = ref(false)
const error = ref('')

const target = ref<LocalItem | null>(null)
const expire = ref<Expire>({ style: 'day', value: 1 })
const shared = ref<{ code: string; id: number } | null>(null)
const busy = ref(false)

async function load() {
  loading.value = true
  error.value = ''
  try {
    data.value = await admin.local(path.value)
  } catch (e) {
    data.value = null
    error.value = (e as Error).message
  } finally {
    loading.value = false
  }
}
watch(path, load, { immediate: true })

const crumbs = computed(() => {
  const parts = path.value ? path.value.split('/') : []
  return parts.map((name, i) => ({ name, path: parts.slice(0, i + 1).join('/') }))
})

function go(p: string) {
  router.replace({ query: p ? { path: p } : {} })
}

function openItem(it: LocalItem) {
  if (it.type === 'dir') go(it.path)
  else {
    target.value = it
    shared.value = null
  }
}

const sheet = computed({
  get: () => !!target.value,
  set: (v: boolean) => {
    if (!v) target.value = null
  },
})

async function share() {
  if (!target.value) return
  busy.value = true
  try {
    const r = await admin.localShare(target.value.path, expire.value)
    shared.value = { code: r.code, id: r.id }
  } catch (e) {
    toast((e as Error).message, 'bad')
  } finally {
    busy.value = false
  }
}

async function remove(it: LocalItem) {
  if (!(await confirmDialog({ title: t('l.confirmDelete', { name: it.name }), tone: 'danger', confirmLabel: t('delete') }))) return
  try {
    await admin.localDelete(it.path)
    toast(t('deleted'), 'ok')
    if (target.value?.path === it.path) target.value = null
    load()
  } catch (e) {
    toast((e as Error).message, 'bad')
  }
}

async function copy(v: string) {
  if (await copyText(v)) toast(t('copied'), 'ok')
}

const counts = computed(() => {
  const items = data.value?.items ?? []
  return { dirs: items.filter((i) => i.type === 'dir').length, files: items.filter((i) => i.type === 'file').length }
})
</script>

<template>
  <div>
    <header class="flex flex-wrap items-end gap-3">
      <h1 class="text-[clamp(36px,4.2vw,56px)] font-semibold leading-none tracking-tight">
        {{ t('a.local') }}<sup class="num ml-1.5 align-super text-[0.34em] font-medium tracking-normal text-ink-3">{{ data ? counts.files : '' }}</sup>
      </h1>
      <button class="icon-btn mb-0.5" :aria-label="t('refresh')" @click="load"><RefreshCw :size="18" :class="loading ? 'animate-spin' : ''" /></button>
    </header>

    <!-- breadcrumbs -->
    <nav class="no-scrollbar mt-6 flex items-center gap-1 overflow-x-auto" aria-label="path">
      <button
        class="num h-9 shrink-0 rounded-full px-3.5 text-[13px] font-medium transition-colors"
        :class="crumbs.length ? 'text-ink-2 hover:bg-ink/6 hover:text-ink' : 'bg-ink text-paper'"
        @click="go('')"
      >
        {{ t('l.root') }}
      </button>
      <template v-for="(c, i) in crumbs" :key="c.path">
        <ChevronRight :size="15" class="shrink-0 text-ink-3" />
        <button
          class="h-9 shrink-0 rounded-full px-3.5 text-[13px] font-medium transition-colors"
          :class="i === crumbs.length - 1 ? 'bg-ink text-paper' : 'text-ink-2 hover:bg-ink/6 hover:text-ink'"
          @click="go(c.path)"
        >
          {{ c.name }}
        </button>
      </template>
    </nav>

    <p v-if="data?.truncated" class="mt-3 text-[13px] text-warn">{{ t('l.truncated') }}</p>
    <p v-if="error" class="mt-6 rounded-2xl bg-bad/10 px-4 py-3 text-sm text-bad">{{ error }}</p>

    <!-- the wall -->
    <div class="mt-5 grid grid-cols-2 gap-2.5 sm:grid-cols-3 lg:grid-cols-4 xl:grid-cols-5">
      <button
        v-if="path"
        class="flex min-h-[148px] flex-col justify-between rounded-[22px] border border-dashed border-line-2 p-4 text-left text-ink-2 transition-colors hover:border-ink/40 hover:text-ink"
        @click="go(data?.parent ?? '')"
      >
        <CornerLeftUp :size="22" />
        <span class="text-[14px] font-medium">{{ t('l.up') }}</span>
      </button>

      <div
        v-for="(it, i) in data?.items ?? []"
        :key="it.path"
        class="group relative flex min-h-[148px] animate-rise cursor-pointer flex-col justify-between overflow-hidden rounded-[22px] border p-4 transition-[border-color,transform,background-color] duration-200 hover:-translate-y-0.5"
        :class="it.type === 'dir' ? 'border-transparent bg-door text-on-door' : 'border-line bg-panel hover:border-ink/25'"
        :style="{ animationDelay: `${Math.min(i, 12) * 25}ms` }"
        role="button"
        tabindex="0"
        @click="openItem(it)"
        @keydown.enter="openItem(it)"
      >
        <span
          class="num absolute right-4 top-3.5 text-[10px] tracking-widest opacity-30"
          :class="it.type === 'file' ? 'transition-opacity md:group-hover:opacity-0' : ''"
        >{{ String(i + 1).padStart(2, '0') }}</span>
        <Folder v-if="it.type === 'dir'" :size="26" class="text-signal" />
        <FileGlyph v-else :name="it.name" size="sm" />
        <div class="min-w-0">
          <p class="line-clamp-2 break-all text-[14px] font-medium leading-snug">{{ it.name }}</p>
          <p class="num mt-1 truncate text-[11px] opacity-50">
            <template v-if="it.size !== null">{{ bytes(it.size) }} · </template>{{ relative(it.ctime) }}
          </p>
        </div>
        <div v-if="it.type === 'file'" class="absolute right-2.5 top-2.5 hidden gap-1 opacity-0 transition-opacity group-hover:opacity-100 group-focus-within:opacity-100 md:flex">
          <button class="grid size-8 place-items-center rounded-full bg-paper text-ink shadow ring-1 ring-line hover:bg-signal" :aria-label="t('l.share')" @click.stop="openItem(it)">
            <Share2 :size="14" />
          </button>
          <button class="grid size-8 place-items-center rounded-full bg-paper text-ink shadow ring-1 ring-line hover:bg-bad hover:text-white" :aria-label="t('delete')" @click.stop="remove(it)">
            <Trash2 :size="14" />
          </button>
        </div>
      </div>
    </div>

    <div v-if="data && !data.items.length" class="grid place-items-center py-20 text-center">
      <span class="select-none text-[128px] font-black leading-none text-transparent [-webkit-text-stroke:1.5px_var(--line-2)]">0</span>
      <p class="num mt-1 text-sm text-ink-3">FileCodeBox/data/local/{{ path }}</p>
    </div>
    <div v-if="!data && loading" class="mt-5 grid grid-cols-2 gap-2.5 sm:grid-cols-3 lg:grid-cols-4 xl:grid-cols-5">
      <span v-for="i in 8" :key="i" class="h-[148px] animate-pulse rounded-[22px] bg-sunk" />
    </div>

    <!-- share sheet -->
    <SideSheet v-model="sheet" width="w-[min(440px,100vw)]">
      <div v-if="target" class="flex flex-1 flex-col overflow-y-auto px-6 pb-8 pt-6 sm:px-8">
        <FileGlyph :name="target.name" size="lg" />
        <h2 class="mt-5 break-all pr-8 text-[20px] font-semibold leading-snug tracking-tight">{{ target.name }}</h2>
        <p class="num mt-1 text-[12px] text-ink-3">{{ bytes(target.size) }} · {{ target.path }}</p>

        <template v-if="!shared">
          <div class="mt-8">
            <ExpiryPicker v-model="expire" />
          </div>
          <div class="mt-6 flex gap-2">
            <button class="btn btn-signal h-12 flex-1 text-[15px]" :disabled="busy" @click="share">
              <LoaderCircle v-if="busy" :size="17" class="animate-spin" />
              <Share2 v-else :size="17" />{{ t('l.share') }}
            </button>
            <button class="icon-btn size-12 hover:!bg-bad/10 hover:!text-bad" :aria-label="t('delete')" @click="remove(target)"><Trash2 :size="18" /></button>
          </div>
        </template>

        <div v-else class="mt-8 flex animate-rise flex-col items-start gap-5">
          <button :aria-label="t('send.copyCode')" @click="copy(shared.code)">
            <FlapText :text="shared.code" cell="h-16 w-12 rounded-xl bg-ink text-paper text-[34px]" />
          </button>
          <div class="flex flex-wrap items-center gap-4">
            <div class="rounded-[20px] bg-white p-2 ring-1 ring-black/5"><QrCode :value="pickupLink(shared.code)" :size="112" /></div>
            <div class="flex flex-col gap-2">
              <button class="btn btn-sm btn-ink justify-start" @click="copy(shared.code)"><Copy :size="15" />{{ t('send.copyCode') }}</button>
              <button class="btn btn-sm btn-line justify-start" @click="copy(pickupLink(shared.code))"><Link2 :size="15" />{{ t('send.copyLink') }}</button>
              <RouterLink :to="{ name: 'files', query: { open: String(shared.id) } }" class="btn btn-sm btn-ghost justify-start">
                <ArrowUpRight :size="15" />{{ t('a.files') }}
              </RouterLink>
            </div>
          </div>
        </div>
      </div>
    </SideSheet>
  </div>
</template>
