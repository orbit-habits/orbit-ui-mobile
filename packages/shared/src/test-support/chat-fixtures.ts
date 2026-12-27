import type {
  AgentOperationResult,
  AgentPolicyDenial,
  PendingAgentOperation,
} from '../types/ai'
import type {
  ActionResult,
  ChatMessage,
  GoalListCard,
  HabitListCard,
  SuggestedSubHabit,
} from '../types/chat'
import type { OneSmallStepCard } from '../contracts/blocks/one-small-step'
import type { BulkCreateResponse } from '../types/habit'

export const failedReadOperationFixture = {
  operationId: 'get_retrospective',
  sourceName: 'get_retrospective',
  riskClass: 'Low',
  confirmationRequirement: 'None',
  status: 'Failed',
  summary: null,
  targetId: null,
  targetName: null,
  policyReason: null,
  pendingOperationId: null,
  payload: null,
  errorCode: 'NO_HABITS_FOR_PERIOD',
  access: 'read',
} as const

export const breakdownSubHabits: SuggestedSubHabit[] = [
  { title: 'Dishes', description: '', frequencyUnit: 'Day' },
  { title: 'Laundry', description: '', frequencyUnit: 'Week' },
]

export const habitListCardFixture: HabitListCard = {
  scope: 'today',
  items: ['Water', 'Walk', 'Read', 'Stretch'].map((title, index) => ({
    id: `habit-${index + 1}`,
    title,
    depth: 0,
    isBadHabit: false,
    status: 'today',
  })),
}

export const goalListCardFixture: GoalListCard = {
  items: [
    {
      id: 'goal-1',
      title: 'Run 10 km',
      current: 4,
      target: 10,
      unit: 'km',
    },
  ],
}

export const agentPolicyDenialFixture: AgentPolicyDenial = {
  operationId: 'policy-1',
  sourceName: 'account.manage',
  riskClass: 'High',
  confirmationRequirement: 'StepUp',
  reason: 'direct_user_flow_required',
}

export function makeActionResult(
  overrides: Partial<ActionResult> = {},
): ActionResult {
  return {
    type: 'LogHabit',
    status: 'Success',
    entityId: 'habit-1',
    entityName: 'Meditate',
    ...overrides,
  }
}

export function makePendingAgentOperation(
  overrides: Partial<PendingAgentOperation> = {},
): PendingAgentOperation {
  return {
    id: 'pending-1',
    capabilityId: 'habits.delete',
    displayName: 'DeleteHabit',
    summary: 'raw server summary',
    riskClass: 'Destructive',
    confirmationRequirement: 'FreshConfirmation',
    expiresAtUtc: '2026-09-02T12:00:00Z',
    ...overrides,
  }
}

export function makeAgentOperationResult(
  status: AgentOperationResult['status'],
  index: number,
): AgentOperationResult {
  return {
    operationId: `operation-${index}`,
    sourceName: 'CreateHabit',
    riskClass: status === 'Failed' ? 'Destructive' : 'Low',
    confirmationRequirement: 'None',
    status,
    targetName: `Habit ${index}`,
  }
}

export function makeHeldHabitMessage(overrides: Partial<ChatMessage> = {}): ChatMessage {
  return {
    id: 'held-habit-message',
    role: 'ai',
    content: 'Review the habit.',
    timestamp: new Date('2026-09-29T12:00:00Z'),
    pendingOperations: [makePendingAgentOperation({
      id: 'held-habit',
      capabilityId: 'habits.write',
      displayName: 'CreateHabit',
      riskClass: 'Low',
      confirmationRequirement: 'None',
      previewFingerprint: 'habit-preview',
      changeTargetCount: 1,
      items: [{
        itemId: 'new-habit',
        entityId: null,
        entityName: 'Beber água',
        stateFingerprint: 'habit-state',
        fields: [{ entityId: 'new-habit', entityName: 'Beber água', field: 'title', oldValue: null, newValue: 'Beber água', valueType: 'string' }],
      }],
    })],
    ...overrides,
  }
}

export function makeHeldGoalMessage(overrides: Partial<ChatMessage> = {}): ChatMessage {
  const message = makeHeldHabitMessage()
  return {
    ...message,
    pendingOperations: [makePendingAgentOperation({
      id: 'held-goal',
      capabilityId: 'goals.write',
      displayName: 'CreateGoal',
      riskClass: 'Low',
      confirmationRequirement: 'None',
      previewFingerprint: 'goal-preview',
      changeTargetCount: 1,
      items: [{
        itemId: 'new-goal', entityId: null, entityName: 'Run 10 km', stateFingerprint: 'goal-state',
        fields: [{ entityId: 'new-goal', entityName: 'Run 10 km', field: 'title', oldValue: null, newValue: 'Run 10 km', valueType: 'string' }],
      }],
    })],
    ...overrides,
  }
}

export function makeClarificationPreviewMessage(overrides: Partial<ChatMessage> = {}): ChatMessage {
  return makeHeldHabitMessage({
    pendingOperations: [],
    actions: [makeActionResult({
      type: 'CreateHabit', status: 'NeedsClarification', entityName: 'Beber água',
      clarificationRequest: {
        question: 'habits.clarification.questionFallback',
        operationId: '00000000-0000-4000-8000-000000000001',
        missingArgumentKey: 'frequency_unit',
        quickActions: [{ label: 'habits.clarification.quickAction.daily', value: 'daily' }],
      },
    })],
    ...overrides,
  })
}

export function makeBulkCreateResponse(
  statuses: Array<'Success' | 'Failed'>,
): BulkCreateResponse {
  return {
    results: statuses.map((status, index) => ({
      index,
      status,
      habitId: status === 'Success' ? `habit-${index}` : null,
      title: breakdownSubHabits[index]?.title ?? null,
      error: status === 'Failed' ? 'failed' : null,
      field: null,
    })),
  }
}

export const pendingWriteSummaryCases = [
  { name: 'abandon goal', field: 'status', newValue: 'Abandoned', proposedValue: 'Abandoned', oldValue: 'Active', capabilityId: 'goals.write', english: 'Mark abandoned', portuguese: 'Abandonar meta' },
  { name: 'complete goal', field: 'status', newValue: 'Completed', proposedValue: 'Completed', oldValue: 'Active', capabilityId: 'goals.write', english: 'Complete goal', portuguese: 'Concluir meta' },
  { name: 'reopen goal', field: 'status', newValue: 'Active', proposedValue: 'Active', oldValue: 'Completed', capabilityId: 'goals.write', english: 'Reopen goal', portuguese: 'Reabrir meta' },
  { name: 'set goal progress', field: 'current_value', newValue: '100', proposedValue: 100, oldValue: '20', capabilityId: 'goals.write', english: 'Set progress to 100', portuguese: 'Definir progresso: 100' },
  { name: 'reset goal progress', field: 'current_value', newValue: '0', proposedValue: 0, oldValue: '20', capabilityId: 'goals.write', english: 'Set progress to 0', portuguese: 'Definir progresso: 0' },
  { name: 'replace tag names', field: 'tag_names', newValue: '["Reading","Evening"]', proposedValue: ['Reading', 'Evening'], oldValue: 'Morning', capabilityId: 'tags.write', english: 'Replace all tags with: Reading, Evening', portuguese: 'Substituir todas as tags por: Reading, Evening' },
  { name: 'remove all tags', field: 'tag_ids', newValue: '[]', proposedValue: [], oldValue: 'Morning', capabilityId: 'tags.write', english: 'Remove all tags', portuguese: 'Remover todas as tags' },
  { name: 'replace tag ids', field: 'tag_ids', newValue: '["00000000-0000-4000-8000-000000000002"]', proposedValue: ['00000000-0000-4000-8000-000000000002'], oldValue: 'Morning', capabilityId: 'tags.write', english: 'Replace all tags with 1 selected tag', portuguese: 'Substituir todas as tags por 1 tag selecionada' },
] as const

export function makePendingWriteSummaryOperation(scenario: typeof pendingWriteSummaryCases[number]): PendingAgentOperation {
  const entityId = '00000000-0000-4000-8000-000000000001'
  const entityName = 'Read'
  const fields = [
    { entityId, entityName, field: scenario.capabilityId === 'goals.write' ? 'goal_id' : 'habit_id', oldValue: null, newValue: entityId, proposedValue: entityId, valueType: 'text', isEditable: false },
    { entityId, entityName, field: scenario.field, oldValue: scenario.oldValue, newValue: scenario.newValue, proposedValue: scenario.proposedValue, valueType: typeof scenario.proposedValue === 'number' ? 'number' : 'text', isEditable: scenario.field !== 'tag_ids' },
  ]
  return makePendingAgentOperation({ capabilityId: scenario.capabilityId, riskClass: 'Low', confirmationRequirement: 'None',
    changes: fields, items: [{ itemId: entityId, entityId, entityName, fields, stateFingerprint: 'target-state' }], changeTargetCount: 1 })
}

export const partialScheduleSummaryCases = [
  { name: 'change habit polarity', fields: [
    { field: 'is_bad_habit', oldValue: 'false', newValue: 'True', proposedValue: true },
  ], english: 'Build this habit → Reduce this habit', portuguese: 'Fortalecer este hábito → Reduzir este hábito' },
  { name: 'change flexible tracking without a schedule', fields: [
    { field: 'is_flexible', oldValue: 'true', newValue: 'False', proposedValue: false },
  ], english: 'Choose any day → Keep fixed days', portuguese: 'Escolher qualquer dia → Manter dias fixos' },
  { name: 'change general tracking without a schedule', fields: [
    { field: 'is_general', oldValue: 'true', newValue: 'False', proposedValue: false },
  ], english: 'No date → Follow a schedule', portuguese: 'Sem data → Seguir um horário' },
  { name: 'change cadence and habit polarity together', fields: [
    { field: 'frequency_unit', oldValue: 'Week', newValue: 'Day', proposedValue: 'Day' },
    { field: 'frequency_quantity', oldValue: '1', newValue: '1', proposedValue: 1 },
    { field: 'is_bad_habit', oldValue: 'true', newValue: 'False', proposedValue: false },
  ], english: '1 week · Reduce this habit → 1 day · Build this habit', portuguese: '1 semana · Reduzir este hábito → 1 dia · Fortalecer este hábito' },
  { name: 'retain flexible tracking', fields: [
    { field: 'frequency_unit', oldValue: 'Week', newValue: 'Week', proposedValue: 'Week' },
    { field: 'frequency_quantity', oldValue: '2', newValue: '3', proposedValue: 3 },
  ], english: '2 weeks → 3 weeks', portuguese: '2 semanas → 3 semanas' },
  { name: 'retain selected weekdays', fields: [
    { field: 'frequency_unit', oldValue: 'Week', newValue: 'Day', proposedValue: 'Day' },
    { field: 'frequency_quantity', oldValue: '1', newValue: '1', proposedValue: 1 },
  ], english: '1 week → 1 day', portuguese: '1 semana → 1 dia' },
] as const

export function makePartialScheduleSummaryOperation(scenario: typeof partialScheduleSummaryCases[number]): PendingAgentOperation {
  const entityId = '00000000-0000-4000-8000-000000000001'
  const entityName = 'Read'
  const fields = [
    { entityId, entityName, field: 'habit_id', oldValue: null, newValue: entityId, proposedValue: entityId, valueType: 'text', isEditable: false },
    ...scenario.fields.map((field) => ({ ...field, entityId, entityName, valueType: typeof field.proposedValue === 'number' ? 'number' : 'text', isEditable: true })),
  ]
  return makePendingAgentOperation({ capabilityId: 'habits.write', actionKey: 'updateHabit', riskClass: 'Low', confirmationRequirement: 'None',
    changes: fields, items: [{ itemId: entityId, entityId, entityName, fields, stateFingerprint: 'target-state' }], changeTargetCount: 1 })
}

export const apiStatusCardsFinalFixture = {
  type: 'final',
  response: {
    aiMessage: 'Here is your streak.',
    actions: [],
    streak: {
      currentStreak: 3, longestStreak: 9, level: 2, totalXp: 120, xpForNextLevel: 200,
      lastActiveDate: '2026-10-16', isFrozenToday: false, recentFreezeDates: [], recentAchievements: [], surfaceId: 'progress',
    },
    calendar: {
      events: [{ title: 'Dentist', start: '2026-10-17T13:00:00Z', end: null, isAllDay: false }],
      sync: null, surfaceId: 'calendar',
    },
    recordLists: [
      { kind: 'tags' as const, totalCount: 1, items: [{ id: 'morning', title: 'Morning' }], surfaceId: null },
      { kind: 'tags' as const, totalCount: 1, items: [{ id: 'evening', title: 'Evening' }], surfaceId: null },
    ],
  },
}

export { choiceBlockFixture, pickListBlockFixture } from './choice-fixtures'
export { habitRankingCardFixture, habitRankingNextPageFixture } from './habit-ranking-fixtures'

export const focusedReadMetadataFixture = {
  queryId: '11111111-1111-4111-8111-111111111111', queryFamily: 'get_period_analytics',
  scope: { date_from: '2026-09-01', date_to: '2026-09-30', metric: 'positiveLogRecords' },
  revision: 'revision-one', completeness: 'complete' as const, refreshToken: 'signed-query',
  nextCursor: null, totalCount: null, recovery: null,
}

/**
 * Producer: orbit-api ReadBlockFactory.ResolveAsync for get_calendar_overview without date_from. The as_of value is
 * the account day, and the window runs 60 days from the read instant in the .NET "O" format.
 */
export const calendarDefaultWindowScopeFixture = {
  calendar_ids: ['primary'], as_of: '2026-11-05',
  window_from_utc: '2026-11-05T14:03:11.1234567Z', window_to_utc: '2027-01-04T14:03:11.1234567Z',
  include_events: true, include_calendars: true, include_auto_sync_state: true, include_suggestions: true,
}

/** Producer: the same resolver with date_from in America/Sao_Paulo. The window ends at the next local midnight. */
export const calendarDayWindowScopeFixture = {
  date_from: '2026-04-01', calendar_ids: ['primary'], as_of: '2026-04-01',
  window_from_utc: '2026-04-01T03:00:00.0000000Z', window_to_utc: '2026-04-02T03:00:00.0000000Z',
  include_events: true, include_calendars: true, include_auto_sync_state: true, include_suggestions: true,
}

/**
 * Producer: CalendarTools sets recovery "reconnect" when the calendar is not connected or needs a reconnect.
 * ReadBlockFactory.Metadata then marks the read partial.
 */
export const calendarReconnectReadFixture = {
  ...focusedReadMetadataFixture, queryFamily: 'get_calendar_overview', scope: calendarDefaultWindowScopeFixture,
  completeness: 'partial' as const, totalCount: 0, recovery: 'reconnect',
}

export const focusedPeriodMetricsFixture = {
  window: { from: '2026-09-01', to: '2026-09-30' }, positiveLogRecords: 12,
  distinctLoggedDates: 9, metScheduledDates: 8, scheduledDates: 10, completionRate: 80,
  currentStreak: 2, bestStreak: 4, streakScope: 'period' as const,
}

export const focusedPeriodTotalFixture = {
  metric: 'positiveLogRecords' as const, unit: 'records' as const, value: 12,
  metrics: focusedPeriodMetricsFixture, series: { granularity: 'week' as const, points: [] },
  habitId: null, read: focusedReadMetadataFixture,
}

export const focusedPeriodComparisonFixture = {
  metric: 'positiveLogRecords' as const, unit: 'records' as const,
  current: focusedPeriodMetricsFixture,
  baseline: { ...focusedPeriodMetricsFixture, window: { from: '2026-08-01', to: '2026-08-31' }, positiveLogRecords: 0 },
  currentValue: 12, baselineValue: 0, absoluteDelta: 12, relativeDelta: null,
  habitId: null, read: focusedReadMetadataFixture,
}

export const completedHabitTotalFixture = {
  ...focusedPeriodTotalFixture,
  metric: 'completedHabits' as const, unit: 'habits' as const, value: 3,
  metrics: { ...focusedPeriodMetricsFixture, positiveLogRecords: 5, completedHabits: 3 },
  read: { ...focusedReadMetadataFixture, scope: { ...focusedReadMetadataFixture.scope, metric: 'completedHabits' } },
}

export const completedHabitComparisonFixture = {
  ...focusedPeriodComparisonFixture,
  metric: 'completedHabits' as const, unit: 'habits' as const,
  current: completedHabitTotalFixture.metrics,
  baseline: { ...focusedPeriodComparisonFixture.baseline, positiveLogRecords: 2, completedHabits: 1 },
  currentValue: 3, baselineValue: 1, absoluteDelta: 2, relativeDelta: 2,
  read: completedHabitTotalFixture.read,
}

export const focusedHistoryFixture = {
  kind: 'habitHistory' as const, totalCount: 2,
  items: [{ id: 'log-one', title: '2026-09-01', logDate: '2026-09-01', value: 0 }],
  read: { ...focusedReadMetadataFixture, queryFamily: 'get_habit_history', completeness: 'partial' as const, nextCursor: 'signed-page', totalCount: 2 },
}

export const focusedDatedHabitListFixture = {
  scope: 'date' as const,
  date: '2026-09-01',
  items: [{ id: 'habit-one', title: 'Walk', emoji: null, depth: 0, isBadHabit: false, status: 'done' as const }],
  totalCount: 1,
  sourceRevision: 'schedule-revision',
  read: {
    ...focusedReadMetadataFixture, queryFamily: 'query_habits', revision: 'schedule-revision', totalCount: 1,
    scope: { date: '2026-09-01', offset: 0, limit: 50, include_overdue: false, include_sub_habits: true, include_metrics: false },
  },
}

export const focusedStaleRecapFixture = {
  period: 'week', dateFrom: '2026-09-01', dateTo: '2026-09-07', completionRate: 50,
  activeDays: 4, periodDays: 7, totalCompletions: 7, totalScheduled: 14,
  currentStreak: 2, bestStreak: 5,
  topHabits: [{ name: 'Walk', emoji: null, completionRate: 80, completedCount: 4, scheduledCount: 5 }],
  needsAttention: [{ name: 'Read', emoji: null, completionRate: 20, completedCount: 1, scheduledCount: 5 }],
  narrative: { highlights: 'Walked', trends: 'Mornings', suggestion: 'Start small', missed: 'Reading' },
  series: null, surfaceId: 'progress',
  read: {
    ...focusedReadMetadataFixture, queryFamily: 'get_retrospective',
    scope: { period: 'week', date_from: '2026-09-01', date_to: '2026-09-07' },
    completeness: 'stale' as const, recovery: 'refresh',
  },
}

export { habitSuggestionDraftFixture, habitSuggestionsFixture, makeHabitSuggestionMessage, makeHabitSuggestionPreview, makeHabitSuggestionBatchPreview } from './habit-suggestion-fixtures'
export { questionBlockFixture, questionAnswersFixture } from './question-fixtures'

export const skippedDatedHabitListFixture = {
  ...focusedDatedHabitListFixture,
  totalCount: 5,
  read: { ...focusedDatedHabitListFixture.read, totalCount: 5 },
  items: [
    { id: 'skipped', title: 'Walk', emoji: null, depth: 0, isBadHabit: false, status: 'today', isSkippedOnDate: true },
    { id: 'done', title: 'Read', emoji: null, depth: 0, isBadHabit: false, status: 'done', isSkippedOnDate: false },
    { id: 'overdue', title: 'Stretch', emoji: null, depth: 0, isBadHabit: false, status: 'overdue' },
    { id: 'pending', title: 'Water', emoji: null, depth: 0, isBadHabit: false, status: 'today', isSkippedOnDate: null },
    { id: 'bad', title: 'Smoke', emoji: null, depth: 0, isBadHabit: true, status: 'done', isSkippedOnDate: false },
  ],
} satisfies HabitListCard

export function makeOneSmallStepCard(language: 'en' | 'pt-BR' = 'en'): OneSmallStepCard {
  const portuguese = language === 'pt-BR'
  const goal = portuguese ? 'Ler' : 'Read'
  const step = portuguese ? 'Abra o livro.' : 'Open the book.'
  return {
    suggestion: { goal, step, language },
    actions: [
      { id: 'smaller' as const, label: portuguese ? 'Menor ainda' : 'Smaller', message: portuguese ? `Quero um passo ainda menor para "${goal}". O passo anterior foi "${step}".` : `Give me an even smaller starting step for "${goal}". The previous step was "${step}".` },
      { id: 'saveTask' as const, label: portuguese ? 'Salvar como tarefa' : 'Save as task', message: portuguese ? `Quero salvar "${step}" como tarefa.` : `Save "${step}" as a task.` },
      { id: 'saveChecklistItem' as const, label: portuguese ? 'Salvar no checklist' : 'Save as checklist item', message: portuguese ? `Quero adicionar "${step}" ao checklist de um hábito.` : `Add "${step}" to a habit's checklist.` },
    ],
  }
}

export const deniedBulkCreateReplyFixture: ChatMessage = {
  id: 'denied-bulk-create', role: 'ai', content: '', timestamp: new Date('2026-10-31T12:00:00Z'),
  parts: [], actions: [], pendingOperations: [], policyDenials: [],
  operations: [{
    operationId: 'bulk_create_habits', sourceName: 'bulk_create_habits', riskClass: 'Low',
    confirmationRequirement: 'None', status: 'Denied', summary: null,
    targetId: null, targetName: null, policyReason: 'invalid_offer', pendingOperationId: null, payload: null,
  }],
}

export type CardOperation = 'refresh' | 'revise' | 'breakdown' | 'clarification'
export const cardOperations: CardOperation[] = ['refresh', 'revise', 'breakdown', 'clarification']

export function messagesForCardOperations(operations: CardOperation[]): ChatMessage[] {
  return operations.map((operation) => {
    if (operation === 'clarification') return makeClarificationPreviewMessage({ id: operation })
    if (operation === 'breakdown') {
      return makeHeldHabitMessage({
        id: operation,
        pendingOperations: [],
        actions: [makeActionResult({ type: 'SuggestBreakdown', status: 'Suggestion', suggestedSubHabits: breakdownSubHabits })],
      })
    }
    const message = makeHeldHabitMessage({ id: operation })
    const preview = message.pendingOperations![0]!
    preview.id = operation
    const first = preview.items![0]!
    preview.items = [
      first,
      {
        ...first,
        itemId: 'second',
        entityName: 'Second habit',
        fields: first.fields.map((field) => ({ ...field, entityId: 'second', entityName: 'Second habit' })),
      },
    ]
    preview.changeTargetCount = 2
    if (operation === 'refresh') message.pendingOperationStates = { [operation]: { stale: true } }
    return message
  })
}

export function cardOperationSuccessFor(operation: CardOperation) {
  if (operation === 'breakdown') return makeBulkCreateResponse(['Success', 'Success'])
  if (operation === 'clarification') return { operation: makeAgentOperationResult('Succeeded', 1) }
  const preview = messagesForCardOperations([operation])[0]!.pendingOperations![0]!
  return {
    isSuccess: true,
    error: null,
    pendingOperationId: operation,
    cancelled: false,
    preview: {
      items: preview.items!.slice(1),
      changes: [],
      changeTargetCount: 1,
      previewFingerprint: 'updated-preview',
    },
  }
}

export function deferCardOperation(
  mutations: Record<CardOperation, { mockReturnValue: (value: Promise<unknown>) => unknown }>,
  operation: CardOperation,
  wrapActionEnvelope = false,
) {
  let resolve!: (response: unknown) => void
  let reject!: (error: Error) => void
  const pending = new Promise((finish, fail) => {
    resolve = finish
    reject = fail
  })
  mutations[operation].mockReturnValue(pending)
  return {
    finish: (failure: boolean) => {
      if (failure) reject(new Error('Request failed'))
      else {
        const payload = cardOperationSuccessFor(operation)
        resolve(wrapActionEnvelope && operation !== 'breakdown' ? { ok: true, data: payload } : payload)
      }
    },
  }
}
