import { createApp } from 'vue'
import './styles/main.css'
import App from './App.vue'
import { router } from './router'
import { loadSite } from './stores/site'
import './stores/prefs'

loadSite()
createApp(App).use(router).mount('#app')

if ('serviceWorker' in navigator) {
  window.addEventListener('load', () => {
    navigator.serviceWorker.register('/sw.js', { scope: '/' }).catch(() => undefined)
  })
}
