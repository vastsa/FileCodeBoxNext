import type { Activity } from '@/lib/api'
import { has, t } from '@/lib/i18n'

export function activityLabel(action: string): string {
  const key = `act.${action}`
  return has(key) ? t(key) : action
}

export function policyLabel(action: string): string {
  const map: Record<string, string> = {
    extend_24h: t('f.ext24'),
    extend_7d: t('f.ext7d'),
    make_permanent: t('f.forever'),
    reset_download_limit: t('f.limit'),
  }
  return map[action] || action
}

/** 一行人话描述 meta（改了哪些设置、什么策略）。 */
export function activityDetail(a: Activity): string {
  const m = a.meta || {}
  if (a.action === 'collect.toggle' && typeof m.is_closed === 'boolean') {
    return m.is_closed ? t('col.statusClosed') : t('col.open')
  }
  if (a.action === 'webhook.test') {
    const status = m.ok ? t('wh.testOk') : t('wh.testFail')
    return [typeof m.format === 'string' ? m.format : '', status].filter(Boolean).join(' · ')
  }
  if (Array.isArray(m.fields)) {
    const fields = (m.fields as string[]).map((f) => (has(f) ? t(f) : f))
    return fields.slice(0, 4).join(' · ') + (fields.length > 4 ? ` +${fields.length - 4}` : '')
  }
  const policy = m.policy_action ?? m.action
  if (typeof policy === 'string') return policyLabel(policy)
  return ''
}

export type ActivityTone = 'bad' | 'signal' | 'ink'

export function activityTone(action: string): ActivityTone {
  if (action.includes('delete')) return 'bad'
  if (action.includes('policy') || action.includes('share')) return 'signal'
  return 'ink'
}
