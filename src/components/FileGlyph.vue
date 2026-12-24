<script setup lang="ts">
import { computed } from 'vue'
import { extOf, kindOf } from '@/lib/format'

const props = withDefaults(defineProps<{ name: string; text?: boolean; size?: 'sm' | 'md' | 'lg' }>(), {
  size: 'md',
})

const ext = computed(() => (props.text ? 'TXT' : extOf(props.name).slice(0, 4).toUpperCase() || 'FILE'))
const kind = computed(() => kindOf(props.name, props.text))
const tone = computed(
  () =>
    ({
      image: 'bg-[#2f7cf6] text-white',
      video: 'bg-[#8b5cf6] text-white',
      audio: 'bg-[#ec4899] text-white',
      archive: 'bg-[#e19b00] text-white',
      code: 'bg-[#10a36c] text-white',
      doc: 'bg-[#e5484d] text-white',
      text: 'bg-ink text-paper',
      file: 'bg-[#6b6a63] text-white',
    })[kind.value],
)
const dims = computed(
  () =>
    ({
      sm: 'w-8 h-10 text-[8px] rounded-[7px]',
      md: 'w-11 h-[54px] text-[10px] rounded-[9px]',
      lg: 'w-[72px] h-[88px] text-[14px] rounded-[14px]',
    })[props.size],
)
</script>

<template>
  <span class="relative inline-grid shrink-0 place-items-end overflow-hidden" :class="[dims, tone]" aria-hidden="true">
    <span class="absolute right-0 top-0 size-[32%] rounded-bl-[30%] bg-current opacity-25" />
    <span class="num w-full truncate px-1 pb-[14%] text-center font-semibold tracking-wide">{{ ext }}</span>
  </span>
</template>
