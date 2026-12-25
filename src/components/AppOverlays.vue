<script setup lang="ts">
import { nextTick, onBeforeUnmount, ref, watch } from 'vue'
import { CircleAlert, CircleCheck, Info, X } from '@lucide/vue'
import { closeDialog, dismiss, ui } from '@/stores/ui'
import { t } from '@/lib/i18n'

const input = ref<HTMLInputElement>()
const okBtn = ref<HTMLButtonElement>()

function onDialogKey(e: KeyboardEvent) {
  if (e.key === 'Escape' && ui.dialog.open) {
    e.preventDefault()
    closeDialog(null)
  }
}

watch(
  () => ui.dialog.open,
  async (open) => {
    if (open) {
      window.addEventListener('keydown', onDialogKey)
      await nextTick()
      if (ui.dialog.input) input.value?.select()
      else okBtn.value?.focus()
    } else {
      window.removeEventListener('keydown', onDialogKey)
    }
  },
)

onBeforeUnmount(() => window.removeEventListener('keydown', onDialogKey))

function submit() {
  closeDialog(ui.dialog.input ? ui.dialog.value.trim() || null : true)
}
</script>

<template>
  <Teleport to="body">
    <!-- toasts -->
    <div
      class="pointer-events-none fixed inset-x-0 top-[calc(0.75rem+env(safe-area-inset-top))] z-[70] flex flex-col items-center gap-2 px-3 sm:px-4 md:bottom-[calc(1.5rem+env(safe-area-inset-bottom))] md:top-auto"
      aria-live="polite"
    >
      <TransitionGroup name="toast">
        <div
          v-for="toastItem in ui.toasts"
          :key="toastItem.id"
          :role="toastItem.tone === 'bad' ? 'alert' : 'status'"
          class="pointer-events-auto flex min-h-11 max-w-[min(calc(100vw-1.5rem),440px)] items-center gap-2.5 rounded-[22px] bg-ink py-1.5 pl-3.5 pr-1.5 text-sm text-paper shadow-[var(--shadow)]"
        >
          <CircleCheck v-if="toastItem.tone === 'ok'" :size="17" class="shrink-0 text-ok" />
          <CircleAlert v-else-if="toastItem.tone === 'bad'" :size="17" class="shrink-0 text-bad" />
          <Info v-else :size="17" class="shrink-0 text-signal" />
          <span class="min-w-0 flex-1 py-1 leading-snug break-words [overflow-wrap:anywhere]">{{ toastItem.text }}</span>
          <button
            v-if="toastItem.action"
            class="h-8 shrink-0 rounded-full bg-paper/12 px-3 text-[13px] font-medium hover:bg-paper/20"
            @click="(toastItem.action.run(), dismiss(toastItem.id))"
          >
            {{ toastItem.action.label }}
          </button>
          <button
            class="grid size-8 shrink-0 place-items-center rounded-full text-paper/60 hover:text-paper"
            :aria-label="t('close')"
            @click="dismiss(toastItem.id)"
          >
            <X :size="15" />
          </button>
        </div>
      </TransitionGroup>
    </div>

    <!-- dialog -->
    <Transition name="fade">
      <div
        v-if="ui.dialog.open"
        class="fixed inset-0 z-[80] grid place-items-center bg-black/35 p-4 backdrop-blur-[3px]"
        @click.self="closeDialog(null)"
      >
        <form
          class="max-h-[calc(100dvh-2rem)] w-full max-w-[400px] animate-pop overflow-y-auto rounded-[28px] border border-line bg-paper p-6 shadow-[var(--shadow)] dark:border-line-2"
          role="alertdialog"
          aria-modal="true"
          aria-labelledby="app-dialog-title"
          @submit.prevent="submit"
        >
          <h2 id="app-dialog-title" class="text-lg font-semibold tracking-tight">{{ ui.dialog.title }}</h2>
          <p v-if="ui.dialog.body" class="mt-2 text-sm leading-relaxed text-ink-2">{{ ui.dialog.body }}</p>
          <input
            v-if="ui.dialog.input"
            ref="input"
            v-model="ui.dialog.value"
            class="field mt-4"
            :placeholder="ui.dialog.placeholder"
            maxlength="64"
          />
          <div class="mt-6 flex justify-end gap-2">
            <button type="button" class="btn btn-ghost" @click="closeDialog(null)">{{ t('cancel') }}</button>
            <button
              ref="okBtn"
              type="submit"
              class="btn"
              :class="ui.dialog.tone === 'danger' ? 'bg-bad text-white hover:brightness-110' : 'btn-ink'"
            >
              {{ ui.dialog.confirmLabel || t('confirm') }}
            </button>
          </div>
        </form>
      </div>
    </Transition>
  </Teleport>
</template>
