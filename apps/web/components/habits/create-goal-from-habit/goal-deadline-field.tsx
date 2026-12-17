'use client'

import { ListRow } from '@/components/ui/list-row'

import { SPACING, TOUCH_TARGET_MIN } from '@orbit/shared/theme'

import { X } from '@/components/ui/icons'
import { useTranslations } from 'next-intl'
import { DateField } from '@/components/ui/date-field'
import { formatAPIDate } from '@orbit/shared/utils/dates'
import { isGoalDeadlinePast } from '@orbit/shared/utils/goal-form'
import { GoalGroupLabel } from '../../goals/goal-group-label'

interface GoalDeadlineFieldProps {
  deadline: string
  onChangeDeadline: (next: string) => void
}

export function GoalDeadlineField({
  deadline,
  onChangeDeadline,
}: Readonly<GoalDeadlineFieldProps>) {
  'use no memo' // WHY: React Compiler would cache this clock read, so a later render would keep the old time. https://react.dev/reference/react-compiler/directives/use-no-memo
  const t = useTranslations()
  return (
    <>
      <GoalGroupLabel top={SPACING.s16}>
        {t('goals.form.deadlineQuestion')}{' '}
        <span style={{ color: 'var(--fg-3)', fontWeight: 400 }}>
          ({t('goals.form.deadlineOptional')})
        </span>
      </GoalGroupLabel>
      <div style={{ padding: "var(--orbit-space-0) var(--orbit-space-0) var(--orbit-space-16)" }}>
        {deadline ? (
          <div className="flex items-center" style={{ gap: 8 }}>
            <div className="flex-1">
              <DateField value={deadline} onChange={onChangeDeadline} />
            </div>
            <button
              type="button"
              className="appearance-none border-0 bg-transparent cursor-pointer inline-flex items-center justify-center rounded-full transition-colors duration-[var(--dur-hover-control)] ease-[var(--ease-standard)] hover:bg-[var(--bg-hover)] active:bg-[var(--bg-hover)]"
              style={{
                width: TOUCH_TARGET_MIN,
                height: TOUCH_TARGET_MIN,
                color: 'var(--fg-3)',
              }}
              aria-label={t('goals.form.removeDeadline')}
              onClick={() => onChangeDeadline('')}
            >
              <X size={16} strokeWidth={2} aria-hidden="true" />
            </button>
          </div>
        ) : (
          <div><ListRow placement="field" icon="plus" title={t('goals.form.addDeadline')} onClick={() => onChangeDeadline(formatAPIDate(new Date()))} /></div>
        )}
        {deadline && isGoalDeadlinePast(deadline) && (
          <p
            style={{
              marginTop: SPACING.s8,
              fontFamily: 'var(--font-sans)',
              fontSize: 14,
              color: 'var(--status-overdue-text)',
            }}
          >
            {t('goals.form.deadlineInPast')}
          </p>
        )}
      </div>
    </>
  )
}
