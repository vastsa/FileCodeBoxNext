<script setup lang="ts">
import { computed } from 'vue'
import { encode, QrCodeDataType } from 'uqr'

const props = withDefaults(defineProps<{ value: string; size?: number }>(), { size: 160 })

const qr = computed(() => encode(props.value, { ecc: 'M', border: 0 }))

const dots = computed(() => {
  const { size: n, data, types } = qr.value
  let d = ''
  for (let y = 0; y < n; y++)
    for (let x = 0; x < n; x++) {
      if (!data[y][x] || types[y][x] === QrCodeDataType.Position) continue
      d += `M${x + 0.04},${y + 0.5}a0.46,0.46 0 1,0 0.92,0a0.46,0.46 0 1,0 -0.92,0`
    }
  return d
})

const finders = computed(() => {
  const n = qr.value.size
  return [
    [0, 0],
    [n - 7, 0],
    [0, n - 7],
  ]
})
</script>

<template>
  <svg
    :width="size"
    :height="size"
    :viewBox="`-2 -2 ${qr.size + 4} ${qr.size + 4}`"
    role="img"
    :aria-label="value"
    class="block"
    shape-rendering="geometricPrecision"
  >
    <path :d="dots" fill="#121211" />
    <g v-for="[fx, fy] in finders" :key="`${fx}-${fy}`">
      <rect :x="fx + 0.5" :y="fy + 0.5" width="6" height="6" rx="1.8" fill="none" stroke="#121211" stroke-width="1" />
      <rect :x="fx + 2" :y="fy + 2" width="3" height="3" rx="0.9" fill="#ff5a1f" />
    </g>
  </svg>
</template>
