import { createElement, Fragment, type ReactElement, type ReactNode } from 'react'
import { useLocale, useTranslations } from 'next-intl'
import { createChatBlockComponent } from '@orbit/shared/chat'
import { AccountRowsCard } from './account-rows-card'
import { CalendarCard } from './calendar-card'
import { ChartCard } from './chart-card'
import { ChoiceBlock } from './choice-block'
import { DaySummaryCard } from './day-summary-card'
import { GamificationCard } from './gamification-card'
import { GoalListCard } from './goal-list-card'
import { HabitListCard } from './habit-list-card'
import { HabitMonthCard } from './habit-month-card'
import { HabitRankingCard } from './habit-ranking-card'
import { HabitSuggestionsCard } from './habit-suggestions-card'
import { MetricsCard } from './metrics-card'
import { OneSmallStepCard } from './one-small-step-card'
import { PeriodComparisonCard } from './period-comparison-card'
import { PeriodInsightCard } from './period-insight-card'
import { PeriodTotalCard } from './period-total-card'
import { PickListBlock } from './pick-list-block'
import { QuestionBlock } from './question-block'
import { ReadBlockBoundary } from './read-block-frame'
import { RecordListCard } from './record-list-card'
import { StreakCard } from './streak-card'

export const ChatBlock = createChatBlockComponent<ReactNode, ReactElement>({
  createElement: createElement as Parameters<typeof createChatBlockComponent<ReactNode, ReactElement>>[0]['createElement'],
  Fragment,
  useAnsweredWords: () => {
    const t = useTranslations()
    return { locale: useLocale(), words: { yes: t('common.yes'), no: t('common.no'), answered: (options) => t('chat.choice.answered', { options }) } }
  },
  cards: { OneSmallStepCard, HabitSuggestionsCard, HabitRankingCard, HabitListCard, GoalListCard, MetricsCard, PeriodTotalCard, PeriodComparisonCard, PeriodInsightCard, DaySummaryCard, GamificationCard, StreakCard, CalendarCard, HabitMonthCard, RecordListCard, AccountRowsCard, ChartCard, ChoiceBlock, PickListBlock, QuestionBlock, ReadBlockBoundary },
})
