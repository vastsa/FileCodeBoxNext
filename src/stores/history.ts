import { reactive, watch } from 'vue'

export interface SentItem {
  code: string
  name: string
  kind: 'file' | 'text'
  size: number
  at: number
  expire: string
}

export interface GotItem {
  code: string
  name: string
  kind: 'file' | 'text'
  size: number
  at: number
}

const LIMIT = 24

function read<T>(key: string): T[] {
  try {
    const v = JSON.parse(localStorage.getItem(key) || '[]')
    return Array.isArray(v) ? v : []
  } catch {
    return []
  }
}

export const history = reactive({
  sent: read<SentItem>('locker.sent'),
  got: read<GotItem>('locker.got'),
  addSent(item: SentItem) {
    this.sent = [item, ...this.sent.filter((i) => i.code !== item.code)].slice(0, LIMIT)
  },
  addGot(item: GotItem) {
    this.got = [item, ...this.got.filter((i) => i.code !== item.code)].slice(0, LIMIT)
  },
  remove(list: 'sent' | 'got', code: string) {
    if (list === 'sent') this.sent = this.sent.filter((i) => i.code !== code)
    else this.got = this.got.filter((i) => i.code !== code)
  },
  clear(list: 'sent' | 'got') {
    if (list === 'sent') this.sent = []
    else this.got = []
  },
})

watch(
  () => [history.sent, history.got],
  () => {
    localStorage.setItem('locker.sent', JSON.stringify(history.sent))
    localStorage.setItem('locker.got', JSON.stringify(history.got))
  },
  { deep: true },
)
