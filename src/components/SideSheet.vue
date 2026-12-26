<script setup lang="ts">
import { onBeforeUnmount, watch } from 'vue'
import { X } from '@lucide/vue'
import { t } from '@/lib/i18n'

const open = defineModel<boolean>({ required: true })
withDefaults(defineProps<{ width?: string; title?: string }>(), { width: 'w-[min(560px,100vw)]' })

function onKey(e: KeyboardEvent) {
  if (e.key === 'Escape') open.value = false
}

let prevOverflow = ''

function lockScroll() {
  prevOverflow = document.body.style.overflow
  document.body.style.overflow = 'hidden'
}

function unlockScroll() {
  document.body.style.overflow = prevOverflow
}

watch(
  open,
  (v) => {
    if (v) {
      window.addEventListener('keydown', onKey)
      lockScroll()
    } else {
      window.removeEventListener('keydown', onKey)
      unlockScroll()
    }
  },
  { immediate: true },
)
onBeforeUnmount(() => {
  window.removeEventListener('keydown', onKey)
  unlockScroll()
})
</script>

<template>
  <Teleport to="body">
    <Transition name="fade">
      <div v-if="open" class="fixed inset-0 z-40 bg-black/30 backdrop-blur-[2px]" @click="open = false" />
    </Transition>
    <Transition name="sheet">
      <aside
        v-if="open"
        class="fixed inset-y-0 right-0 z-50 flex flex-col border-l border-line bg-paper pb-[env(safe-area-inset-bottom)] pt-[env(safe-area-inset-top)] shadow-[var(--shadow)] sm:inset-y-2 sm:right-2 sm:rounded-[28px] sm:border sm:py-0"
        :class="width"
        role="dialog"
        aria-modal="true"
      >
        <div v-if="title" class="flex shrink-0 items-center justify-between gap-3 border-b border-line px-5 pb-3.5 pt-4 sm:px-6">
          <h2 class="truncate text-lg font-semibold tracking-tight">{{ title }}</h2>
          <button class="icon-btn -mr-2 size-9 shrink-0" :aria-label="t('close')" @click="open = false">
            <X :size="18" />
          </button>
        </div>
        <button v-else class="icon-btn absolute right-3 top-[calc(0.75rem+env(safe-area-inset-top))] z-10 sm:top-3" :aria-label="t('close')" @click="open = false">
          <X :size="18" />
        </button>
        <slot />
      </aside>
    </Transition>
  </Teleport>
</template>
