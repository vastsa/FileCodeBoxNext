<script setup lang="ts">
import { computed, ref } from 'vue'
import { ArrowLeft, ArrowRight, Copy, Inbox, Link2, LoaderCircle, LockKeyhole, ShieldCheck, Trash2 } from '@lucide/vue'
import LogoMark from '@/components/LogoMark.vue'
import QrCode from '@/components/QrCode.vue'
import ExpiryPicker from '@/components/ExpiryPicker.vue'
import { collect, type CollectBoxCreated, type Expire } from '@/lib/api'
import { ApiError } from '@/lib/http'
import { boxManageLink, copyText, dropLink } from '@/lib/browser'
import { parseDate, relative } from '@/lib/format'
import { history } from '@/stores/history'
import { limits } from '@/stores/site'
import { session } from '@/stores/session'
import { toast } from '@/stores/ui'
import { t } from '@/lib/i18n'

const title = ref('')
const description = ref('')
const maxFiles = ref(20)
const allowedExts = ref('*')
const expire = ref<Expire>({ style: 'day', value: 1 })
const creating = ref(false)
const error = ref('')
const created = ref<CollectBoxCreated | null>(null)

const locked = computed(() => !limits.value.open && !session.active)
const allowedExpireStyles = computed(() =>
  (limits.value.styles || ['day', 'hour', 'minute', 'forever']).filter((s) => s !== 'count'),
)
const createdDropUrl = computed(() => (created.value ? dropLink(created.value.drop_code) : ''))
const createdManageUrl = computed(() => (created.value ? boxManageLink(created.value.manage_token) : ''))

async function submit() {
  if (creating.value || !title.value.trim()) return
  error.value = ''
  creating.value = true
  try {
    const exts = allowedExts.value
      .split(/[\s,，]+/)
      .map((s) => s.trim())
      .filter(Boolean)
    const exp = expire.value.style === 'count' ? { style: 'day', value: 1 } : expire.value
    const res = await collect.create({
      title: title.value.trim(),
      description: description.value.trim(),
      max_files: Math.min(100, Math.max(1, Math.round(Number(maxFiles.value) || 20))),
      allowed_exts: exts.length ? exts : ['*'],
      expire_style: exp.style,
      expire_value: exp.value,
    })
    created.value = res
    history.addBox({
      drop_code: res.drop_code,
      manage_token: res.manage_token,
      title: res.title,
      at: Date.now(),
      expires_at: res.expires_at,
    })
  } catch (e) {
    error.value = e instanceof ApiError ? e.message : t('err.generic')
  } finally {
    creating.value = false
  }
}

function reset() {
  created.value = null
  title.value = ''
  description.value = ''
  maxFiles.value = 20
  allowedExts.value = '*'
  error.value = ''
}

async function copy(val: string) {
  if (await copyText(val)) toast(t('copied'), 'ok')
}
</script>

<template>
  <div class="min-h-dvh bg-paper px-4 pb-16 pt-[max(1rem,env(safe-area-inset-top))] sm:px-6">
    <div class="mx-auto max-w-[680px]">
      <header class="mb-6 flex items-center justify-between gap-3">
        <RouterLink to="/" class="inline-flex h-10 items-center gap-2 rounded-full border border-line bg-panel px-4 text-[13px] font-medium text-ink-2 transition-colors hover:border-line-2 hover:text-ink">
          <ArrowLeft :size="15" />{{ t('col.back') }}
        </RouterLink>
        <RouterLink to="/" class="flex items-center gap-2">
          <LogoMark :size="26" />
        </RouterLink>
      </header>

      <div class="rounded-[30px] border border-line bg-panel p-5 shadow-[var(--shadow)] sm:p-8">
        <div class="mb-6">
          <p class="num text-[11px] font-semibold tracking-[0.2em] text-ink-3">C—03</p>
          <h1 class="mt-1.5 text-[clamp(26px,4vw,34px)] font-bold leading-tight tracking-tight">{{ t('col.title') }}</h1>
        </div>

        <!-- locked -->
        <div v-if="locked" class="flex flex-col items-center gap-4 py-10 text-center">
          <span class="grid size-20 place-items-center rounded-full bg-sunk"><LockKeyhole :size="30" class="text-ink-2" /></span>
          <p class="text-ink-2">{{ t('send.locked') }}</p>
          <RouterLink :to="{ name: 'login', query: { next: '/collect' } }" class="btn btn-ink">{{ t('send.login') }}</RouterLink>
        </div>

        <!-- created receipt -->
        <div v-else-if="created" class="space-y-5 animate-rise">
          <div class="rounded-[24px] border border-line bg-paper p-5">
            <p class="text-[12px] font-semibold tracking-wide text-ink-3">{{ t('col.shareTitle') }}</p>
            <div class="mt-4 flex flex-wrap items-center gap-5">
              <div class="rounded-2xl bg-white p-2 shadow-sm ring-1 ring-black/5">
                <QrCode :value="createdDropUrl" :size="112" />
              </div>
              <div class="min-w-0 flex-1 space-y-3">
                <p class="num text-3xl font-bold tracking-[0.16em]">{{ created.drop_code }}</p>
                <div class="flex flex-wrap gap-2">
                  <button class="btn btn-ink btn-sm" @click="copy(createdDropUrl)"><Link2 :size="14" />{{ t('col.copyDropLink') }}</button>
                  <button class="btn btn-line btn-sm" @click="copy(created.drop_code)"><Copy :size="14" />{{ t('col.copyDropCode') }}</button>
                </div>
              </div>
            </div>
          </div>

          <div class="rounded-[24px] bg-door p-5 text-on-door">
            <div class="flex items-center gap-2">
              <ShieldCheck :size="16" class="shrink-0 text-signal" />
              <p class="text-[13px] font-semibold">{{ t('col.ownerTitle') }}</p>
            </div>
            <div class="mt-4 flex flex-wrap gap-2">
              <RouterLink :to="{ name: 'box', params: { token: created.manage_token } }" class="btn btn-signal btn-sm">
                {{ t('col.openManage') }}<ArrowRight :size="14" />
              </RouterLink>
              <button class="btn btn-sm border border-white/15 text-on-door hover:bg-white/10" @click="copy(createdManageUrl)">
                <Copy :size="14" />{{ t('col.copyManageLink') }}
              </button>
            </div>
          </div>

          <button class="btn btn-ghost w-full" @click="reset">{{ t('col.createAnother') }}</button>
        </div>

        <!-- create form -->
        <form v-else class="space-y-4" @submit.prevent="submit">
          <div class="space-y-1.5">
            <label for="box-title" class="text-[13px] font-semibold text-ink-2">{{ t('col.name') }}</label>
            <input id="box-title" v-model="title" required maxlength="120" class="field" :placeholder="t('col.namePlaceholder')" />
          </div>

          <div class="space-y-1.5">
            <label for="box-desc" class="text-[13px] font-semibold text-ink-2">{{ t('col.desc') }}</label>
            <textarea id="box-desc" v-model="description" rows="2" maxlength="2000" class="field resize-y py-3" :placeholder="t('col.descPlaceholder')" />
          </div>

          <div class="grid gap-3 sm:grid-cols-2">
            <div class="space-y-1.5">
              <label for="box-max" class="text-[13px] font-semibold text-ink-2">{{ t('col.maxFiles') }}</label>
              <input id="box-max" v-model.number="maxFiles" type="number" min="1" max="100" class="field num" />
            </div>
            <div class="space-y-1.5">
              <label for="box-ext" class="text-[13px] font-semibold text-ink-2">{{ t('col.allowedExts') }}</label>
              <input id="box-ext" v-model="allowedExts" class="field font-mono text-[14px]" placeholder="*" />
            </div>
          </div>

          <div class="rounded-[20px] border border-line bg-paper/60 p-3.5">
            <ExpiryPicker v-model="expire" :allowed="allowedExpireStyles">
              <template #action>
                <button type="submit" class="btn btn-signal h-12 w-full whitespace-nowrap px-4 text-[14px]" :disabled="creating || !title.trim()">
                  <LoaderCircle v-if="creating" :size="16" class="shrink-0 animate-spin" />
                  <Inbox v-else :size="16" class="shrink-0" />
                  <span>{{ t('col.create') }}</span>
                </button>
              </template>
            </ExpiryPicker>
          </div>

          <p v-if="error" class="text-sm text-bad" role="alert">{{ error }}</p>
        </form>
      </div>

      <!-- recent boxes created on this device -->
      <section v-if="history.boxes.length" class="mt-6">
        <h2 class="mb-3 px-1 text-[12px] font-semibold tracking-wider text-ink-3">{{ t('col.recent') }}</h2>
        <ul class="space-y-2">
          <li
            v-for="item in history.boxes"
            :key="item.drop_code"
            class="flex items-center gap-3 rounded-[20px] border border-line bg-panel p-3.5"
          >
            <span class="grid size-10 shrink-0 place-items-center rounded-xl bg-sunk text-ink-2"><Inbox :size="18" /></span>
            <div class="min-w-0 flex-1">
              <p class="truncate text-sm font-semibold">{{ item.title }}</p>
              <p class="num text-[12px] text-ink-3">{{ item.drop_code }} · {{ relative(parseDate(new Date(item.at).toISOString())) }}</p>
            </div>
            <RouterLink :to="{ name: 'box', params: { token: item.manage_token } }" class="btn btn-line btn-sm shrink-0">
              {{ t('col.openManage') }}
            </RouterLink>
            <button class="icon-btn size-8 hover:!text-bad" :aria-label="t('delete')" @click="history.removeBox(item.drop_code)">
              <Trash2 :size="14" />
            </button>
          </li>
        </ul>
      </section>
    </div>
  </div>
</template>
