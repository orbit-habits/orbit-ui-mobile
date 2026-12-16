import type { ChatClientContext } from '../types/chat'
import { resolveHourCycle } from '../utils/locale-format'
import { CHAT_BLOCK_KINDS } from './block-kinds'

interface ChatClientContextOptions {
  platform: ChatClientContext['platform']
  locale: string
  uses24HourClock?: boolean
  messageOrigin?: ChatClientContext['messageOrigin']
  entryPointIntent?: ChatClientContext['entryPointIntent']
  previousStartingStep?: ChatClientContext['previousStartingStep']
  conversationId?: string
  dismissedOfferKeys?: string[]
  selectedOfferKey?: string | null
}

export function buildChatClientContext({
  platform,
  locale,
  uses24HourClock,
  messageOrigin,
  entryPointIntent,
  previousStartingStep,
  conversationId,
  dismissedOfferKeys,
  selectedOfferKey,
}: ChatClientContextOptions): ChatClientContext {
  return {
    platform,
    locale,
    timeFormat: resolveHourCycle(uses24HourClock, locale) === 'h23' ? '24h' : '12h',
    currentAppArea: 'chat',
    supportsHabitListCard: true,
    supportsHabitListDoneStatus: true,
    supportsDatedHabitListCard: true,
    supportsSkippedHabitRows: true,
    supportsHabitHistoryCard: true,
    supportsGoalListCard: true,
    supportsMetricsCard: true,
    supportsPeriodInsightCard: true,
    supportsDaySummaryCard: true,
    supportsStreakCard: true,
    supportsCalendarCard: true,
    supportsRecordListCard: true,
    supportsAccountRowsCard: true,
    supportsPendingOperationChanges: true,
    supportsPendingOperationPlacement: true,
    supportsPendingOperationEntityDetail: true,
    supportsToolSteps: true,
    supportsFollowUps: true,
    supportsFollowUpContext: true,
    supportsStartingStepContext: true,
    supportsMessageAllowance: true,
    supportsCompletedHabitsMetric: true,
    supportsParts: true,
    partKinds: [...CHAT_BLOCK_KINDS],
    ...(conversationId ? { supportsProactiveOffers: true, conversationId, dismissedOfferKeys: dismissedOfferKeys?.slice(-100), selectedOfferKey } : {}),
    ...(previousStartingStep ? { previousStartingStep } : {}),
    ...(messageOrigin ? { messageOrigin } : {}),
    ...(entryPointIntent ? { entryPointIntent } : {}),
  }
}
