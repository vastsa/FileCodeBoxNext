<script setup lang="ts">
defineProps<{ size?: number }>()
</script>

<template>
  <svg :width="size ?? 28" :height="size ?? 28" viewBox="0 0 32 32" aria-hidden="true" class="shrink-0">
    <rect width="32" height="32" rx="8" fill="var(--ink)" />
    <rect x="6" y="6" width="9" height="9" rx="2" fill="var(--paper)" />
    <rect x="17" y="6" width="9" height="9" rx="2" fill="var(--paper)" />
    <rect x="6" y="17" width="9" height="9" rx="2" fill="var(--paper)" />
    <rect x="17" y="17" width="9" height="9" rx="2" fill="var(--signal)" />
  </svg>
</template>
