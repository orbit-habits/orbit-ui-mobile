import { useEffect, useEffectEvent, useRef, useState, useSyncExternalStore } from 'react'
import { StyleSheet, View } from 'react-native'
import { useTranslation } from 'react-i18next'
import { answerSkipRequest, createUseSkipQuestionSheet, skipDayFilter } from '@orbit/shared/hooks'
import { leaveSkipQuestion, skipQuestionStore, skipRequestStore, type SkipQuestion, type SkipRequest } from '@orbit/shared/stores'
import type { SkipQuestionItem } from '@orbit/shared/utils'
import { HabitMark } from '@/components/kit/habit-mark'
import { Press } from '@/components/kit/press'
import { Checkbox } from '@/components/ui/checkbox'
import { IconButton } from '@/components/ui/icon-button'
import { ArrowLeft } from '@/components/ui/icons'
import { ListRow } from '@/components/ui/list-row'
import { PersonalText } from '@/components/ui/personal-text'
import { PillButton } from '@/components/ui/pill-button'
import { Sheet, useSheetHost } from '@/components/ui/sheet'
import { useAppToast } from '@/hooks/use-app-toast'
import { useBulkSkipHabits } from '@/hooks/use-bulk-skip-habits'
import { useSkipHabit } from '@/hooks/use-habit-logging'
import { useHabits } from '@/hooks/use-habit-queries'
import { useResetOnAccountChange } from '@/hooks/use-session-reset'

const useSkipQuestionSheet = createUseSkipQuestionSheet(useState)

function PickRow({ item, checked, onChange }: Readonly<{ item: SkipQuestionItem; checked: boolean; onChange: (checked: boolean) => void }>) {
  return (
    <Press accessibilityRole="checkbox" accessibilityLabel={item.title} accessibilityState={{ checked }} onPress={() => onChange(!checked)} style={[styles.row, { paddingLeft: item.depth * 28 }]}>
      <Checkbox as="span" checked={checked} onChange={onChange} label={item.title} />
      <HabitMark emoji={item.emoji} title={item.title} size="small" />
      <View style={styles.name}><PersonalText role="body" tone="fg1">{item.title}</PersonalText></View>
    </Press>
  )
}

/** Asks what to skip in a habit that holds open sub-habits: all of it, only the habit, or the ones that the person chooses. */
export function SkipQuestionSheet({ question }: Readonly<{ question: SkipQuestion }>) {
  const { t } = useTranslation()
  const { sheetRef, closeSheet } = useSheetHost()
  const { picking, setPicking, name, everyId, onlyId, chosenIds, rows } = useSkipQuestionSheet(question)
  const answer = (ids: readonly string[]) => {
    const finish = () => question.answer(ids)
    closeSheet(finish, finish)
  }
  return (
    <Sheet
      ref={sheetRef}
      open
      title={t(picking ? 'habits.skipQuestion.pickTitle' : 'habits.skipQuestion.title')}
      onClose={() => question.answer(null)}
      onBackPress={picking ? () => setPicking(false) : undefined}
      actions={picking ? <>
        <PillButton size="sm" disabled={chosenIds.length === 0} onClick={() => answer(chosenIds)}>{t('habits.skipQuestion.confirm', { count: chosenIds.length })}</PillButton>
        <IconButton label={t('common.back')} onClick={() => setPicking(false)}><ArrowLeft size={20} /></IconButton>
      </> : undefined}
    >
      {picking ? (
        <View testID="skip-rows">{rows.map(({ item, checked, onChange }) => <PickRow key={item.id} item={item} checked={checked} onChange={onChange} />)}</View>
      ) : (
        <View>
          <ListRow textMode="personal" title={t('habits.skipQuestion.all')} description={t('habits.skipQuestion.allHint', { name, count: everyId.length - 1 })} onClick={() => answer(everyId)} />
          <ListRow textMode="personal" title={t('habits.skipQuestion.only', { name })} description={t('habits.skipQuestion.onlyHint')} onClick={() => answer(onlyId)} />
          <ListRow title={t('habits.skipQuestion.pick')} onClick={() => setPicking(true)} />
        </View>
      )}
    </Sheet>
  )
}

function SkipRequestRunner({ request }: Readonly<{ request: SkipRequest }>) {
  const { t } = useTranslation()
  const { showError } = useAppToast()
  const one = useSkipHabit()
  const group = useBulkSkipHabits()
  const day = useHabits(skipDayFilter(request.date), { completeDay: true })
  const isReady = day.data !== undefined || day.isError
  const answered = useRef<SkipRequest | null>(null)
  const answer = useEffectEvent(() => { void answerSkipRequest({ request, day: day.data, skipOne: one.mutateAsync, write: group.mutateAsync, showError, t }) })
  useEffect(() => {
    if (!isReady || answered.current === request) return
    answered.current = request
    answer()
  }, [isReady, request])
  return null
}

/** The one place that shows the question of a skip, for the wheel, the list, the page of a habit and the search. */
export function SkipQuestionHost() {
  const question = useSyncExternalStore(skipQuestionStore.subscribe, skipQuestionStore.get, skipQuestionStore.getOnServer)
  const request = useSyncExternalStore(skipRequestStore.subscribe, skipRequestStore.get, skipRequestStore.getOnServer)
  useResetOnAccountChange(leaveSkipQuestion)
  useEffect(() => leaveSkipQuestion, [])
  return <>
    {request ? <SkipRequestRunner request={request} /> : null}
    {question ? <SkipQuestionSheet question={question} /> : null}
  </>
}

const styles = StyleSheet.create({
  row: { flexDirection: 'row', alignItems: 'center', gap: 12, minHeight: 52 },
  name: { flex: 1, minWidth: 0 },
})
