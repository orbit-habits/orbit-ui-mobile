import { createElement, Fragment, type ReactElement, type ReactNode } from 'react'
import { useTranslation } from 'react-i18next'
import { createChatBlockComponent } from '@orbit/shared/chat'
import { OneSmallStepCard } from './one-small-step-card'
import { HabitSuggestionsCard } from './habit-suggestions-card'
import { HabitRankingCard } from './habit-ranking-card'
import { HabitListCard } from './habit-list-card'
import { GoalListCard } from './goal-list-card'
import { MetricsCard } from './metrics-card'
import { PeriodTotalCard } from './period-total-card'
import { PeriodComparisonCard } from './period-comparison-card'
import { PeriodInsightCard } from './period-insight-card'
import { DaySummaryCard } from './day-summary-card'
import { GamificationCard } from './gamification-card'
import { StreakCard } from './streak-card'
import { CalendarCard } from './calendar-card'
import { HabitMonthCard } from './habit-month-card'
import { RecordListCard } from './record-list-card'
import { AccountRowsCard } from './account-rows-card'
import { ChartCard } from './chart-card'
import { ChoiceBlock } from './choice-block'
import { PickListBlock } from './pick-list-block'
import { QuestionBlock } from './question-block'
import { ReadBlockBoundary } from './read-block-frame'

export const ChatBlock = createChatBlockComponent<ReactNode, ReactElement>({
  createElement: createElement as Parameters<typeof createChatBlockComponent<ReactNode, ReactElement>>[0]['createElement'],
  Fragment,
  useAnsweredWords: () => {
    const { t, i18n } = useTranslation()
    return { locale: i18n.language, words: { yes: t('common.yes'), no: t('common.no'), answered: (options) => t('chat.choice.answered', { options }) } }
  },
  cards: { OneSmallStepCard, HabitSuggestionsCard, HabitRankingCard, HabitListCard, GoalListCard, MetricsCard, PeriodTotalCard, PeriodComparisonCard, PeriodInsightCard, DaySummaryCard, GamificationCard, StreakCard, CalendarCard, HabitMonthCard, RecordListCard, AccountRowsCard, ChartCard, ChoiceBlock, PickListBlock, QuestionBlock, ReadBlockBoundary },
})
