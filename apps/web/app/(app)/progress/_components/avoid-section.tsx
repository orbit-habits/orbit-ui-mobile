'use client'

import { useTranslations } from 'next-intl'
import { getHabitsToAvoid } from '@orbit/shared/utils'
import { ErrorState } from '@/components/ui/error-state'
import { IconButton } from '@/components/ui/icon-button'
import { RefreshCw } from '@/components/ui/icons'
import { ListRow } from '@/components/ui/list-row'
import { SettingsGroup } from '@/components/ui/settings-group'
import { useHabits } from '@/hooks/use-habit-queries'
import { WindowFrame } from './progress-window-skeleton'

/** Each habit to avoid with its clean days. The list read with no date also holds the habits that are not due today. */
export function AvoidSection() {
  const t = useTranslations()
  const habits = useHabits({})
  const entries = habits.data ? getHabitsToAvoid(habits.data.habitsById) : []
  const failed = habits.isError && !habits.data
  if (!failed && entries.length === 0) return null
  return (
    <WindowFrame title={t('progressScreen.sections.avoid')}>
      {failed
        ? <ErrorState message={t('progressScreen.error')} action={<IconButton label={t('progressScreen.retry')} onClick={() => void habits.refetch()}><RefreshCw size={20} strokeWidth={1.5} aria-hidden="true" /></IconButton>} />
        : <SettingsGroup>
            {entries.map((habit) => {
              const value = t('habits.cleanDays', { count: habit.cleanDays })
              return <ListRow key={habit.id} placement="column" textMode="personal" title={habit.title} value={value} accessibilityLabel={`${habit.title}, ${value}`} href={`/habits/${habit.id}`} />
            })}
          </SettingsGroup>}
    </WindowFrame>
  )
}
