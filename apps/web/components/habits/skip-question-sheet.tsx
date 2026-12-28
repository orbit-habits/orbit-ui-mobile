'use client'

import { useState } from 'react'
import { useTranslations } from 'next-intl'
import { createUseSkipQuestionSheet } from '@orbit/shared/hooks'
import type { SkipQuestion } from '@orbit/shared/stores'
import type { SkipQuestionItem } from '@orbit/shared/utils'
import { HabitMark } from '@/components/kit/habit-mark'
import { Checkbox } from '@/components/ui/checkbox'
import { IconButton } from '@/components/ui/icon-button'
import { ArrowLeft } from '@/components/ui/icons'
import { ListRow } from '@/components/ui/list-row'
import { PersonalText } from '@/components/ui/personal-text'
import { PillButton } from '@/components/ui/pill-button'
import { Sheet } from '@/components/ui/sheet'
import { useSheetHost } from '@/hooks/use-sheet-host'

const useSkipQuestionSheet = createUseSkipQuestionSheet(useState)

function PickRow({ item, checked, onChange }: Readonly<{ item: SkipQuestionItem; checked: boolean; onChange: (checked: boolean) => void }>) {
  return (
    <button type="button" role="checkbox" aria-checked={checked} aria-label={item.title} data-depth={item.depth} onClick={() => onChange(!checked)} className="k-skip-row k-press" style={{ paddingInlineStart: item.depth * 28 }}>
      <Checkbox as="span" checked={checked} onChange={onChange} label={item.title} />
      <HabitMark emoji={item.emoji} title={item.title} size="small" />
      <span className="min-w-0 flex-1 text-start"><PersonalText role="body" tone="fg1">{item.title}</PersonalText></span>
    </button>
  )
}

/** Asks what to skip in a habit that holds open sub-habits: all of it, only the habit, or the ones that the person chooses. */
export function SkipQuestionSheet({ question }: Readonly<{ question: SkipQuestion }>) {
  const t = useTranslations()
  const { sheetRef, closeSheet } = useSheetHost()
  const { picking, setPicking, name, everyId, onlyId, chosenIds, rows } = useSkipQuestionSheet(question)
  const answer = (ids: readonly string[]) => closeSheet(() => question.answer(ids))
  return (
    <Sheet
      ref={sheetRef}
      open
      title={t(picking ? 'habits.skipQuestion.pickTitle' : 'habits.skipQuestion.title')}
      onClose={() => question.answer(null)}
      actions={picking ? <>
        <PillButton size="sm" disabled={chosenIds.length === 0} onClick={() => answer(chosenIds)}>{t('habits.skipQuestion.confirm', { count: chosenIds.length })}</PillButton>
        <IconButton label={t('common.back')} onClick={() => setPicking(false)}><ArrowLeft size={20} /></IconButton>
      </> : undefined}
    >
      {picking ? (
        <div data-skip-rows="" className="flex min-w-0 flex-col">{rows.map(({ item, checked, onChange }) => <PickRow key={item.id} item={item} checked={checked} onChange={onChange} />)}</div>
      ) : (
        <div className="flex min-w-0 flex-col">
          <ListRow textMode="personal" title={t('habits.skipQuestion.all')} description={t('habits.skipQuestion.allHint', { name, count: everyId.length - 1 })} onClick={() => answer(everyId)} />
          <ListRow textMode="personal" title={t('habits.skipQuestion.only', { name })} description={t('habits.skipQuestion.onlyHint')} onClick={() => answer(onlyId)} />
          <ListRow title={t('habits.skipQuestion.pick')} onClick={() => setPicking(true)} />
        </div>
      )}
    </Sheet>
  )
}
