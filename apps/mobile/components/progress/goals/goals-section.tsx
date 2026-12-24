import { AccessibilityInfo, StyleSheet, Text, View } from 'react-native'
import { useTranslation } from 'react-i18next'
import DraggableFlatList, { type DragEndParams, type RenderItemParams } from 'react-native-draggable-flatlist'
import { useSafeAreaInsets } from 'react-native-safe-area-context'
import type { Goal, GoalPositionItem } from '@orbit/shared/types/goal'
import { buildGoalMovePositions, filterProgressGoals, mergeViewGoalOrder, type ProgressGoalFilter } from '@orbit/shared/utils'
import { usePaperTokens } from '@/components/kit/paper'
import { SIZES } from '@/components/kit/sizes'
import { useScreen } from '@/components/kit/use-screen'
import { GoalLane } from '@/components/goals/goal-lane'
import { useShellScrollerClearance } from '@/components/shell/shell-scroller-clearance'
import { PillButton } from '@/components/ui/pill-button'
import { Answers } from '@/components/kit/answers'
import { useReorderGoals } from '@/hooks/use-goals'
import { kitType } from '@/lib/theme'

interface GoalsSectionProps {
  goals: readonly Goal[]
  filter: ProgressGoalFilter
  setFilter: (filter: ProgressGoalFilter) => void
  onOpenGoal: (goalId: string) => void
  onRegisterGoal: (goalId: string, instance: View | null) => void
  sweepFrom: (goal: Goal) => number | null
  onSwept: (goalId: string) => void
}

const announce = (message: string) => AccessibilityInfo.announceForAccessibility(message)

/** The goals as lines to their flags, in the order that the person set by hand. The list owns its scroll, so a drag never nests two lists. */
export function GoalsSection({ goals, onOpenGoal, onRegisterGoal, filter, setFilter, sweepFrom, onSwept }: Readonly<GoalsSectionProps>) {
  const { t } = useTranslation()
  const tokens = usePaperTokens()
  const { margin } = useScreen()
  const { bottom } = useSafeAreaInsets()
  const clearance = useShellScrollerClearance()
  const reorder = useReorderGoals()
  const filtered = filterProgressGoals(goals, filter)
  const canReorder = (filter === 'all' || filter === 'active') && !reorder.isPending
  const commitMove = (positions: GoalPositionItem[], goalId: string, target: number) => {
    const goal = goals.find((item) => item.id === goalId)
    if (goal) reorder.mutate(positions, { onSuccess: () => announce(t('progressScreen.goals.reorderMoved', { title: goal.title, position: target + 1, total: filtered.length })) })
  }
  const move = (goalId: string, target: number) => {
    const currentIndex = filtered.findIndex((item) => item.id === goalId)
    const goal = filtered[currentIndex]
    if (!goal) return
    const neighbour = filtered[target]
    const positions = neighbour ? buildGoalMovePositions(goals, goalId, goals.findIndex((item) => item.id === neighbour.id)) : null
    if (!positions) { announce(t('progressScreen.goals.reorderBoundary', { title: goal.title, position: currentIndex + 1, total: filtered.length })); return }
    commitMove(positions, goalId, target)
  }
  const handleDragEnd = ({ data, from, to }: DragEndParams<Goal>) => {
    if (!canReorder || from === to) return
    reorder.mutate(mergeViewGoalOrder(goals, filtered, data).map((goal, position) => ({ id: goal.id, position })))
  }
  const renderGoal = ({ item, getIndex, drag, isActive }: RenderItemParams<Goal>) => {
    const index = getIndex() ?? goals.findIndex((goal) => goal.id === item.id)
    return <GoalLane goal={item} index={filtered.indexOf(item)} total={filtered.length} canReorder={canReorder && index >= 0} isDragging={isActive} sweepFrom={sweepFrom(item)} onSwept={() => onSwept(item.id)} onDrag={drag} onMove={move} onOpen={() => onOpenGoal(item.id)} onRegister={onRegisterGoal} />
  }
  const end = clearance === 0 ? bottom + SIZES.scroll.bottom : clearance
  const footer = <View style={styles.footer}>{canReorder && filtered.length > 1 ? <Text style={[kitType.note, { color: tokens.fg3 }]}>{t('goals.reorderHint')}</Text> : null}{reorder.isError ? <Text accessibilityRole="alert" style={[kitType.note, { color: tokens.fg2 }]}>{t('progressScreen.goals.reorderError')}</Text> : null}</View>
  return (
    <View testID="progress-goals-section" style={styles.section}>
      <View style={{ paddingHorizontal: margin, paddingTop: SIZES.scroll.top }}>
        <Answers oneLine label={t('progressScreen.goals.views')} value={filter} onChange={setFilter} options={[{ value: 'active', label: t('progressScreen.goals.active') }, { value: 'all', label: t('progressScreen.goals.all') }, { value: 'completed', label: t('progressScreen.goals.completed') }, { value: 'abandoned', label: t('progressScreen.goals.abandoned') }]} />
      </View>
      {filtered.length === 0
        ? <View style={[styles.empty, { paddingHorizontal: margin }]}><Text style={[kitType.lead, { color: tokens.fg2 }]}>{t('progressScreen.goals.filterEmpty')}</Text><PillButton variant="ghost" onPress={() => setFilter('all')}>{t('progressScreen.goals.clearFilter')}</PillButton></View>
        : <DraggableFlatList testID="progress-goals-scroller" data={filtered} keyExtractor={(goal) => goal.id} renderItem={renderGoal} onDragEnd={handleDragEnd} activationDistance={5} ItemSeparatorComponent={Separator} ListFooterComponent={footer}
          showsVerticalScrollIndicator={false} contentContainerStyle={{ paddingHorizontal: margin, paddingTop: 24, paddingBottom: end }} />}
    </View>
  )
}

function Separator() {
  return <View style={styles.separator} />
}

const styles = StyleSheet.create({
  section: { flex: 1 },
  separator: { height: 44 },
  footer: { paddingTop: 24, gap: 8 },
  empty: { alignItems: 'flex-start', gap: 12, paddingTop: 16 },
})
