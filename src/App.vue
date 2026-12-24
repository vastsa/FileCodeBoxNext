<script setup lang="ts">
import { onBeforeUnmount, onMounted } from 'vue'
import { useRouter } from 'vue-router'
import AppOverlays from '@/components/AppOverlays.vue'
import { toast } from '@/stores/ui'
import { t } from '@/lib/i18n'

const router = useRouter()

function onUnauthorized() {
  const current = router.currentRoute.value
  if (current.matched.some((r) => r.meta.auth)) {
    toast(t('a.expired'), 'bad')
    router.replace({ name: 'login', query: { next: current.fullPath } })
  }
}

onMounted(() => window.addEventListener('locker:unauthorized', onUnauthorized))
onBeforeUnmount(() => window.removeEventListener('locker:unauthorized', onUnauthorized))
</script>

<template>
  <RouterView />
  <AppOverlays />
</template>
