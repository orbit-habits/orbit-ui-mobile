import { IconButton } from '@/components/ui/icon-button'
import { ChevronDown } from '@/components/ui/icons'
import { habitSnapshotCheck } from '@orbit/shared/chat/day-summary-core'
import { HabitBlockRow } from './habit-block-row'
import { TOUCH_TARGET_MIN } from '@orbit/shared/theme'
import { useRef, useState } from 'react'
import { createUseHabitBlockLog } from '@orbit/shared/hooks/habit-block-log-core'
import { Pressable, Text, View } from 'react-native'
import { useChatNavigation } from '@/hooks/use-chat-navigation'
import { useTranslation } from 'react-i18next'
import type { HabitListCard as HabitListCardData } from '@orbit/shared/types/chat'
import type { HabitStatus } from '@orbit/shared/contracts/lists'
import { habitListOccurrenceFilters, habitListReadControl, habitListRowState } from '@orbit/shared/chat/habit-list-core'
import { getAccountDay } from '@orbit/shared/utils'
import { BlockFrame, useReadActionScope } from './read-block-frame'
import { HabitCheck } from '@/components/habits/habit-check'
import { usePressValue } from '@/components/motion/press-value'

import { useHabits } from '@/hooks/use-habit-queries'
import { useLogHabit } from '@/hooks/use-habit-logging'
import { useProfile } from '@/hooks/use-profile'
import { createTokensV2 } from '@/lib/theme'
import { useAppTheme } from '@/lib/use-app-theme'

const PAGE_SIZE = 20
const useHabitBlockLog = createUseHabitBlockLog({ useState, useRef })

function HabitListToggle({ label, disabled, onPress, status, statusLabel }: Readonly<{ label: string; disabled: boolean; onPress: () => void; status: HabitStatus; statusLabel: string }>) {
  const press = usePressValue()
  return (
    <Pressable disabled={disabled} accessibilityRole="button" accessibilityLabel={label} onPress={onPress} onPressIn={press.onPressIn} onPressOut={press.onPressOut}
      style={{ width: TOUCH_TARGET_MIN, height: TOUCH_TARGET_MIN, alignItems: 'center', justifyContent: 'center' }}>
      <HabitCheck status={status} label={statusLabel} press={press.pressed} pressDisabled={disabled} />
    </Pressable>
  )
}

export function HabitListCard({ habitList }: Readonly<{ habitList: HabitListCardData }>) {
  'use no memo' // WHY: React Compiler would cache this clock read, so a later render would keep the old time. https://react.dev/reference/react-compiler/directives/use-no-memo
  const { t } = useTranslation()
  const navigate = useChatNavigation()
  const logHabit = useLogHabit()
  const { pendingIds, failedIds, log } = useHabitBlockLog(logHabit.mutateAsync)
  const readScope = useReadActionScope()
  const { profile } = useProfile()
  const occurrenceDate = habitList.date ?? getAccountDay(new Date(), profile?.timeZone)
  const occurrences = useHabits(habitListOccurrenceFilters(occurrenceDate))
  const { currentScheme, currentTheme } = useAppTheme()
  const tokens = createTokensV2(currentScheme, currentTheme)
  const [shownCount, setShownCount] = useState(PAGE_SIZE)
  const visibleItems = habitList.items.slice(0, shownCount)
  const rows = visibleItems.map((item) => {
    const occurrence = occurrences.data?.habitsById.get(item.id)
    const snapshotCheck = habitSnapshotCheck(item)
    const { control, logged, unavailable } = habitListRowState(item, occurrence, Boolean(habitList.read), occurrenceDate, pendingIds.has(item.id), readScope)
    const skippedLabel = item.isSkippedOnDate && !logged ? t('habits.statusDot.skip') : undefined
    return <HabitBlockRow key={item.id} title={item.title} emoji={item.emoji} meta={skippedLabel} error={failedIds.has(item.id) ? t('chat.liveBlock.error') : undefined}
      label={t('chat.habitList.open', { name: item.title })}
      onOpen={() => navigate({ pathname: '/habits/[id]', params: { id: item.id, ...(habitList.date ? { date: habitList.date } : {}) } })}
      control={occurrence ? (
        <HabitListToggle disabled={unavailable} label={t(logged ? 'chat.habitList.unlog' : 'chat.habitList.log', { name: item.title })}
          status={skippedLabel ? 'empty' : control.status} statusLabel={skippedLabel ?? t(control.statusKey)} onPress={() => {
          if (unavailable || !habitListReadControl(occurrence, item.status, occurrenceDate, readScope).writeAllowed) return
          void log({ habitId: item.id, date: occurrenceDate, intent: logged ? 'unlog' : 'log' })
        }} />
      ) : <View style={{ width: TOUCH_TARGET_MIN, height: TOUCH_TARGET_MIN, alignItems: 'center', justifyContent: 'center' }}><HabitCheck status={skippedLabel ? 'empty' : snapshotCheck.status} label={skippedLabel ?? t(snapshotCheck.statusKey)} /></View>} />
  })

  return (
    <View style={{ width: '100%' }}>
      <BlockFrame state="resting" title={t(habitList.read ? 'nav.habits' : habitList.scope === 'all' ? 'chat.habitList.allTitle' : 'chat.habitList.title')} count={habitList.items.length === 0 ? null : t('chat.habitList.count', { shown: visibleItems.length, total: habitList.totalCount ?? habitList.items.length })} items={[]} body={habitList.items.length === 0 ? (
        <Text style={{ color: tokens.fg3, fontFamily: 'Geist_400Regular', fontSize: 14 }}>{t(habitList.read || habitList.scope === 'all' ? 'chat.habitList.allEmpty' : 'chat.habitList.todayEmpty')}</Text>
      ) : <View style={{ gap: 8 }}>{rows}</View>} actions={visibleItems.length < habitList.items.length ? (
        <IconButton edge="start" label={t('chat.habitList.more')} onClick={() => setShownCount((count) => count + PAGE_SIZE)}><ChevronDown size={20} strokeWidth={1.5} accessible={false} /></IconButton>
      ) : undefined} />
    </View>
  )
}
