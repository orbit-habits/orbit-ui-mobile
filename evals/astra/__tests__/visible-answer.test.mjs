import { afterEach, describe, expect, it, vi } from 'vitest'
import { readFileSync } from 'node:fs'
import { parse } from 'yaml'
import parseResponse from '../response.mjs'
import { visibleBlock } from '../visible-blocks.mjs'
import { visibleAnswer } from '../visible-answer.mjs'
import { chatResponse, habitBlock } from './fixtures/producer.mjs'
import { questionBlockFixture } from '../../../packages/shared/src/test-support/question-fixtures.ts'
import { calendarDayWindowScopeFixture, calendarReconnectReadFixture, deniedBulkCreateReplyFixture, failedReadOperationFixture } from '../../../packages/shared/src/test-support/chat-fixtures.ts'
import en from '../../../packages/shared/src/i18n/en.json' with { type: 'json' }
import pt from '../../../packages/shared/src/i18n/pt-BR.json' with { type: 'json' }

function receive(extra, locale = 'pt-BR', supportsParts = true, vars = {}) {
  const output = parseResponse({ ...chatResponse('request'), aiMessage: '', parts: [habitBlock], ...extra }, '',
    { response: { status: 200, headers: { 'x-orbit-request-id': 'request' } } })
  try {
    output.answer = visibleAnswer(output.composition, { supportsParts, locale }, vars.accountDate, vars.accountTimeZone)
  } catch (error) {
    const renderError = { message: error.message, blockKind: error.blockKind ?? null }
    return { error: `Astra returned an unrenderable visible answer (${renderError.blockKind ?? 'composition'}): ${renderError.message}`,
      output: { ...output, answer: null, renderError } }
  }
  return { output }
}
afterEach(() => { vi.unstubAllGlobals(); vi.unstubAllEnvs() })

it('projects a one small step block through the registry as its step and server action labels', () => {
  const step = 'Put one plate in the sink'
  const block = { suggestion: { goal: 'Clean the kitchen', step, language: 'en' }, actions: [
    { id: 'smaller', label: 'Smaller', message: `Give me an even smaller starting step for "Clean the kitchen". The previous step was "${step}".` },
    { id: 'saveTask', label: 'Save as task', message: `Save "${step}" as a task.` },
    { id: 'saveChecklistItem', label: 'Save as checklist item', message: `Add "${step}" to a habit's checklist.` },
  ] }
  expect(visibleBlock({ type: 'block', kind: 'oneSmallStep', block }, { locale: 'en', t: (key) => key }))
    .toEqual({ step, actions: ['Smaller', 'Save as task', 'Save as checklist item'] })
})

it.each(['en', 'pt-BR'])('grades the question text, choices, scale, slider bounds and localized actions in %s', async locale => {
  const { output } = await receive({ parts: [{ type: 'block', kind: 'question', block: questionBlockFixture }] }, locale)
  expect(output.answer).toContain('Morning')
  expect(output.answer).toContain('How much energy?')
  expect(output.answer).toContain('Low')
  expect(output.answer).toContain('High')
  expect(output.answer).toContain('hours')
  expect(output.answer).toContain(locale === 'en' ? 'Recommended' : 'Recomendado')
  expect(output.answer).toContain(locale === 'en' ? '0 of 5 questions answered' : '0 de 5 perguntas respondidas')
  expect(output.answer).not.toContain(questionBlockFixture.blockId)
  expect(output.answer).not.toContain('expiresAtUtc')
})
const operation = (status) => ({ operationId: 'query_habits', sourceName: 'query_habits', riskClass: 'Low',
  confirmationRequirement: 'None', status, summary: 'INVISIBLE_AUDIT_SUMMARY', targetId: null, targetName: null,
  policyReason: 'INVISIBLE_POLICY_REASON', pendingOperationId: null, payload: { text: 'INVISIBLE_TOOL_PAYLOAD' } })

it('excludes a succeeded read summary and hidden habit fields from the actual graded HTTP answer', async () => {
  const part = structuredClone(habitBlock)
  Object.assign(part.block.items[0], { description: 'INVISIBLE_DESCRIPTION', tags: ['INVISIBLE_TAG'], dueDate: 'INVISIBLE_SCHEDULE' })
  const { output } = await receive({ operations: [operation('Succeeded')], parts: [part] })
  expect(output.composition.operations[0].summary).toBe('INVISIBLE_AUDIT_SUMMARY')
  expect(output.answer).toContain('Water')
  expect(output.answer).not.toContain('INVISIBLE_')
  expect(JSON.parse(output.answer)).not.toHaveProperty('operations')
})
it('omits an explicitly read failed outcome as both clients do', async () => {
  const { output } = await receive({ operations: [failedReadOperationFixture], parts: [] })
  const visible = JSON.parse(output.answer)
  expect(visible).not.toHaveProperty('outcomes')
  expect(output.answer).not.toContain('INVISIBLE_')
})
it('projects a failed write as the localized outcome both clients show', async () => {
  const failed = { ...operation('Failed'), operationId: 'create_habit', sourceName: 'create_habit', targetName: 'Water' }
  const { output } = await receive({ operations: [failed], parts: [] })
  const visible = JSON.parse(output.answer)
  expect(visible.outcomes).toEqual([{ title: 'Alguns itens não foram salvos', label: 'Water', meta: 'Não foi salvo' }])
  expect(output.answer).not.toContain('INVISIBLE_')
})
it.each([
  ['en', 'Create habits', 'Change not made', "I couldn't make that change.", 'Not available', 'This account cannot do that'],
  ['pt-BR', 'Criar hábitos', 'Alteração não realizada', 'Não consegui fazer essa alteração.', 'Não disponível', 'Esta conta não pode fazer isso'],
])('projects neutral replay and account denial copy as both clients show in %s', (locale, label, title, meta, accountTitle, accountMeta) => {
  const replay = { ...deniedBulkCreateReplyFixture, aiMessage: deniedBulkCreateReplyFixture.content }
  const context = { supportsParts: true, locale }
  const accountDenial = { ...replay, operations: replay.operations.map(operation => ({ ...operation, policyReason: 'HABIT_LIMIT_REACHED' })) }
  expect(JSON.parse(visibleAnswer(accountDenial, context)).outcomes).toEqual([
    { title: accountTitle, label, meta: accountMeta },
  ])
  const answer = JSON.parse(visibleAnswer(replay, context))
  expect(answer.outcomes).toEqual([{ title, label, meta }])
  expect(answer).not.toHaveProperty('notice')
})
it.each([
  ['en', 'Created Water'], ['pt-BR', 'Criou Water'],
])('resolves an action chip in %s through the configured HTTP provider', async (locale, label) => {
  const { output } = await receive({ parts: [], actions: [{ type: 'CreateHabit', status: 'Success', entityId: 'water',
    entityName: 'Water', error: 'INVISIBLE_ERROR', field: null, suggestedSubHabits: null, clarificationRequest: null }] }, locale)
  expect(JSON.parse(output.answer).actions).toMatchObject({ rows: [{ label }] })
  expect(output.answer).not.toContain('INVISIBLE_')
  expect(output.answer).not.toContain('CreateHabit')
})
it('uses achievement ids for local copy and never grades payload achievement descriptions', async () => {
  const { output } = await receive({ parts: [{ type: 'block', kind: 'streak', block: {
    currentStreak: 1, longestStreak: 2, level: 1, totalXp: 10, xpForNextLevel: 100, isFrozenToday: false, lastActiveDate: null, recentFreezeDates: [], surfaceId: 'gamification',
    recentAchievements: [{ id: 'first_orbit', name: 'INVISIBLE_NAME', description: 'INVISIBLE_DESCRIPTION', iconKey: 'seedling', earnedAt: null }],
  } }] })
  expect(output.answer).not.toContain('INVISIBLE_')
  expect(output.answer).toContain('Primeira órbita')
})
it('keeps visible notification content and excludes unrendered record properties', async () => {
  const { output } = await receive({ parts: [{ type: 'block', kind: 'recordList', block: { kind: 'notifications',
    totalCount: 1, items: [{ id: 'n', title: 'Notificação pessoal', detail: 'Detalhe visível', isRead: false,
      description: 'INVISIBLE_DESCRIPTION', payload: { text: 'INVISIBLE_PAYLOAD' } }] } }] })
  expect(output.answer).toContain('Notificação pessoal')
  expect(output.answer).toContain('Detalhe visível')
  expect(output.answer).not.toContain('INVISIBLE_')
})
it('uses only aiMessage for a legacy client even when operations and parts are present', async () => {
  const { output } = await receive({ aiMessage: 'Readable fallback.', operations: [operation('Failed')] }, 'en', false)
  expect(output.answer).toBe('Readable fallback.')
})

const fixtures = JSON.parse(readFileSync(new URL('../../../packages/shared/src/test-support/chat-parts.fixture.json', import.meta.url), 'utf8'))
const focused = await import('../../../packages/shared/src/test-support/chat-fixtures.ts')
const comparisonCases = [
  { name: 'ahead with no baseline records', card: focused.focusedPeriodComparisonFixture,
    titles: { en: 'September 2026 is ahead: 12 completions against 0 in August 2026.',
      'pt-BR': 'Setembro de 2026 supera agosto de 2026: 12 conclusões, contra 0.' },
    metric: { en: 'Completions', 'pt-BR': 'Conclusões' },
    units: { en: ['completions', 'completions'], 'pt-BR': ['conclusões', 'conclusões'] } },
  { name: 'behind with singular and plural habit counts',
    card: { ...focused.completedHabitComparisonFixture, currentValue: 1, baselineValue: 3, absoluteDelta: -2, relativeDelta: -2 / 3,
      current: { ...focused.completedHabitComparisonFixture.current, completedHabits: 1 },
      baseline: { ...focused.completedHabitComparisonFixture.baseline, completedHabits: 3 } },
    titles: { en: 'September 2026 is behind: 1 habit completed against 3 in August 2026.',
      'pt-BR': 'Setembro de 2026 fica abaixo de agosto de 2026: 1 hábito concluído, contra 3.' },
    metric: { en: 'Habits completed', 'pt-BR': 'Hábitos concluídos' },
    units: { en: ['habit', 'habits'], 'pt-BR': ['hábito', 'hábitos'] } },
  { name: 'equal day counts',
    card: { ...focused.focusedPeriodComparisonFixture, metric: 'distinctLoggedDates', unit: 'days',
      currentValue: 1, baselineValue: 1, absoluteDelta: 0, relativeDelta: 0,
      current: { ...focused.focusedPeriodComparisonFixture.current, distinctLoggedDates: 1 },
      baseline: { ...focused.focusedPeriodComparisonFixture.baseline, distinctLoggedDates: 1 } },
    titles: { en: 'September 2026 and August 2026 have the same total: 1 day.',
      'pt-BR': 'Setembro de 2026 e agosto de 2026 têm o mesmo total: 1 dia.' },
    metric: { en: 'Days with logs', 'pt-BR': 'Dias com registros' },
    units: { en: ['day', 'day'], 'pt-BR': ['dia', 'dia'] } },
  { name: 'a partial month with localized figures',
    card: { ...focused.focusedPeriodComparisonFixture, currentValue: 1234, absoluteDelta: 1234,
      current: { ...focused.focusedPeriodComparisonFixture.current, positiveLogRecords: 1234,
        window: { from: '2026-09-01', to: '2026-09-10' } } },
    titles: { en: 'September 2026 (so far) is ahead: 1,234 completions against 0 in August 2026.',
      'pt-BR': 'Setembro de 2026 (até agora) supera agosto de 2026: 1.234 conclusões, contra 0.' },
    metric: { en: 'Completions', 'pt-BR': 'Conclusões' },
    units: { en: ['completions', 'completions'], 'pt-BR': ['conclusões', 'conclusões'] } },
]
it.each(comparisonCases.flatMap(testCase => ['en', 'pt-BR'].map(locale => ({ ...testCase, locale }))))(
  'projects the client comparison verdict and figures for $name in $locale', async ({ card, titles, metric, units, locale }) => {
    const { output, error } = await receive({ parts: [{ type: 'block', kind: 'periodComparison', block: card }] }, locale)
    expect(error).toBeUndefined()
    expect(output?.error).toBeUndefined()
    const partial = card.current.window.to === '2026-09-10'
    const currentLabel = locale === 'en' ? `September 2026${partial ? ' (so far)' : ''}`
      : `setembro de 2026${partial ? ' (até agora)' : ''}`
    expect(JSON.parse(output.answer).parts[0].block).toEqual({
      title: titles[locale], metric: metric[locale], bars: [
        { label: currentLabel, value: new Intl.NumberFormat(locale).format(card.currentValue), unit: units[locale][0] },
        { label: locale === 'en' ? 'August 2026' : 'agosto de 2026',
          value: new Intl.NumberFormat(locale).format(card.baselineValue), unit: units[locale][1] },
      ],
    })
    expect(output.answer).not.toContain('signed-query')
  })
const { gamificationCardCases } = await import('../../../packages/shared/src/test-support/gamification-card-fixtures.ts')
it.each(gamificationCardCases.flatMap(testCase => ['en', 'pt-BR'].map(locale => ({ ...testCase, locale }))))(
  'grades the visible gamification $name answer in $locale', async ({ block, locale }) => {
    const { output, error } = await receive({ parts: [{ type: 'block', kind: 'gamification', block }] }, locale)
    expect(error).toBeUndefined()
    expect(output?.error).toBeUndefined()
    const answer = JSON.parse(output.answer)
    const visible = answer.parts[0].block
    expect(visible.level !== undefined).toBe(block.state.profile !== null)
    expect(visible.achievements !== undefined).toBe(block.state.achievements !== null)
    if (block.state.achievements?.achievements.length) expect(output.answer).toContain(locale === 'en' ? 'First Orbit' : 'Primeira órbita')
    if (block.state.achievements?.achievements.length === 0) expect(visible.empty).toBeTruthy()
    expect(answer.relatedActions).toEqual([locale === 'en' ? 'Achievements' : 'Conquistas'])
    expect(output.answer).not.toContain('signed-query')
    expect(visible.streak !== undefined).toBe(block.state.streak !== null)
    if (block.state.streak) {
      expect(visible.streak).toMatchObject({ title: locale === 'en' ? 'Streak' : 'Sequência', current: '5', longest: { value: 9 } })
      if (!block.state.achievements) expect(visible.title).toBe(visible.streak.title)
    }
  })
const { habitMonthFixture } = await import('../../../packages/shared/src/test-support/habit-month-fixture.ts')
it.each(['en', 'pt-BR'])('projects the client month grid counts and localized dates in %s', async (locale) => {
  const { output, error } = await receive({ parts: [{ type: 'block', kind: 'habitMonth', block: habitMonthFixture }] }, locale)
  expect(error).toBeUndefined()
  const visible = JSON.parse(output.answer).parts[0].block
  expect(visible.months[0].title).toBe(locale === 'en' ? 'September 2026' : 'setembro de 2026')
  expect(visible.months[0].days).toHaveLength(30)
  expect(visible.months[0].days[0]).toEqual({
    date: locale === 'en' ? 'September 1, 2026' : '1 de setembro de 2026', completed: 1, scheduled: 1,
  })
  expect(visible.months[0].days[2]).toMatchObject({ completed: 0, scheduled: 1 })
  expect(output.answer).not.toContain('signed-month')
  expect(output.answer).not.toContain('habit-one')
})
it.each(['en', 'pt-BR'])('projects past, today and future month days as the clients show them in %s', async (locale) => {
  const project = async (today) => {
    const { output, error } = await receive({ parts: [{ type: 'block', kind: 'habitMonth',
      block: { ...habitMonthFixture, today } }] }, locale)
    expect(error).toBeUndefined()
    return { answer: output.answer, days: JSON.parse(output.answer).parts[0].block.months[0].days }
  }
  const later = await project('2026-09-11')
  const earlier = await project('2026-09-01')
  expect(later.answer).not.toBe(earlier.answer)
  expect(later.days[1]).toEqual({
    date: locale === 'en' ? 'September 2, 2026' : '2 de setembro de 2026', completed: 0, scheduled: 1,
  })
  expect(later.days[10]).toEqual({
    date: locale === 'en' ? 'September 11, 2026' : '11 de setembro de 2026',
    today: locale === 'en' ? 'today' : 'hoje', completed: 0, scheduled: 1,
  })
  expect(later.days[11]).toEqual({
    date: locale === 'en' ? 'September 12, 2026' : '12 de setembro de 2026',
    future: locale === 'en' ? 'not yet' : 'ainda não chegou',
  })
  expect(earlier.days[0]).toEqual({
    date: locale === 'en' ? 'September 1, 2026' : '1 de setembro de 2026',
    today: locale === 'en' ? 'today' : 'hoje', completed: 1, scheduled: 1,
  })
  expect(earlier.days[1]).toEqual({
    date: locale === 'en' ? 'September 2, 2026' : '2 de setembro de 2026',
    future: locale === 'en' ? 'not yet' : 'ainda não chegou',
  })
})
const typedBlocks = [...fixtures.blocks, ...[
  ['periodTotal', focused.focusedPeriodTotalFixture], ['periodComparison', focused.focusedPeriodComparisonFixture],
  ['habitRanking', focused.habitRankingCardFixture], ['habitMonth', habitMonthFixture],
].map(([kind, block]) => ({ type: 'block', kind, block }))]

it.each(typedBlocks.map((part) => [part.kind, part]))('projects %s from the existing client contract fixture', async (_, part) => {
  const block = structuredClone(part)
  block.block.unrenderedAuditText = 'INVISIBLE_BLOCK_AUDIT'
  const { output, error } = await receive({ parts: [block] })
  expect(error).toBeUndefined()
  expect(output?.error).toBeUndefined()
  const visible = JSON.parse(output.answer)
  expect(visible.parts[0].kind).toBe(block.kind)
  expect(visible.parts[0].block).toHaveProperty('title')
  expect(output.answer).not.toContain('INVISIBLE_BLOCK_AUDIT')
  expect(output.answer).not.toContain('signed-query')
  expect(output.answer).not.toContain('signed-page')
})
it('keeps the habit when a refresh draws the total as progress', () => {
  const block = { period: 'week', periodMetrics: focused.focusedPeriodMetricsFixture, completionRate: 80, totalCompletions: 12, totalScheduled: 10,
    activeDays: 9, currentStreak: 2, bestStreak: 4, hasData: true, surfaceId: 'progress', habitId: null, habitTitle: 'Water' }
  expect(visibleBlock({ type: 'block', kind: 'metrics', block }, { locale: 'en', t: (key, values) => values?.name ? `${key}:${values.name}` : key }).title)
    .toBe('chat.metrics.habitTitle:Water')
})
it('shows the grader the one habit that a period total counts', () => {
  const block = { ...focused.focusedPeriodTotalFixture, habitTitle: 'Water' }
  expect(visibleBlock({ type: 'block', kind: 'periodTotal', block }, { locale: 'en', t: (key) => key })).toMatchObject({ habit: 'Water' })
  expect(visibleBlock({ type: 'block', kind: 'periodTotal', block: focused.focusedPeriodTotalFixture }, { locale: 'en', t: (key) => key })).not.toHaveProperty('habit')
})
it('shows the grader the title, the unit and each value of a chart', () => {
  const block = { kind: 'bar', title: 'Water this week', unit: 'cups', points: [{ label: 'Mon', value: 3 }, { label: 'Tue', value: 1200.5 }] }
  expect(visibleBlock({ type: 'block', kind: 'chart', block }, { locale: 'pt-BR', t: (key) => key }))
    .toMatchObject({ title: 'Water this week', unit: 'cups', figures: [{ label: 'Mon', value: '3' }, { label: 'Tue', value: '1.200,5' }] })
})

it('localizes account enum values and excludes unknown rows and hidden referral links', async () => {
  const { output } = await receive({ parts: [{ type: 'block', kind: 'accountRows', block: { kind: 'profile', surfaceId: 'profile',
    rows: [{ key: 'language', value: 'en', valueType: 'enum' }, { key: 'INVISIBLE_UNKNOWN_ROW', value: 'INVISIBLE_VALUE', valueType: 'text' }],
    referralLink: 'INVISIBLE_LINK' } }] })
  expect(output.answer).toContain('Inglês')
  expect(output.answer).not.toContain('INVISIBLE_')
})
it('uses resolved follow-up labels and surface actions while preserving text part order without its aiMessage mirror', async () => {
  const { output } = await receive({ aiMessage: 'INVISIBLE_MIRROR',
    parts: [habitBlock, { type: 'text', text: 'Pronto.' }],
    relatedSurfaces: ['today', 'unknown', 'today'], followUps: ['INVISIBLE_FALLBACK'],
    followUpContext: [{ label: 'Ver amanhã', question: 'INVISIBLE_QUESTION', grounding: 'INVISIBLE_GROUNDING' }],
  })
  const answer = JSON.parse(output.answer)
  expect(answer.parts.map(({ type }) => type)).toEqual(['block', 'text'])
  expect(answer.relatedActions).toEqual(['Hoje'])
  expect(answer.followUps).toEqual(['Ver amanhã'])
  expect(output.answer).not.toContain('INVISIBLE_')
})
it('coalesces duplicate failures and hides actions owned by a pending preview', async () => {
  const { preview } = await import('./fixtures/producer.mjs')
  const pending = preview('Beber água')
  const { output } = await receive({ parts: [], pendingOperations: [pending], operations: [
    { ...operation('PendingConfirmation'), sourceName: 'create_habit', pendingOperationId: pending.id },
    { ...operation('Failed'), sourceName: 'log_habit' },
  ], actions: [
    { type: 'CreateHabit', status: 'Success', entityName: 'Beber água' },
    { type: 'LogHabit', status: 'Failed', entityName: 'INVISIBLE_DUPLICATED_ACTION', error: 'INVISIBLE_ERROR' },
  ] })
  const answer = JSON.parse(output.answer)
  expect(answer.pendingOperations).toHaveLength(1)
  expect(answer.outcomes).toHaveLength(1)
  expect(answer.actions).toBeUndefined()
  expect(output.answer).not.toContain('INVISIBLE_')
})
it.each(['unsupported-kind', 'malformed-block'])('fails closed on an unrenderable %s without sending raw text to a grader', async (mode) => {
  const part = { type: 'block', kind: mode === 'unsupported-kind' ? 'invented' : 'habitList',
    block: { toolPayload: 'INVISIBLE_PAYLOAD' } }
  let message
  try { visibleBlock(part, {}) } catch (error) { message = error.message }
  expect(message).toBeTruthy()
  const { error, output } = await receive({ parts: [habitBlock, part] })
  expect(error).toContain(message)
  expect(error).toContain(part.kind)
  expect(output).toMatchObject({ answer: null, httpStatus: 200, renderError: { message, blockKind: part.kind },
    trace: { state: 'available' } })
})

it('preserves suggestion projection failures with their block kind', async () => {
  const { error, output } = await receive({ parts: [{ type: 'block', kind: 'habitSuggestions', block: { drafts: [{}] } }] })
  expect(error).toContain('Malformed suggestion block.')
  expect(error).toContain('habitSuggestions')
  expect(output).toMatchObject({ answer: null, renderError: { blockKind: 'habitSuggestions', message: 'Malformed suggestion block.' } })
})

it.each(['en', 'pt-BR'])('grades pre-habit streak days as nothing due in %s', (locale) => {
  const card = { ...focused.apiStatusCardsFinalFixture.response.streak, currentStreak: 1, lastActiveDate: '2026-09-25',
    recentFreezeDates: [], isFrozenToday: false, firstEligibleDate: '2026-09-24' }
  const visible = visibleBlock({ type: 'block', kind: 'streak', block: card }, { locale, accountDate: '2026-09-25', t: key => key })
  expect(visible.days.map(day => day.status)).toEqual([...Array(12).fill('calendar.dayCell.notScheduled'), 'progressScreen.streak.missed', 'progressScreen.streak.active'])
})

it.each(['en', 'pt-BR'])('grades pre-habit gamification streak days as nothing due in %s', (locale) => {
  const { block } = gamificationCardCases.find(testCase => testCase.name === 'streak only')
  const card = { ...block, state: { ...block.state, streak: { ...block.state.streak, firstEligibleDate: '2026-08-31' } } }
  const visible = visibleBlock({ type: 'block', kind: 'gamification', block: card }, { locale, t: key => key })
  const statuses = visible.streak.days.map(day => day.status)
  expect(statuses.slice(0, 12)).toEqual(Array(12).fill('calendar.dayCell.notScheduled'))
  expect(statuses.slice(12)).toHaveLength(2)
  expect(statuses.slice(12).every(status => typeof status === 'string' && status !== 'calendar.dayCell.notScheduled')).toBe(true)
})

describe('calendar read windows', () => {
  const calendarPart = (read) => ({ type: 'block', kind: 'calendar', block: { events: [], surfaceId: 'calendar', read } })
  const dayRead = { ...calendarReconnectReadFixture, scope: calendarDayWindowScopeFixture }

  it.each([
    ['en', 'Nov 5, 2026 - Jan 4, 2027'],
    ['pt-BR', '5 de nov. de 2026 - 4 de jan. de 2027'],
  ])('grades the whole default window in the fixture account zone and the reconnect message in %s', async (locale, window) => {
    const { output } = await receive({ parts: [calendarPart(calendarReconnectReadFixture)] }, locale, true, { accountTimeZone: 'America/Sao_Paulo' })
    const [part] = JSON.parse(output.answer).parts
    expect(part.block).toMatchObject({ window, recovery: (locale === 'en' ? en : pt).chat.readBlock.reconnect })
  })

  it.each([
    ['en', 'Apr 1, 2026'],
    ['pt-BR', '1 de abr. de 2026'],
  ])('grades a date_from window as the one account day it reads in %s', async (locale, window) => {
    const { output } = await receive({ parts: [calendarPart(dayRead)] }, locale, true, { accountTimeZone: 'America/Sao_Paulo' })
    expect(JSON.parse(output.answer).parts[0].block.window).toBe(window)
  })

  it('grades the account day of the fixture zone, not the UTC day of the window', () => {
    const read = { ...calendarReconnectReadFixture, scope: { ...calendarDayWindowScopeFixture,
      window_from_utc: '2026-11-06T01:30:00.0000000Z', window_to_utc: '2026-11-08T01:30:00.0000000Z' } }
    const answer = (accountTimeZone) => JSON.parse(visibleAnswer({ aiMessage: '', parts: [calendarPart(read)] },
      { supportsParts: true, locale: 'en' }, '2026-11-06', accountTimeZone)).parts[0].block.window
    expect(answer('America/Sao_Paulo')).toBe('Nov 5, 2026 - Nov 7, 2026')
    expect(answer('UTC')).toBe('Nov 6, 2026 - Nov 8, 2026')
  })

  it('grades no UTC window when the fixture never recorded the account zone, as both clients do before the profile loads', async () => {
    const { output } = await receive({ parts: [calendarPart(calendarReconnectReadFixture)] }, 'en')
    expect(JSON.parse(output.answer).parts[0].block).not.toHaveProperty('window')
  })
})
