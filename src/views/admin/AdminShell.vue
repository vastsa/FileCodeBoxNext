<script setup lang="ts">
import { computed, onBeforeUnmount, onMounted } from 'vue'
import { useRoute, useRouter } from 'vue-router'
import { Activity, FolderTree, HardDrive, LayoutGrid, LogOut, Monitor, Moon, Search, Settings2, Store, Sun } from '@lucide/vue'
import LogoMark from '@/components/LogoMark.vue'
import CommandPalette from './CommandPalette.vue'
import { admin } from '@/lib/api'
import { prefs } from '@/stores/prefs'
import { session } from '@/stores/session'
import { ui } from '@/stores/ui'
import { t } from '@/lib/i18n'

const route = useRoute()
const router = useRouter()

const nav = computed(() => [
  { name: 'overview', icon: LayoutGrid, label: t('a.overview') },
  { name: 'files', icon: FolderTree, label: t('a.files') },
  { name: 'local', icon: HardDrive, label: t('a.local') },
  { name: 'activity', icon: Activity, label: t('a.activity') },
  { name: 'settings', icon: Settings2, label: t('a.settings') },
])
const themeIcon = computed(() => ({ system: Monitor, light: Sun, dark: Moon })[prefs.theme])
const isMac = /Mac|iPhone|iPad/.test(navigator.platform)

async function logout() {
  await admin.logout().catch(() => undefined)
  session.clear()
  router.replace({ name: 'login' })
}

function onKey(e: KeyboardEvent) {
  if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === 'k') {
    e.preventDefault()
    ui.palette = !ui.palette
  }
}

onMounted(() => {
  window.addEventListener('keydown', onKey)
  // 会话可能在服务端被吊销（改密轮换 jwt_secret），进入后台时校验一次
  admin.verify().catch(() => undefined)
})
onBeforeUnmount(() => window.removeEventListener('keydown', onKey))
</script>

<template>
  <div class="min-h-dvh bg-paper md:pl-[76px]">
    <!-- rail -->
    <aside class="fixed inset-y-0 left-0 z-30 hidden w-[76px] flex-col items-center border-r border-line bg-paper py-4 md:flex">
      <RouterLink :to="{ name: 'overview' }" class="mb-6 rounded-xl" aria-label="FileCodeBox"><LogoMark :size="36" /></RouterLink>
      <nav class="flex flex-col gap-1.5">
        <RouterLink
          v-for="item in nav"
          :key="item.name"
          :to="{ name: item.name }"
          class="tip group relative grid size-12 place-items-center rounded-2xl transition-colors [&::after]:!bottom-auto [&::after]:!left-[calc(100%+10px)] [&::after]:!top-1/2 [&::after]:!-translate-y-1/2 [&::after]:!translate-x-0"
          :class="route.name === item.name ? 'bg-ink text-paper' : 'text-ink-2 hover:bg-ink/6 hover:text-ink'"
          :data-tip="item.label"
          :aria-label="item.label"
        >
          <component :is="item.icon" :size="20" />
          <span v-if="route.name === item.name" class="absolute -left-[14px] h-5 w-1 rounded-full bg-signal" />
        </RouterLink>
      </nav>
      <div class="mt-auto flex flex-col gap-1.5">
        <button class="icon-btn size-11" :aria-label="t('a.search')" @click="ui.palette = true"><Search :size="19" /></button>
        <button class="icon-btn size-11" :aria-label="t(`theme.${prefs.theme}`)" @click="prefs.cycleTheme()"><component :is="themeIcon" :size="19" /></button>
        <RouterLink to="/" class="icon-btn size-11" :aria-label="t('a.site')"><Store :size="19" /></RouterLink>
        <button class="icon-btn size-11 hover:!text-bad" :aria-label="t('a.logout')" @click="logout"><LogOut :size="19" /></button>
      </div>
    </aside>

    <main class="mx-auto max-w-[1480px] px-4 pb-28 pt-6 sm:px-6 md:pb-12 md:pt-5 lg:px-10">
      <div class="mb-3 hidden justify-end md:flex">
        <button
          class="flex h-10 items-center gap-2 rounded-full border border-line bg-panel pl-3.5 pr-2 text-[13px] text-ink-3 transition-colors hover:border-line-2 hover:text-ink"
          @click="ui.palette = true"
        >
          <Search :size="15" />
          <span class="pr-6">{{ t('a.search') }}</span>
          <span class="kbd">{{ isMac ? '⌘' : 'Ctrl' }}</span><span class="kbd">K</span>
        </button>
      </div>
      <RouterView v-slot="{ Component }">
        <Transition name="fade" mode="out-in">
          <component :is="Component" />
        </Transition>
      </RouterView>
    </main>

    <!-- mobile tabs -->
    <nav class="fixed inset-x-3 bottom-3 z-30 flex items-center justify-around rounded-full border border-line bg-panel/90 p-1.5 shadow-[var(--shadow)] backdrop-blur md:hidden">
      <RouterLink
        v-for="item in nav"
        :key="item.name"
        :to="{ name: item.name }"
        class="grid size-12 place-items-center rounded-full transition-colors"
        :class="route.name === item.name ? 'bg-ink text-paper' : 'text-ink-2'"
        :aria-label="item.label"
      >
        <component :is="item.icon" :size="20" />
      </RouterLink>
      <button class="grid size-12 place-items-center rounded-full text-ink-2" :aria-label="t('a.search')" @click="ui.palette = true">
        <Search :size="20" />
      </button>
    </nav>

    <CommandPalette @logout="logout" />
  </div>
</template>
