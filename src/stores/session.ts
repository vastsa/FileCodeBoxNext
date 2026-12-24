import { reactive } from 'vue'

const KEY = 'locker.session'

interface Stored {
  token: string
  expiresAt: number
}

function load(): Stored | null {
  try {
    const raw = JSON.parse(localStorage.getItem(KEY) || 'null') as Stored | null
    if (raw?.token && raw.expiresAt * 1000 > Date.now()) return raw
  } catch {
    /* ignore */
  }
  localStorage.removeItem(KEY)
  return null
}

const initial = load()

export const session = reactive({
  token: initial?.token ?? '',
  expiresAt: initial?.expiresAt ?? 0,
  get active(): boolean {
    return !!this.token && this.expiresAt * 1000 > Date.now()
  },
  set(token: string, expiresAt: number) {
    this.token = token
    this.expiresAt = expiresAt
    localStorage.setItem(KEY, JSON.stringify({ token, expiresAt }))
  },
  clear() {
    this.token = ''
    this.expiresAt = 0
    localStorage.removeItem(KEY)
  },
})
