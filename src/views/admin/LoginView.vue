<script setup lang="ts">
import { computed, onMounted, ref } from 'vue'
import { useRoute, useRouter } from 'vue-router'
import { ArrowLeft, ArrowRight, Eye, EyeOff, Languages, LoaderCircle, Monitor, Moon, Sun } from '@lucide/vue'
import LogoMark from '@/components/LogoMark.vue'
import { admin } from '@/lib/api'
import { ApiError } from '@/lib/http'
import { prefs } from '@/stores/prefs'
import { session } from '@/stores/session'
import { site } from '@/stores/site'
import { t } from '@/lib/i18n'

const route = useRoute()
const router = useRouter()
const themeIcon = computed(() => ({ system: Monitor, light: Sun, dark: Moon })[prefs.theme])
const password = ref('')
const reveal = ref(false)
const loading = ref(false)
const error = ref('')
const shaking = ref(false)
const input = ref<HTMLInputElement>()

// 储物柜墙：一格亮起
const COLS = 9
const ROWS = 6
const lit = ref(Math.floor(Math.random() * COLS * ROWS))

async function submit() {
  if (!password.value || loading.value) return
  loading.value = true
  error.value = ''
  try {
    const res = await admin.login(password.value)
    session.set(res.token, res.expires_at)
    const next = typeof route.query.next === 'string' && route.query.next.startsWith('/') ? route.query.next : '/admin'
    router.replace(next)
  } catch (e) {
    error.value = e instanceof ApiError && e.status !== 0 ? e.message : t('err.network')
    shaking.value = false
    requestAnimationFrame(() => (shaking.value = true))
    input.value?.select()
  } finally {
    loading.value = false
  }
}

onMounted(() => input.value?.focus())
</script>

<template>
  <div class="relative grid min-h-dvh overflow-hidden bg-paper lg:grid-cols-[1.1fr_1fr]">
    <!-- the wall -->
    <div class="relative hidden overflow-hidden bg-door lg:block" aria-hidden="true">
      <div class="absolute inset-6 grid gap-2.5" :style="{ gridTemplateColumns: `repeat(${COLS}, 1fr)`, gridTemplateRows: `repeat(${ROWS}, 1fr)` }">
        <span
          v-for="i in COLS * ROWS"
          :key="i"
          class="relative rounded-[14px] border transition-colors duration-700"
          :class="i - 1 === lit ? 'border-signal bg-signal' : 'border-white/[0.07] bg-white/[0.025]'"
        >
          <span class="absolute right-2.5 top-1/2 h-5 w-1 -translate-y-1/2 rounded-full" :class="i - 1 === lit ? 'bg-door/40' : 'bg-white/10'" />
          <span class="num absolute left-2.5 top-2 text-[9px] tracking-widest" :class="i - 1 === lit ? 'text-door/60' : 'text-white/15'">
            {{ String.fromCharCode(65 + Math.floor((i - 1) / COLS)) }}{{ String(((i - 1) % COLS) + 1).padStart(2, '0') }}
          </span>
        </span>
      </div>
    </div>

    <!-- the lock -->
    <div class="relative flex flex-col px-6 pb-[calc(1.5rem+env(safe-area-inset-bottom))] pt-[calc(1.5rem+env(safe-area-inset-top))] sm:px-12">
      <div class="flex items-center justify-between gap-2">
        <RouterLink to="/" class="icon-btn -ml-2" :aria-label="t('a.site')"><ArrowLeft :size="20" /></RouterLink>
        <div class="flex items-center gap-1">
          <button type="button" class="icon-btn size-9" :aria-label="t('lang')" @click="prefs.toggleLang()"><Languages :size="18" /></button>
          <button type="button" class="icon-btn -mr-2 size-9" :aria-label="t(`theme.${prefs.theme}`)" @click="prefs.cycleTheme()"><component :is="themeIcon" :size="18" /></button>
        </div>
      </div>

      <form class="m-auto w-full max-w-[360px] py-10 sm:py-16" @submit.prevent="submit">
        <LogoMark :size="52" />
        <h1 class="mt-8 text-[34px] font-semibold leading-tight tracking-tight">
          {{ site.config?.name?.split(/\s+-\s+/)[0] || 'FileCodeBox' }}
        </h1>

        <label class="mt-10 block" :class="shaking ? 'animate-shake' : ''" @animationend="shaking = false">
          <span class="sr-only">{{ t('a.password') }}</span>
          <span class="relative block">
            <input
              ref="input"
              v-model="password"
              :type="reveal ? 'text' : 'password'"
              autocomplete="current-password"
              :placeholder="t('a.password')"
              class="field h-14 rounded-2xl pr-[104px] text-base"
              :class="error ? '!border-bad' : ''"
              :aria-invalid="!!error"
            />
            <button
              type="button"
              class="icon-btn absolute right-[54px] top-1/2 size-9 -translate-y-1/2"
              :aria-label="reveal ? 'hide' : 'show'"
              @click="reveal = !reveal"
            >
              <EyeOff v-if="reveal" :size="17" /><Eye v-else :size="17" />
            </button>
            <button
              type="submit"
              class="absolute right-1.5 top-1/2 grid size-11 -translate-y-1/2 place-items-center rounded-xl bg-signal text-on-signal transition active:scale-95 disabled:bg-ink/8 disabled:text-ink-3"
              :disabled="!password || loading"
              :aria-label="t('a.enter')"
            >
              <LoaderCircle v-if="loading" :size="19" class="animate-spin" />
              <ArrowRight v-else :size="20" stroke-width="2.25" />
            </button>
          </span>
        </label>
        <p class="mt-3 min-h-5 text-sm leading-snug text-bad" role="alert">{{ error }}</p>
      </form>

      <p v-if="site.version" class="num text-[11px] text-ink-3">v{{ site.version }}</p>
    </div>
  </div>
</template>
