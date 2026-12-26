import { reactive, watch } from 'vue'

export interface SentItem {
  code: string
  name: string
  kind: 'file' | 'text' | 'parcel'
  size: number
  at: number
  expire: string
}

export interface GotItem {
  code: string
  name: string
  kind: 'file' | 'text' | 'parcel'
  size: number
  at: number
}

export interface CreatedBoxItem {
  drop_code: string
  manage_token: string
  title: string
  at: number
  expires_at: string | null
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
  boxes: read<CreatedBoxItem>('locker.boxes'),
  addSent(item: SentItem) {
    this.sent = [item, ...this.sent.filter((i) => i.code !== item.code)].slice(0, LIMIT)
  },
  addGot(item: GotItem) {
    this.got = [item, ...this.got.filter((i) => i.code !== item.code)].slice(0, LIMIT)
  },
  addBox(item: CreatedBoxItem) {
    this.boxes = [item, ...this.boxes.filter((i) => i.drop_code !== item.drop_code)].slice(0, LIMIT)
  },
  removeBox(dropCode: string) {
    this.boxes = this.boxes.filter((i) => i.drop_code !== dropCode)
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
  () => [history.sent, history.got, history.boxes],
  () => {
    localStorage.setItem('locker.sent', JSON.stringify(history.sent))
    localStorage.setItem('locker.got', JSON.stringify(history.got))
    localStorage.setItem('locker.boxes', JSON.stringify(history.boxes))
  },
  { deep: true },
)
