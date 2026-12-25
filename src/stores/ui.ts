import { reactive } from 'vue'

export type Tone = 'ok' | 'bad' | 'info'

export interface Toast {
  id: number
  tone: Tone
  text: string
  action?: { label: string; run: () => void }
}

export interface DialogState {
  open: boolean
  title: string
  body?: string
  tone: 'danger' | 'default'
  input: boolean
  value: string
  placeholder?: string
  confirmLabel?: string
  resolve: ((v: string | boolean | null) => void) | null
}

let seq = 0
const timers = new Map<number, number>()

export const ui = reactive({
  toasts: [] as Toast[],
  dialog: {
    open: false,
    title: '',
    tone: 'default',
    input: false,
    value: '',
    resolve: null,
  } as DialogState,
  palette: false,
})

function scheduleDismiss(id: number, delay: number) {
  const prev = timers.get(id)
  if (prev !== undefined) window.clearTimeout(prev)
  timers.set(
    id,
    window.setTimeout(() => dismiss(id), delay),
  )
}

export function toast(text: string, tone: Tone = 'info', action?: Toast['action']) {
  const delay = action ? 6000 : tone === 'bad' ? 4500 : 3000
  if (!action) {
    const existing = ui.toasts.find((t) => !t.action && t.text === text && t.tone === tone)
    if (existing) {
      scheduleDismiss(existing.id, delay)
      return
    }
  }
  const id = ++seq
  const next = [...ui.toasts, { id, tone, text, action }]
  if (next.length > 4) {
    const evicted = next.splice(0, next.length - 4)
    for (const item of evicted) {
      const timer = timers.get(item.id)
      if (timer !== undefined) {
        window.clearTimeout(timer)
        timers.delete(item.id)
      }
    }
  }
  ui.toasts = next
  scheduleDismiss(id, delay)
}

export function dismiss(id: number) {
  const timer = timers.get(id)
  if (timer !== undefined) {
    window.clearTimeout(timer)
    timers.delete(id)
  }
  ui.toasts = ui.toasts.filter((t) => t.id !== id)
}

export function confirmDialog(opts: { title: string; body?: string; tone?: 'danger' | 'default'; confirmLabel?: string }) {
  return new Promise<boolean>((resolve) => {
    Object.assign(ui.dialog, {
      open: true,
      input: false,
      value: '',
      body: opts.body,
      title: opts.title,
      tone: opts.tone || 'default',
      confirmLabel: opts.confirmLabel,
      resolve: (v: string | boolean | null) => resolve(v === true),
    })
  })
}

export function promptDialog(opts: { title: string; value?: string; placeholder?: string; confirmLabel?: string }) {
  return new Promise<string | null>((resolve) => {
    Object.assign(ui.dialog, {
      open: true,
      input: true,
      body: undefined,
      tone: 'default',
      title: opts.title,
      value: opts.value || '',
      placeholder: opts.placeholder,
      confirmLabel: opts.confirmLabel,
      resolve: (v: string | boolean | null) => resolve(typeof v === 'string' ? v : null),
    })
  })
}

export function closeDialog(result: string | boolean | null) {
  ui.dialog.resolve?.(result)
  ui.dialog.open = false
  ui.dialog.resolve = null
}
