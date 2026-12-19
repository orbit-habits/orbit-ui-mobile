import { View } from 'react-native'
import { useRouter } from 'expo-router'
import { useTranslation } from 'react-i18next'
import { getHabitsToAvoid } from '@orbit/shared/utils'
import { ErrorState } from '@/components/ui/error-state'
import { IconButton } from '@/components/ui/icon-button'
import { RefreshCw } from '@/components/ui/icons'
import { ListRow } from '@/components/ui/list-row'
import { SettingsGroup } from '@/components/ui/settings-group'
import { useHabits } from '@/hooks/use-habit-queries'
import type { AppTokensV2 } from '@/lib/theme'
import { progressStyles } from './progress-styles'
import { SectionTitle } from './progress-window'

/** Each habit to avoid with its clean days. The list read with no date also holds the habits that are not due today. */
export function AvoidSection({ tokens }: Readonly<{ tokens: AppTokensV2 }>) {
  const { t } = useTranslation()
  const router = useRouter()
  const habits = useHabits({})
  const entries = habits.data ? getHabitsToAvoid(habits.data.habitsById) : []
  const failed = habits.isError && !habits.data
  if (!failed && entries.length === 0) return null
  return (
    <View testID="progress-avoid" style={progressStyles.windowSection}>
      <SectionTitle title={t('progressScreen.sections.avoid')} tokens={tokens} />
      {failed
        ? <ErrorState message={t('progressScreen.error')} action={<IconButton label={t('progressScreen.retry')} onClick={() => void habits.refetch()}><RefreshCw size={20} strokeWidth={1.5} accessible={false} /></IconButton>} />
        : <SettingsGroup>
            {entries.map((habit) => {
              const value = t('habits.cleanDays', { count: habit.cleanDays })
              return <ListRow key={habit.id} placement="column" textMode="personal" title={habit.title} value={value} accessibilityLabel={`${habit.title}, ${value}`} href={`/habits/${habit.id}`} onClick={() => router.push({ pathname: '/habits/[id]', params: { id: habit.id } })} />
            })}
          </SettingsGroup>}
    </View>
  )
}
