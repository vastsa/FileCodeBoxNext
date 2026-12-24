import { createApp } from 'vue'
import './styles/main.css'
import App from './App.vue'
import { router } from './router'
import { loadSite } from './stores/site'
import './stores/prefs'

loadSite()
createApp(App).use(router).mount('#app')
