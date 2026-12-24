<script setup lang="ts">
import { computed, onBeforeUnmount, onMounted, ref, watch } from 'vue'
import { useRoute, useRouter } from 'vue-router'
import { Languages, LockKeyhole, Megaphone, Monitor, Moon, Sun, X } from '@lucide/vue'
import LogoMark from '@/components/LogoMark.vue'
import SiteFooter from '@/components/SiteFooter.vue'
import PickupDoor from './PickupDoor.vue'
import SendDoor from './SendDoor.vue'
import { collectDrop } from '@/lib/files'
import { sanitizeHtml } from '@/lib/browser'
import { prefs } from '@/stores/prefs'
import { session } from '@/stores/session'
import { site } from '@/stores/site'
import { t } from '@/lib/i18n'

const props = defineProps<{ initial?: 'get' | 'send' }>()
const route = useRoute()
const router = useRouter()

const active = ref<'get' | 'send'>(props.initial ?? 'get')
const pickup = ref<InstanceType<typeof PickupDoor>>()
const sender = ref<InstanceType<typeof SendDoor>>()
const dragging = ref(false)
let dragDepth = 0

const name = computed(() => site.config?.name?.split(/\s+-\s+/)[0] || 'FileCodeBox')
const showAdmin = computed(() => !!site.config?.show_admin_address || session.active)
const themeIcon = computed(() => ({ system: Monitor, light: Sun, dark: Moon })[prefs.theme])

/* ── notice ── */
const noticeKey = computed(() => `locker.notice.${hash(`${site.config?.notify_title}|${site.config?.notify_content}`)}`)
const hasNotice = computed(() => !!(site.config?.notify_title || site.config?.notify_content))
const noticeOpen = ref(false)
const noticeHtml = computed(() => sanitizeHtml(site.config?.notify_content || ''))
watch(
  () => site.config,
  () => {
    if (hasNotice.value && !localStorage.getItem(noticeKey.value)) noticeOpen.value = true
  },
  { immediate: true },
)
function closeNotice() {
  noticeOpen.value = false
  localStorage.setItem(noticeKey.value, '1')
}
function hash(s: string) {
  let h = 0
  for (let i = 0; i < s.length; i++) h = (Math.imul(31, h) + s.charCodeAt(i)) | 0
  return (h >>> 0).toString(36)
}

/* ── background (admin configurable) ── */
const background = computed(() => site.config?.background || '')

/* ── query: /#/?code=XXXXX ── */
watch(
  () => route.query.code,
  (code) => {
    if (typeof code === 'string' && code) {
      active.value = 'get'
      setTimeout(() => pickup.value?.open(code), 0)
      router.replace({ query: {} })
    }
  },
  { immediate: true },
)

/* ── global input: drag anywhere, paste anywhere, type anywhere ── */
const isField = (el: EventTarget | null) =>
  el instanceof HTMLElement && (el.isContentEditable || ['INPUT', 'TEXTAREA', 'SELECT'].includes(el.tagName))

function onDragEnter(e: DragEvent) {
  if (!e.dataTransfer?.types.includes('Files')) return
  e.preventDefault()
  dragDepth++
  dragging.value = true
  active.value = 'send'
}
function onDragOver(e: DragEvent) {
  if (e.dataTransfer?.types.includes('Files')) e.preventDefault()
}
function onDragLeave() {
  dragDepth = Math.max(0, dragDepth - 1)
  if (!dragDepth) dragging.value = false
}
async function onDrop(e: DragEvent) {
  if (!e.dataTransfer?.types.includes('Files')) return
  e.preventDefault()
  dragDepth = 0
  dragging.value = false
  const items = await collectDrop(e.dataTransfer)
  if (items.length) sender.value?.stage(items)
}

function onPaste(e: ClipboardEvent) {
  if (isField(e.target)) return
  const files = Array.from(e.clipboardData?.files || [])
  if (files.length) {
    e.preventDefault()
    active.value = 'send'
    sender.value?.stage(files.map((f) => ({ file: f, path: f.name || `paste-${Date.now()}.png` })))
    return
  }
  const text = e.clipboardData?.getData('text') || ''
  if (!text.trim()) return
  e.preventDefault()
  const link = /[?&]code=([^&#\s]+)/.exec(text)
  // 像取件码就去取件，否则作为文本寄出
  if (link || /^\s*[A-Za-z0-9]{4,12}\s*$/.test(text)) {
    active.value = 'get'
    pickup.value?.open(link ? decodeURIComponent(link[1]) : text.trim())
  } else {
    active.value = 'send'
    sender.value?.stageText(text)
  }
}

function onKey(e: KeyboardEvent) {
  if (e.metaKey || e.ctrlKey || e.altKey || isField(e.target)) return
  if (/^[a-zA-Z0-9]$/.test(e.key)) {
    active.value = 'get'
    e.preventDefault()
    pickup.value?.focusWith(e.key)
  }
}

onMounted(() => {
  window.addEventListener('dragenter', onDragEnter)
  window.addEventListener('dragover', onDragOver)
  window.addEventListener('dragleave', onDragLeave)
  window.addEventListener('drop', onDrop)
  window.addEventListener('paste', onPaste)
  window.addEventListener('keydown', onKey)
})
onBeforeUnmount(() => {
  window.removeEventListener('dragenter', onDragEnter)
  window.removeEventListener('dragover', onDragOver)
  window.removeEventListener('dragleave', onDragLeave)
  window.removeEventListener('drop', onDrop)
  window.removeEventListener('paste', onPaste)
  window.removeEventListener('keydown', onKey)
})

</script>

<template>
  <div class="relative flex min-h-dvh flex-col">
    <template v-if="background">
      <div class="fixed inset-0 -z-20 bg-cover bg-center" :style="{ backgroundImage: `url('${background}')` }" />
      <div class="fixed inset-0 -z-10 bg-paper" :style="{ opacity: site.opacity }" />
    </template>

    <!-- header -->
    <header class="relative z-20 flex h-16 shrink-0 items-center gap-1 px-4 sm:px-6">
      <RouterLink to="/" class="mr-auto flex min-w-0 items-center gap-2.5 rounded-lg">
        <LogoMark :size="30" />
        <span class="truncate text-[15px] font-semibold tracking-tight">{{ name }}</span>
      </RouterLink>

      <div v-if="hasNotice" class="relative">
        <button class="icon-btn tip tip-b" :data-tip="site.config?.notify_title" :aria-label="site.config?.notify_title" @click="noticeOpen = !noticeOpen">
          <Megaphone :size="18" />
        </button>
        <Transition name="pop">
          <div
            v-if="noticeOpen"
            class="absolute right-0 top-12 z-30 w-[min(360px,calc(100vw-2rem))] origin-top-right rounded-3xl border border-line bg-panel p-5 shadow-[var(--shadow)]"
          >
            <div class="flex items-start gap-3">
              <span class="mt-0.5 grid size-8 shrink-0 place-items-center rounded-full bg-signal text-on-signal"><Megaphone :size="15" /></span>
              <div class="min-w-0 flex-1">
                <p class="font-semibold tracking-tight">{{ site.config?.notify_title }}</p>
                <div class="notice mt-1.5 text-sm leading-relaxed text-ink-2" v-html="noticeHtml" />
              </div>
              <button class="icon-btn -mr-2 -mt-2 size-8" :aria-label="t('close')" @click="closeNotice"><X :size="16" /></button>
            </div>
          </div>
        </Transition>
      </div>

      <button class="icon-btn tip tip-b" :data-tip="t('lang')" :aria-label="t('lang')" @click="prefs.toggleLang()">
        <Languages :size="18" />
      </button>
      <button class="icon-btn tip tip-b" :data-tip="t(`theme.${prefs.theme}`)" :aria-label="t(`theme.${prefs.theme}`)" @click="prefs.cycleTheme()">
        <component :is="themeIcon" :size="18" />
      </button>
      <RouterLink v-if="showAdmin" to="/admin" class="icon-btn tip tip-b" :data-tip="t('nav.admin')" :aria-label="t('nav.admin')">
        <LockKeyhole :size="18" />
      </RouterLink>
    </header>

    <!-- doors -->
    <main class="flex flex-1 gap-3 px-3 pb-3 sm:px-4">
      <PickupDoor
        ref="pickup"
        class="min-h-[calc(100dvh-10.5rem)] flex-1 basis-0 transition-[flex-grow] duration-500 ease-[var(--ease-snap)] md:min-h-[600px]"
        :class="[active === 'get' ? 'md:grow-[1.25]' : 'md:grow', active !== 'get' && 'max-md:hidden']"
        @engage="active = 'get'"
      />
      <SendDoor
        ref="sender"
        :dragging="dragging"
        class="min-h-[calc(100dvh-10.5rem)] flex-1 basis-0 transition-[flex-grow] duration-500 ease-[var(--ease-snap)] md:min-h-[600px]"
        :class="[active === 'send' ? 'md:grow-[1.25]' : 'md:grow', active !== 'send' && 'max-md:hidden']"
        @engage="active = 'send'"
      />
    </main>

    <!-- footer：默认官方仓库，后台可配置 -->
    <SiteFooter class="px-6 pb-4 pt-1 max-md:pb-24" />

    <!-- mobile door switch -->
    <nav class="fixed inset-x-0 bottom-4 z-30 flex justify-center md:hidden">
      <div class="relative flex rounded-full border border-line bg-panel/90 p-1 shadow-[var(--shadow)] backdrop-blur">
        <span
          class="absolute inset-y-1 left-1 w-[calc(50%-4px)] rounded-full bg-ink transition-transform duration-300 ease-[var(--ease-snap)]"
          :class="active === 'send' ? 'translate-x-full' : ''"
        />
        <button
          v-for="d in (['get', 'send'] as const)"
          :key="d"
          class="relative z-10 h-11 w-28 rounded-full text-sm font-semibold transition-colors"
          :class="active === d ? 'text-paper' : 'text-ink-2'"
          @click="active = d"
        >
          {{ t(d === 'get' ? 'nav.get' : 'nav.send') }}
        </button>
      </div>
    </nav>
  </div>
</template>

<style scoped>
.notice :deep(a) {
  color: var(--ink);
  text-decoration: underline;
  text-decoration-color: var(--signal);
  text-underline-offset: 3px;
}
</style>
