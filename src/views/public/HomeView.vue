<script setup lang="ts">
import { computed, onBeforeUnmount, onMounted, ref, watch } from 'vue'
import { useRoute, useRouter } from 'vue-router'
import { Inbox, Languages, LockKeyhole, Megaphone, Monitor, Moon, Sun, X } from '@lucide/vue'
import LogoMark from '@/components/LogoMark.vue'
import SiteFooter from '@/components/SiteFooter.vue'
import PickupDoor from './PickupDoor.vue'
import SendDoor from './SendDoor.vue'
import { collectDrop } from '@/lib/files'
import { sanitizeHtml } from '@/lib/browser'
import { consumeSharedTarget } from '@/lib/shareTarget'
import { prefs } from '@/stores/prefs'
import { session } from '@/stores/session'
import { site } from '@/stores/site'
import { toast } from '@/stores/ui'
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
const noticeUnread = ref(false)
const noticeHtml = computed(() => sanitizeHtml(site.config?.notify_content || ''))
watch(
  [() => site.config, noticeKey],
  () => {
    const unread = hasNotice.value && !localStorage.getItem(noticeKey.value)
    noticeUnread.value = unread
    if (unread) noticeOpen.value = true
  },
  { immediate: true },
)
function closeNotice() {
  noticeOpen.value = false
  noticeUnread.value = false
  localStorage.setItem(noticeKey.value, '1')
}
function hash(s: string) {
  let h = 0
  for (let i = 0; i < s.length; i++) h = (Math.imul(31, h) + s.charCodeAt(i)) | 0
  return (h >>> 0).toString(36)
}

/* ── background (admin configurable) ── */
const background = computed(() => site.config?.background || '')

/* ── query: /#/?code=XXXXX or /#/send?shared=1 ── */
watch(
  () => [route.query.code, route.query.k],
  ([code, k]) => {
    if (typeof code === 'string' && code) {
      const key = typeof k === 'string' && k ? k : undefined
      active.value = 'get'
      setTimeout(() => pickup.value?.open(code, key), 0)
      router.replace({ query: {} })
    }
  },
  { immediate: true },
)

watch(
  () => route.query.shared,
  async (shared) => {
    if (shared !== '1') return
    const data = await consumeSharedTarget()
    router.replace({ name: 'send', query: {} })
    if (!data) return
    active.value = 'send'
    setTimeout(() => {
      if (data.files.length) {
        sender.value?.stage(data.files.map((f) => ({ file: f, path: f.name })))
      } else if (data.text) {
        sender.value?.stageText(data.text)
      }
      toast(t('pwa.shared'), 'ok')
    }, 0)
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
  const keyMatch = /[?&]k=([^&#\s]+)/.exec(text)
  // 像取件码就去取件，否则作为文本寄出
  if (link || /^\s*[A-Za-z0-9]{4,12}\s*$/.test(text)) {
    active.value = 'get'
    pickup.value?.open(
      link ? decodeURIComponent(link[1]) : text.trim(),
      keyMatch ? decodeURIComponent(keyMatch[1]) : undefined,
    )
  } else {
    active.value = 'send'
    sender.value?.stageText(text)
  }
}

function onKey(e: KeyboardEvent) {
  if (e.key === 'Escape' && noticeOpen.value) {
    e.preventDefault()
    closeNotice()
    return
  }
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
  <div class="relative flex min-h-dvh flex-col overflow-x-clip">
    <template v-if="background">
      <div class="fixed inset-0 -z-20 bg-cover bg-center" :style="{ backgroundImage: `url('${background}')` }" />
      <div class="fixed inset-0 -z-10 bg-paper" :style="{ opacity: site.opacity }" />
    </template>

    <!-- header -->
    <header class="relative z-20 flex min-h-16 shrink-0 items-center gap-1 px-4 pt-[env(safe-area-inset-top)] sm:px-6">
      <RouterLink to="/" class="mr-auto flex min-w-0 items-center gap-2.5 rounded-lg">
        <LogoMark :size="30" />
        <span class="truncate text-[15px] font-semibold tracking-tight">{{ name }}</span>
      </RouterLink>

      <div v-if="hasNotice" class="relative">
        <button
          class="icon-btn tip tip-b relative"
          :class="noticeOpen ? 'bg-ink/8 text-ink' : ''"
          :data-tip="noticeOpen ? '' : (site.config?.notify_title || t('notice'))"
          :aria-label="site.config?.notify_title || t('notice')"
          :aria-expanded="noticeOpen"
          @click="noticeOpen ? closeNotice() : (noticeOpen = true)"
        >
          <Megaphone :size="18" />
          <span
            v-if="noticeUnread && !noticeOpen"
            class="absolute right-2 top-2 size-2 rounded-full bg-signal ring-2 ring-paper"
            aria-hidden="true"
          />
        </button>
      </div>

      <RouterLink to="/collect" class="icon-btn tip tip-b" :data-tip="t('col.nav')" :aria-label="t('col.nav')">
        <Inbox :size="18" />
      </RouterLink>
      <button class="icon-btn tip tip-b" :data-tip="t('lang')" :aria-label="t('lang')" @click="prefs.toggleLang()">
        <Languages :size="18" />
      </button>
      <button
        class="icon-btn tip tip-b"
        :class="!showAdmin ? 'tip-r' : ''"
        :data-tip="t(`theme.${prefs.theme}`)"
        :aria-label="t(`theme.${prefs.theme}`)"
        @click="prefs.cycleTheme()"
      >
        <component :is="themeIcon" :size="18" />
      </button>
      <RouterLink v-if="showAdmin" to="/admin" class="icon-btn tip tip-b tip-r" :data-tip="t('nav.admin')" :aria-label="t('nav.admin')">
        <LockKeyhole :size="18" />
      </RouterLink>
    </header>

    <Teleport to="body">
      <Transition name="fade">
        <div
          v-if="hasNotice && noticeOpen"
          class="fixed inset-0 z-40 bg-black/25 backdrop-blur-[2px] sm:bg-transparent sm:backdrop-blur-none"
          @click="closeNotice"
        />
      </Transition>
      <Transition name="pop">
        <div
          v-if="hasNotice && noticeOpen"
          class="fixed inset-x-3 top-[calc(4.25rem+env(safe-area-inset-top))] z-50 mx-auto flex max-h-[min(70dvh,480px)] max-w-[440px] origin-top flex-col overflow-hidden rounded-[26px] border border-line bg-panel shadow-[var(--shadow)] dark:border-line-2 sm:left-auto sm:right-6 sm:mx-0 sm:w-[380px] sm:origin-top-right"
          role="dialog"
          :aria-label="site.config?.notify_title || t('notice')"
        >
          <div class="flex shrink-0 items-start gap-3 px-5 pb-2 pt-5">
            <span class="mt-0.5 grid size-8 shrink-0 place-items-center rounded-full bg-signal text-on-signal"><Megaphone :size="15" /></span>
            <p class="min-w-0 flex-1 pt-1 font-semibold leading-snug tracking-tight">{{ site.config?.notify_title || t('notice') }}</p>
            <button class="icon-btn -mr-2 -mt-1.5 size-9" :aria-label="t('close')" @click="closeNotice"><X :size="16" /></button>
          </div>
          <div v-if="noticeHtml" class="overflow-y-auto overscroll-contain px-5 pb-5 pt-1">
            <div class="notice text-sm leading-relaxed text-ink-2 break-words [overflow-wrap:anywhere]" v-html="noticeHtml" />
          </div>
        </div>
      </Transition>
    </Teleport>

    <!-- doors -->
    <main class="flex flex-1 gap-3 px-3 pb-2 sm:px-4 sm:pb-3">
      <PickupDoor
        ref="pickup"
        class="min-h-[calc(100dvh-13rem-env(safe-area-inset-top)-env(safe-area-inset-bottom))] flex-1 basis-0 transition-[flex-grow] duration-500 ease-[var(--ease-snap)] md:min-h-[600px]"
        :class="[active === 'get' ? 'md:grow-[1.25]' : 'md:grow', active !== 'get' && 'max-md:hidden']"
        @engage="active = 'get'"
      />
      <SendDoor
        ref="sender"
        :dragging="dragging"
        class="min-h-[calc(100dvh-13rem-env(safe-area-inset-top)-env(safe-area-inset-bottom))] flex-1 basis-0 transition-[flex-grow] duration-500 ease-[var(--ease-snap)] md:min-h-[600px]"
        :class="[active === 'send' ? 'md:grow-[1.25]' : 'md:grow', active !== 'send' && 'max-md:hidden']"
        @engage="active = 'send'"
      />
    </main>

    <!-- footer：默认官方仓库，后台可配置 -->
    <SiteFooter class="px-4 pb-4 pt-1 max-md:pb-[calc(5.5rem+env(safe-area-inset-bottom))] sm:px-6" />

    <!-- mobile door switch -->
    <nav class="pointer-events-none fixed inset-x-0 bottom-[calc(1rem+env(safe-area-inset-bottom))] z-30 flex justify-center md:hidden" :aria-label="t('nav.switch')">
      <div class="pointer-events-auto relative flex rounded-full border border-line-2 bg-panel/95 p-1 shadow-[var(--shadow)] backdrop-blur-md">
        <span
          class="absolute inset-y-1 left-1 w-[calc(50%-4px)] rounded-full bg-ink transition-transform duration-300 ease-[var(--ease-snap)]"
          :class="active === 'send' ? 'translate-x-full' : ''"
        />
        <button
          v-for="d in (['get', 'send'] as const)"
          :key="d"
          :aria-pressed="active === d"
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
.notice :deep(p + p) {
  margin-top: 0.5rem;
}
.notice :deep(ul),
.notice :deep(ol) {
  margin-top: 0.5rem;
  padding-left: 1.25rem;
}
.notice :deep(ul) {
  list-style: disc;
}
.notice :deep(ol) {
  list-style: decimal;
}
.notice :deep(code) {
  border-radius: 6px;
  background: var(--sunk);
  padding: 0.1rem 0.35rem;
  font-family: var(--font-mono);
  font-size: 0.9em;
}
.notice :deep(strong) {
  color: var(--ink);
  font-weight: 600;
}
</style>
