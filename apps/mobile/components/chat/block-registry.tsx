import { Fragment, type ReactNode } from 'react'
import { useTranslation } from 'react-i18next'
import { createChatBlockRegistry, storedBlockAnswer } from '@orbit/shared/chat'
import type { AnswerBlockProps, ChatBlockKind, MessageBubbleProps } from '@orbit/shared/chat'
import type { ChatBlockPart, ChatMessage, ReadBlockSnapshot } from '@orbit/shared/types/chat'
import { OneSmallStepCard } from './one-small-step-card'
import { HabitSuggestionsCard } from './habit-suggestions-card'
import { HabitListCard } from './habit-list-card'
import { HabitRankingCard } from './habit-ranking-card'
import { GoalListCard } from './goal-list-card'
import { MetricsCard } from './metrics-card'
import { PeriodTotalCard } from './period-total-card'
import { PeriodComparisonCard } from './period-comparison-card'
import { ReadBlockBoundary } from './read-block-frame'
import { PeriodInsightCard } from './period-insight-card'
import { DaySummaryCard } from './day-summary-card'
import { GamificationCard } from './gamification-card'
import { StreakCard } from './streak-card'
import { HabitMonthCard } from './habit-month-card'
import { CalendarCard } from './calendar-card'
import { RecordListCard } from './record-list-card'
import { AccountRowsCard } from './account-rows-card'
import { ChartCard } from './chart-card'

import { ChoiceBlock } from './choice-block'
import { PickListBlock } from './pick-list-block'
import { QuestionBlock } from './question-block'

type BlockContent = { [Kind in ChatBlockKind]: Extract<ChatBlockPart, { kind: Kind }>['block'] }
type OpenAction = MessageBubbleProps['onActionChipClick']

function HistoryAnsweredCard({ kind, block, savedAnswer, children }: Readonly<{
  kind: 'choice' | 'pickList' | 'question'
  block: BlockContent['choice' | 'pickList' | 'question']
  savedAnswer: AnswerBlockProps['savedAnswer']
  children: (savedAnswer: AnswerBlockProps['savedAnswer']) => ReactNode
}>) {
  const { t, i18n } = useTranslation()
  const locale = i18n.language
  return children(savedAnswer ?? storedBlockAnswer({ kind, block }, { yes: t('common.yes'), no: t('common.no'), answered: options => t('chat.choice.answered', { options }) }, locale))
}

const blockRenderers: { [Kind in ChatBlockKind]: (block: BlockContent[Kind], onOpen: OpenAction, answerProps: Omit<AnswerBlockProps, 'definition'> & { message?: ChatMessage; onSendMessage?: MessageBubbleProps['onSendMessage'] }) => ReactNode } = {
  oneSmallStep: (block, _onOpen, props) => <OneSmallStepCard card={block} onSendMessage={props.onSendMessage} interaction={props.interaction} />,
  habitSuggestions: (block, _onOpen, props) => props.message ? <HabitSuggestionsCard card={block} message={props.message} isOnline={props.interaction?.isOnline} /> : null,
  habitRanking: (block, _onOpen, props) => <HabitRankingCard habitRanking={block} isOnline={props.interaction?.isOnline} />,
  habitList: block => <HabitListCard habitList={block} />,
  goalList: (block, onOpen) => <GoalListCard goalList={block} onOpenGoal={id => onOpen?.(id, 'CreateGoal')} />,
  metrics: block => <MetricsCard metricsCard={block} />,
  periodTotal: block => <PeriodTotalCard card={block} />,
  periodComparison: block => <PeriodComparisonCard card={block} />,
  periodInsight: block => <PeriodInsightCard periodInsight={block} />,
  daySummary: block => <DaySummaryCard daySummary={block} />,
  gamification: block => <GamificationCard card={block} />,
  streak: block => <StreakCard streakCard={block} />,
  calendar: block => <CalendarCard calendarCard={block} />,
  habitMonth: block => <HabitMonthCard card={block} />,
  recordList: block => <RecordListCard recordList={block} />,
  accountRows: block => <AccountRowsCard accountRows={block} />,
  chart: block => <ChartCard chart={block} />,
  choice: (block, _onOpen, props) => <HistoryAnsweredCard key={block.blockId} kind="choice" block={block} savedAnswer={props.savedAnswer}>{savedAnswer => <ChoiceBlock block={block} {...props} savedAnswer={savedAnswer} />}</HistoryAnsweredCard>,
  pickList: (block, _onOpen, props) => <HistoryAnsweredCard key={block.blockId} kind="pickList" block={block} savedAnswer={props.savedAnswer}>{savedAnswer => <PickListBlock block={block} {...props} savedAnswer={savedAnswer} />}</HistoryAnsweredCard>,
  question: (block, _onOpen, props) => <HistoryAnsweredCard key={block.blockId} kind="question" block={block} savedAnswer={props.savedAnswer}>{savedAnswer => <QuestionBlock block={block} {...props} savedAnswer={savedAnswer} />}</HistoryAnsweredCard>,
}

const blockRegistry = createChatBlockRegistry(blockRenderers)

export function ChatBlock<Kind extends ChatBlockKind>({ part, onActionChipClick, interaction, expired, savedAnswers, message, onSendMessage }: Readonly<{
  part: { kind: Kind; block: BlockContent[Kind] }
  message?: ChatMessage
  onSendMessage?: MessageBubbleProps['onSendMessage']
  savedAnswers?: ChatMessage['blockAnswers']
  interaction?: AnswerBlockProps['interaction']
  expired?: boolean
  onActionChipClick: OpenAction
}>) {
  const savedAnswer = 'blockId' in part.block ? savedAnswers?.[part.block.blockId] : undefined
  if ('read' in part.block && part.block.read) {
    const snapshot = { kind: part.kind, block: part.block, read: part.block.read } as ReadBlockSnapshot
    return <ReadBlockBoundary snapshot={snapshot} onSendMessage={onSendMessage} interaction={interaction}>{current => <Fragment key={current.read.revision}>{blockRegistry[part.kind](current.block as BlockContent[Kind], onActionChipClick, { interaction, expired, savedAnswer, message, onSendMessage })}</Fragment>}</ReadBlockBoundary>
  }
  return blockRegistry[part.kind](part.block, onActionChipClick, { interaction, expired, savedAnswer, message, onSendMessage })
}
