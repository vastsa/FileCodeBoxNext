<script setup lang="ts">
import { onBeforeUnmount, watch } from 'vue'
import { X } from '@lucide/vue'
import { t } from '@/lib/i18n'

const open = defineModel<boolean>({ required: true })
withDefaults(defineProps<{ width?: string }>(), { width: 'w-[min(560px,100vw)]' })

function onKey(e: KeyboardEvent) {
  if (e.key === 'Escape') open.value = false
}

watch(
  open,
  (v) => {
    if (v) window.addEventListener('keydown', onKey)
    else window.removeEventListener('keydown', onKey)
  },
  { immediate: true },
)
onBeforeUnmount(() => window.removeEventListener('keydown', onKey))
</script>

<template>
  <Teleport to="body">
    <Transition name="fade">
      <div v-if="open" class="fixed inset-0 z-40 bg-black/30 backdrop-blur-[2px]" @click="open = false" />
    </Transition>
    <Transition name="sheet">
      <aside
        v-if="open"
        class="fixed inset-y-0 right-0 z-50 flex flex-col border-l border-line bg-paper shadow-[var(--shadow)] sm:inset-y-2 sm:right-2 sm:rounded-[28px] sm:border"
        :class="width"
        role="dialog"
        aria-modal="true"
      >
        <button class="icon-btn absolute right-3 top-3 z-10" :aria-label="t('close')" @click="open = false">
          <X :size="18" />
        </button>
        <slot />
      </aside>
    </Transition>
  </Teleport>
</template>
