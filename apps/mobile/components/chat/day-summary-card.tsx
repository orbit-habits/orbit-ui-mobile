import { IconButton } from '@/components/ui/icon-button'
import { ChevronDown } from '@/components/ui/icons'
import { useRef, useState } from 'react'
import { deriveDaySummaryCardView } from '@orbit/shared/chat/day-summary-core'
import { createUseHabitBlockLog } from '@orbit/shared/hooks/habit-block-log-core'
import type { DaySummaryCard as DaySummaryCardData } from '@orbit/shared/types/chat'
import { BlockFrame, useReadActionScope } from './read-block-frame'
import { ReadBlockError } from './read-block-error'
import type { HabitStatus } from '@orbit/shared/contracts/lists'
import { HabitCheck } from '@/components/habits/habit-check'
import { HabitMark } from '@/components/kit/habit-mark'
import { HabitBlockRow } from './habit-block-row'
import { useHabits } from '@/hooks/use-habit-queries'
import { useLogHabit } from '@/hooks/use-habit-logging'
import { useChatNavigation } from '@/hooks/use-chat-navigation'
import { useTranslation } from 'react-i18next'
import { Text, View } from 'react-native'
import { TOUCH_TARGET_MIN } from '@orbit/shared/theme'
import { InsetFocusPressable } from '@/components/ui/inset-focus-pressable'
import { createTokensV2 } from '@/lib/theme'
import { useAppTheme } from '@/lib/use-app-theme'

const useHabitBlockLog = createUseHabitBlockLog({ useState, useRef })

function DaySummaryControl({ readOnly, disabled, label, onToggle, status, statusLabel }: Readonly<{
  readOnly: boolean
  disabled: boolean
  label: string
  onToggle: () => void
  status: HabitStatus
  statusLabel: string
}>) {
  if (readOnly) return <View style={{ width: TOUCH_TARGET_MIN, height: TOUCH_TARGET_MIN, alignItems: 'center', justifyContent: 'center' }}><HabitCheck status={status} label={statusLabel} /></View>
  return <InsetFocusPressable accessibilityRole="button" accessibilityLabel={label} disabled={disabled} accessibilityState={{ disabled }} onPress={onToggle} style={() => ({ width: TOUCH_TARGET_MIN, height: TOUCH_TARGET_MIN, alignItems: 'center', justifyContent: 'center', borderRadius: 999, overflow: 'hidden', backgroundColor: 'transparent' })}>{({ press }) => <HabitCheck status={status} label={statusLabel} press={press} />}</InsetFocusPressable>
}

const WHEEL = 190
const WHEEL_RADIUS = 95

function DayWheel({ rows, done, due, label, ofLabel, tokens }: Readonly<{ rows: readonly { id: string; title: string; emoji?: string | null; done: boolean }[]; done: number; due: number; label: string; ofLabel: string; tokens: ReturnType<typeof createTokensV2> }>) {
  const shown = rows.slice(0, 12)
  return <View accessible accessibilityRole="progressbar" accessibilityLabel={label} accessibilityValue={{ min: 0, max: 100, now: due > 0 ? Math.round(done * 100 / due) : 0 }} importantForAccessibility="no-hide-descendants" style={{ width: WHEEL, height: WHEEL, alignSelf: 'center', marginVertical: 12 }}>
    <View style={{ position: 'absolute', left: 24, top: 24, right: 24, bottom: 24, borderRadius: WHEEL, borderWidth: 1.5, borderColor: tokens.fg3, opacity: 0.45 }} />
    {shown.map((row, index) => {
      const angle = (index * 360 / shown.length - 90) * Math.PI / 180
      return <View key={row.id} style={{ position: 'absolute', width: 44, height: 44, left: WHEEL / 2 - 22 + Math.cos(angle) * WHEEL_RADIUS, top: WHEEL / 2 - 22 + Math.sin(angle) * WHEEL_RADIUS, alignItems: 'center', justifyContent: 'center', opacity: row.done ? 0.6 : 1 }}><HabitMark emoji={row.emoji} title={row.title} size="wheel" /></View>
    })}
    <View style={{ position: 'absolute', left: 0, right: 0, top: 0, bottom: 0, alignItems: 'center', justifyContent: 'center' }}>
      <Text style={{ color: tokens.fg1, fontFamily: 'Geist_600SemiBold', fontSize: 44, lineHeight: 48 }}>{done}</Text>
      <Text style={{ color: tokens.fg3, fontFamily: 'Geist_400Regular', fontSize: 14 }}>{ofLabel}</Text>
    </View>
  </View>
}

export function DaySummaryCard({ daySummary }: Readonly<{ daySummary: DaySummaryCardData }>) {
  const { t } = useTranslation()
  const navigate = useChatNavigation()
  const { currentScheme, currentTheme } = useAppTheme()
  const tokens = createTokensV2(currentScheme, currentTheme)
  const occurrences = useHabits({ dateFrom: daySummary.date, dateTo: daySummary.date, includeGeneral: true, includeOverdue: true }, { completeDay: true })
  const logHabit = useLogHabit()
  const readScope = useReadActionScope()
  const { pendingIds, failedIds, log } = useHabitBlockLog(logHabit.mutateAsync)
  const [shownCount, setShownCount] = useState(20)
  const view = deriveDaySummaryCardView({ daySummary, occurrences, pendingIds, failedIds, shownCount, readScope, log, t })
  const rows = view.rowModels.map((row) => (
    <HabitBlockRow
      key={row.id}
      title={row.title}
      emoji={row.emoji}
      error={row.error}
      label={row.openLabel}
      onOpen={() => navigate({ pathname: '/habits/[id]', params: { id: row.id, date: daySummary.date } })}
      control={<DaySummaryControl readOnly={row.readOnly} disabled={row.disabled} label={row.actionLabel} onToggle={() => view.toggle(row.id)} status={row.status} statusLabel={row.statusLabel} />}
    />
  ))
  return <View style={{ width: '100%' }}>
    <BlockFrame {...view.frameState} title={view.frameTitle} count={null} items={[
      { id: 'overdue', wrapLabel: true, label: t('chat.daySummary.overdue'), control: <Text style={{ color: tokens.fg1, fontSize: 16, fontVariant: ['tabular-nums'] }}>{daySummary.overdueCount}</Text> },
      ...(!daySummary.read ? [{ id: 'streak', wrapLabel: true, label: t('chat.daySummary.streak'), control: <Text style={{ color: tokens.fg1, fontSize: 16, fontVariant: ['tabular-nums'] }}>{daySummary.currentStreak}</Text> }] : []),
    ]}
      body={<>{view.showWheel ? <DayWheel tokens={tokens} rows={view.rowModels} done={view.done} due={daySummary.due} ofLabel={view.wheelOfLabel} label={view.wheelAriaLabel} /> : null}<View style={{ gap: 8 }}>{rows}</View><Text style={{ color: tokens.fg3, fontSize: 14 }}>{view.summaryLine}</Text>{view.rowCountLine ? <Text style={{ color: tokens.fg3, fontSize: 14 }}>{view.rowCountLine}</Text> : null}</>}
      actions={<>{view.visibleRows.length < view.payloadRows.length ? <IconButton label={t('chat.recordList.more')} onClick={() => setShownCount((count) => count + 20)}><ChevronDown size={20} strokeWidth={1.5} accessible={false} /></IconButton> : null}<ReadBlockError query={occurrences} state={view.frameState.state} /></>} />
  </View>
}
