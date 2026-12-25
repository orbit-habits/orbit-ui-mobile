import type { AccountRowsCard } from '../types/chat'
import { selectReferralReward } from '../utils/referral'
import { getDateTimeFormat, getNumberFormat } from '../utils/intl-format-cache'

type AccountRow = AccountRowsCard['rows'][number]

const LABELS = {
  name: 'chat.account.row.name', email: 'chat.account.row.email', language: 'chat.account.row.language',
  timeZone: 'chat.account.row.timeZone', weekStartDay: 'chat.account.row.weekStartDay',
  themePreference: 'chat.account.row.themePreference', aiSummary: 'chat.account.row.aiSummary',
  plan: 'chat.account.row.plan', trialEnd: 'chat.account.row.trialEnd',
  planExpiry: 'chat.account.row.planExpiry', interval: 'chat.account.row.interval',
  source: 'chat.account.row.source', lifetime: 'chat.account.row.lifetime',
  astraAllowance: 'chat.account.row.astraAllowance',
  successfulReferrals: 'chat.account.row.successfulReferrals',
  pendingReferrals: 'chat.account.row.pendingReferrals', maxReferrals: 'chat.account.row.maxReferrals',
  rewardType: 'chat.account.row.rewardType', discountPercent: 'chat.account.row.discountPercent',
} as const

const ENUM_VALUES: Partial<Record<keyof typeof LABELS, readonly string[]>> = {
  language: ['en', 'pt-BR'], weekStartDay: ['0', '1'], themePreference: ['dark', 'light'],
  plan: ['Free', 'Pro'], interval: ['monthly', 'yearly'], source: ['stripe', 'play'],
  rewardType: ['discount', 'pro_days'],
}

export function presentAccountRows(card: AccountRowsCard): AccountRow[] {
  if (card.kind === 'plan') return card.rows.filter((row) => row.value != null && row.value !== ''
    && (row.key !== 'lifetime' || row.value === 'true'))
  if (card.kind !== 'referral') return card.rows
  const rewardType = card.rows.find((row) => row.key === 'rewardType')?.value
  return card.rows.filter((row) => row.key !== 'discountPercent'
    || selectReferralReward({ rewardType: rewardType ?? undefined, discountPercent: Number(row.value) }).kind === 'discount')
}

export function accountRowLabelKey(key: string): string | null {
  return Object.hasOwn(LABELS, key) ? LABELS[key as keyof typeof LABELS] : null
}

export function formatAccountRowValue(row: AccountRow, locale: string, translate: (key: string) => string): string {
  const value = row.value
  if (value == null || value === '') return translate('chat.account.notSet')
  if (row.key === 'timeZone') {
    try {
      return getDateTimeFormat(locale, { timeZone: value, timeZoneName: 'longGeneric' }).formatToParts(new Date()).find(part => part.type === 'timeZoneName')?.value ?? value
    } catch {
      return value
    }
  }
  if (row.valueType === 'date') return getDateTimeFormat(locale, { dateStyle: 'medium' }).format(new Date(value))
  if (row.valueType === 'boolean') return translate(value === 'true' ? 'chat.account.yes' : 'chat.account.no')
  if (row.valueType === 'enum') {
    const values = ENUM_VALUES[row.key as keyof typeof LABELS]
    return values?.includes(value) ? translate(`chat.account.value.${row.key}.${value}`) : translate('chat.account.unknown')
  }
  if (row.valueType === 'count') {
    if (row.key === 'discountPercent') return getNumberFormat(locale, { style: 'percent' }).format(Number(value) / 100)
    return value.split('/').map((part) => getNumberFormat(locale).format(Number(part))).join(' / ')
  }
  return value
}
