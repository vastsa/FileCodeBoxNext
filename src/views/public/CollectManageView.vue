<script setup lang="ts">
import { computed, onBeforeUnmount, onMounted, ref } from 'vue'
import { useRoute, useRouter } from 'vue-router'
import { ArrowLeft, Copy, Download, Eye, Link2, LoaderCircle, LockKeyhole, LockOpen, QrCode as QrIcon, RefreshCw, Trash2 } from '@lucide/vue'
import LogoMark from '@/components/LogoMark.vue'
import FileGlyph from '@/components/FileGlyph.vue'
import FilePreview from '@/components/FilePreview.vue'
import QrCode from '@/components/QrCode.vue'
import SideSheet from '@/components/SideSheet.vue'
import { collect, type CollectManageDetail, type CollectSubmission } from '@/lib/api'
import { ApiError } from '@/lib/http'
import { absApi, copyText, dropLink } from '@/lib/browser'
import { bytes, parseDate, relative } from '@/lib/format'
import { decodeTextBlob, isTextPreviewKind, MAX_MANUAL_BLOB, previewKindOf, type PreviewKind } from '@/lib/preview'
import { history } from '@/stores/history'
import { confirmDialog, toast } from '@/stores/ui'
import { t } from '@/lib/i18n'

const route = useRoute()
const router = useRouter()
const token = computed(() => String(route.params.token || '').trim())

const detail = ref<CollectManageDetail | null>(null)
const loading = ref(true)
const loadError = ref('')
const busy = ref(false)
const qrOpen = ref(false)

const previewItem = ref<{ id: number; name: string; kind: PreviewKind; url?: string; text?: string; truncated?: boolean; downloadUrl?: string } | null>(null)
const previewLoadingId = ref<number | null>(null)

const publicUrl = computed(() => (detail.value ? dropLink(detail.value.drop_code) : ''))

async function load() {
  loading.value = true
  loadError.value = ''
  try {
    detail.value = await collect.manageInfo(token.value)
  } catch (e) {
    loadError.value = e instanceof ApiError ? e.message : t('col.invalidToken')
  } finally {
    loading.value = false
  }
}

async function toggleClosed() {
  if (!detail.value || busy.value) return
  busy.value = true
  try {
    const res = await collect.manageToggle(token.value)
    detail.value.is_closed = res.is_closed
  } catch (e) {
    toast(e instanceof ApiError ? e.message : t('err.generic'), 'bad')
  } finally {
    busy.value = false
  }
}

async function destroyBox() {
  if (!detail.value || busy.value) return
  const ok = await confirmDialog({
    title: t('col.confirmDestroy'),
    tone: 'danger',
    confirmLabel: t('col.destroyBox'),
  })
  if (!ok) return
  busy.value = true
  try {
    await collect.manageDelete(token.value)
    history.removeBox(detail.value.drop_code)
    toast(t('deleted'), 'ok')
    router.replace({ name: 'collect' })
  } catch (e) {
    toast(e instanceof ApiError ? e.message : t('err.generic'), 'bad')
  } finally {
    busy.value = false
  }
}

function clearPreview() {
  if (previewItem.value?.url) URL.revokeObjectURL(previewItem.value.url)
  previewItem.value = null
}

async function openPreview(sub: CollectSubmission) {
  if (previewItem.value?.id === sub.id) {
    clearPreview()
    return
  }
  clearPreview()
  if (sub.kind === 'text') {
    previewItem.value = { id: sub.id, name: `${sub.name}.txt`, kind: 'text', text: sub.text || '' }
    return
  }
  if (!sub.download_url) return
  const kind = previewKindOf(sub.name)
  if (!kind || sub.size > MAX_MANUAL_BLOB) {
    window.location.href = absApi(sub.download_url)
    return
  }
  previewLoadingId.value = sub.id
  try {
    const res = await fetch(absApi(sub.download_url))
    if (!res.ok) throw new Error('preview failed')
    const blob = await res.blob()
    if (isTextPreviewKind(kind)) {
      const decoded = await decodeTextBlob(blob)
      previewItem.value = { id: sub.id, name: sub.name, kind, text: decoded.text, truncated: decoded.truncated, downloadUrl: absApi(sub.download_url) }
    } else {
      previewItem.value = { id: sub.id, name: sub.name, kind, url: URL.createObjectURL(blob), downloadUrl: absApi(sub.download_url) }
    }
  } catch {
    toast(t('pv.failed'), 'bad')
  } finally {
    previewLoadingId.value = null
  }
}

async function copy(val: string) {
  if (await copyText(val)) toast(t('copied'), 'ok')
}

onMounted(load)
onBeforeUnmount(clearPreview)
</script>

<template>
  <div class="min-h-dvh bg-paper px-4 pb-16 pt-[max(1rem,env(safe-area-inset-top))] sm:px-6">
    <div class="mx-auto max-w-[880px]">
      <header class="mb-6 flex items-center justify-between gap-3">
        <RouterLink to="/collect" class="inline-flex h-10 items-center gap-2 rounded-full border border-line bg-panel px-4 text-[13px] font-medium text-ink-2 transition-colors hover:border-line-2 hover:text-ink">
          <ArrowLeft :size="15" />{{ t('col.nav') }}
        </RouterLink>
        <LogoMark :size="26" />
      </header>

      <div v-if="loading" class="grid place-items-center rounded-[30px] border border-line bg-panel py-20">
        <LoaderCircle :size="24" class="animate-spin text-ink-3" />
      </div>

      <div v-else-if="loadError || !detail" class="flex flex-col items-center gap-3 rounded-[30px] border border-line bg-panel py-16 text-center">
        <p class="text-base font-semibold text-bad">{{ loadError || t('col.invalidToken') }}</p>
        <RouterLink to="/collect" class="btn btn-line btn-sm">{{ t('col.title') }}</RouterLink>
      </div>

      <template v-else>
        <section class="rounded-[30px] border border-line bg-panel p-5 shadow-[var(--shadow)] sm:p-7">
          <div class="flex flex-wrap items-start justify-between gap-4">
            <div class="min-w-0">
              <div class="flex flex-wrap items-center gap-2">
                <span class="num text-[12px] font-semibold tracking-[0.18em] text-ink-3">{{ detail.drop_code }}</span>
                <span
                  class="inline-flex h-6 items-center rounded-full px-2.5 text-[11px] font-semibold"
                  :class="detail.is_closed ? 'bg-sunk text-ink-2' : 'bg-ok/15 text-ok'"
                >
                  {{ detail.is_closed ? t('col.statusClosed') : t('col.open') }}
                </span>
              </div>
              <h1 class="mt-2 break-words text-[clamp(24px,3.8vw,32px)] font-bold leading-tight tracking-tight">{{ detail.title }}</h1>
              <p class="num mt-1.5 text-[13px] text-ink-3">
                {{ detail.submitted_count }} / {{ detail.max_files }} · {{ bytes(detail.total_size) }}
              </p>
            </div>

            <div class="flex flex-wrap gap-2">
              <button class="btn btn-line btn-sm" @click="copy(publicUrl)"><Link2 :size="14" />{{ t('col.copyDropLink') }}</button>
              <button class="btn btn-line btn-sm" :aria-label="t('f.qr')" @click="qrOpen = true"><QrIcon :size="14" /></button>
              <button class="btn btn-line btn-sm" :aria-label="t('refresh')" @click="load"><RefreshCw :size="14" /></button>
            </div>
          </div>

          <div class="mt-5 flex flex-wrap gap-2 border-t border-line pt-4">
            <a
              v-if="detail.submissions.length"
              :href="absApi(detail.zip_url)"
              class="btn btn-signal btn-sm"
            >
              <Download :size="15" />{{ t('parcel.downloadZip') }}
            </a>
            <button class="btn btn-line btn-sm" :disabled="busy" @click="toggleClosed">
              <LockOpen v-if="detail.is_closed" :size="14" />
              <LockKeyhole v-else :size="14" />
              {{ detail.is_closed ? t('col.reopenBox') : t('col.closeBox') }}
            </button>
            <button class="btn btn-ghost btn-sm text-bad hover:bg-bad/10" :disabled="busy" @click="destroyBox">
              <Trash2 :size="14" />{{ t('col.destroyBox') }}
            </button>
          </div>
        </section>

        <!-- inline preview -->
        <div v-if="previewItem" class="mt-4 rounded-[26px] border border-line bg-door p-4 text-on-door sm:p-5">
          <div class="mb-3 flex items-center justify-between gap-3">
            <p class="truncate text-sm font-medium">{{ previewItem.name }}</p>
            <button class="btn btn-sm border border-white/15 text-on-door hover:bg-white/10" @click="clearPreview">{{ t('close') }}</button>
          </div>
          <FilePreview
            :name="previewItem.name"
            :kind="previewItem.kind"
            :url="previewItem.url"
            :text="previewItem.text"
            :truncated="previewItem.truncated"
            dark
          />
        </div>

        <!-- submissions -->
        <section class="mt-5 rounded-[26px] border border-line bg-panel px-4 py-2 sm:px-6">
          <div v-if="!detail.submissions.length" class="py-16 text-center">
            <p class="num text-[76px] font-black leading-none text-transparent [-webkit-text-stroke:1.5px_var(--line-2)]">0</p>
            <p class="mt-3 text-sm text-ink-3">{{ t('col.emptySubmissions') }}</p>
          </div>
          <ul v-else class="divide-y divide-line">
            <li v-for="sub in detail.submissions" :key="sub.id" class="flex flex-wrap items-center gap-3 py-3.5 sm:flex-nowrap">
              <FileGlyph :name="sub.kind === 'text' ? 'note.txt' : sub.name" size="sm" />
              <div class="min-w-0 flex-1">
                <p class="truncate text-sm font-semibold">{{ sub.kind === 'text' ? (sub.text || '').slice(0, 60) : sub.name }}</p>
                <p class="num mt-0.5 text-[12px] text-ink-3">
                  {{ bytes(sub.size) }} · {{ relative(parseDate(sub.created_at)) }}
                  <template v-if="sub.sender_note"> · <span class="font-sans text-ink-2">{{ sub.sender_note }}</span></template>
                </p>
              </div>
              <div class="flex shrink-0 items-center gap-1.5">
                <button
                  v-if="sub.kind === 'text' || previewKindOf(sub.name)"
                  class="btn btn-line btn-sm"
                  :disabled="previewLoadingId === sub.id"
                  @click="openPreview(sub)"
                >
                  <LoaderCircle v-if="previewLoadingId === sub.id" :size="14" class="animate-spin" />
                  <Eye v-else :size="14" />{{ t('pv.preview') }}
                </button>
                <button v-if="sub.kind === 'text'" class="icon-btn size-9" :aria-label="t('copy')" @click="copy(sub.text || '')">
                  <Copy :size="15" />
                </button>
                <a v-else-if="sub.download_url" :href="absApi(sub.download_url)" class="icon-btn size-9" :aria-label="t('download')">
                  <Download :size="15" />
                </a>
              </div>
            </li>
          </ul>
        </section>
      </template>
    </div>

    <SideSheet v-model="qrOpen" :title="t('col.shareTitle')">
      <div v-if="detail" class="flex flex-col items-center gap-4 p-6">
        <div class="rounded-[24px] bg-white p-3 shadow-sm ring-1 ring-black/5">
          <QrCode :value="publicUrl" :size="196" />
        </div>
        <p class="num text-2xl font-bold tracking-[0.18em]">{{ detail.drop_code }}</p>
        <button class="btn btn-ink w-full" @click="copy(publicUrl)"><Link2 :size="15" />{{ t('col.copyDropLink') }}</button>
      </div>
    </SideSheet>
  </div>
</template>
