<script setup lang="ts" generic="T extends { code: string; name: string }">
import { X } from '@lucide/vue'
import { t } from '@/lib/i18n'

defineProps<{ items: T[]; dark?: boolean }>()
const emit = defineEmits<{ open: [item: T]; clear: [] }>()
</script>

<template>
  <div v-if="items.length" class="relative z-10 flex items-center gap-1 px-3 pb-3 sm:px-5 sm:pb-4">
    <div class="scroll-fade-x no-scrollbar flex min-w-0 flex-1 gap-2 overflow-x-auto py-1 pl-2.5 pr-6">
      <button
        v-for="it in items"
        :key="it.code"
        class="group flex h-9 shrink-0 items-center gap-2 rounded-full border pl-3 pr-3.5 transition-colors"
        :class="dark ? 'border-white/10 bg-white/[0.04] hover:border-white/25' : 'border-line bg-paper hover:border-ink/30'"
        :title="it.name"
        @click="emit('open', it)"
      >
        <span class="num text-[13px] font-semibold tracking-[0.12em]" :class="dark ? 'text-signal' : 'text-ink'">{{ it.code }}</span>
        <span class="max-w-[8.5rem] truncate text-[12px] opacity-55">{{ it.name }}</span>
      </button>
    </div>
    <button
      class="tip tip-r grid size-9 shrink-0 place-items-center rounded-full transition-colors"
      :class="dark ? 'text-on-door/40 hover:bg-white/8 hover:text-on-door' : 'text-ink-3 hover:bg-ink/6 hover:text-ink'"
      :data-tip="t('delete')"
      :aria-label="t('delete')"
      @click="emit('clear')"
    >
      <X :size="15" />
    </button>
  </div>
</template>
