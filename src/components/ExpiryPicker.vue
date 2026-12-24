<script setup lang="ts">
import { computed, watch } from 'vue'
import { Minus, Plus } from '@lucide/vue'
import type { Expire, ExpireStyle } from '@/lib/api'
import { limits, maxFor } from '@/stores/site'
import { t } from '@/lib/i18n'

const model = defineModel<Expire>({ required: true })
defineProps<{ dark?: boolean }>()

const styles = computed(() => limits.value.styles)
const max = computed(() => maxFor(model.value.style))

watch(
  styles,
  (list) => {
    if (!list.includes(model.value.style)) model.value = { style: list[0], value: 1 }
  },
  { immediate: true },
)

function pick(style: ExpireStyle) {
  const preset = style === 'count' ? 5 : style === 'minute' ? 30 : 1
  model.value = { style, value: Math.min(preset, maxFor(style)) }
}

function step(delta: number) {
  set(model.value.value + delta)
}

function set(v: number) {
  const n = Math.round(Number(v) || 1)
  model.value = { ...model.value, value: Math.min(Math.max(1, n), max.value) }
}
</script>

<template>
  <div class="flex flex-wrap items-center gap-2" :class="dark ? 'text-on-door' : 'text-ink'">
    <div
      v-if="model.style !== 'forever'"
      class="flex h-10 items-center rounded-full border"
      :class="dark ? 'border-white/15' : 'border-line-2'"
    >
      <button
        type="button"
        class="grid size-10 place-items-center rounded-full opacity-70 transition hover:opacity-100 disabled:opacity-25"
        :disabled="model.value <= 1"
        :aria-label="`-1`"
        @click="step(-1)"
      >
        <Minus :size="15" />
      </button>
      <input
        :value="model.value"
        type="number"
        inputmode="numeric"
        min="1"
        :max="max"
        class="num w-11 bg-transparent text-center text-base font-semibold outline-none [appearance:textfield] [&::-webkit-inner-spin-button]:appearance-none"
        :aria-label="t(`unit.${model.style}.long`)"
        @change="set(Number(($event.target as HTMLInputElement).value))"
      />
      <button
        type="button"
        class="grid size-10 place-items-center rounded-full opacity-70 transition hover:opacity-100 disabled:opacity-25"
        :disabled="model.value >= max"
        :aria-label="`+1`"
        @click="step(1)"
      >
        <Plus :size="15" />
      </button>
    </div>

    <div class="flex items-center gap-1" role="radiogroup">
      <button
        v-for="s in styles"
        :key="s"
        type="button"
        role="radio"
        :aria-checked="model.style === s"
        class="h-10 rounded-full px-3.5 text-[13px] font-medium transition-colors"
        :class="
          model.style === s
            ? 'bg-signal text-on-signal'
            : dark
              ? 'text-on-door/60 hover:bg-white/8 hover:text-on-door'
              : 'text-ink-2 hover:bg-ink/6 hover:text-ink'
        "
        @click="pick(s)"
      >
        {{ t(`unit.${s}`) }}
      </button>
    </div>
  </div>
</template>
