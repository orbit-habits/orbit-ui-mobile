import { describe, expect, it, vi } from 'vitest'
import type { z } from 'zod'
import { actionResultSchema, chatMessageSchema, chatResponseSchema, chatStreamEventSchema, gamificationReadBlockResponseSchema, readBlockResponseSchema } from '../types/chat'
import { habitMonthFixture } from '../test-support/habit-month-fixture'
import { habitSuggestionsFixture } from '../test-support/habit-suggestion-fixtures'
import { questionBlockFixture } from '../test-support/question-fixtures'
import { gamificationCardTitleKey, gamificationStreakPresentation } from '../chat/gamification-card-core'
import { gamificationCardCases } from '../test-support/gamification-card-fixtures'
import { CHAT_BLOCK_KINDS } from '../chat/block-kinds'
import { buildChatFinalMessageFields, getChatMessageParts } from '../chat/final-message'
import { createChatSseParser } from '../chat/sse-stream'
import partsFixture from '../test-support/chat-parts.fixture.json'
import { agentExecuteOperationResponseSchema } from '../types/ai'
import { makeOneSmallStepCard, makeAgentOperationResult, makeClarificationPreviewMessage, makeHeldHabitMessage, focusedPeriodTotalFixture, focusedPeriodComparisonFixture, habitRankingCardFixture } from '../test-support/chat-fixtures'
import { chatBlockLayoutCases, makeChatBlockLayoutMessage } from '../test-support/chat-block-layout'

const { PostApiChatResponse } = await vi.importActual<{ PostApiChatResponse: z.ZodObject }>('../types/__generated__/api.generated')

describe('message allowance contract', () => {
  it.each([false, true, null, undefined])('retains %s allowance consumption through JSON and SSE parsing', consumed => {
    const response = {
      aiMessage: 'Astra reply',
      actions: [],
      ...(consumed === undefined ? {} : { messageAllowanceConsumed: consumed }),
    }
    expect(PostApiChatResponse.parse(response)).toEqual(response)
    expect(chatResponseSchema.parse(JSON.parse(JSON.stringify(response)))).toEqual(response)
    const [event] = createChatSseParser().feed(`data: ${JSON.stringify({ type: 'final', response })}\n\n`)
    expect(event).toEqual({ type: 'final', response })
  })

  it.each(['false', 0, {}])('rejects malformed allowance consumption %j', messageAllowanceConsumed => {
    const response = { aiMessage: 'Astra reply', actions: [], messageAllowanceConsumed }
    expect(chatResponseSchema.safeParse(response).success).toBe(false)
    expect(PostApiChatResponse.safeParse(response).success).toBe(false)
    expect(chatStreamEventSchema.safeParse({ type: 'final', response }).success).toBe(false)
  })
})

describe('ordered chat parts', () => {
  it.each(gamificationCardCases)('retains a generated gamification $name response through SSE and history', async ({ block }) => {
    const { PostApiChatGamificationRefreshResponse } = await vi.importActual<{ PostApiChatGamificationRefreshResponse: z.ZodObject }>('../types/__generated__/api.generated')
    const response = { kind: 'gamification', block, read: block.read }
    expect(gamificationCardTitleKey(block)).toBe(block.state.profile ? block.state.achievements ? 'chat.gamificationCard.title' : 'chat.gamificationCard.levelTitle' : block.state.achievements ? 'progressScreen.sections.achievements' : 'progressScreen.sections.streak')
    if (block.state.streak) {
      const presentation = gamificationStreakPresentation(block.state.streak, block.read, 'en', key => key)
      expect(presentation.days[0]?.dateStr).toBe('2026-08-19')
      expect(presentation.days[13]?.dateStr).toBe('2026-09-01')
      expect(presentation.days[13]?.status).toBe('frozen')
      expect(presentation.freeze).toMatchObject({ banked: 2, ceiling: 3, usedThisMonth: 1, daysTowardNext: 5, longestValue: 9 })
      expect(presentation.freeze.protectedDays[0]).toMatchObject({ id: '2026-09-01', isToday: true })
    }
    expect(PostApiChatGamificationRefreshResponse.parse(response)).toEqual(response)
    expect(gamificationReadBlockResponseSchema.parse(response)).toEqual(response)
    expect(readBlockResponseSchema.safeParse(response).success).toBe(false)
    const part = { type: 'block', kind: 'gamification', block }
    const [event] = createChatSseParser().feed(`data: ${JSON.stringify({ type: 'final', response: { aiMessage: '', actions: [], parts: [part] } })}\n\n`)
    if (event?.type !== 'final') throw new Error('Expected a final event')
    const message = chatMessageSchema.parse({ id: 'gamification', role: 'ai', timestamp: new Date(), ...buildChatFinalMessageFields(event.response, []) })
    expect(message.parts).toEqual([part])
  })
  it('keeps generated contract parts through SSE, final assembly and stored message parsing', () => {
    expect(PostApiChatResponse.parse(partsFixture.response)).toEqual(partsFixture.response)
    const [event] = createChatSseParser().feed(`data: ${JSON.stringify({ type: 'final', response: partsFixture.response })}\n\n`)
    expect(event?.type).toBe('final')
    if (event?.type !== 'final') throw new Error('Expected a final event')
    const message = chatMessageSchema.parse({ id: 'parts', role: 'ai', timestamp: new Date(), ...buildChatFinalMessageFields(event.response, []) })
    expect(message.parts).toEqual(partsFixture.response.parts)
    expect(message.content).toBe(partsFixture.response.aiMessage)
    expect(getChatMessageParts(message)).toEqual(partsFixture.response.parts)
  })

  it('retains pinned history and validates every carrying block', () => {
    const blocks = [
      ...partsFixture.blocks.slice(0, 3),
      { type: 'block', kind: 'periodTotal', block: focusedPeriodTotalFixture },
      { type: 'block', kind: 'periodComparison', block: focusedPeriodComparisonFixture },
      ...partsFixture.blocks.slice(3, 6),
      { type: 'block', kind: 'gamification', block: gamificationCardCases[2]!.block },
      ...partsFixture.blocks.slice(6),
      { type: 'block', kind: 'question', block: questionBlockFixture },
      { type: 'block', kind: 'habitRanking', block: habitRankingCardFixture },
      { type: 'block', kind: 'habitMonth', block: habitMonthFixture },
      { type: 'block', kind: 'habitSuggestions', block: habitSuggestionsFixture },
      { type: 'block', kind: 'oneSmallStep', block: makeOneSmallStepCard() },
      { type: 'block', kind: 'chart', block: { kind: 'bar', title: 'Pages', unit: 'pages', points: [{ label: 'Mon', value: 3 }, { label: 'Tue', value: 5.5 }] } },
    ]
    expect(blocks.map(part => part.kind)).toEqual(CHAT_BLOCK_KINDS)
    const response = { ...partsFixture.response, parts: blocks }
    expect(PostApiChatResponse.parse(response)).toEqual(response)
    expect(chatResponseSchema.parse(response).parts).toEqual(blocks)
  })

  it.each(['futureKind', ...CHAT_BLOCK_KINDS])('skips an unsupported or malformed %s block without losing the final event', kind => {
    const parts = partsFixture.response.parts.map((part, index) => index === 1 ? { type: 'block', kind, block: {} } : part)
    const [event] = createChatSseParser().feed(`data: ${JSON.stringify({ type: 'final', response: { ...partsFixture.response, parts } })}\n\n`)
    expect(event?.type).toBe('final')
    if (event?.type !== 'final') throw new Error('Expected a final event')
    expect(event.response.parts).toEqual([parts[0], null, parts[2], parts[3]])
    expect(buildChatFinalMessageFields(event.response, []).parts).toEqual([parts[0], parts[2], parts[3]])
  })

  it.each([{ parts: [] }, { parts: [{ type: 'block', kind: 'futureKind', block: {} }] }])('uses aiMessage when every part is skipped or absent from the array', ({ parts }) => {
    const response = chatResponseSchema.parse({ ...partsFixture.response, parts })
    expect(buildChatFinalMessageFields(response, []).parts).toEqual([{ type: 'text', text: response.aiMessage }])
  })

  it.each([undefined, null])('adapts legacy fields in their existing order when parts is %s', parts => {
    const scenario = chatBlockLayoutCases.find(scenario => scenario.kind === 'lists and metrics')!
    const response = chatResponseSchema.parse({ aiMessage: 'Legacy reply', actions: [], ...scenario.fields, parts })
    const assembled = buildChatFinalMessageFields(response, []).parts!
    expect(assembled.map(part => part?.type === 'block' ? part.kind : part?.type)).toEqual([
      'text', 'habitList', 'goalList', 'metrics', 'periodInsight', 'daySummary', 'streak', 'calendar', 'recordList', 'recordList', 'accountRows',
    ])
  })
})

const validClarificationRequest = {
  question: 'Which reading habit did you mean?',
  operationId: '123e4567-e89b-12d3-a456-426614174000',
  missingArgumentKey: 'habitId',
  quickActions: [{ label: 'Morning Reading', value: 'reading-morning' }],
}

describe('actionResultSchema superRefine', () => {
  it('rejects a NeedsClarification result missing its clarificationRequest with a specific issue', () => {
    const result = actionResultSchema.safeParse({
      type: 'CreateHabit',
      status: 'NeedsClarification',
    })

    expect(result.success).toBe(false)
    if (result.success) return
    expect(result.error.issues).toHaveLength(1)
    const issue = result.error.issues[0]
    expect(issue?.code).toBe('custom')
    expect(issue?.path).toEqual(['clarificationRequest'])
    expect(issue?.message).toBe('clarificationRequest is required when status is NeedsClarification')
  })

  it('treats an explicitly null clarificationRequest as missing for NeedsClarification', () => {
    const result = actionResultSchema.safeParse({
      type: 'CreateHabit',
      status: 'NeedsClarification',
      clarificationRequest: null,
    })

    expect(result.success).toBe(false)
    if (result.success) return
    expect(result.error.issues[0]?.path).toEqual(['clarificationRequest'])
  })

  it('accepts a NeedsClarification result carrying a valid clarificationRequest', () => {
    const result = actionResultSchema.safeParse({
      type: 'CreateHabit',
      status: 'NeedsClarification',
      clarificationRequest: validClarificationRequest,
    })

    expect(result.success).toBe(true)
    if (!result.success) return
    expect(result.data.clarificationRequest?.missingArgumentKey).toBe('habitId')
    expect(result.data.clarificationRequest?.quickActions).toHaveLength(1)
  })

  it('does not fire the refinement for statuses other than NeedsClarification', () => {
    for (const status of ['Success', 'Failed', 'Suggestion'] as const) {
      const result = actionResultSchema.safeParse({ type: 'CreateHabit', status })
      expect(result.success).toBe(true)
    }
  })
})

describe('chatStreamEventSchema discriminatedUnion', () => {
  it('parses the shared clarification fixture through the stream producer schema', () => {
    const message = makeClarificationPreviewMessage()
    expect(chatStreamEventSchema.parse({ type: 'final', response: {
      aiMessage: message.content, actions: message.actions,
    } })).toMatchObject({ type: 'final', response: { actions: message.actions } })
  })

  it('parses the shared held preview fixtures through the clarification response schema', () => {
    const pendingOperation = makeHeldHabitMessage().pendingOperations![0]!
    const operation = makeAgentOperationResult('PendingConfirmation', 1)
    expect(agentExecuteOperationResponseSchema.parse({ operation, pendingOperation })).toEqual({ operation, pendingOperation })
  })

  it.each(chatBlockLayoutCases)('parses the $kind layout fixture through the stream boundary', (scenario) => {
    for (const prose of [true, false]) {
      const message = makeChatBlockLayoutMessage(scenario, prose)
      const event = chatStreamEventSchema.parse({ type: 'final', response: {
        ...scenario.fields, pendingOperations: message.pendingOperations, aiMessage: message.content, actions: message.actions ?? [],
      } })
      expect(event.type).toBe('final')
      if (event.type !== 'final') return
      expect(event.response.actions).toEqual(message.actions ?? [])
      expect(event.response.pendingOperations).toEqual(message.pendingOperations)
    }
  })

  it('gives separate layout requests distinct preview operation IDs', () => {
    const scenario = chatBlockLayoutCases[0]!
    const first = makeChatBlockLayoutMessage(scenario, true, 'first-request')
    const second = makeChatBlockLayoutMessage(scenario, false, 'second-request')
    expect(first.id).not.toBe(second.id)
    const firstIds = first.pendingOperations!.map(operation => operation.id)
    const secondIds = second.pendingOperations!.map(operation => operation.id)
    expect(firstIds).toHaveLength(scenario.count)
    expect(secondIds).toHaveLength(scenario.count)
    expect(secondIds.filter(id => firstIds.includes(id))).toEqual([])
  })

  it.each(['today', 'overdue', 'general', 'none', 'done'])(
    'parses a habit list card item with status %s',
    (status) => {
      const parsed = chatStreamEventSchema.parse({
        type: 'final',
        response: {
          actions: [],
          habitList: {
            scope: 'today',
            items: [{ id: 'habit-1', title: 'Walk', emoji: null, depth: 0, isBadHabit: false, status }],
          },
        },
      })
      expect(parsed.type).toBe('final')
      if (parsed.type !== 'final') return
      expect(parsed.response.habitList?.items[0]?.status).toBe(status)
    },
  )

  it('keeps status card payloads in final responses', () => {
    const parsed = chatStreamEventSchema.parse({ type: 'final', response: {
      actions: [],
      daySummary: { date: '2026-09-26', due: 3, done: 1, completionRate: 33, overdueCount: 2, currentStreak: 4, surfaceId: 'today' },
      streak: { currentStreak: 4, longestStreak: 8, level: 2, totalXp: 120, xpForNextLevel: 200, lastActiveDate: '2026-09-26', isFrozenToday: false, recentFreezeDates: [], recentAchievements: [], achievementDiscs: [{ id: 'first_orbit', iconKey: 'satellite', earnedAt: null }], surfaceId: 'progress' },
      calendar: { events: [{ title: 'Walk', start: '2026-09-26', end: null, isAllDay: true }], sync: null, surfaceId: 'calendar' },
    } })
    expect(parsed.type).toBe('final')
    if (parsed.type !== 'final') return
    expect(parsed.response).toHaveProperty('daySummary.done', 1)
    expect(parsed.response).toHaveProperty('streak.achievementDiscs.0.earnedAt', null)
    expect(parsed.response).toHaveProperty('calendar.events.0.title', 'Walk')
  })

  it('keeps record list cursor, key state, and unread state', () => {
    const parsed = chatStreamEventSchema.parse({ type: 'final', response: { actions: [], recordLists: [{
      kind: 'notifications', totalCount: 37, nextCursor: 'cursor', surfaceId: 'notifications',
      items: [{ id: 'n1', title: 'Reminder', isRead: false, state: 'active' }],
    }] } })
    expect(parsed.type).toBe('final')
    if (parsed.type !== 'final') return
    expect(parsed.response).toHaveProperty('recordLists.0.nextCursor', 'cursor')
    expect(parsed.response).toHaveProperty('recordLists.0.items.0.isRead', false)
  })

  it('keeps account rows and the referral code', () => {
    const parsed = chatStreamEventSchema.parse({ type: 'final', response: { actions: [], accountRows: {
      kind: 'referral', rows: [{ key: 'successfulReferrals', value: '1', valueType: 'count' }],
      referralCode: 'ORBIT123', referralLink: 'https://example.com/r/ORBIT123', surfaceId: 'profile',
    } } })
    expect(parsed.type).toBe('final')
    if (parsed.type !== 'final') return
    expect(parsed.response).toHaveProperty('accountRows.referralCode', 'ORBIT123')
  })
  it('parses the payload-less started and reset variants to their member', () => {
    expect(chatStreamEventSchema.parse({ type: 'started' }).type).toBe('started')
    expect(chatStreamEventSchema.parse({ type: 'reset' }).type).toBe('reset')
  })

  it('parses the round variant and preserves its iteration', () => {
    const parsed = chatStreamEventSchema.parse({ type: 'round', iteration: 3 })
    expect(parsed.type).toBe('round')
    if (parsed.type === 'round') expect(parsed.iteration).toBe(3)
  })

  it('parses the delta variant and preserves its text', () => {
    const parsed = chatStreamEventSchema.parse({ type: 'delta', text: 'partial answer' })
    expect(parsed.type).toBe('delta')
    if (parsed.type === 'delta') expect(parsed.text).toBe('partial answer')
  })

  it('parses the error variant and keeps its optional code when present', () => {
    const parsed = chatStreamEventSchema.parse({
      type: 'error',
      status: 503,
      error: 'busy',
      code: 'OVERLOADED',
    })

    expect(parsed.type).toBe('error')
    if (parsed.type !== 'error') return
    expect(parsed.status).toBe(503)
    expect(parsed.error).toBe('busy')
    expect(parsed.code).toBe('OVERLOADED')
  })

  it('leaves the error variant code undefined when omitted', () => {
    const parsed = chatStreamEventSchema.parse({ type: 'error', status: 500, error: 'boom' })
    expect(parsed.type).toBe('error')
    if (parsed.type === 'error') expect(parsed.code).toBeUndefined()
  })

  it('parses the final variant and validates its nested chat response', () => {
    const parsed = chatStreamEventSchema.parse({
      type: 'final',
      response: { actions: [{ type: 'CreateHabit', status: 'Success', entityId: 'habit-1' }] },
    })

    expect(parsed.type).toBe('final')
    if (parsed.type !== 'final') return
    expect(parsed.response.actions).toHaveLength(1)
    expect(parsed.response.actions[0]?.status).toBe('Success')
  })

  it('rejects an unknown discriminant value at the type path', () => {
    const result = chatStreamEventSchema.safeParse({ type: 'heartbeat' })

    expect(result.success).toBe(false)
    if (result.success) return
    expect(result.error.issues[0]?.code).toBe('invalid_union')
    expect(result.error.issues[0]?.path).toEqual(['type'])
  })

  it('rejects a matched variant whose field has the wrong type', () => {
    const result = chatStreamEventSchema.safeParse({ type: 'round', iteration: 'not-a-number' })

    expect(result.success).toBe(false)
    if (result.success) return
    const issue = result.error.issues[0]
    expect(issue?.code).toBe('invalid_type')
    expect(issue?.path).toEqual(['iteration'])
  })

  it('rejects a matched variant missing a required field', () => {
    const result = chatStreamEventSchema.safeParse({ type: 'error', error: 'boom' })

    expect(result.success).toBe(false)
    if (result.success) return
    expect(result.error.issues[0]?.path).toEqual(['status'])
  })

  it('rejects a matched variant missing its string payload', () => {
    const result = chatStreamEventSchema.safeParse({ type: 'delta' })

    expect(result.success).toBe(false)
    if (result.success) return
    expect(result.error.issues[0]?.path).toEqual(['text'])
  })

  it('recurses into the nested response schema and surfaces its refinement failure', () => {
    const result = chatStreamEventSchema.safeParse({
      type: 'final',
      response: { actions: [{ type: 'CreateHabit', status: 'NeedsClarification' }] },
    })

    expect(result.success).toBe(false)
    if (result.success) return
    const issue = result.error.issues[0]
    expect(issue?.path).toEqual(['response', 'actions', 0, 'clarificationRequest'])
    expect(issue?.message).toBe('clarificationRequest is required when status is NeedsClarification')
  })
})
