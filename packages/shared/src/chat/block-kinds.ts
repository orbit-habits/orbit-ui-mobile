import type { ChatBlockPart, ChatMessage, ReadBlockSnapshot } from '../types/chat'
import type { AnswerBlockProps } from './block-answer'
import type { MessageBubbleProps } from './message-bubble'
import { storedBlockAnswer } from './stored-block-answer'

export const CHAT_BLOCK_KINDS = [
  'habitList',
  'goalList',
  'metrics',
  'periodTotal',
  'periodComparison',
  'periodInsight',
  'daySummary',
  'streak',
  'gamification',
  'calendar',
  'recordList',
  'accountRows',
  'choice',
  'pickList',
  'question',
  'habitRanking',
  'habitMonth',
  'habitSuggestions',
  'oneSmallStep',
  'chart',
] as const

export type ChatBlockKind = (typeof CHAT_BLOCK_KINDS)[number]

export function createChatBlockRegistry<Registry extends Record<ChatBlockKind, unknown>>(renderers: Registry): Pick<Registry, ChatBlockKind> {
  for (const kind of CHAT_BLOCK_KINDS) {
    if (typeof renderers[kind] !== 'function') throw new Error(`Missing chat block renderer: ${kind}`)
  }
  return Object.fromEntries(CHAT_BLOCK_KINDS.map((kind) => [kind, renderers[kind]])) as Pick<Registry, ChatBlockKind>
}

type BlockContent = { [Kind in ChatBlockKind]: Extract<ChatBlockPart, { kind: Kind }>['block'] }
type OpenAction = MessageBubbleProps['onActionChipClick']
type AnswerContext = Omit<AnswerBlockProps, 'definition'> & {
  message?: ChatMessage
  onSendMessage?: MessageBubbleProps['onSendMessage']
}
type CardComponent<Props, TNode> = (props: Props) => TNode

export interface ChatBlockCards<TNode> {
  OneSmallStepCard: CardComponent<{ card: BlockContent['oneSmallStep']; onSendMessage?: MessageBubbleProps['onSendMessage']; interaction?: AnswerBlockProps['interaction'] }, TNode>
  HabitSuggestionsCard: CardComponent<{ card: BlockContent['habitSuggestions']; message: ChatMessage; isOnline?: boolean }, TNode>
  HabitRankingCard: CardComponent<{ habitRanking: BlockContent['habitRanking']; isOnline?: boolean }, TNode>
  HabitListCard: CardComponent<{ habitList: BlockContent['habitList'] }, TNode>
  GoalListCard: CardComponent<{ goalList: BlockContent['goalList']; onOpenGoal: (id: string) => void }, TNode>
  MetricsCard: CardComponent<{ metricsCard: BlockContent['metrics'] }, TNode>
  PeriodTotalCard: CardComponent<{ card: BlockContent['periodTotal'] }, TNode>
  PeriodComparisonCard: CardComponent<{ card: BlockContent['periodComparison'] }, TNode>
  PeriodInsightCard: CardComponent<{ periodInsight: BlockContent['periodInsight'] }, TNode>
  DaySummaryCard: CardComponent<{ daySummary: BlockContent['daySummary'] }, TNode>
  GamificationCard: CardComponent<{ card: BlockContent['gamification'] }, TNode>
  StreakCard: CardComponent<{ streakCard: BlockContent['streak'] }, TNode>
  CalendarCard: CardComponent<{ calendarCard: BlockContent['calendar'] }, TNode>
  HabitMonthCard: CardComponent<{ card: BlockContent['habitMonth'] }, TNode>
  RecordListCard: CardComponent<{ recordList: BlockContent['recordList'] }, TNode>
  AccountRowsCard: CardComponent<{ accountRows: BlockContent['accountRows'] }, TNode>
  ChartCard: CardComponent<{ chart: BlockContent['chart'] }, TNode>
  ChoiceBlock: CardComponent<{ block: BlockContent['choice'] } & AnswerContext, TNode>
  PickListBlock: CardComponent<{ block: BlockContent['pickList'] } & AnswerContext, TNode>
  QuestionBlock: CardComponent<{ block: BlockContent['question'] } & AnswerContext, TNode>
  ReadBlockBoundary: CardComponent<{
    snapshot: ReadBlockSnapshot
    onSendMessage?: MessageBubbleProps['onSendMessage']
    interaction?: AnswerBlockProps['interaction']
    children: (current: ReadBlockSnapshot) => TNode
  }, TNode>
}

export function createChatBlockComponent<TNode, TElement extends TNode = TNode>({
  createElement,
  Fragment,
  useAnsweredWords,
  cards,
}: {
  createElement: (type: unknown, props?: Record<string, unknown> | null, ...children: TNode[]) => TElement
  Fragment: unknown
  useAnsweredWords: () => {
    locale: string
    words: { yes: string; no: string; answered: (options: string) => string }
  }
  cards: ChatBlockCards<TNode>
}) {
  function HistoryAnsweredCard({
    kind,
    block,
    savedAnswer,
    children,
  }: Readonly<{
    kind: 'choice' | 'pickList' | 'question'
    block: BlockContent['choice' | 'pickList' | 'question']
    savedAnswer: AnswerBlockProps['savedAnswer']
    children: (savedAnswer: AnswerBlockProps['savedAnswer']) => TElement
  }>): TElement {
    const { locale, words } = useAnsweredWords()
    return children(savedAnswer ?? storedBlockAnswer({ kind, block }, words, locale))
  }

  const blockRegistry = createChatBlockRegistry<{
    [Kind in ChatBlockKind]: (block: BlockContent[Kind], onOpen: OpenAction, props: AnswerContext) => TElement | null
  }>({
    oneSmallStep: (block, _onOpen, props) => createElement(cards.OneSmallStepCard, { card: block, onSendMessage: props.onSendMessage, interaction: props.interaction }),
    habitSuggestions: (block, _onOpen, props) => (props.message ? createElement(cards.HabitSuggestionsCard, { card: block, message: props.message, isOnline: props.interaction?.isOnline }) : null),
    habitRanking: (block, _onOpen, props) => createElement(cards.HabitRankingCard, { habitRanking: block, isOnline: props.interaction?.isOnline }),
    habitList: (block) => createElement(cards.HabitListCard, { habitList: block }),
    goalList: (block, onOpen) => createElement(cards.GoalListCard, { goalList: block, onOpenGoal: (id: string) => onOpen?.(id, 'CreateGoal') }),
    metrics: (block) => createElement(cards.MetricsCard, { metricsCard: block }),
    periodTotal: (block) => createElement(cards.PeriodTotalCard, { card: block }),
    periodComparison: (block) => createElement(cards.PeriodComparisonCard, { card: block }),
    periodInsight: (block) => createElement(cards.PeriodInsightCard, { periodInsight: block }),
    daySummary: (block) => createElement(cards.DaySummaryCard, { daySummary: block }),
    gamification: (block) => createElement(cards.GamificationCard, { card: block }),
    streak: (block) => createElement(cards.StreakCard, { streakCard: block }),
    calendar: (block) => createElement(cards.CalendarCard, { calendarCard: block }),
    habitMonth: (block) => createElement(cards.HabitMonthCard, { card: block }),
    recordList: (block) => createElement(cards.RecordListCard, { recordList: block }),
    accountRows: (block) => createElement(cards.AccountRowsCard, { accountRows: block }),
    chart: (block) => createElement(cards.ChartCard, { chart: block }),
    choice: (block, _onOpen, props) =>
      createElement(HistoryAnsweredCard, {
        key: block.blockId,
        kind: 'choice',
        block,
        savedAnswer: props.savedAnswer,
        children: (savedAnswer: AnswerBlockProps['savedAnswer']) => createElement(cards.ChoiceBlock, { block, ...props, savedAnswer }),
      }),
    pickList: (block, _onOpen, props) =>
      createElement(HistoryAnsweredCard, {
        key: block.blockId,
        kind: 'pickList',
        block,
        savedAnswer: props.savedAnswer,
        children: (savedAnswer: AnswerBlockProps['savedAnswer']) => createElement(cards.PickListBlock, { block, ...props, savedAnswer }),
      }),
    question: (block, _onOpen, props) =>
      createElement(HistoryAnsweredCard, {
        key: block.blockId,
        kind: 'question',
        block,
        savedAnswer: props.savedAnswer,
        children: (savedAnswer: AnswerBlockProps['savedAnswer']) => createElement(cards.QuestionBlock, { block, ...props, savedAnswer }),
      }),
  })

  return function ChatBlock<Kind extends ChatBlockKind>({
    part,
    onActionChipClick,
    interaction,
    expired,
    savedAnswers,
    message,
    onSendMessage,
  }: Readonly<{
    part: { kind: Kind; block: BlockContent[Kind] }
    message?: ChatMessage
    onSendMessage?: MessageBubbleProps['onSendMessage']
    savedAnswers?: ChatMessage['blockAnswers']
    interaction?: AnswerBlockProps['interaction']
    expired?: boolean
    onActionChipClick: OpenAction
  }>): TElement | null {
    const savedAnswer = 'blockId' in part.block ? savedAnswers?.[part.block.blockId] : undefined
    const context: AnswerContext = { interaction, expired, savedAnswer, message, onSendMessage }
    if ('read' in part.block && part.block.read) {
      const snapshot = { kind: part.kind, block: part.block, read: part.block.read } as ReadBlockSnapshot
      return createElement(cards.ReadBlockBoundary, {
        snapshot,
        onSendMessage,
        interaction,
        children: (current: ReadBlockSnapshot) =>
          createElement(
            Fragment,
            { key: current.read.revision },
            ...(blockRegistry[part.kind](current.block as BlockContent[Kind], onActionChipClick, context) === null
              ? []
              : [blockRegistry[part.kind](current.block as BlockContent[Kind], onActionChipClick, context) as TNode]),
          ),
      })
    }
    return blockRegistry[part.kind](part.block, onActionChipClick, context)
  }
}
