<script setup lang="ts">
const model = defineModel<boolean>({ required: true })
defineProps<{ label?: string; disabled?: boolean }>()
</script>

<template>
  <button
    type="button"
    role="switch"
    :aria-checked="model"
    :aria-label="label"
    :disabled="disabled"
    class="relative inline-flex h-7 w-12 shrink-0 items-center rounded-full transition-colors duration-200"
    :class="model ? 'bg-signal' : 'bg-ink/15'"
    @click="model = !model"
  >
    <span
      class="absolute left-0.5 size-6 rounded-full bg-white shadow-[0_1px_3px_rgb(0_0_0/0.25)] transition-transform duration-300 ease-[var(--ease-spring)]"
      :class="model ? 'translate-x-5' : 'translate-x-0'"
    />
  </button>
</template>
