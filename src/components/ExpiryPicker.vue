<script setup lang="ts">
import { computed, watch } from 'vue'
import { Minus, Plus } from '@lucide/vue'
import type { Expire, ExpireStyle } from '@/lib/api'
import { limits, maxFor } from '@/stores/site'
import { t } from '@/lib/i18n'

const model = defineModel<Expire>({ required: true })
const props = defineProps<{ dark?: boolean; allowed?: ExpireStyle[] }>()

const styles = computed(() => props.allowed?.length ? props.allowed : limits.value.styles)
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
  <div class="@container w-full" :class="dark ? 'text-on-door' : 'text-ink'">
    <div class="flex flex-col gap-2.5 @[520px]:flex-row @[520px]:items-center @[520px]:gap-2.5">
      <div
        class="order-1 flex w-full items-center gap-0.5 rounded-full p-1 @[520px]:order-2 @[520px]:w-auto"
        :class="dark ? 'bg-white/[0.06]' : 'bg-sunk'"
        role="radiogroup"
      >
        <button
          v-for="s in styles"
          :key="s"
          type="button"
          role="radio"
          :aria-checked="model.style === s"
          class="h-9 flex-auto whitespace-nowrap rounded-full px-2.5 text-center text-[13px] font-medium transition-colors @[520px]:h-8 @[520px]:flex-none @[520px]:px-3"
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

      <div
        v-if="model.style !== 'forever' || $slots.action"
        class="order-2 flex w-full items-center gap-2.5 @[520px]:contents"
      >
        <div
          v-if="model.style !== 'forever'"
          class="flex h-12 shrink-0 items-center rounded-full border @[520px]:order-1 @[520px]:h-10"
          :class="[dark ? 'border-white/15' : 'border-line-2', !$slots.action ? 'w-full justify-between @[520px]:w-auto' : '']"
        >
          <button
            type="button"
            class="grid size-11 place-items-center rounded-full opacity-70 transition hover:opacity-100 disabled:opacity-25 @[520px]:size-10"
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
            class="num w-9 bg-transparent text-center text-base font-semibold outline-none [appearance:textfield] @[520px]:w-11 [&::-webkit-inner-spin-button]:appearance-none"
            :aria-label="t(`unit.${model.style}.long`)"
            @change="set(Number(($event.target as HTMLInputElement).value))"
          />
          <button
            type="button"
            class="grid size-11 place-items-center rounded-full opacity-70 transition hover:opacity-100 disabled:opacity-25 @[520px]:size-10"
            :disabled="model.value >= max"
            :aria-label="`+1`"
            @click="step(1)"
          >
            <Plus :size="15" />
          </button>
        </div>

        <div v-if="$slots.action" class="min-w-0 flex-1 @[520px]:order-3 @[520px]:ml-auto @[520px]:flex-none">
          <slot name="action" />
        </div>
      </div>
    </div>
  </div>
</template>
