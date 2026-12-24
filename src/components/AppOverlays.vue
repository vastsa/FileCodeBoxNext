<script setup lang="ts">
import { nextTick, ref, watch } from 'vue'
import { CircleAlert, CircleCheck, Info, X } from '@lucide/vue'
import { closeDialog, dismiss, ui } from '@/stores/ui'
import { t } from '@/lib/i18n'

const input = ref<HTMLInputElement>()
const okBtn = ref<HTMLButtonElement>()

watch(
  () => ui.dialog.open,
  async (open) => {
    if (!open) return
    await nextTick()
    if (ui.dialog.input) input.value?.select()
    else okBtn.value?.focus()
  },
)

function submit() {
  closeDialog(ui.dialog.input ? ui.dialog.value.trim() || null : true)
}
</script>

<template>
  <Teleport to="body">
    <!-- toasts -->
    <div class="pointer-events-none fixed inset-x-0 bottom-5 z-[70] flex flex-col items-center gap-2 px-4" aria-live="polite">
      <TransitionGroup name="pop">
        <div
          v-for="toastItem in ui.toasts"
          :key="toastItem.id"
          class="pointer-events-auto flex min-h-11 max-w-[min(92vw,460px)] items-center gap-2.5 rounded-full bg-ink py-1.5 pl-3.5 pr-1.5 text-sm text-paper shadow-[var(--shadow)]"
        >
          <CircleCheck v-if="toastItem.tone === 'ok'" :size="17" class="shrink-0 text-ok" />
          <CircleAlert v-else-if="toastItem.tone === 'bad'" :size="17" class="shrink-0 text-bad" />
          <Info v-else :size="17" class="shrink-0 text-signal" />
          <span class="min-w-0 flex-1 py-1">{{ toastItem.text }}</span>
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
        @keydown.esc="closeDialog(null)"
      >
        <form
          class="w-full max-w-[400px] animate-pop rounded-[28px] border border-line bg-paper p-6 shadow-[var(--shadow)]"
          role="alertdialog"
          aria-modal="true"
          @submit.prevent="submit"
        >
          <h2 class="text-lg font-semibold tracking-tight">{{ ui.dialog.title }}</h2>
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
