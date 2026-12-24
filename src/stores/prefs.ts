import { reactive, watchEffect } from 'vue'

export type ThemePref = 'system' | 'light' | 'dark'
export type Lang = 'zh' | 'en'

const media = matchMedia('(prefers-color-scheme: dark)')

function initialLang(): Lang {
  const saved = localStorage.getItem('locker.lang')
  if (saved === 'zh' || saved === 'en') return saved
  return navigator.language.toLowerCase().startsWith('zh') ? 'zh' : 'en'
}

export const prefs = reactive({
  theme: (localStorage.getItem('locker.theme') as ThemePref) || 'system',
  lang: initialLang(),
  systemDark: media.matches,
  get dark(): boolean {
    return this.theme === 'dark' || (this.theme === 'system' && this.systemDark)
  },
  cycleTheme() {
    const order: ThemePref[] = ['system', 'light', 'dark']
    this.theme = order[(order.indexOf(this.theme) + 1) % order.length]
  },
  toggleLang() {
    this.lang = this.lang === 'zh' ? 'en' : 'zh'
  },
})

media.addEventListener('change', (e) => (prefs.systemDark = e.matches))

watchEffect(() => {
  localStorage.setItem('locker.theme', prefs.theme)
  localStorage.setItem('locker.lang', prefs.lang)
  const root = document.documentElement
  root.dataset.theme = prefs.dark ? 'dark' : 'light'
  root.lang = prefs.lang === 'zh' ? 'zh-CN' : 'en'
})
