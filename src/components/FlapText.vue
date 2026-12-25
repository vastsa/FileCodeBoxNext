<script setup lang="ts">
import { onBeforeUnmount, ref, watch } from 'vue'

const props = withDefaults(defineProps<{ text: string; duration?: number; cell?: string }>(), {
  duration: 950,
  cell: '',
})

const CHARS = 'ABCDEFGHJKLMNPQRSTUVWXYZ0123456789'
const shown = ref<string[]>([])
let raf = 0

function run(text: string) {
  cancelAnimationFrame(raf)
  const chars = [...text]
  if (matchMedia('(prefers-reduced-motion: reduce)').matches) {
    shown.value = chars
    return
  }
  const start = performance.now()
  const tick = (now: number) => {
    const t = now - start
    shown.value = chars.map((c, i) => {
      const settle = props.duration * (0.3 + (0.7 * i) / Math.max(1, chars.length - 1))
      return t >= settle ? c : CHARS[(Math.random() * CHARS.length) | 0]
    })
    if (t < props.duration) raf = requestAnimationFrame(tick)
    else shown.value = chars
  }
  raf = requestAnimationFrame(tick)
}

watch(() => props.text, run, { immediate: true })
onBeforeUnmount(() => cancelAnimationFrame(raf))
</script>

<template>
  <span class="inline-flex max-w-full flex-wrap justify-center gap-[clamp(4px,0.6vw,10px)]" role="text" :aria-label="text">
    <span
      v-for="(c, i) in shown"
      :key="i"
      aria-hidden="true"
      class="relative grid place-items-center overflow-hidden font-mono font-semibold"
      :class="cell"
    >
      {{ c }}
      <span class="pointer-events-none absolute inset-x-0 top-1/2 h-px bg-black/25" />
    </span>
  </span>
</template>
