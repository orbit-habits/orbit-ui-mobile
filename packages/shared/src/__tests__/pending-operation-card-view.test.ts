import { restoreConversationPage } from '../chat/conversation-restore'
import { makeExecutedConversationPage, makeRevisedConversationPage, PARTIAL_BULK_LOG_PAYLOAD, storedOperationId, UNCHANGED_BULK_LOG_EXECUTION } from '../test-support/conversation-fixtures'
import { aiOfferFixture, makeOfferedPreview, makeOfferedTaskPreview } from '../test-support/ai-offer-fixtures'
import { makeOrganizedTasksPreview, makePlacementPreview, makeRestartPlanPreview, makeTypedHabitsPreview, makeBulkCreateExecutionResponse, makeReminderHabitPreview, makeExistingHabitPreview, makeSuggestionBatchPreview, makeNestedHabitPreview, makeCreateWithReusedChildPreview, makeReusedHabitParentChoicePreview, makeReuseCreateBatchPreview, reusedChildIconCases, withStoredChildren, childSchedulePreviewCases, makeChildSchedulePreview, makeEveningRoutinePreview, makeParentChoicePreview, resolveParentChoicePreview, makeCreateHabitsPreview, makeDeleteHabitsPreview, makeSameTitlePreview, makeMixedHabitsPreview, makeBulkUpdateHabitsPreview, makeBulkUpdateExecutionResponse, makeCreateApiKeyPreview, makeCreateApiKeyExecutionResponse, CREATED_API_KEY_SECRET } from '../test-support/pending-operation-preview-fixtures'
import { describe, expect, it, vi } from 'vitest'
import { IntlMessageFormat } from 'intl-messageformat'
import { makeAgentOperationResult, makePendingAgentOperation, partialScheduleSummaryCases, makePartialScheduleSummaryOperation } from '../test-support/chat-fixtures'
import {
  renderPendingOperationCard,
  type PendingOperationCardActions,
  type PendingOperationCardRenderers,
  type PendingOperationButtonSpec,
  type PendingOperationConfirmSheetProps,
  type PendingOperationEditSheetProps,
  type PendingOperationFrame,
  type PendingOperationVerificationProps,
} from '../chat/pending-operation-card-view'
import { buildPendingOperationCardLabels, formatPreviewMeta, type PendingOperationCardLabels } from '../chat/pending-operation-card'
import { HABIT_CREATE_ACTION_KEYS, PREVIEW_ACTION_KEYS } from '../chat/pending-operation-item-summary'
import { pendingOperationSubRows } from '../chat/pending-operation-sub-habits'
import { pendingOperationExecutionPatch } from '../chat/pending-operation-message-state'
import { agentExecuteOperationResponseSchema, agentOperationResultSchema, pendingAgentOperationSchema } from '../types/ai'
import en from '../i18n/en.json'
import ptBR from '../i18n/pt-BR.json'

function translateMessages(messages: typeof en, key: string, values?: Record<string, string | number>): string {
  const message = key.split('.').reduce<unknown>((current, segment) => typeof current === 'object' && current !== null ? (current as Record<string, unknown>)[segment] : undefined, messages)
  return typeof message === 'string'
    ? new IntlMessageFormat(message, messages === ptBR ? 'pt-BR' : 'en').format(values) as string
    : key
}

const translateEnglish = (key: string, values?: Record<string, string | number>) => translateMessages(en, key, values)
const compareStrings = (left: string, right: string) => left.localeCompare(right)

describe.each([{ locale: 'en', messages: en }, { locale: 'pt-BR', messages: ptBR }])('suggested task preview in $locale', ({ locale, messages }) => {
  function preview() {
    const operation = makeOfferedTaskPreview()
    const localized = buildPendingOperationCardLabels(operation, (key, values) => translateMessages(messages, key, values), value => value, locale)
    const { record, render } = createRenderers()
    renderPendingOperationCard({ card: createCard(), labels: localized, render, onVerifyStepUp: vi.fn(), pendingOperation: operation })
    return record.frame!
  }

  it('keeps wire booleans, JSON and field keys out of suggested values', () => {
    const text = preview().items.map(row => `${row.label} ${row.meta}`).join(' ')
    expect(text).not.toMatch(/True|False|\[\{|reminder_enabled|scheduled_reminders/)
  })

  it('shows the suggested icon and reminder only in the named item', () => {
    const frame = preview()
    expect(frame.items).toHaveLength(1)
    expect(frame.items[0]).toMatchObject({ label: 'Virada no Terraço Itália', icon: '🎆',
      meta: locale === 'en' ? 'Dec 31, 2026 · at 20:30 · Remind me the same day at 19:30'
        : '31 de dez. de 2026 · às 20:30 · Lembrar no mesmo dia às 19:30' })
  })

  it('names the one-time create as a task', () => {
    expect(preview().title).toBe(messages.habits.form.newTask)
  })
})

it('projects every supplied child schedule input without losing typed values', () => {
  const child = { title: 'Scheduled child', frequency_unit: 'Day', frequency_quantity: 1,
    interval_weeks: 2, days: ['Tuesday'], due_date: '2026-10-25', start_date: '2026-10-25',
    end_date: '2026-11-25', due_time: '21:30', due_end_time: '23:00', is_general: false,
    is_flexible: false, reminder_enabled: true, reminder_times: [30],
    scheduled_reminders: [{ when: 'day_before', time: '19:30' }],
    relative_reminders: [{ minutes_before: 30 }], slip_alert_enabled: true }
  const operation = makeChildSchedulePreview(child)
  const projected = pendingOperationSubRows(operation.items![0]!)[0]!
  expect(Object.fromEntries(projected.fields.map((field) => [field.field, field.proposedValue]))).toEqual(child)
})

describe.each([{ locale: 'en', messages: en }, { locale: 'pt-BR', messages: ptBR }])('create preview heading in $locale', ({ locale, messages }) => {
  it.each([1, 3])('names a create-only preview with %s habits', (count) => {
    const operation = makeCreateHabitsPreview(count)
    const labels = buildPendingOperationCardLabels(operation, (key, values) => translateMessages(messages, key, values), (value) => value, locale)
    const { record, render } = createRenderers()
    renderPendingOperationCard({ card: createCard(), labels, render, onVerifyStepUp: vi.fn(), pendingOperation: operation })
    expect(record.frame?.title).toBe(locale === 'en' ? count === 1 ? 'New habit' : `${count} new habits` : count === 1 ? 'Novo hábito' : `${count} novos hábitos`)
    expect(record.frame?.count).toBe(count)
    expect(record.frame?.items).toHaveLength(count)
  })

  it.each(HABIT_CREATE_ACTION_KEYS)('treats %s as a habit create in the header, the approve button and the rows', (actionKey) => {
    const operation = pendingAgentOperationSchema.parse({ ...makeCreateHabitsPreview(1), actionKey })
    const labels = buildPendingOperationCardLabels(operation, (key, values) => translateMessages(messages, key, values), (value) => value, locale)
    expect(labels.name).toBe(locale === 'en' ? 'New habit' : 'Novo hábito')
    expect(labels.approve(1)).toBe(messages.chat.operation.create)
    expect(labels.summarize([], actionKey)).toBe(translateMessages(messages, `chat.operation.source.${actionKey}`))
  })

  it('keeps the full count and a localized remainder when the create preview is truncated', () => {
    const complete = makeCreateHabitsPreview(5)
    const operation = pendingAgentOperationSchema.parse({ ...complete, items: complete.items!.slice(0, 2) })
    const labels = buildPendingOperationCardLabels(operation, (key, values) => translateMessages(messages, key, values), (value) => value, locale)
    const { record, render } = createRenderers()
    renderPendingOperationCard({ card: createCard(), labels, render, onVerifyStepUp: vi.fn(), pendingOperation: operation })
    const remainder = locale === 'en' ? 'and 3 more' : 'e mais 3'
    expect(record.frame).toMatchObject({ title: locale === 'en' ? '5 new habits' : '5 novos hábitos', count: 5 })
    expect(record.frame?.items).toHaveLength(3)
    expect(record.frame?.items[2]).toMatchObject({ id: 'remaining', label: remainder, meta: '', control: undefined })
    expect(record.buttons.some(button => button.label === remainder)).toBe(false)
  })

  it.each([1, 2, 3])('names a create with reuse at depth %s as one create', (depth) => {
    const operation = makeNestedHabitPreview(depth, true)
    const labels = buildPendingOperationCardLabels(operation, (key, values) => translateMessages(messages, key, values), (value) => value, locale)
    const { record, render } = createRenderers()
    renderPendingOperationCard({ card: createCard(), labels, render, onVerifyStepUp: vi.fn(), pendingOperation: operation })
    expect(record.frame?.title).toBe(locale === 'en' ? 'New parent habit' : 'Novo hábito principal')
    expect(record.buttons.map((button) => button.label)).toContain(messages.chat.operation.create)
  })

  describe('create that groups an existing habit under the new habit', () => {
    function render(operation = makeCreateWithReusedChildPreview()) {
      const labels = buildPendingOperationCardLabels(operation, (key, values) => translateMessages(messages, key, values), (value) => value, locale)
      const { record, render: renderers } = createRenderers()
      renderPendingOperationCard({ card: createCard(), labels, render: renderers, onVerifyStepUp: vi.fn(), pendingOperation: operation })
      return { labels, record }
    }

    it('names the same create in the header and on the button', () => {
      const { labels, record } = render()
      const header = locale === 'en' ? 'New parent habit' : 'Novo hábito principal'
      expect(record.frame?.title).toBe(header)
      expect(labels.name).toBe(header)
      expect(labels.approve(1)).toBe(messages.chat.operation.create)
      expect(record.buttons.map((button) => button.label)).toContain(messages.chat.operation.create)
    })

    it.each(reusedChildIconCases)('shows the child icons from the preview with $name', ({ preview, icons }) => {
      const rows = render(preview()).record.frame!.items.filter((row) => row.depth)
      for (const [label, icon] of Object.entries(icons)) expect(rows.find((row) => row.label === label)).toMatchObject({ icon })
    })

    it('shows no create outcome on the unchanged existing child and keeps it on the new child', () => {
      const rows = render().record.frame!.items.filter((row) => row.depth)
      expect(rows.map((row) => [row.label, row.meta])).toEqual([
        ['Drink a glass of water', messages.chat.operation.source.createHabit],
        ['Morning walk', ''],
      ])
    })

    it('lists the requested changes on an existing child', () => {
      const rows = render(makeCreateWithReusedChildPreview({ reusedChanges: { due_time: '07:00' } })).record.frame!.items.filter((row) => row.depth)
      expect(rows.find((row) => row.label === 'Morning walk')?.meta).toBe(translateMessages(messages, 'chat.preview.atTime', { time: '07:00' }))
    })

    it('lists no top-level outcome for the new habit', () => {
      const { record } = render()
      const text = record.frame!.items.map((row) => `${row.label} ${row.meta}`).join(' ')
      expect(text).not.toContain(messages.habits.moveParent.toRoot)
      expect(record.frame!.items[0]!.meta).not.toContain(messages.chat.preview.summary.buildHabit)
    })

    it('summarizes the new parent schedule like the same create without reuse', () => {
      const operation = makeCreateWithReusedChildPreview()
      const withoutReuse = withStoredChildren(operation, null)
      const parentMeta = (preview: typeof operation) => {
        const labels = buildPendingOperationCardLabels(preview, (key, values) => translateMessages(messages, key, values), (value) => value, locale)
        const { record, render: renderers } = createRenderers()
        renderPendingOperationCard({ card: createCard(), labels, render: renderers, onVerifyStepUp: vi.fn(), pendingOperation: preview })
        return record.frame!.items[0]!.meta
      }
      expect(parentMeta(operation)).toBe(messages.habits.frequency.everyDay)
      expect(parentMeta(operation)).toBe(parentMeta(withoutReuse))
    })
  })

  describe('bulk create title when reuse is bound per habit', () => {
    const title = (grouped: readonly boolean[], changeTargetCount?: number) => buildPendingOperationCardLabels(makeReuseCreateBatchPreview(grouped, changeTargetCount),
      (key, values) => translateMessages(messages, key, values), (value) => value, locale).name

    it('keeps the new habits title for a batch that mixes grouped and plain creates', () => {
      expect(title([true, false, false])).toBe(translateMessages(messages, 'chat.operation.newHabits', { count: 3 }))
    })

    it('names a fully visible batch of grouped creates as new parent habits', () => {
      expect(title([true, true])).toBe(translateMessages(messages, 'chat.operation.newHabitsWithExisting', { count: 2 }))
    })

    it('keeps the new habits title when the batch shows only some of its habits', () => {
      expect(title([true, true], 4)).toBe(translateMessages(messages, 'chat.operation.newHabits', { count: 4 }))
    })

    it('keeps the new habits title for a counted batch with no listed habits', () => {
      expect(title([], 3)).toBe(translateMessages(messages, 'chat.operation.newHabits', { count: 3 }))
    })
  })

  it('names no create on an existing habit in a create preview while its parent is a choice', () => {
    const operation = makeReusedHabitParentChoicePreview()
    const labels = buildPendingOperationCardLabels(operation, (key, values) => translateMessages(messages, key, values), (value) => value, locale)
    const { record, render } = createRenderers()
    renderPendingOperationCard({ card: createCard(), labels, render, onVerifyStepUp: vi.fn(), pendingOperation: operation })
    expect(record.frame!.items[0]).toMatchObject({ label: 'Morning walk', meta: messages.chat.operation.pending })
    expect(record.frame!.items[0]!.meta).not.toBe(messages.chat.operation.source.createHabits)
  })

  it('keeps the create heading for a nested proposal without reuse', () => {
    const operation = makeNestedHabitPreview(3, false)
    const labels = buildPendingOperationCardLabels(operation, (key, values) => translateMessages(messages, key, values), (value) => value, locale)
    expect(labels.name).toBe(locale === 'en' ? 'New habit' : 'Novo hábito')
  })

  it.each(childSchedulePreviewCases)('preserves the child $name schedule', (scenario) => {
    const operation = makeChildSchedulePreview(scenario.child)
    const labels = buildPendingOperationCardLabels(operation, (key, values) => translateMessages(messages, key, values), (value) => value, locale)
    const { record, render } = createRenderers()
    renderPendingOperationCard({ card: createCard(), labels, render, onVerifyStepUp: vi.fn(), pendingOperation: operation })
    expect(record.frame?.items[1]).toMatchObject({ label: scenario.child.title, depth: 1,
      meta: locale === 'en' ? scenario.english.replace(/ · (\d{2}:\d{2})/g, ' · at $1') : scenario.portuguese.replace(/ · (\d{2}:\d{2})/g, ' · às $1') })
  })

  it('lists each nested create with its schedule under the parent', () => {
    const operation = makeEveningRoutinePreview(locale)
    const localized = buildPendingOperationCardLabels(operation, (key, values) => translateMessages(messages, key, values), (value) => value, locale)
    const { record, render } = createRenderers()
    renderPendingOperationCard({ card: createCard(), labels: localized, render, onVerifyStepUp: vi.fn(), pendingOperation: operation })
    expect(record.frame?.items).toHaveLength(4)
    expect(record.frame?.items.slice(1).map((row) => [row.depth, row.meta])).toEqual([
      [1, `${messages.habits.frequency.everyDay} · ${messages.chat.preview.atTime.replace('{time}', '21:30')}`],
      [1, `${messages.habits.frequency.everyDay} · ${messages.chat.preview.atTime.replace('{time}', '21:30')}`],
      [1, `${messages.habits.frequency.everyDay} · ${messages.chat.preview.atTime.replace('{time}', '23:00')}`],
    ])
    expect(record.frame?.count).toBe(1)
  })

  it('counts the habits being changed in a mixed preview', () => {
    const operation = makeMixedHabitsPreview()
    const labels = buildPendingOperationCardLabels(operation, (key, values) => translateMessages(messages, key, values), (value) => value, locale)
    const { record, render } = createRenderers()
    renderPendingOperationCard({ card: createCard(), labels, render, onVerifyStepUp: vi.fn(), pendingOperation: operation })
    expect(record.frame?.title).toBe(locale === 'en' ? 'Change 5 habits' : 'Alterar 5 hábitos')
  })
})

describe.each([{ locale: 'en', messages: en }, { locale: 'pt-BR', messages: ptBR }])('suggestion batch summaries in $locale', ({ locale, messages }) => {
  it.each([
    ['createGoal', 'goals.write'], ['createTag', 'tags.write'], ['updateGoal', 'goals.write'],
  ])('preserves the %s action for a title-only row', (actionKey, capabilityId) => {
    const operation = { ...makeCreateHabitsPreview(1), actionKey, capabilityId }
    const labels = buildPendingOperationCardLabels(operation, (key, values) => translateMessages(messages, key, values), (value) => value, locale)
    const { record, render } = createRenderers()
    renderPendingOperationCard({ card: createCard(), labels, render, onVerifyStepUp: vi.fn(), pendingOperation: operation })
    expect(record.frame?.items[0]?.meta).toBe(translateMessages(messages, `chat.operation.source.${actionKey}`))
  })

  it('keeps explicit habit create actions', () => {
    const operation = { ...makeSuggestionBatchPreview(), actionKey: 'createHabits' }
    const labels = buildPendingOperationCardLabels(operation, (key, values) => translateMessages(messages, key, values), (value) => value, locale)
    const { record, render } = createRenderers()
    renderPendingOperationCard({ card: createCard(), labels, render, onVerifyStepUp: vi.fn(), pendingOperation: operation })
    expect(record.frame?.items.map((row) => row.meta)).toEqual(Array(2).fill(locale === 'en'
      ? 'Every day · Oct 27, 2026 · at 08:15 · Until 08:30' : 'Todo dia · 27 de out. de 2026 · às 08:15 · Até 08:30'))
  })

  it('does not infer a habit from a title-only account change', () => {
    const operation = { ...makeCreateHabitsPreview(1), actionKey: 'applyAccountChanges', capabilityId: 'chat.changes' }
    const labels = buildPendingOperationCardLabels(operation, (key, values) => translateMessages(messages, key, values), (value) => value, locale)
    const { record, render } = createRenderers()
    renderPendingOperationCard({ card: createCard(), labels, render, onVerifyStepUp: vi.fn(), pendingOperation: operation })
    expect(record.frame?.items[0]?.meta).toBe(labels.pending)
  })

  it('recognizes a one-time task create without a schedule in an account-change batch', () => {
    const batch = makeSuggestionBatchPreview()
    const operation = { ...batch, items: batch.items!.map((item) => ({ ...item, fields: item.fields.filter((field) =>
      ['title', 'due_date', 'reminder_enabled', 'reminder_times'].includes(field.field)) })) }
    const labels = buildPendingOperationCardLabels(operation, (key, values) => translateMessages(messages, key, values), (value) => value, locale)
    const { record, render } = createRenderers()
    renderPendingOperationCard({ card: createCard(), labels, render, onVerifyStepUp: vi.fn(), pendingOperation: operation })
    expect(record.frame?.items[0]?.meta).not.toContain(messages.chat.preview.summary.stopReminders)
    expect(record.frame?.items[0]?.meta).toContain(locale === 'en' ? 'Oct 27, 2026' : '27 de out. de 2026')
  })

  it.each([
    { actionKey: 'updateHabits', capabilityId: 'chat.changes' },
    { actionKey: 'applyAccountChanges', capabilityId: 'goals.write' },
  ])('retains update outcomes outside an account-change batch: $actionKey, $capabilityId', (scope) => {
    const operation = { ...makeSuggestionBatchPreview(), ...scope }
    const labels = buildPendingOperationCardLabels(operation, (key, values) => translateMessages(messages, key, values), (value) => value, locale)
    const { record, render } = createRenderers()
    renderPendingOperationCard({ card: createCard(), labels, render, onVerifyStepUp: vi.fn(), pendingOperation: operation })
    expect(record.frame?.items[0]?.meta).toContain(messages.chat.preview.summary.stopReminders)
  })

  it('retains checklist content and a nondefault week interval on creates', () => {
    const batch = makeSuggestionBatchPreview()
    const operation = { ...batch, items: batch.items!.map((item) => ({ ...item, fields: item.fields.map((field) =>
      field.field === 'checklist_items' ? { ...field, newValue: '["Prepare tea"]', proposedValue: ['Prepare tea'] }
        : field.field === 'interval_weeks' ? { ...field, newValue: '2', proposedValue: 2 } : field) })) }
    const labels = buildPendingOperationCardLabels(operation, (key, values) => translateMessages(messages, key, values), (value) => value, locale)
    const { record, render } = createRenderers()
    renderPendingOperationCard({ card: createCard(), labels, render, onVerifyStepUp: vi.fn(), pendingOperation: operation })
    for (const row of record.frame!.items) {
      expect(row.meta).toContain('Prepare tea')
      expect(row.meta).toContain(locale === 'en' ? 'Every 2 weeks' : 'A cada 2 semanas')
    }
  })

  it.each(['none', 'habit_id', 'oldValue'] as const)('describes creates and preserves updates identified by %s', (update) => {
    const operation = makeSuggestionBatchPreview(update)
    const labels = buildPendingOperationCardLabels(operation, (key, values) => translateMessages(messages, key, values), (value) => value, locale)
    const { record, render } = createRenderers()
    renderPendingOperationCard({ card: createCard(), labels, render, onVerifyStepUp: vi.fn(), pendingOperation: operation })
    const expected = locale === 'en' ? 'Every day · Oct 27, 2026 · at 08:15 · Until 08:30' : 'Todo dia · 27 de out. de 2026 · às 08:15 · Até 08:30'
    expect(record.frame?.items[0]?.meta).toBe(expected)
    if (update === 'none') expect(record.frame?.items[1]?.meta).toBe(expected)
    else {
      expect(record.frame?.items[1]?.meta).toContain(messages.chat.preview.summary.clearChecklist)
      expect(record.frame?.items[1]?.meta).toContain(messages.chat.preview.summary.stopReminders)
      expect(record.frame?.items[1]?.meta).toContain(messages.chat.preview.summary.clearReminders)
    }
  })
})

describe.each([{ locale: 'en', messages: en }, { locale: 'pt-BR', messages: ptBR }])('create summaries from the evening payload in $locale', ({ locale, messages }) => {
  const operation = makeEveningRoutinePreview(locale)
  const fields = operation.items![0]!.fields
  const summarize = buildPendingOperationCardLabels(operation, (key, values) => translateMessages(messages, key, values), (value) => `clock:${value}`, locale).summarize

  it('shows the resulting cadence and time for a create with children and a null parent', () => {
    expect(summarize(fields)).toBe(`${messages.habits.frequency.everyDay} · ${messages.chat.preview.atTime.replace('{time}', 'clock:21:30')}`)
  })

  it('keeps the cadence when an explicit null parent is the only optional field', () => {
    expect(summarize(fields.filter((field) => field.field !== 'sub_habits'))).toBe(`${messages.habits.frequency.everyDay} · ${messages.chat.preview.atTime.replace('{time}', 'clock:21:30')}`)
  })

  it('describes a bad habit without an edit verb', () => {
    expect(summarize(fields.map((field) => field.field === 'is_bad_habit' ? { ...field, newValue: 'True', proposedValue: true } : field)))
      .toBe(`${messages.habits.frequency.everyDay} · ${messages.chat.preview.atTime.replace('{time}', 'clock:21:30')} · ${locale === 'en' ? 'Habit to avoid' : 'Hábito a evitar'}`)
  })

  it('shows a dated task without a cadence or default changes', () => {
    const taskFields = fields.filter((field) => !['frequency_quantity', 'frequency_unit', 'sub_habits'].includes(field.field))
    taskFields.push({ ...fields[0]!, field: 'due_date', valueType: 'date', newValue: '2026-10-25', proposedValue: '2026-10-25' })
    expect(summarize(taskFields)).toBe(`${locale === 'en' ? 'Oct 25, 2026' : '25 de out. de 2026'} · ${messages.chat.preview.atTime.replace('{time}', 'clock:21:30')}`)
  })

  it('does not show a description that the habit never had on the before side', () => {
    const at = messages.chat.preview.atTime.replace('{time}', 'clock:21:30')
    const update = buildPendingOperationCardLabels({ ...operation, actionKey: 'updateHabit' }, (key, values) => translateMessages(messages, key, values), (value) => `clock:${value}`, locale)
    const base = fields.filter((field) => !['sub_habits', 'parent_habit_id', 'description'].includes(field.field)).map((field) => ({ ...field, oldValue: field.field === 'frequency_quantity' ? '2' : field.newValue }))
    base.push({ ...fields[0]!, field: 'days', newValue: '[]', proposedValue: [] })
    const description = (oldValue: string | null) => ({ ...fields[0]!, field: 'description', oldValue, newValue: 'Around the park', proposedValue: 'Around the park' })
    const before = locale === 'en' ? 'Every 2 days' : 'A cada 2 dias'
    expect(update.summarize([...base, description(null)])).toBe(`${before} · ${at} → ${messages.habits.frequency.everyDay} · ${at} · Around the park`)
    expect(update.summarize([...base, description('By the river')])).toBe(`${before} · ${at} · By the river → ${messages.habits.frequency.everyDay} · ${at} · Around the park`)
  })

  it('names the old place of a habit that moves, and none for a habit that was at the top level', () => {
    const update = buildPendingOperationCardLabels({ ...operation, actionKey: 'updateHabit' }, (key, values) => translateMessages(messages, key, values), (value) => `clock:${value}`, locale)
    const out = (oldValue: string | null) => ({ ...fields[0]!, field: 'clear_parent', oldValue, newValue: 'true', proposedValue: true })
    const into = (oldValue: string | null) => ({ ...fields[0]!, field: 'parent_habit_id', oldValue, newValue: 'Evening', proposedValue: 'a7f0c0de-0000-4000-8000-000000000001' })
    expect(update.summarize([out('Morning')])).toBe(`Morning → ${messages.chat.operation.leavesGroup}`)
    expect(update.summarize([out(null)])).toBe(messages.chat.operation.leavesGroup)
    expect(update.summarize([into('Morning')])).toBe('Morning → Evening')
    expect(update.summarize([into(null)])).toBe('Evening')
  })

  it('does not show a time or an end date that the habit never had on the before side', () => {
    const at = messages.chat.preview.atTime.replace('{time}', 'clock:21:30')
    const update = buildPendingOperationCardLabels({ ...operation, actionKey: 'updateHabit' }, (key, values) => translateMessages(messages, key, values), (value) => `clock:${value}`, locale)
    const base = fields.filter((field) => !['sub_habits', 'parent_habit_id', 'description', 'due_time', 'end_date'].includes(field.field)).map((field) => ({ ...field, oldValue: field.field === 'frequency_quantity' ? '2' : field.newValue }))
    base.push({ ...fields[0]!, field: 'days', newValue: '[]', proposedValue: [] })
    const added = (field: string, oldValue: string | null, newValue: string) => ({ ...fields[0]!, field, oldValue, newValue, proposedValue: newValue })
    const before = locale === 'en' ? 'Every 2 days' : 'A cada 2 dias'
    const ends = messages.chat.preview.summary.endsOn.replace('{date}', '')
    for (const empty of [null, '']) {
      const labels = update.summarize([...base, added('due_time', empty, '21:30'), added('end_date', empty, '2027-01-31')])
      expect(labels.startsWith(`${before} → `)).toBe(true)
      expect(labels.split(' → ')[0]).not.toContain(at)
      expect(labels.split(' → ')[1]).toContain(at)
      expect(labels.split(' → ')[0]).not.toContain(ends)
      expect(labels.split(' → ')[1]).toContain(ends)
    }
  })

  it('does not show cleared days on the before side when the habit had no days', () => {
    const update = buildPendingOperationCardLabels({ ...operation, actionKey: 'updateHabit' }, (key, values) => translateMessages(messages, key, values), (value) => `clock:${value}`, locale)
    const days = (oldValue: string | null) => ({ ...fields[0]!, field: 'days', oldValue, newValue: 'Tuesday, Thursday', proposedValue: ['Tuesday', 'Thursday'] })
    const shown = `${messages.dates.daysShort.tuesday}, ${messages.dates.daysShort.thursday}`
    for (const empty of [null, '']) {
      const label = update.summarize([days(empty)])
      expect(label).toBe(shown)
      expect(label).not.toContain(messages.chat.preview.summary.clearDays)
    }
    expect(update.summarize([days('Monday')])).toBe(`${messages.dates.daysShort.monday} → ${shown}`)
  })

  it('keeps a complete update cadence and its explicit boolean change', () => {
    const updateFields = fields.filter((field) => !['sub_habits', 'parent_habit_id'].includes(field.field)).map((field) => ({ ...field, oldValue: field.field === 'frequency_quantity' ? '2' : field.newValue }))
    updateFields.push({ ...fields[0]!, field: 'days', newValue: '[]', proposedValue: [] })
    const update = buildPendingOperationCardLabels({ ...operation, actionKey: 'updateHabit' }, (key, values) => translateMessages(messages, key, values), (value) => `clock:${value}`, locale)
    expect(update.summarize(updateFields)).toBe(`${locale === 'en' ? 'Every 2 days' : 'A cada 2 dias'} · ${messages.chat.preview.atTime.replace('{time}', 'clock:21:30')} → ${messages.habits.frequency.everyDay} · ${messages.chat.preview.atTime.replace('{time}', 'clock:21:30')}`)
  })
})

describe.each([{ locale: 'en', messages: en }, { locale: 'pt-BR', messages: ptBR }])('item summaries in $locale', ({ locale, messages }) => {
  const summarize = buildPendingOperationCardLabels(makePendingAgentOperation(), (key, values) => translateMessages(messages, key, values), (value) => `clock:${value}`, locale).summarize
  const change = (field: string, newValue: string | null, proposedValue?: unknown, oldValue: string | null = null) => ({ entityId: 'habit-1', entityName: 'Read', field, oldValue, newValue, valueType: 'text', proposedValue })

  it('keeps the daily cadence and requested outcomes in one summary', () => {
    expect(summarize([change('frequency_unit', 'Day'), change('frequency_quantity', '1'), change('reminder_enabled', 'True')]))
      .toBe(`${messages.habits.frequency.everyDay} · ${messages.chat.preview.summary.sendReminders}`)
  })

  it('shows an explicit disabled request even when the previous value is absent', () => {
    expect(summarize([change('enabled', 'False')])).toBe(messages.chat.preview.summary.turnOff)
    expect(summarize([change('reminder_enabled', 'false')])).toBe(messages.chat.preview.summary.stopReminders)
  })

  it('names the Orbit notifications action when no field summary is available', () => {
    const operation = makePendingAgentOperation({ actionKey: 'setProactiveAi' })
    const localized = buildPendingOperationCardLabels(operation, (key, values) => translateMessages(messages, key, values), (value) => value, locale)
    const expected = locale === 'en' ? 'Change Orbit notifications' : 'Alterar notificações do Orbit'
    expect(localized.summarize([])).toBe(expected)
    expect(localized.confirm).toBe(expected)
  })

  describe.each([
    { actionKey: 'setProactiveAi', capabilityId: 'profile.proactive-ai.write', english: 'Orbit notifications', portuguese: 'notificações do Orbit', title: messages.profile.proactiveAi.title },
    { actionKey: 'setAiSummary', capabilityId: 'profile.ai-summary.write', english: 'the daily summary', portuguese: 'o resumo diário', title: messages.chat.pendingOp.capability['profile-ai-summary-write'] },
    { actionKey: 'setAiMemory', capabilityId: 'profile.ai-memory.write', english: 'Orbit memory', portuguese: 'a memória do Orbit', title: messages.chat.pendingOp.capability['profile-ai-memory-write'] },
  ])('$actionKey toggle preview', ({ actionKey, capabilityId, english, portuguese, title }) => {
    it.each([
      { enabled: true, typed: true }, { enabled: false, typed: true },
      { enabled: true, typed: false }, { enabled: false, typed: false },
    ])('names the summary and approval for enabled=$enabled, typed=$typed', ({ enabled, typed }) => {
      const fields = [{ ...change('enabled', enabled ? 'True' : 'False', typed ? enabled : undefined), entityId: '00000000-0000-0000-0000-000000000000', entityName: '', valueType: 'boolean', isEditable: true }]
      const expectedSummary = locale === 'en'
        ? `Turn ${enabled ? 'on' : 'off'} ${english}` : `${enabled ? 'Ativar' : 'Desativar'} ${portuguese}`
      const expectedApproval = locale === 'en' ? `Turn ${enabled ? 'on' : 'off'}` : enabled ? 'Ativar' : 'Desativar'
      for (const itemized of [true, false]) {
        const operation = makePendingAgentOperation({
          actionKey, capabilityId,
          riskClass: 'Low', confirmationRequirement: 'None',
          changes: fields,
          items: itemized ? [{ itemId: '0', entityId: null, entityName: '', fields, stateFingerprint: 'preview-fingerprint', removesData: null }] : undefined,
          changeTargetCount: 1,
        })
        const localized = buildPendingOperationCardLabels(operation, (key, values) => translateMessages(messages, key, values), (value) => value, locale)
        const { record, render } = createRenderers()
        const card = createCard()
        renderPendingOperationCard({ card, labels: localized, render, onVerifyStepUp: vi.fn(), pendingOperation: operation })
        expect(record.frame?.title).toBe(title)
        expect(record.frame?.items[0]?.label).toBe(title)
        expect.soft(record.frame?.items[0]?.meta).toBe(expectedSummary)
        const approve = record.buttons.find((button) => button.variant === 'primary')!
        expect.soft(approve.label).toBe(expectedApproval)
        expect(card.execute).not.toHaveBeenCalled()
        approve.onClick()
        expect(card.execute).toHaveBeenCalledOnce()
        expect(card.setConfirmOpen).not.toHaveBeenCalled()
      }
    })

    it.each([null, 'unknown'])('keeps the current labels when the requested value is %s', (newValue) => {
      const fields = [change('enabled', newValue)]
      const operation = makePendingAgentOperation({ actionKey, capabilityId, changes: fields })
      const localized = buildPendingOperationCardLabels(operation, (key, values) => translateMessages(messages, key, values), (value) => value, locale)
      expect(localized.summarize(fields)).toBe(translateMessages(messages, `chat.operation.source.${actionKey}`))
      expect(localized.approve(1)).toBe(translateMessages(messages, `chat.operation.${actionKey === 'setProactiveAi' ? 'approveAction' : 'source'}.${actionKey}`))
    })
  })

  it('does not use a stale flattened value when the preview item has a different requested value', () => {
    const fields = [change('enabled', 'False', false)]
    const operation = makePendingAgentOperation({ actionKey: 'setProactiveAi', changes: [change('enabled', 'True', true)],
      items: [{ itemId: '0', entityId: null, entityName: '', fields, stateFingerprint: 'preview-fingerprint' }] })
    const localized = buildPendingOperationCardLabels(operation, (key, values) => translateMessages(messages, key, values), (value) => value, locale)
    expect(localized.approve(1)).toBe(locale === 'en' ? 'Turn off' : 'Desativar')
  })

  it('names cleared repetition when the producer formats null as an empty string', () => {
    expect(summarize([change('frequency_unit', '', null, 'Day')])).toBe(messages.habits.filter.oneTime)
  })

  it('does not invent a count for a unit-only update', () => {
    expect(summarize([change('frequency_unit', 'Month', 'Month', 'Day')])).toBe(messages.chat.preview.summary.repeatInMonths)
  })

  it('keeps mode changes visible when a unit-only update lacks the full cadence', () => {
    expect(summarize([change('frequency_unit', 'Month', 'Month', 'Day'), change('is_general', 'true')]))
      .toBe(messages.chat.preview.summary.anytime)
    expect(summarize([change('frequency_unit', 'Month', 'Month', 'Day'), change('is_flexible', 'true')]))
      .toBe(`${messages.chat.preview.summary.repeatInMonths} · ${messages.chat.preview.summary.anyDay}`)
  })

  it('localizes weekdays from the typed proposal instead of exposing the JSON display value', () => {
    expect(summarize([change('days', '["Monday", "Thursday"]', ['Monday', 'Thursday'])]))
      .toBe(`${messages.dates.daysShort.monday}, ${messages.dates.daysShort.thursday}`)
  })

  it('keeps supported user text and formats typed checklist and reminder proposals', () => {
    expect(summarize([
      change('description', 'Read a chapter'),
      change('checklist_items', 'Pack shoes and more', [{ text: 'Pack shoes', is_checked: true }, { text: 'Bring water', is_checked: false }]),
      change('scheduled_reminders', 'day_before 19:30', [{ when: 'day_before', time: '19:30' }]),
    ])).toBe(`Read a chapter · Pack shoes (${messages.blockFrame.status.done}), Bring water · ${messages.chat.preview.summary.remindDayBefore.replace('{time}', 'clock:19:30')}`)
  })

  it('describes clearing editable lists and dates', () => {
    expect(summarize([change('days', '', []), change('due_date', ''), change('due_time', ''), change('checklist_items', '', [])]))
      .toBe([messages.chat.preview.summary.clearDays, messages.chat.preview.summary.removeDate, messages.chat.preview.summary.removeTime, messages.chat.preview.summary.clearChecklist].join(' · '))
  })

  it.each([
    ['status', 'Abandoned', 'Abandoned', 'Active', 'Mark abandoned', 'Abandonar meta'],
    ['current_value', '100', 100, '20', 'Set progress to 100', 'Definir progresso: 100'],
    ['tag_names', '["Reading","Evening"]', ['Reading', 'Evening'], 'Morning', 'Replace all tags with: Reading, Evening', 'Substituir todas as tags por: Reading, Evening'],
    ['tag_ids', '[]', [], 'Morning', 'Remove all tags', 'Remover todas as tags'],
    ['tag_ids', '["tag-1","tag-2"]', ['tag-1', 'tag-2'], 'Morning', 'Replace all tags with 2 selected tags', 'Substituir todas as tags por 2 tags selecionadas'],
  ] as const)('shows the proposed %s outcome', (field, newValue, proposedValue, oldValue, english, portuguese) => {
    expect(summarize([change(field, newValue, proposedValue, oldValue)]))
      .toBe(locale === 'en' ? english : portuguese)
  })

  it.each(partialScheduleSummaryCases)('does not assume unchanged schedule attributes: $name', (scenario) => {
    const operation = makePartialScheduleSummaryOperation(scenario)
    expect(summarize(operation.items![0]!.fields, 'updateHabit')).toBe(locale === 'en' ? scenario.english.replace(/ · (\d{2}:\d{2})/g, ' · at $1') : scenario.portuguese.replace(/ · (\d{2}:\d{2})/g, ' · às $1'))
  })

  it('shows changed days without inventing the retained cadence', () => {
    expect(summarize([
      change('habit_id', 'habit-1', 'habit-1'),
      change('days', '["Thursday"]', ['Thursday'], 'Monday, Wednesday'),
      change('frequency_quantity', '1', 1, '1'),
    ])).toBe(locale === 'en' ? 'Thu' : 'Qui')
  })

  it('uses the complete supplied schedule when flexibility is explicit', () => {
    expect(summarize([
      change('habit_id', 'habit-1', 'habit-1'),
      change('frequency_unit', 'Week', 'Week', 'Week'),
      change('frequency_quantity', '3', 3, '2'),
      change('is_flexible', 'true', true, 'true'),
    ])).toBe(locale === 'en' ? '3x / Week' : '3x / Semana')
  })

  it.each([
    ['target_value', '12', 12, 'Set the target to 12', 'Definir meta: 12'],
    ['unit', 'books', 'books', 'Measure in books', 'Medir em books'],
    ['deadline', null, null, 'Remove the deadline', 'Remover o prazo'],
    ['goal_type', 'Streak', 'Streak', 'Streak', 'Sequência'],
    ['habit_ids', '[]', [], 'Remove all habit links', 'Remover todos os vínculos com hábitos'],
    ['goal_ids', '[]', [], 'Remove all goal links', 'Remover todos os vínculos com metas'],
    ['new_parent_id', null, null, 'Move out of the parent habit', 'Mover para fora do hábito principal'],
    ['slip_alert_enabled', 'false', false, 'Stop slip alerts', 'Parar alertas de deslize'],
    ['items', '["Pack shoes"]', ['Pack shoes'], 'Pack shoes', 'Pack shoes'],
    ['action', 'mark_all_read', 'mark_all_read', 'Mark all alerts as read', 'Marcar todos os avisos como lidos'],
    ['theme_preference', null, null, 'Use the system theme', 'Usar tema do sistema'],
  ] as const)('describes supported %s writes', (field, newValue, proposedValue, english, portuguese) => {
    expect(summarize([change(field, newValue, proposedValue)])).toBe(locale === 'en' ? english : portuguese)
  })

  it.each(["deleteHabit", "updateHabits", "rescheduleHabits", "logHabits", "skipHabits", "createHabits", "deleteHabits", "restoreHabits", "restoreTags", "deleteGoal", "deleteTag", "deleteNotification", "deleteAllNotifications", "deleteNotifications", "setCalendarSync", "dismissCalendarImport", "dismissCalendarSuggestion", "syncCalendar", "manageCalendarSync", "deleteUserFacts", "updateHabitEmojis", "createHabit", "createSubHabit", "updateHabit", "duplicateHabit", "moveHabit", "moveHabitParent", "reorderHabits", "logHabit", "skipHabit", "updateChecklist", "createGoal", "updateGoal", "updateGoalProgress", "updateGoalStatus", "reorderGoals", "linkGoalsToHabit", "linkHabitsToGoal", "createTag", "updateTag", "assignTags", "createChecklistTemplate", "deleteChecklistTemplate", "updateProfilePreferences", "setAiMemory", "setAiSummary", "markNotificationRead", "markNotificationsRead", "markAllNotificationsRead", "subscribePush", "unsubscribePush", "sendTestPush", "updateNotifications", "viewReferralCode", "sendSupportRequest", "createCheckout", "openBillingPortal", "manageSubscription", "viewApiKeys", "createApiKey", "revokeApiKey", "manageApiKeys", "resetAccount", "requestAccountDeletion", "confirmAccountDeletion", "manageAccount"])('names the producer action %s instead of generic pending copy', (actionKey) => {
    const operation = pendingAgentOperationSchema.parse(makePendingAgentOperation({ actionKey }))
    const labels = buildPendingOperationCardLabels(operation, (key, values) => translateMessages(messages, key, values), (time) => time, locale)
    const summary = labels.summarize([])
    expect(summary).toBe(translateMessages(messages, `chat.operation.source.${actionKey}`))
    expect(summary).not.toContain('chat.')
    expect(summary).not.toBe(messages.chat.operation.pending)
    expect(summary).not.toBe('')
  })

  it.each([
    ['interval_weeks', '2', 2, 'Every 2 weeks', 'A cada 2 semanas'],
    ['description', null, null, 'Remove the description', 'Remover a descrição'],
    ['emoji', '📚', '📚', '', ''],
    ['emoji', null, null, 'Remove the icon', 'Remover o ícone'],
    ['end_date', null, null, 'Remove the end date', 'Remover a data final'],
    ['sub_habits', '[]', [], 'Remove the habits inside', 'Remover os sub-hábitos'],
    ['sub_habits', '[{"title":"Read"}]', [{ title: 'Read' }], '1 habit inside', '1 sub-hábito'],
    ['reminder_times', '[]', [], 'Remove the reminders', 'Remover os lembretes'],
    ['scheduled_reminders', '[]', [], 'Remove the reminders', 'Remover os lembretes'],
    ['scheduled_reminders', '[{"when":"same_day","time":"08:00"}]', [{ when: 'same_day', time: '08:00' }], 'Remind me the same day at clock:08:00', 'Lembrar no mesmo dia às clock:08:00'],
    ['checklist_items', '["Read"]', ['Read'], 'Read', 'Read'],
    ['parent_id', '00000000-0000-4000-8000-000000000002', '00000000-0000-4000-8000-000000000002', 'Move under the selected habit', 'Mover para dentro do hábito selecionado'],
    ['color', '#ffffff', '#ffffff', 'Tag color: #ffffff', 'Cor da tag: #ffffff'],
    ['goal_type', 'Standard', 'Standard', 'Progress', 'Progresso'],
    ['goal_ids', '["00000000-0000-4000-8000-000000000002"]', ['00000000-0000-4000-8000-000000000002'], 'Replace goal links with 1 selected goal', 'Substituir vínculos por 1 meta selecionada'],
    ['habit_ids', '["00000000-0000-4000-8000-000000000002"]', ['00000000-0000-4000-8000-000000000002'], 'Replace habit links with 1 selected habit', 'Substituir vínculos por 1 hábito selecionado'],
    ['positions', '[{"id":"00000000-0000-4000-8000-000000000002","position":0}]', [{ id: '00000000-0000-4000-8000-000000000002', position: 0 }], 'Reorder 1 item', 'Reordenar 1 item'],
    ['items', '[]', [], 'Clear the checklist', 'Limpar a lista'],
    ['note', 'Read outside', 'Read outside', 'Read outside', 'Read outside'],
    ['due_end_time', '09:00', '09:00', 'Until clock:09:00', 'Até clock:09:00'],
    ['due_end_time', null, null, 'Remove the end time', 'Remover o horário final'],
    ['expires_at_utc', null, null, 'No expiry date', 'Sem data de expiração'],
    ['language', 'en', 'en', 'Use English', 'Usar Inglês'],
    ['language', 'pt-BR', 'pt-BR', 'Use Português (Brasil)', 'Usar Português (Brasil)'],
    ['week_start_day', '0', 0, 'Start the week on Sunday', 'Início da semana: Domingo'],
    ['week_start_day', '1', 1, 'Start the week on Monday', 'Início da semana: Segunda-feira'],
    ['theme_preference', 'dark', 'dark', 'Use the Dark theme', 'Usar tema Escuro'],
    ['theme_preference', 'light', 'light', 'Use the Light theme', 'Usar tema Claro'],
    ['interval', 'monthly', 'monthly', 'Monthly', 'Mensal'],
    ['interval', 'yearly', 'yearly', 'Yearly', 'Anual'],
    ['scopes', '["habits:read"]', ['habits:read'], 'Grant 1 selected permission', 'Conceder 1 permissão selecionada'],
  ] as const)('summarizes producer-shaped %s proposals', (field, newValue, proposedValue, english, portuguese) => {
    expect(summarize([change(field, newValue, proposedValue)])).toBe(locale === 'en' ? english : portuguese)
  })

  it('summarizes a complete fixed schedule from typed weekdays', () => {
    expect(summarize([
      change('frequency_unit', 'Week', 'Week', 'Day'),
      change('frequency_quantity', '1', 1, '2'),
      change('is_flexible', 'false', false, 'true'),
      change('days', '["Monday","Thursday"]', ['Monday', 'Thursday'], 'Tuesday'),
    ])).toBe(locale === 'en' ? 'Mon, Thu' : 'Seg, Qui')
  })

  it('summarizes a complete fixed schedule from bulk display weekdays', () => {
    expect(summarize([
      change('frequency_unit', 'Week', 'Week', 'Day'),
      change('frequency_quantity', '1', 1, '2'),
      change('is_flexible', 'false', false, 'true'),
      change('days', 'Monday, Thursday', undefined, 'Tuesday'),
    ])).toBe(locale === 'en' ? 'Mon, Thu' : 'Seg, Qui')
  })

  it('formats dates and reminder offsets in the visible summary', () => {
    expect(summarize([
      change('due_date', '2026-09-26', '2026-09-26'),
      change('end_date', '2026-09-27', '2026-09-27'),
      change('deadline', '2026-09-28', '2026-09-28'),
      change('reminder_times', '30 min before due', [30]),
    ])).toBe(locale === 'en'
      ? 'Sep 26, 2026 · Until Sep 27, 2026 · Due by Sep 28, 2026 · Remind me 30 min before'
      : '26 de set. de 2026 · Até 27 de set. de 2026 · Prazo até 28 de set. de 2026 · Lembrar 30 min antes')
  })

  it('keeps unknown fields and enum values out of the preview', () => {
    expect(summarize([change('frequency_unit', 'UnknownUnit'), change('internal_flag', 'InternalValue')])).toBe('')
  })
})

const labels: PendingOperationCardLabels = {
  ...buildPendingOperationCardLabels(makePendingAgentOperation(), translateEnglish, (value) => value),
  parentChoiceRequired: 'Choose a parent or No parent', noParent: 'No parent',
  formatTime: (value) => value,
  empty: 'No changes to approve.', approve: () => 'Approve', acting: 'Working', cancel: 'Cancel', confirm: 'Delete habit',
  edit: 'Edit item', edited: 'Edited', editTitle: 'Edit', reject: 'Reject', remove: 'Remove',
  rejected: (count) => `The ${count} changes were rejected. Nothing was saved.`,
  summarize: buildPendingOperationCardLabels(makePendingAgentOperation(), translateEnglish, (value) => value).summarize, save: 'Save', search: 'Search', invalid: 'Invalid', stale: 'Stale', refresh: 'Refresh preview', refreshFailed: 'Could not refresh.', staleUnavailable: 'Unavailable', fieldLabels: {}, dayLabels: {}, yes: 'Yes', no: 'No', proposed: 'Proposed',
  addListRow: 'Add', checklistLimit: '50 items max.', scheduledLimit: '5 reminders max.', checked: 'Done', reminderWhen: 'When', reminderSameDay: 'Same day', reminderDayBefore: 'Day before', reminderTime: 'Time',
  confirmBody: () => 'Confirm the action', confirmNote: 'Review it', confirmTitle: () => 'Confirm',
  irreversible: 'Irreversible', name: 'Delete habit', pending: 'Pending',
  pendingTitle: 'Pending operation', open: 'Open', openNamed: (name) => `Open details: ${name}`, failed: 'Failed', retry: 'Try again', batchFailed: 'Ask Orbit for failed items', unavailableRecovery: 'Ask Orbit for a new preview', denied: () => 'Denied', unsupported: 'Profile only',
  stepUpAction: 'Verify', stepUpMessage: 'Verification required',
  more: (count) => `and ${count} more`,
}

it('formats time values in the pending change preview', () => {
  const operation = makePendingAgentOperation({
    riskClass: 'Low', confirmationRequirement: 'None',
    changes: [{ entityId: 'habit-1', entityName: 'Run', field: 'due_time', oldValue: '08:00', newValue: '19:30', valueType: 'time' }],
    changeTargetCount: 1,
  })
  const { record, render } = createRenderers()
  renderPendingOperationCard({ card: createCard(), labels: { ...labels, outcome: buildPendingOperationCardLabels(operation, translateEnglish, (value) => `clock:${value}`).outcome }, onVerifyStepUp: vi.fn(), pendingOperation: operation, render })
  expect(JSON.stringify(record.frame?.items)).toContain('clock:19:30')
})

it('labels the pending operation from its capability without exposing risk', () => {
  const translated = buildPendingOperationCardLabels(
    makePendingAgentOperation(),
    (key) => key,
    (value) => value,
  )
  expect(translated).not.toHaveProperty('risk')
  expect(translated.name).toBe('chat.pendingOp.capability.habits-delete')
  expect(translated.confirm).toBe('chat.pendingOp.action.habits-delete')
  expect(translated.fieldLabels).toMatchObject({
    delete: 'chat.operation.field.delete',
    dismiss_import: 'chat.operation.field.dismiss_import',
    run_sync: 'chat.operation.field.run_sync',
  })
})

const producerEditableFieldsWithCopy = [
  'title', 'description', 'emoji', 'frequency_unit', 'frequency_quantity', 'interval_weeks',
  'days', 'due_date', 'start_date', 'end_date', 'due_time', 'due_end_time',
  'goal_ids', 'tag_names', 'tag_ids', 'habit_id', 'parent_habit_id', 'is_bad_habit',
  'is_general', 'is_flexible', 'checklist_items', 'sub_habits', 'slip_alert_enabled',
  'reminder_enabled', 'reminder_times', 'scheduled_reminders', 'relative_reminders',
  'repeat_reminder', 'is_completed', 'date',
  'clear_parent', 'scopes', 'is_read_only', 'expires_at_utc',
  'interval', 'code',
  'target_value', 'unit', 'deadline', 'goal_type', 'current_value', 'note', 'status', 'habit_ids',
  'name', 'color', 'items', 'positions',
  'timezone', 'language', 'week_start_day', 'uses_24_hour_clock', 'theme_preference', 'enabled',
  'email', 'subject', 'message',
] as const

it.each([{ locale: 'en', messages: en }, { locale: 'pt-BR', messages: ptBR }])('labels producer editable preview fields with approved copy in $locale', ({ locale, messages }) => {
  const localized = buildPendingOperationCardLabels(makePendingAgentOperation(), (key, values) => translateMessages(messages, key, values), value => value, locale)
  for (const field of producerEditableFieldsWithCopy) {
    const label = localized.fieldLabels[field]
    expect.soft(label, field).toBeTypeOf('string')
    expect.soft(label?.trim(), field).toBeTruthy()
    expect.soft(label, field).not.toBe(field)
    expect.soft(label, field).not.toMatch(/^(chat|habits|goals|profile|settings)\./)
  }
})

it.each([{ locale: 'en', messages: en }, { locale: 'pt-BR', messages: ptBR }])('names every preview field with a noun label, never a form question, in $locale', ({ locale, messages }) => {
  const localized = buildPendingOperationCardLabels(makePendingAgentOperation(), (key, values) => translateMessages(messages, key, values), value => value, locale)
  for (const [field, label] of Object.entries(localized.fieldLabels)) {
    expect.soft(label.trim(), field).not.toMatch(/\?$/)
  }
})

it('keeps the support, API key, step-up and timing preview field labels from before the form questions', () => {
  const english = buildPendingOperationCardLabels(makePendingAgentOperation(), (key, values) => translateMessages(en, key, values), value => value, 'en')
  const portuguese = buildPendingOperationCardLabels(makePendingAgentOperation(), (key, values) => translateMessages(ptBR, key, values), value => value, 'pt-BR')
  expect(english.fieldLabels).toMatchObject({
    subject: 'What is it about', message: 'What happened', scopes: 'Scope',
    expires_at_utc: 'Expires At (UTC, optional)', code: '6 digit code',
    active_start: 'Active from', active_end: 'Active until', relative_reminders: 'Remind me', due_end_time: 'End Time',
  })
  expect(portuguese.fieldLabels).toMatchObject({
    subject: 'Sobre o que é', message: 'O que aconteceu', scopes: 'Escopo',
    expires_at_utc: 'Expira em (UTC, opcional)', code: 'Código de 6 dígitos',
    active_start: 'A partir das', active_end: 'Até as', relative_reminders: 'Me lembrar', due_end_time: 'Horário final',
  })
})

it('names every held write capability in both locales', () => {
  const ids = [
    'habits.write', 'goals.write', 'tags.write', 'profile.preferences.write',
    'profile.ai-memory.write', 'profile.ai-summary.write', 'notifications.write',
    'checklist-templates.write', 'referrals.write', 'support.write',
  ]
  for (const messages of [en, ptBR]) {
    for (const capabilityId of ids) {
      const key = capabilityId.replaceAll('.', '-') as keyof typeof messages.chat.pendingOp.capability
      const name = messages.chat.pendingOp.capability[key]
      expect(name, capabilityId).toBeTruthy()
      const labels = buildPendingOperationCardLabels(makePendingAgentOperation({ capabilityId }), (translationKey) =>
        translationKey.startsWith('chat.pendingOp.capability.')
          ? name
          : translationKey, (value) => value)
      expect(labels.name).toBe(name)
      expect(labels.confirm).toBe('chat.pendingOp.action.applyChanges')
      expect(labels).not.toHaveProperty('risk')
    }
  }
})

it('uses verb-first consequence labels for known confirmation capabilities in both locales', () => {
  const capabilities = ['habits.delete', 'habits.bulk.write', 'habits.bulk.delete', 'goals.delete', 'tags.delete', 'notifications.delete', 'user-facts.delete', 'calendar.sync.manage', 'subscriptions.manage', 'api-keys.manage', 'sync.write', 'account.manage']
  for (const messages of [en, ptBR]) {
    for (const capabilityId of capabilities) {
      const actionKey = capabilityId.replaceAll('.', '-') as keyof typeof messages.chat.pendingOp.action
      const label = messages.chat.pendingOp.action[actionKey]
      expect(label.split(' '), capabilityId).toHaveLength(2)
      expect(label.split(' ')[0], capabilityId).toMatch(/^(Delete|Change|Sync|Apagar|Alterar|Sincronizar)$/)
      expect(buildPendingOperationCardLabels(makePendingAgentOperation({ capabilityId }), (key) => key, (value) => value).confirm)
        .toBe(`chat.pendingOp.action.${actionKey}`)
    }
  }
})

it('names deletion of saved AI memory on the confirmation in both locales', () => {
  for (const [messages, expected] of [[en, 'Delete memory'], [ptBR, 'Apagar memória']] as const) {
    const pendingOperation = makePendingAgentOperation({ capabilityId: 'user-facts.delete' })
    const translate = (key: string) => key.startsWith('chat.pendingOp.action.')
      ? (messages.chat.pendingOp.action as Record<string, string>)[key.slice('chat.pendingOp.action.'.length)] ?? key
      : key
    const localized = buildPendingOperationCardLabels(pendingOperation, translate, (value) => value)
    const { record, render } = createRenderers()
    renderPendingOperationCard({
      card: createCard(), labels: localized, render, onVerifyStepUp: vi.fn(), pendingOperation,
    })
    expect(record.confirm?.confirmLabel).toBe(expected)
  }
})

it('keeps generic confirmation copy for an unknown capability', () => {
  const localized = buildPendingOperationCardLabels(
    makePendingAgentOperation({ capabilityId: 'unknown.capability' }),
    (key) => key,
    (value) => value,
  )
  expect(localized.confirm).toBe('chat.pendingOp.action.applyChanges')
})

function createCard(): PendingOperationCardActions {
  return {
    busy: false, confirmOpen: false, dismissed: false, preparedStepUp: undefined, closingStepUp: undefined,
    status: undefined, completeStepUp: vi.fn(), closeStepUp: vi.fn(), clearClosingStepUp: vi.fn(), dismiss: vi.fn(),
    execute: vi.fn().mockResolvedValue(undefined), setConfirmOpen: vi.fn(),
    startStepUp: vi.fn().mockResolvedValue(undefined),
  }
}

function createRenderers() {
  const record: {
    frame?: PendingOperationFrame<string>
    buttons: PendingOperationButtonSpec[]
    confirm?: PendingOperationConfirmSheetProps
    verification?: PendingOperationVerificationProps
    stepUp?: { onAction: () => void }
    editSheet?: PendingOperationEditSheetProps
  } = { buttons: [] }
  const render: PendingOperationCardRenderers<string> = {
    apiKeyReveal: (key) => `reveal:${key}`,
    blockFrame: (props) => { record.frame = props; return 'frame' },
    button: (spec) => { record.buttons.push(spec); return spec.label },
    confirmSheet: (props) => { record.confirm = props; return 'confirm' },
    stepUp: (props) => { record.stepUp = props; return 'step-up' },
    verification: (props) => { record.verification = props; return 'verification' },
    placementChoice: () => 'placement-choice',
    parentChoice: () => 'parent-choice',
    editSheet: (props) => { record.editSheet = props; return 'edit-sheet' },
    removeItem: (label, _disabled, onClick) => { record.buttons.push({ label, onClick }); return label },
    notice: (message) => message,
    fragment: (...children) => children.filter(Boolean).join('|'),
    rejected: (message) => message,
  }
  return { record, render }
}

describe('pending operation card view', () => {
  it('shows the proposed icon while an emoji edit is pending and the stored icon otherwise', () => {
    const operation = makeExistingHabitPreview('🦷')
    const { record, render } = createRenderers()
    renderPendingOperationCard({ card: createCard(), labels, render, onVerifyStepUp: vi.fn(), pendingOperation: operation })
    expect(record.frame?.items[0]?.icon).toBe('🦷')
    operation.items![0]!.fields.push({ ...operation.items![0]!.fields[0]!, field: 'emoji', oldValue: '🦷', newValue: '🪥', proposedValue: '🪥' })
    renderPendingOperationCard({ card: createCard(), labels, render, onVerifyStepUp: vi.fn(), pendingOperation: operation })
    expect(record.frame?.items[0]?.icon).toBe('🪥')
    expect(record.frame?.items[0]?.habit, 'a line of a habit starts with its mark').toBe(true)
  })

  it.each([{ locale: 'en', messages: en, expected: 'Oct 28, 2026 → Nov 4, 2026' }, { locale: 'pt-BR', messages: ptBR, expected: '28 de out. de 2026 → 4 de nov. de 2026' }])('retains both dates in the compact $locale change', ({ locale, messages, expected }) => {
    const operation = makeExistingHabitPreview()
    const localized = buildPendingOperationCardLabels(operation, (key, values) => translateMessages(messages, key, values), value => value, locale)
    expect(localized.summarize(operation.items![0]!.fields)).toBe(expected)
  })

  it.each(['done', 'failed'] as const)('retains a settled empty operation with status %s', status => {
    const card = { ...createCard(), status, canRetry: status === 'failed' }
    const { record, render } = createRenderers()
    const result = renderPendingOperationCard({ card, labels, render, onVerifyStepUp: vi.fn(),
      pendingOperation: { ...makeCreateHabitsPreview(0), changeTargetCount: null, changes: [] } })
    expect(result).not.toBe(labels.empty)
    expect(record.frame?.items[0]?.status).toBe(status === 'done' ? 'done' : undefined)
    if (status === 'failed') {
      expect(record.frame?.body).toBe(labels.failed)
      record.buttons.find(button => button.label === labels.retry)!.onClick()
      expect(card.execute).toHaveBeenCalledOnce()
    }
  })

  it.each([undefined, 'revision', 'refresh'] as const)('renders one stale sentence for error source %s', errorSource => {
    const error = errorSource ? 'network_error' : undefined
    const operation = makeCreateHabitsPreview(1)
    const card = createCard()
    card.revision = {
      operation, canRevise: true, items: operation.items!, editingItem: undefined,
      draft: {}, editedItemIds: [], busy: false, stale: true, canRefresh: true, refresh: vi.fn(), rejected: false, error, errorSource,
      setDraftField: vi.fn(), closeEdit: vi.fn(), startEdit: vi.fn(), saveEdit: vi.fn(), rejectItem: vi.fn(), rejectAll: vi.fn(),
    }
    const { record, render } = createRenderers()
    renderPendingOperationCard({ card, labels, render, onVerifyStepUp: vi.fn(), pendingOperation: operation })
    expect(record.frame).toMatchObject({ state: 'stale', staleMessage: errorSource === 'refresh' ? labels.refreshFailed : labels.stale })
    expect(record.frame?.body).toBeUndefined()
    expect(record.frame?.actions).toBeUndefined()
  })

  it('keeps the complete capability title visible in a narrow preview', () => {
    const { record, render } = createRenderers()
    renderPendingOperationCard({
      card: createCard(), labels, render, onVerifyStepUp: vi.fn(),
      pendingOperation: makePendingAgentOperation({ capabilityId: 'profile.preferences.write' }),
    })
    expect(record.frame?.wrapTitle).toBe(true)
  })

  it('names each completed row in its open control', () => {
    const { record, render } = createRenderers()
    renderPendingOperationCard({
      card: { ...createCard(), status: 'done', completedOperation: makeAgentOperationResult('Succeeded', 1), onOpenTarget: vi.fn() },
      labels, render, onVerifyStepUp: vi.fn(),
      pendingOperation: makePendingAgentOperation({
        capabilityId: 'habits.bulk.write', previewFingerprint: 'preview',
        changeTargetCount: 2,
        changes: [
          { entityId: 'habit-water', entityName: 'Water', field: 'title', oldValue: 'Water', newValue: 'Water', valueType: 'string' },
          { entityId: 'habit-walk', entityName: 'Walk', field: 'title', oldValue: 'Walk', newValue: 'Walk', valueType: 'string' },
        ],
      }),
    })
    expect(record.buttons.filter((button) => button.label === 'Open').map((button) => button.accessibleName))
      .toEqual(['Open details: Water', 'Open details: Walk'])
  })

  it('names the affected resource on the irreversible confirmation', () => {
    const { record, render } = createRenderers()
    renderPendingOperationCard({
      card: createCard(), labels, render, onVerifyStepUp: vi.fn(),
      pendingOperation: makePendingAgentOperation(),
    })
    expect(record.confirm?.confirmLabel).toBe('Delete habit')
  })
  it('shows an action target without inventing a value transition', () => {
    const { record, render } = createRenderers()
    renderPendingOperationCard({
      card: createCard(), labels: { ...labels, fieldLabels: {
        delete: 'Delete', dismiss_import: 'Dismiss import', run_sync: 'Sync now',
      } }, render,
      onVerifyStepUp: vi.fn(),
      pendingOperation: makePendingAgentOperation({
        changes: [
          { entityId: 'habit-1', entityName: 'Run', field: 'delete', oldValue: null, newValue: null, valueType: 'action' },
          { entityId: 'calendar-1', entityName: 'Calendar sync', field: 'dismiss_import', oldValue: 'True', newValue: null, valueType: 'action' },
          { entityId: 'calendar-2', entityName: 'Calendar sync', field: 'run_sync', oldValue: '2026-09-26T10:00:00Z', newValue: null, valueType: 'action' },
        ],
        changeTargetCount: 3,
      }),
    })
    expect(record.frame?.items.map(({ label, meta }) => ({ label, meta }))).toEqual([
      { label: 'Run', meta: 'Delete' },
      { label: 'Calendar sync', meta: 'Dismiss import' },
      { label: 'Calendar sync', meta: 'Sync now' },
    ])
  })

  it('keeps boolean field identifiers out of bulk and calendar previews', () => {
    const { record, render } = createRenderers()
    renderPendingOperationCard({
      card: createCard(), labels, render, onVerifyStepUp: vi.fn(),
      pendingOperation: makePendingAgentOperation({
        riskClass: 'Low', confirmationRequirement: 'None',
        changes: [
          { entityId: 'habit-1', entityName: 'Run', field: 'reminder_enabled', oldValue: 'false', newValue: 'true', valueType: 'boolean' },
          { entityId: 'calendar', entityName: 'Calendar sync', field: 'enabled', oldValue: 'True', newValue: 'False', valueType: 'boolean' },
        ],
        changeTargetCount: 2,
      }),
    })
    expect(record.frame?.items.map((item) => item.label)).toEqual([
      'Run',
      'Calendar sync',
    ])
    expect(record.frame?.items.map((item) => item.meta)).toEqual(['Send reminders', 'Turn off'])
  })

  it('keeps unknown boolean changes out of the visible item label', () => {
    const { record, render } = createRenderers()
    renderPendingOperationCard({
      card: createCard(), labels,
      render, onVerifyStepUp: vi.fn(),
      pendingOperation: makePendingAgentOperation({
        changes: [{ entityId: 'calendar', entityName: 'Calendar sync', field: 'enabled', oldValue: 'False', newValue: 'True', valueType: 'boolean' }],
        changeTargetCount: 1,
      }),
    })
    expect(record.frame?.items[0]?.label).toBe('Calendar sync')
  })

  it('keeps the eleventh target removable when only ten changes are displayed', () => {
    const card = createCard()
    const { record, render } = createRenderers()
    const items = Array.from({ length: 11 }, (_, index) => {
      const entityId = `habit-${index + 1}`
      const entityName = `Habit ${index + 1}`
      const field = { entityId, entityName, field: 'delete', oldValue: null, newValue: null, valueType: 'action' }
      return { itemId: entityId, entityId, entityName, fields: [field], stateFingerprint: `state-${index + 1}` }
    })
    const operation = makePendingAgentOperation({
      previewFingerprint: 'preview-1', items,
      changes: items.slice(0, 10).flatMap((item) => item.fields),
      changeTargetCount: 11,
    })
    card.revision = {
      operation, canRevise: true, items, editingItem: undefined,
      draft: {}, editedItemIds: [], busy: false, stale: false, canRefresh: true, refresh: vi.fn(), rejected: false, error: undefined,
      setDraftField: vi.fn(), closeEdit: vi.fn(), startEdit: vi.fn(),
      saveEdit: vi.fn().mockResolvedValue(undefined),
      rejectItem: vi.fn().mockResolvedValue(undefined),
      rejectAll: vi.fn().mockResolvedValue(undefined),
    }
    renderPendingOperationCard({ card, labels: { ...labels, fieldLabels: { delete: 'Delete' } }, onVerifyStepUp: vi.fn(), pendingOperation: operation, render })
    expect(record.frame?.items).toHaveLength(11)
    expect(record.frame?.items.at(-1)).toMatchObject({ label: 'Habit 11', meta: 'Delete', control: 'Remove Habit 11' })
    record.buttons.find(({ label }) => label === 'Remove Habit 11')?.onClick()
    expect(card.revision.rejectItem).toHaveBeenCalledWith('habit-11')
  })

  it('shows named items and the count of unseen targets', () => {
    const { record, render } = createRenderers()
    renderPendingOperationCard({
      card: createCard(), labels, render, onVerifyStepUp: vi.fn(),
      pendingOperation: makePendingAgentOperation({
        riskClass: 'Low', confirmationRequirement: 'None',
        changes: [
          { entityId: 'one', entityName: 'Run', field: 'date', oldValue: null, newValue: 'Monday', valueType: 'date' },
          { entityId: 'two', entityName: 'Read', field: 'count', oldValue: '2', newValue: '3', valueType: 'number' },
        ],
        changeTargetCount: 40,
      }),
    })
    expect(record.frame?.items.map((item) => item.label)).toEqual([
      'Run',
      'Read',
      'and 38 more',
    ])
    expect(record.frame?.items.slice(0, 2).every((item) => item.proposed === true)).toBe(true)
  })

  it('counts truncated entities rather than changed fields', () => {
    const { record, render } = createRenderers()
    renderPendingOperationCard({
      card: createCard(), labels, render, onVerifyStepUp: vi.fn(),
      pendingOperation: makePendingAgentOperation({
        riskClass: 'Low', confirmationRequirement: 'None', changeTargetCount: 40,
        changes: Array.from({ length: 10 }, (_, index) => ({
          entityId: `habit-${index}`, entityName: `Habit ${index}`,
          field: 'count', oldValue: '1', newValue: '2', valueType: 'number',
        })),
      }),
    })
    expect(record.frame?.items).toHaveLength(11)
    expect(record.frame?.items.at(-1)?.label).toBe('and 30 more')
  })

  it('offers item editing and rejection before approving a preview', () => {
    const card = createCard()
    const { record, render } = createRenderers()
    const operation = makePendingAgentOperation({
      previewFingerprint: 'preview-1',
      items: [
        { itemId: 'habit-1', entityId: 'habit-1', entityName: 'Run', stateFingerprint: 'state-1', fields: [
          { entityId: 'habit-1', entityName: 'Run', field: 'date', oldValue: null, newValue: '2026-09-26', valueType: 'date' },
          { entityId: 'habit-1', entityName: 'Run', field: 'reminder_enabled', oldValue: 'false', newValue: 'true', valueType: 'boolean' },
        ] },
        { itemId: 'habit-2', entityId: 'habit-2', entityName: 'Read', stateFingerprint: 'state-2', fields: [
          { entityId: 'habit-2', entityName: 'Read', field: 'date', oldValue: null, newValue: '2026-09-26', valueType: 'date' },
        ] },
      ],
    })
    card.revision = {
      operation, canRevise: true, items: operation.items ?? [], editingItem: undefined,
      draft: {}, editedItemIds: [], busy: false, stale: false, canRefresh: true, refresh: vi.fn(), rejected: false, error: undefined,
      setDraftField: vi.fn(), closeEdit: vi.fn(), startEdit: vi.fn(),
      saveEdit: vi.fn().mockResolvedValue(undefined),
      rejectItem: vi.fn().mockResolvedValue(undefined),
      rejectAll: vi.fn().mockResolvedValue(undefined),
    }
    renderPendingOperationCard({ card, labels, onVerifyStepUp: vi.fn(), pendingOperation: operation, render })
    expect(record.frame?.items.map((item) => item.id)).toEqual(['habit-1', 'habit-2'])
    expect(record.frame?.count).toBe(operation.changeTargetCount)
    expect(record.frame?.items.every((item) => item.label !== '')).toBe(true)
    expect(record.frame?.items[0]).toMatchObject({ proposed: true, wrapLabel: true, wrapMeta: true, meta: 'Sep 26, 2026 · Send reminders' })
    expect(record.frame?.actions).toBe('Approve|Reject|Edit item')
    expect(record.buttons.map(({ label }) => label)).toContain('Reject')
    record.buttons.find(({ label }) => label === 'Remove Run')?.onClick()
    expect(card.revision.rejectItem).toHaveBeenCalledWith('habit-1')
  })

  it('shows the same-title detail under a rename row and a delete row and keeps it out of the label', () => {
    const { record, render } = createRenderers()
    renderPendingOperationCard({ card: createCard(), labels, onVerifyStepUp: vi.fn(), pendingOperation: makeSameTitlePreview(), render })

    expect(record.frame?.items.map(({ label, detail }) => [label, detail])).toEqual([
      ['Agua', 'Morning, 5 of 6'], ['Water', 'Evening, 6 of 6'], ['Stretch', undefined],
    ])
    expect(record.frame?.items.some(({ label, meta }) => `${label} ${meta}`.includes('5 of 6'))).toBe(false)
  })

  it('confirms destructive actions and builds the frame from plain state', () => {
    const card = createCard()
    const { record, render } = createRenderers()
    const output = renderPendingOperationCard({
      card, labels, onVerifyStepUp: vi.fn(), pendingOperation: makeDeleteHabitsPreview(1), render,
    })

    expect(output).toBe('frame|confirm')
    expect(record.frame).toMatchObject({
      state: 'resting', items: [{ irreversible: true, status: undefined }],
      actions: 'Approve|Reject',
    })
    expect(record.buttons.map(({ label }) => label)).toEqual(['Approve', 'Reject'])
    record.buttons.find(({ label }) => label === 'Approve')?.onClick()
    expect(card.setConfirmOpen).toHaveBeenCalledWith(true)
    record.confirm?.onConfirm()
    expect(card.setConfirmOpen).toHaveBeenCalledWith(false)
    expect(card.execute).toHaveBeenCalledOnce()
  })

  it('hands step up to the verifier and hides dismissed cards', () => {
    const card = createCard()
    card.preparedStepUp = { challengeId: 'challenge-1', confirmationToken: 'token-1' }
    const { record, render } = createRenderers()
    const operation = makePendingAgentOperation({ confirmationRequirement: 'StepUp' })
    const onVerifyStepUp = vi.fn()
    expect(renderPendingOperationCard({ card, labels, onVerifyStepUp, pendingOperation: operation, render }))
      .toBe('frame|confirm|verification')
    expect(record.stepUp).toBeDefined()
    record.stepUp?.onAction()
    expect(card.startStepUp).toHaveBeenCalledOnce()
    expect(record.verification).toMatchObject({
      prepared: card.preparedStepUp, onVerify: onVerifyStepUp,
    })
    expect(renderPendingOperationCard({
      card: { ...card, dismissed: true }, labels, onVerifyStepUp, pendingOperation: operation, render,
    })).toBe('The 1 changes were rejected. Nothing was saved.')
  })

  it('uses neutral actions for reversible operations and no actions after failure', () => {
    const card = createCard()
    const { record, render } = createRenderers()
    const operation = makePendingAgentOperation({ riskClass: 'High', confirmationRequirement: 'None' })
    renderPendingOperationCard({ card, labels, onVerifyStepUp: vi.fn(), pendingOperation: operation, render })
    expect(record.buttons[0]?.variant).toBe('primary')
    record.buttons[0]?.onClick()
    expect(card.execute).toHaveBeenCalledOnce()

    const failed = createRenderers()
    renderPendingOperationCard({
      card: { ...card, status: 'failed' }, labels, onVerifyStepUp: vi.fn(),
      pendingOperation: operation, render: failed.render,
    })
    expect(failed.record.frame).toMatchObject({ state: 'partiallyFailed', actions: undefined })
  })
})


describe.each([{ locale: 'en', messages: en }, { locale: 'pt-BR', messages: ptBR }])('operation treatment in $locale', ({ locale, messages }) => {
  const deletionSubjects = [
    ['habits', 'habits.delete', 'habit', 'habits', 'hábito', 'hábitos',
      ['The habit and everything inside it leave your list.', '# habits and everything inside them leave your list.'],
      ['O hábito e tudo o que há nele saem da sua lista.', '# hábitos e tudo o que há neles saem da sua lista.']],
    ['goals', 'goals.delete', 'goal', 'goals', 'meta', 'metas',
      ['The goal leaves your list.', '# goals leave your list.'],
      ['A meta sai da sua lista.', '# metas saem da sua lista.']],
    ['tags', 'tags.delete', 'tag', 'tags', 'tag', 'tags',
      ['The tag leaves your list.', '# tags leave your list.'],
      ['A tag sai da sua lista.', '# tags saem da sua lista.']],
    ['alerts', 'notifications.delete', 'alert', 'alerts', 'aviso', 'avisos',
      ['The alert leaves your list.', '# alerts leave your list.'],
      ['O aviso sai da sua lista.', '# avisos saem da sua lista.']],
    ['memories', 'user-facts.delete', 'memory', 'memories', 'memória', 'memórias',
      ['The memory leaves your list.', '# memories leave your list.'],
      ['A memória sai da sua lista.', '# memórias saem da sua lista.']],
    ['templates', 'checklist-templates.write', 'template', 'templates', 'modelo', 'modelos',
      ['The template leaves your list.', '# templates leave your list.'],
      ['O modelo sai da sua lista.', '# modelos saem da sua lista.']],
  ] as const

  it('covers every deletion title and body subject', () => {
    for (const copy of [messages.chat.operation.deleteTitle, messages.chat.operation.deleteBody]) {
      expect(deletionSubjects.map(([subject]) => subject).sort(compareStrings)).toEqual(Object.keys(copy).sort(compareStrings))
    }
  })

  it.each(deletionSubjects)('names the counted %s subject in the confirmation sheet', (_subject, capabilityId, singularEnglish, pluralEnglish, singularPortuguese, pluralPortuguese, englishBody, portugueseBody) => {
    for (const count of [1, 12, 120]) {
      const operation = { ...makeDeleteHabitsPreview(count), capabilityId }
      const localized = buildPendingOperationCardLabels(operation, (key, values) => translateMessages(messages, key, values), (time) => time, locale)
      const { record, render } = createRenderers()
      renderPendingOperationCard({ card: { ...createCard(), confirmOpen: true }, labels: localized, render, onVerifyStepUp: vi.fn(), pendingOperation: operation })
      const subjects = locale === 'en' ? [singularEnglish, pluralEnglish] : [singularPortuguese, pluralPortuguese]
      const subject = subjects[Number(count !== 1)]!
      expect(record.confirm).toMatchObject({ open: true, destructive: true,
        title: `${locale === 'en' ? 'Delete' : 'Apagar'} ${subject}?` })
      const consequence = (locale === 'en' ? englishBody : portugueseBody)[Number(count !== 1)]!.replace('#', String(count))
      expect(record.confirm?.message).toBe(`${consequence} ${capabilityId === 'habits.delete' ? (locale === 'en' ? 'For 30 days, you can ask Orbit to bring them back.' : 'Por 30 dias, você pode pedir ao Orbit para trazer de volta.') : locale === 'en' ? 'There is no way to restore this here.' : 'Não há como restaurar por aqui.'}`)
      expect(localized.confirm.split(/\s+/)).toHaveLength(2)
    }
  })

  it.each(deletionSubjects)('uses plural %s copy for zero deletions', (_subject, capabilityId, _singularEnglish, pluralEnglish, _singularPortuguese, pluralPortuguese) => {
    const operation = { ...makeDeleteHabitsPreview(0), capabilityId }
    const localized = buildPendingOperationCardLabels(operation, (key, values) => translateMessages(messages, key, values), (time) => time, locale)
    const subject = locale === 'en' ? pluralEnglish : pluralPortuguese
    expect(localized.confirmTitle(0)).toBe(`${locale === 'en' ? 'Delete' : 'Apagar'} ${subject}?`)
    expect(localized.confirmBody(0)).toMatch(new RegExp(`^0 ${subject} `))
  })

  it.each(Object.keys(messages.chat.operation.approveAction))('keeps the %s approval action within two words', (actionKey) => {
    const operation = { ...makeCreateHabitsPreview(1), actionKey }
    const localized = buildPendingOperationCardLabels(operation, (key, values) => translateMessages(messages, key, values), (time) => time, locale)
    const { record, render } = createRenderers()
    renderPendingOperationCard({ card: createCard(), labels: localized, render, onVerifyStepUp: vi.fn(), pendingOperation: operation })
    const approve = record.buttons.find((button) => button.variant === 'primary')!
    expect(approve.label).not.toContain('chat.')
    expect(approve.label.trim().split(/\s+/).length).toBeLessThanOrEqual(2)
  })

  it('only provides counted approval copy for action keys the producer sends', () => {
    expect(Object.keys(messages.chat.operation.approveCount).sort(compareStrings)).toEqual([
      'createHabits', 'deleteHabits', 'logHabits', 'rescheduleHabits', 'restoreHabits', 'skipHabits', 'updateHabitEmojis', 'updateHabits',
    ])
    for (const actionKey of ['bulkLogHabits', 'bulkSkipHabits']) {
      const localized = buildPendingOperationCardLabels({ ...makeCreateHabitsPreview(), actionKey }, (key, values) => translateMessages(messages, key, values), (time) => time, locale)
      expect(localized.approve(12)).toBe(messages.chat.operation.approve)
    }
  })

  it.each(['createHabits', 'logHabits', 'skipHabits', 'updateHabits', 'rescheduleHabits'])('approves %s without deletion treatment regardless of risk', (actionKey) => {
    for (const riskClass of ['Low', 'Destructive', 'High'] as const) {
      const operation = { ...makeCreateHabitsPreview(), actionKey, riskClass }
      const localized = buildPendingOperationCardLabels(operation, (key, values) => translateMessages(messages, key, values), (time) => time, locale)
      const card = createCard()
      const { record, render } = createRenderers()
      renderPendingOperationCard({ card, labels: localized, render, onVerifyStepUp: vi.fn(), pendingOperation: operation })
      expect(record.frame?.items.every((item) => !item.irreversible)).toBe(true)
      expect(record.confirm).toMatchObject({ open: false, destructive: false })
      const approve = record.buttons.find((button) => button.label === localized.approve(12))!
      expect(approve.label).not.toBe(messages.chat.operation.approve)
      expect(approve.label).not.toContain('chat.')
      approve.onClick()
      expect(card.execute).toHaveBeenCalledOnce()
      expect(card.setConfirmOpen).not.toHaveBeenCalled()
    }
  })

  it('marks the exact producer delete items and counts all of them beyond ten displayed changes', () => {
    for (const operation of [makeMixedHabitsPreview(), makeDeleteHabitsPreview(12)]) {
      const localized = buildPendingOperationCardLabels(operation, (key, values) => translateMessages(messages, key, values), (time) => time, locale)
      const { record, render } = createRenderers()
      const card = createCard()
      renderPendingOperationCard({ card, labels: localized, render, onVerifyStepUp: vi.fn(), pendingOperation: operation })
      expect(record.frame?.items.map((item) => item.irreversible)).toEqual(operation.items!.map((item) => item.removesData === true))
      const deletionCount = operation.items!.filter((item) => item.removesData).length
      expect(record.confirm).toMatchObject({ title: locale === 'en' ? 'Delete habits?' : 'Apagar hábitos?',
        confirmLabel: locale === 'en' ? 'Delete habits' : 'Apagar hábitos', destructive: true })
      expect(record.confirm?.message).toMatch(new RegExp(`^${deletionCount} `))
      record.buttons.find((button) => button.label === localized.approve(operation.changeTargetCount!))!.onClick()
      expect(card.execute).not.toHaveBeenCalled()
      expect(card.setConfirmOpen).toHaveBeenCalledWith(true)
    }
  })

  it('names deletion even when the action key is absent', () => {
    const operation = { ...makeDeleteHabitsPreview(1), capabilityId: 'habits.bulk.write', actionKey: null }
    const localized = buildPendingOperationCardLabels(operation, (key, values) => translateMessages(messages, key, values), (time) => time, locale)
    const { record, render } = createRenderers()
    renderPendingOperationCard({ card: createCard(), labels: localized, render, onVerifyStepUp: vi.fn(), pendingOperation: operation })
    expect(record.confirm).toMatchObject({ confirmLabel: locale === 'en' ? 'Delete habits' : 'Apagar hábitos' })
  })

  it('does not guess removal from missing or null metadata or an unknown action', () => {
    const original = makeCreateHabitsPreview(2)
    const operation = pendingAgentOperationSchema.parse({ ...original, riskClass: 'Destructive', actionKey: 'unknownAction',
      items: original.items!.map((item, index) => ({ ...item, removesData: index === 0 ? null : undefined })) })
    const localized = buildPendingOperationCardLabels(operation, (key, values) => translateMessages(messages, key, values), (time) => time, locale)
    const card = createCard()
    const { record, render } = createRenderers()
    renderPendingOperationCard({ card, labels: localized, render, onVerifyStepUp: vi.fn(), pendingOperation: operation })
    expect(record.frame?.items.map((item) => item.irreversible)).toEqual([false, false])
    expect(record.confirm).toMatchObject({ open: false, destructive: false })
    expect(localized.approve(2)).toBe(messages.chat.operation.approve)
  })

  it('gives the approve button a spoken name that starts with its visible word, for every action and change', () => {
    const rename = (oldValue: string | null) => makePendingAgentOperation({ capabilityId: 'habits.write', actionKey: 'updateHabit', changeTargetCount: 1, changes: [],
      items: [{ itemId: '0', entityId: 'walk', entityName: 'Habit 1', stateFingerprint: 'a',
        fields: [{ entityId: 'walk', entityName: 'Habit 1', field: 'title', oldValue, newValue: 'Evening walk', valueType: 'string' }] }] })
    const operations = [rename('Habit 1'), rename(null), makeBulkUpdateHabitsPreview(), makeCreateHabitsPreview(2), makeDeleteHabitsPreview(3), makeMixedHabitsPreview(),
      ...PREVIEW_ACTION_KEYS.map((actionKey) => ({ ...makeCreateHabitsPreview(1), actionKey }))]
    for (const operation of operations) {
      const localized = buildPendingOperationCardLabels(operation, (key, values) => translateMessages(messages, key, values), (time) => time, locale)
      const { record, render } = createRenderers()
      renderPendingOperationCard({ card: createCard(), labels: localized, render, onVerifyStepUp: vi.fn(), pendingOperation: operation })
      const approve = record.buttons.find((button) => button.variant === 'primary')!
      const spoken = approve.accessibleName ?? approve.label
      expect.soft(spoken.toLocaleLowerCase(locale).startsWith(approve.label.toLocaleLowerCase(locale)), `${operation.actionKey}: "${spoken}" for "${approve.label}"`).toBe(true)
    }
    const renamed = buildPendingOperationCardLabels(rename('Habit 1'), (key, values) => translateMessages(messages, key, values), (time) => time, locale)
    expect(renamed.approveName?.(1)).toBe(messages.chat.operation.approve)
  })
})

it('keeps approval blocked by title drafts and wires each inline rename to its item', async () => {
  const operation = makeCreateHabitsPreview(2)
  const card = createCard()
  card.revision = {
    operation, canRevise: true, items: operation.items!, editingItem: undefined,
    draft: {}, editedItemIds: [], busy: false, stale: false, canRefresh: false,
    refresh: vi.fn(), rejected: false, error: undefined, hasTitleDrafts: true,
    setDraftField: vi.fn(), closeEdit: vi.fn(), startEdit: vi.fn(),
    saveEdit: vi.fn(), rejectItem: vi.fn(), rejectAll: vi.fn(),
    renameItem: vi.fn().mockResolvedValue(true), setTitleDraft: vi.fn(),
  }
  const { record, render } = createRenderers()
  const renderCard = () => renderPendingOperationCard({ card, labels, render, pendingOperation: operation, onVerifyStepUp: vi.fn() })
  renderCard()
  expect(record.buttons.find(button => button.label === 'Approve')?.disabled).toBe(true)
  const firstTitle = record.frame!.items[0]!.rename!
  firstTitle.onDraftChange!('Read books')
  expect(card.revision.setTitleDraft).toHaveBeenCalledWith('0', 'Read books')
  expect(await firstTitle.onSave('Read books')).toBe(true)
  expect(card.revision.renameItem).toHaveBeenCalledWith('0', 'Read books')
  card.revision.hasTitleDrafts = false
  record.buttons = []
  renderCard()
  expect(record.buttons.find(button => button.label === 'Approve')?.disabled).toBe(false)
  record.buttons.find(button => button.label === 'Edit item')!.onClick()
  expect(card.revision.startEdit).toHaveBeenCalledWith('0')
  record.buttons.find(button => button.label === 'Reject')!.onClick()
  expect(card.revision.rejectAll).toHaveBeenCalledOnce()
})


describe('parent choice presentation and focus intent', () => {
  it.each([false, true])('passes offered choices and stable item identities with busy=%s', busy => {
    const operation = makeParentChoicePreview()
    const card = createCard()
    const chooseParent = vi.fn().mockResolvedValue(true)
    card.parentChoiceFocus = { request: 3, shouldFocus: () => true }
    card.revision = {
      operation, canRevise: true, items: operation.items!, editingItem: undefined,
      draft: {}, editedItemIds: [], busy, stale: false, canRefresh: false, refresh: vi.fn(), rejected: false, error: undefined,
      setDraftField: vi.fn(), closeEdit: vi.fn(), startEdit: vi.fn(), saveEdit: vi.fn(), chooseParent, rejectItem: vi.fn(), rejectAll: vi.fn(),
    }
    const { record, render } = createRenderers()
    const choices = vi.fn<PendingOperationCardRenderers<string>['parentChoice']>(() => 'parent-choice')
    renderPendingOperationCard({ card, labels, onVerifyStepUp: vi.fn(), pendingOperation: operation, render: { ...render, parentChoice: choices } })
    expect(choices).toHaveBeenCalledTimes(2)
    const first = choices.mock.calls[0]![0]
    expect(first).toMatchObject({ itemId: '0', disabled: busy, focusRequest: 3, field: operation.items![0]!.fieldOptions![0] })
    expect(choices.mock.calls[1]![0].focusRequest).toBeUndefined()
    const ownsFocus = () => true
    first.onSelect(null, ownsFocus)
    expect(chooseParent).toHaveBeenCalledWith('0', null, ownsFocus)
    expect(record.frame?.body).toBe(labels.parentChoiceRequired)
    expect(record.frame?.items[0]?.meta).not.toContain('Post Lunch')
    expect(record.buttons.find(button => button.label === 'Approve')).toMatchObject({ disabled: true, hint: labels.parentChoiceRequired, focusRequest: undefined })
    const resolved = resolveParentChoicePreview(resolveParentChoicePreview(operation, '0', null), '1', null)
    const complete = createRenderers()
    renderPendingOperationCard({ card: { ...card, revision: { ...card.revision, busy: false, operation: resolved, items: resolved.items! } }, labels, onVerifyStepUp: vi.fn(), pendingOperation: resolved, render: complete.render })
    expect(complete.record.buttons.find(button => button.label === 'Approve')).toMatchObject({ disabled: false, focusRequest: 3 })
  })
})

it.each([{ locale: 'en', messages: en }, { locale: 'pt-BR', messages: ptBR }])('counts multiple habit edits in $locale', ({ locale, messages }) => {
  const operation = { ...makeCreateHabitsPreview(3), actionKey: 'updateHabits' }
  const labels = buildPendingOperationCardLabels(operation, (key, values) => translateMessages(messages, key, values), value => value, locale)
  expect(labels.name).toBe(locale === 'en' ? 'Change 3 habits' : 'Alterar 3 hábitos')
})


it.each(['en', 'pt-BR'])('includes one enabled reminder token in create summaries in %s', locale => {
  const messages = locale === 'en' ? en : ptBR
  for (const reminder of ['enabled', 'atTime', 'before', 'scheduled', 'disabled'] as const) {
    const operation = makeReminderHabitPreview(reminder)
    const labels = buildPendingOperationCardLabels(operation, (key, values) => translateMessages(messages, key, values), value => value, locale)
    const tokens = labels.summarize(operation.items![0]!.fields).split(' · ')
    const expected = reminder === 'enabled' ? messages.chat.preview.summary.sendReminders
      : reminder === 'scheduled' ? translateMessages(messages, 'chat.preview.summary.remindDayBefore', { time: '20:00' })
      : translateMessages(messages, 'chat.preview.summary.remindWhen', { when: reminder === 'before' ? messages.habits.form.reminder15min : messages.habits.form.reminderAtTime })
    expect(tokens.filter(token => token === expected)).toHaveLength(reminder === 'disabled' ? 0 : 1)
    expect(tokens).toHaveLength(reminder === 'disabled' ? 2 : 3)
  }
})


it.each([{ locale: 'en', messages: en, expected: ['Today', 'Today', 'Mon, Oct 26 → Today', 'Tue, Oct 27 → Tomorrow', 'Today → Wed, Nov 4'] },
  { locale: 'pt-BR', messages: ptBR, expected: ['Hoje', 'Hoje', 'Seg., 26 de out. → Hoje', 'Ter., 27 de out. → Amanhã', 'Hoje → Qua., 4 de nov.'] }])('shows every restart plan date in $locale from item fields', ({ locale, messages, expected }) => {
  const operation = makeRestartPlanPreview()
  expect(operation.changes).toHaveLength(3)
  const localized = buildPendingOperationCardLabels(operation, (key, values) => translateMessages(messages, key, values), value => value, locale, '2026-10-28')
  const { record, render } = createRenderers()
  renderPendingOperationCard({ card: createCard(), labels: localized, render, onVerifyStepUp: vi.fn(), pendingOperation: operation })
  expect(record.frame?.items.map(item => item.meta)).toEqual(expected)
})

it.each(['en', 'pt-BR'])('shows an unchanged single reschedule as today in %s', locale => {
  const operation = makeRestartPlanPreview()
  const item = operation.items![0]!
  const single = { ...operation, items: [item], changes: [], changeTargetCount: 1 }
  const localized = buildPendingOperationCardLabels(single, (key, values) => translateMessages(locale === 'en' ? en : ptBR, key, values), value => value, locale, '2026-10-28')
  expect(localized.summarize(item.fields)).toBe(locale === 'en' ? 'Today' : 'Hoje')
})

describe('typed preview rows', () => {
  it('keeps execution results attached to their original items after grouping', () => {
    const operation = makeTypedHabitsPreview()
    const completed = makeBulkCreateExecutionResponse(['Success', 'Failed', 'Success', 'Success', 'Failed']).operation!
    const { record, render } = createRenderers()
    renderPendingOperationCard({ pendingOperation: operation, card: { ...createCard(), status: 'done', completedOperation: completed }, labels, render, onVerifyStepUp: vi.fn() })
    expect(record.frame?.items.map(item => [item.id, item.status, item.groupHeading])).toEqual([
      ['2', 'done', 'Tasks'], ['4', 'failed', undefined],
      ['1', 'failed', 'Habits'], ['3', 'done', undefined], ['0', 'done', 'Undated tasks'],
    ])
    expect(record.frame?.count).toBe(5)
  })

  it('keeps nested rows with their typed parent and untyped items outside named groups', () => {
    const operation = makeTypedHabitsPreview([undefined, 'General', 'Habit', 'Task'])
    const children = makeEveningRoutinePreview().items![0]!.fields.find(field => field.field === 'sub_habits')!
    operation.items![2]!.fields.push(children)
    const { record, render } = createRenderers()
    renderPendingOperationCard({ pendingOperation: operation, card: createCard(), labels, render, onVerifyStepUp: vi.fn() })
    expect(record.frame?.items.map(item => [item.id, item.groupHeading, item.depth])).toEqual([
      ['0', undefined, undefined], ['3', 'Tasks', undefined], ['2', 'Habits', undefined],
      ['2-child-0', undefined, 1], ['2-child-1', undefined, 1], ['2-child-2', undefined, 1],
      ['1', 'Undated tasks', undefined],
    ])
  })
})

describe('partial bulk update outcome', () => {
  it.each(['en', 'pt-BR'] as const)('does not mark any row done and names the saved count in %s', locale => {
    const operation = makeBulkUpdateHabitsPreview()
    const response = makeBulkUpdateExecutionResponse(2, 3)
    const patch = pendingOperationExecutionPatch({ ok: true, response })
    const localized = buildPendingOperationCardLabels(operation, (key, values) => translateMessages(locale === 'en' ? en : ptBR, key, values), value => value, locale)
    const { record, render } = createRenderers()
    renderPendingOperationCard({ pendingOperation: operation, card: { ...createCard(), status: patch.status, completedOperation: patch.completedOperation, canRetry: patch.canRetry, openableCapability: true, onOpenTarget: vi.fn() }, labels: localized, render, onVerifyStepUp: vi.fn() })
    expect(record.frame?.state).toBe('partiallyFailed')
    expect(record.frame?.items.map(item => item.status)).toEqual([undefined, undefined, undefined])
    expect(record.frame?.body).toBe(locale === 'en' ? 'Only 2 of 3 changes were saved. Ask Orbit to try the rest.' : 'Só 2 de 3 alterações foram salvas. Peça ao Orbit para tentar as que faltam.')
    expect(record.frame?.actions).toBeUndefined()
    expect(record.buttons).toEqual([])
  })

  it('keeps every row done after a complete bulk update', () => {
    const operation = makeBulkUpdateHabitsPreview()
    const patch = pendingOperationExecutionPatch({ ok: true, response: makeBulkUpdateExecutionResponse(3, 3) })
    const { record, render } = createRenderers()
    renderPendingOperationCard({ pendingOperation: operation, card: { ...createCard(), status: patch.status, completedOperation: patch.completedOperation, canRetry: patch.canRetry }, labels, render, onVerifyStepUp: vi.fn() })
    expect(record.frame?.state).toBe('resting')
    expect(record.frame?.items.map(item => item.status)).toEqual(['done', 'done', 'done'])
    expect(record.frame?.body).toBe('')
  })

  it.each([['en', 'Only 1 of 2 changes were saved. Ask Orbit to try the rest.'], ['pt-BR', 'Só 1 de 2 alterações foram salvas. Peça ao Orbit para tentar as que faltam.']] as const)(
    'counts a habit already in the requested state as saved in the partial notice in %s', (locale, notice) => {
      const operation = makeBulkUpdateHabitsPreview(2)
      const execution = agentOperationResultSchema.parse({ ...JSON.parse(UNCHANGED_BULK_LOG_EXECUTION), payload: JSON.parse(PARTIAL_BULK_LOG_PAYLOAD) })
      const patch = pendingOperationExecutionPatch({ ok: true, response: { operation: execution } })
      const localized = buildPendingOperationCardLabels(operation, (key, values) => translateMessages(locale === 'en' ? en : ptBR, key, values), value => value, locale)
      const { record, render } = createRenderers()
      renderPendingOperationCard({ pendingOperation: operation, card: { ...createCard(), status: patch.status, completedOperation: patch.completedOperation, canRetry: patch.canRetry }, labels: localized, render, onVerifyStepUp: vi.fn() })
      expect(record.frame?.state).toBe('partiallyFailed')
      expect(record.frame?.items.map(item => item.status)).toEqual([undefined, undefined])
      expect(record.frame?.body).toBe(notice)
    })
})

it('keeps suggested fields editable and removable through the full editor', () => {
  const operation = makeOfferedPreview()
  const card = createCard()
  const removeField = vi.fn()
  card.revision = {
    operation, canRevise: true, items: operation.items!, editingItem: undefined,
    draft: {}, editedItemIds: [], busy: false, stale: false, canRefresh: false,
    refresh: vi.fn(), rejected: false, error: undefined,
    setDraftField: vi.fn(), closeEdit: vi.fn(), startEdit: vi.fn(),
    saveEdit: vi.fn(), rejectItem: vi.fn(), rejectAll: vi.fn(), removeField,
  }
  const localized = buildPendingOperationCardLabels(operation, translateEnglish, value => value)
  const { record, render } = createRenderers()
  renderPendingOperationCard({ card, labels: localized, render, onVerifyStepUp: vi.fn(), pendingOperation: operation })
  expect(record.frame!.items).toHaveLength(1)
  const label = localized.fieldLabels.repeat_reminder!
  record.buttons.find(button => button.label === localized.edit)!.onClick()
  expect(card.revision.startEdit).toHaveBeenCalledWith('0')
  card.revision.editingItem = operation.items![0]!
  renderPendingOperationCard({ card, labels: localized, render, onVerifyStepUp: vi.fn(), pendingOperation: operation })
  expect(record.editSheet?.fieldRemovals).toHaveLength(1)
  expect(record.editSheet?.fieldRemovals?.[0]).toMatchObject({ field: 'repeat_reminder', label: `${localized.remove} ${label}`, disabled: false })
  record.editSheet!.fieldRemovals![0]!.onRemove()
  expect(removeField).toHaveBeenCalledWith('0', operation.items![0]!.fields[2])
  expect(card.execute).not.toHaveBeenCalled()
})

it.each(['ready', 'busy', 'stale', 'done', 'unavailable'] as const)('keeps grouped task removals in the editor with state %s', state => {
  const operation = makeOfferedTaskPreview()
  const card = createCard()
  const removeField = vi.fn().mockResolvedValue(true)
  card.status = state === 'done' ? 'done' : undefined
  card.revision = {
    operation, canRevise: state !== 'unavailable', items: operation.items!, editingItem: operation.items![0]!,
    draft: {}, editedItemIds: [], busy: state === 'busy', stale: state === 'stale', canRefresh: false,
    refresh: vi.fn(), rejected: false, error: undefined,
    setDraftField: vi.fn(), closeEdit: vi.fn(), startEdit: vi.fn(),
    saveEdit: vi.fn(), rejectItem: vi.fn(), rejectAll: vi.fn(), removeField,
  }
  const localized = buildPendingOperationCardLabels(operation, translateEnglish, value => value)
  const { record, render } = createRenderers()
  renderPendingOperationCard({ card, labels: localized, render, onVerifyStepUp: vi.fn(), pendingOperation: operation })
  const removals = record.editSheet!.fieldRemovals!
  expect(removals.map(removal => [removal.field, removal.label, removal.disabled])).toEqual(
    state === 'done' || state === 'unavailable' ? [] : [
      ['emoji', 'Remove Icon', state !== 'ready'],
      ['scheduled_reminders', 'Remove Scheduled reminders', state !== 'ready'],
    ])
  if (state === 'ready') {
    removals[0]!.onRemove()
    expect(removeField).toHaveBeenCalledExactlyOnceWith('0', operation.items![0]!.fields.find(field => field.field === 'emoji'))
  }
  expect(card.execute).not.toHaveBeenCalled()
})

it.each([{ locale: 'en', messages: en }, { locale: 'pt-BR', messages: ptBR }])('retains localized preview choices and counted controls in $locale', ({ locale, messages }) => {
  const operation = makePlacementPreview()
  const placement = operation.items![0]!.placement!
  const localized = buildPendingOperationCardLabels(operation, (key, values) => translateMessages(messages, key, values), value => value, locale)
  expect({
    group: localized.placementGroup('Water'),
    option: localized.placementOption('checklist_item', placement.destinationName),
    recommendation: localized.placementRecommendation(placement),
    rejected: localized.rejected(2), more: localized.more(3), open: localized.openNamed('Water'),
  }).toEqual(locale === 'en' ? {
    group: 'Placement for Water', option: 'Checklist item in Morning routine',
    recommendation: 'Orbit suggests: Checklist item in Morning routine. You already keep 4 checklist items here.',
    rejected: 'The 2 changes were rejected. Nothing was saved.', more: 'and 3 more', open: 'Open details: Water',
  } : {
    group: 'Onde colocar Water', option: 'Item do checklist de Morning routine',
    recommendation: 'O Orbit sugere: Item do checklist de Morning routine. Você já tem 4 itens no checklist aqui.',
    rejected: 'As 2 mudanças foram rejeitadas. Nada foi salvo.', more: 'e mais 3', open: 'Abrir detalhes: Water',
  })
  expect(formatPreviewMeta('Every day · at 08:00')).toBe('Every day · at\u00a008:00')
  expect(formatPreviewMeta('14 de nov. de 2026 · às 20:00 · Ingresso: Setor B, fila 7, assento 12. Portas às 19:30. · Lembrar 15 min antes'))
    .toBe('14\u00a0de nov. de\u00a02026 · às\u00a020:00 · Ingresso: Setor B, fila\u00a07, assento\u00a012. Portas às\u00a019:30. · Lembrar\u00a015\u00a0min antes')
  expect(formatPreviewMeta('at 8:15 AM · seat 4 row 12 gate 3')).toBe('at\u00a08:15\u00a0AM · seat\u00a04\u00a0row 12\u00a0gate\u00a03')
})

it.each([false, true])('passes the preview offer through the frame with busy=%s', busy => {
  const operation = { ...makeOfferedPreview(), nextAction: aiOfferFixture }
  const { record, render } = createRenderers()
  const offer = vi.fn(() => 'preview-offer')
  renderPendingOperationCard({ card: { ...createCard(), busy }, labels, render: { ...render, offer }, onVerifyStepUp: vi.fn(), pendingOperation: operation })
  expect(offer).toHaveBeenCalledExactlyOnceWith(aiOfferFixture, busy)
  expect(record.frame?.body).toBe('preview-offer')
})

it('withholds the preview offer and offered field controls after a failed outcome', () => {
  const operation = { ...makeOfferedPreview(), nextAction: aiOfferFixture }
  const { record, render } = createRenderers()
  const offer = vi.fn(() => 'preview-offer')
  renderPendingOperationCard({ card: { ...createCard(), status: 'failed', completedNextAction: aiOfferFixture }, labels, render: { ...render, offer }, onVerifyStepUp: vi.fn(), pendingOperation: operation })
  expect(offer).not.toHaveBeenCalled()
  expect(record.frame?.items.some(item => item.id.includes(':offer:'))).toBe(false)
})

it.each([false, true])('shows the execute response offer under a completed card with busy=%s', busy => {
  const operation = { ...makeOfferedPreview(), nextAction: { ...aiOfferFixture, offerKey: 'preview-offer-key' } }
  const { record, render } = createRenderers()
  const offer = vi.fn(() => 'completed-offer')
  renderPendingOperationCard({ card: { ...createCard(), busy, status: 'done', completedNextAction: aiOfferFixture }, labels, render: { ...render, offer }, onVerifyStepUp: vi.fn(), pendingOperation: operation })
  expect(offer).toHaveBeenCalledExactlyOnceWith(aiOfferFixture, busy)
  expect(record.frame?.body).toBe('completed-offer')
  expect(record.frame?.items.some(item => item.id.includes(':offer:'))).toBe(false)
})

it.each([null, undefined])('shows no offer on a completed card whose execute response has nextAction %s', completedNextAction => {
  const operation = { ...makeOfferedPreview(), nextAction: aiOfferFixture }
  const { record, render } = createRenderers()
  const offer = vi.fn(() => 'preview-offer')
  renderPendingOperationCard({ card: { ...createCard(), status: 'done', completedNextAction }, labels, render: { ...render, offer }, onVerifyStepUp: vi.fn(), pendingOperation: operation })
  expect(offer).not.toHaveBeenCalled()
  expect(record.frame?.body).toBe('')
})

it('keeps the execute response offer on the card state of a done execution only', () => {
  const operation = { operationId: 'operation-1', sourceName: 'CreateHabit', riskClass: 'Low', confirmationRequirement: 'None', status: 'Succeeded' }
  expect(agentExecuteOperationResponseSchema.parse({ operation }).nextAction).toBeUndefined()
  expect(agentExecuteOperationResponseSchema.parse({ operation, nextAction: { kind: 'invented' } }).nextAction).toBeNull()
  const response = agentExecuteOperationResponseSchema.parse({ operation, nextAction: aiOfferFixture })
  expect(response.nextAction).toEqual(aiOfferFixture)
  expect(pendingOperationExecutionPatch({ ok: true, response }).completedNextAction).toEqual(aiOfferFixture)
  expect(pendingOperationExecutionPatch({ ok: true, response: { ...response, nextAction: undefined } }).completedNextAction).toBeUndefined()
  expect(pendingOperationExecutionPatch({ ok: true, response: { ...response, nextAction: { kind: 'invented' } as never } }).completedNextAction).toBeUndefined()
  expect(pendingOperationExecutionPatch({ ok: true, response: { ...response, operation: { ...response.operation, status: 'Denied' } } }).completedNextAction).toBeUndefined()
})

it('revises placement through the displayed preview choice without executing it', () => {
  const operation = makePlacementPreview()
  const card = createCard()
  card.revision = {
    operation, canRevise: true, items: operation.items!, editingItem: undefined,
    draft: {}, editedItemIds: [], busy: false, stale: false, canRefresh: false,
    refresh: vi.fn(), rejected: false, error: undefined,
    setDraftField: vi.fn(), closeEdit: vi.fn(), startEdit: vi.fn(), switchPlacement: vi.fn(),
    saveEdit: vi.fn(), rejectItem: vi.fn(), rejectAll: vi.fn(),
  }
  const { render } = createRenderers()
  const placementChoice = vi.fn<PendingOperationCardRenderers<string>['placementChoice']>(() => 'placement-choice')
  renderPendingOperationCard({ card, labels, render: { ...render, placementChoice }, onVerifyStepUp: vi.fn(), pendingOperation: operation })
  const choice = placementChoice.mock.calls[0]![0]
  expect(choice).toMatchObject({ itemId: '0', placement: operation.items![0]!.placement, busy: false, disabled: false })
  choice.onSelect('new_parent')
  expect(card.revision.switchPlacement).toHaveBeenCalledExactlyOnceWith('0', 'new_parent')
  expect(card.execute).not.toHaveBeenCalled()
})

describe.each([{ locale: 'en', messages: en }, { locale: 'pt-BR', messages: ptBR }])('denial copy in $locale', ({ locale, messages }) => {
  it.each([
    { reason: 'invalid_offer', account: false },
    { reason: 'GENERAL_HABIT_HAS_FREQUENCY', account: false },
    { reason: 'future_reason', account: false },
    { reason: undefined, account: false },
    { reason: 'HABIT_LIMIT_REACHED', account: true },
    { reason: 'plan_required:pro', account: true },
    { reason: 'feature_plan_required:HabitBreakdown:pro', account: true },
    { reason: 'target_not_owned:update_habit:habit', account: true },
  ])('renders the completed denial for $reason', ({ reason, account }) => {
    const operation = makePendingAgentOperation()
    const localized = buildPendingOperationCardLabels(operation, (key, values) => translateMessages(messages, key, values), value => value, locale)
    const card = { ...createCard(), status: 'failed' as const, completedOperation: { ...makeAgentOperationResult('Denied', 1), policyReason: reason } }
    const { record, render } = createRenderers()
    renderPendingOperationCard({ card, labels: localized, render, onVerifyStepUp: vi.fn(), pendingOperation: operation })
    const output = record.frame?.body
    expect(output).toContain(account ? messages.chat.operation.status.Denied : messages.chat.operation.status.changeNotMade)
    if (!account) expect(output).not.toContain(messages.chat.operation.status.Denied)
  })
})

it.each(['approved', 'edited', 'expired'] as const)('keeps a restored revised %s outcome separate from the original proposal', outcome => {
  const message = restoreConversationPage(makeRevisedConversationPage(outcome))[1]!
  const operation = message.pendingOperations![0]!
  const localized = buildPendingOperationCardLabels(operation, key => key, value => value)
  const { record, render } = createRenderers()
  const result = renderPendingOperationCard({
    card: { ...createCard(), ...message.pendingOperationStates![storedOperationId] },
    labels: localized, render, pendingOperation: operation, onVerifyStepUp: vi.fn(),
  })
  expect(result).toBe(outcome === 'edited' ? 'chat.operation.edited' : `chat.conversation.${outcome}`)
  expect(record.frame).toBeUndefined()
  expect(record.buttons).toEqual([])
})

it('shows no pending copy on a restored done row whose revised preview kept only titles', () => {
  const message = restoreConversationPage(makeExecutedConversationPage('titleOnlyRevised'))[1]!
  const state = message.pendingOperationStates![storedOperationId]!
  const operation = state.operation ?? message.pendingOperations![0]!
  const localized = buildPendingOperationCardLabels(operation, translateEnglish, value => value)
  const { record, render } = createRenderers()
  renderPendingOperationCard({ card: { ...createCard(), ...state }, labels: localized, render, pendingOperation: operation, onVerifyStepUp: vi.fn() })
  expect(record.frame?.items.map(item => ({ status: item.status, meta: item.meta }))).toEqual([{ status: 'done', meta: '' }])
})

it.each([undefined, 'done', 'failed'] as const)('keeps the pending copy only on an unsettled row with nothing to summarize (status %s)', status => {
  const operation = makePendingAgentOperation({ capabilityId: 'chat.changes', actionKey: 'applyAccountChanges', changeTargetCount: 1, changes: [],
    items: [{ itemId: '0', entityId: null, entityName: 'Read', stateFingerprint: 'state-0',
      fields: [{ entityId: '', entityName: 'Read', field: 'title', oldValue: null, newValue: 'Read', proposedValue: 'Read', valueType: 'string' }] }] })
  const localized = buildPendingOperationCardLabels(operation, translateEnglish, value => value)
  const { record, render } = createRenderers()
  renderPendingOperationCard({ card: { ...createCard(), status }, labels: localized, render, pendingOperation: operation, onVerifyStepUp: vi.fn() })
  expect(record.frame?.items[0]?.meta).toBe(status == null ? localized.pending : '')
})

it.each(['done', 'failed'] as const)('shows no pending copy on the settled %s row of an operation without preview items', status => {
  const { record, render } = createRenderers()
  renderPendingOperationCard({ card: { ...createCard(), status }, labels, render, onVerifyStepUp: vi.fn(),
    pendingOperation: { ...makeCreateHabitsPreview(0), changeTargetCount: null, changes: [] } })
  expect(record.frame?.items[0]?.meta).toBe('')
})

it.each([undefined, 'done', 'failed'] as const)('shows only the edited label on an edited row with nothing to summarize (status %s)', status => {
  const operation = makePendingAgentOperation({ capabilityId: 'chat.changes', actionKey: 'applyAccountChanges', changeTargetCount: 1, changes: [],
    items: [{ itemId: '0', entityId: null, entityName: 'Read', stateFingerprint: 'state-0',
      fields: [{ entityId: '', entityName: 'Read', field: 'title', oldValue: null, newValue: 'Read', proposedValue: 'Read', valueType: 'string' }] }] })
  const localized = buildPendingOperationCardLabels(operation, translateEnglish, value => value)
  const card = { ...createCard(), status }
  card.revision = {
    operation, canRevise: true, items: operation.items!, editingItem: undefined,
    draft: {}, editedItemIds: ['0'], busy: false, stale: false, canRefresh: false, refresh: vi.fn(), rejected: false, error: undefined,
    setDraftField: vi.fn(), closeEdit: vi.fn(), startEdit: vi.fn(), saveEdit: vi.fn(), rejectItem: vi.fn(), rejectAll: vi.fn(),
  }
  const { record, render } = createRenderers()
  renderPendingOperationCard({ card, labels: localized, render, pendingOperation: operation, onVerifyStepUp: vi.fn() })
  expect(record.frame?.items[0]?.meta).toBe(status == null ? `${localized.edited} · ${localized.pending}` : localized.edited)
})

it('reveals a created API key secret once on the live done card and omits it from persisted state', () => {
  const pending = makeCreateApiKeyPreview()
  const completedOperation = makeCreateApiKeyExecutionResponse().operation
  const localized = buildPendingOperationCardLabels(pending, translateEnglish, value => value)
  const live = createRenderers()
  renderPendingOperationCard({ card: { ...createCard(), status: 'done', completedOperation }, labels: localized, render: live.render, pendingOperation: pending, onVerifyStepUp: vi.fn() })
  expect(live.record.frame?.items[0]?.body).toBe(`reveal:${CREATED_API_KEY_SECRET}`)

  const savedPatch = pendingOperationExecutionPatch({ ok: true, response: { operation: completedOperation } })
  const restored = createRenderers()
  renderPendingOperationCard({ card: { ...createCard(), ...savedPatch }, labels: localized, render: restored.render, pendingOperation: pending, onVerifyStepUp: vi.fn() })
  expect(restored.record.frame?.items[0]?.status).toBe('done')
  expect(restored.record.frame?.items[0]?.body).toBeUndefined()
})

it('names a plain rename one time: the note says the action, and the emoji and the ID of the habit add no words', () => {
  const field = (name: string, oldValue: string | null, newValue: string) => ({ entityId: 'read', entityName: 'Read 10 pages', field: name, oldValue, newValue, valueType: 'string' })
  const operation = makePendingAgentOperation({ capabilityId: 'habits.write', actionKey: 'updateHabit', changeTargetCount: 1, changes: [],
    items: [{ itemId: '0', entityId: 'read', entityName: 'Read 10 pages', stateFingerprint: 'a',
      fields: [field('habit_id', null, 'read'), field('title', 'Read 10 pages', 'Read 5 pages'), field('emoji', '📖', '📚')] }] })
  const labels = buildPendingOperationCardLabels(operation, translateEnglish, value => value)
  expect(labels.name).toBe('Update habit')
  expect(labels.summarize(operation.items![0]!.fields)).toBe('Read 10 pages → Read 5 pages')
})

it('shows the old name beside each other change when an item gets a new name', () => {
  const field = (name: string, oldValue: string, newValue: string) => ({ entityId: 'read', entityName: 'Read 10 pages', field: name, oldValue, newValue, valueType: 'string' })
  const operation = makePendingAgentOperation({ capabilityId: 'habits.write', actionKey: 'updateHabit', changeTargetCount: 2, changes: [],
    items: [
      { itemId: '0', entityId: 'read', entityName: 'Read 10 pages', stateFingerprint: 'a', fields: [field('title', 'Read 10 pages', 'Read 5 pages')] },
      { itemId: '1', entityId: 'read', entityName: 'Read 10 pages', stateFingerprint: 'b', fields: [field('title', 'Read 10 pages', 'Read 5 pages'), field('due_time', '20:00', '21:00')] },
    ] })
  const { record, render } = createRenderers()
  renderPendingOperationCard({ card: createCard(), labels: buildPendingOperationCardLabels(operation, translateEnglish, value => value), render, pendingOperation: operation, onVerifyStepUp: vi.fn() })
  expect(record.frame?.items[0]).toMatchObject({ label: 'Read 5 pages', meta: 'Read 10 pages → Read 5 pages' })
  expect(record.frame?.items[1]?.meta).toBe('Read 10 pages → Read 5 pages · at 20:00 → at 21:00')
})

it.each([
  { locale: 'en', messages: en, days: ['Tomorrow', 'Fri, Oct 30', 'Jan 4, 2028'] },
  { locale: 'pt-BR', messages: ptBR, days: ['Amanhã', 'Sex., 30 de out.', '4 de jan. de 2028'] },
])('writes a day near today with its weekday, and a far day with its year, in $locale', ({ locale, messages, days }) => {
  const [change] = makeRestartPlanPreview().items![0]!.fields
  const on = (day: string) => ({ ...change!, oldValue: day, newValue: day, proposedValue: day })
  const labels = buildPendingOperationCardLabels(makeRestartPlanPreview(), (key, values) => translateMessages(messages, key, values), value => value, locale, '2026-10-28')
  expect(['2026-10-29', '2026-10-30', '2028-01-04'].map((day) => labels.summarize([on(day)]))).toEqual(days)
})

it.each([{ locale: 'en', messages: en, expected: { name: '3 changes', items: ['Done today', 'Done on Oct 26, 2026', 'Tomorrow'] } },
  { locale: 'pt-BR', messages: ptBR, expected: { name: '3 mudanças', items: ['Feito hoje', 'Feito em 26 de out. de 2026', 'Amanhã'] } }])('says which habits of a mixed change are done and which ones move in $locale', ({ locale, messages, expected }) => {
  const plan = makeRestartPlanPreview()
  const of = (index: number, field: string, newValue: string) => ({ ...plan.items![index]!, fields: [{ ...plan.items![index]!.fields[0]!, field, oldValue: null, newValue, proposedValue: newValue }] })
  const operation = { ...plan, capabilityId: 'chat.changes', actionKey: 'applyAccountChanges', changeTargetCount: 3,
    items: [of(0, 'date', '2026-10-28'), of(1, 'date', '2026-10-26'), of(2, 'due_date', '2026-10-29')] }
  const labels = buildPendingOperationCardLabels(operation, (key, values) => translateMessages(messages, key, values), value => value, locale, '2026-10-28')
  expect(labels.name).toBe(expected.name)
  expect(operation.items.map(item => labels.summarize(item.fields).replaceAll('\u00a0', ' '))).toEqual(expected.items)
})

describe('the outcome of one change keeps each value apart', () => {
  const field = (name: string, oldValue: string | null, newValue: string, isEditable = false) => ({ entityId: 'read', entityName: 'Read', field: name, oldValue, newValue, proposedValue: newValue, valueType: 'string', isEditable })
  const rowOf = (actionKey: string, fields: ReturnType<typeof field>[], revision?: Partial<NonNullable<ReturnType<typeof createCard>['revision']>>) => {
    const operation = makePendingAgentOperation({ capabilityId: actionKey === 'rescheduleHabits' ? 'habits.bulk.write' : 'habits.write', actionKey, changeTargetCount: 1, changes: [],
      items: [{ itemId: '0', entityId: 'read', entityName: 'Read', entityEmoji: '📖', stateFingerprint: 'a', fields }] })
    const card = createCard()
    if (revision) card.revision = {
      operation, canRevise: true, items: operation.items!, editingItem: undefined, draft: {}, editedItemIds: [], busy: false, stale: false, canRefresh: false,
      refresh: vi.fn(), rejected: false, error: undefined, setDraftField: vi.fn(), closeEdit: vi.fn(), startEdit: vi.fn(), saveEdit: vi.fn(), rejectItem: vi.fn(), rejectAll: vi.fn(), ...revision,
    }
    const { record, render } = createRenderers()
    renderPendingOperationCard({ card, labels: buildPendingOperationCardLabels(operation, translateEnglish, value => value, 'en', '2026-10-28'), render, pendingOperation: operation, onVerifyStepUp: vi.fn() })
    return record.frame!.items[0]!
  }

  it('never puts the edited mark in the old value', () => {
    const row = rowOf('updateHabit', [field('due_time', '20:00', '21:00')], { editedItemIds: ['0'] })
    expect(row).toMatchObject({ editedLabel: 'Edited', lines: [{ before: 'at 20:00', after: 'at 21:00' }], meta: 'Edited · at 20:00 → at 21:00' })
  })

  it('shows a new description that holds an arrow whole, and strikes nothing out', () => {
    expect(rowOf('updateHabit', [field('description', null, 'Home → Work')]).lines).toEqual([{ after: 'Home → Work' }])
  })

  it('keeps a name that holds an arrow or a dot in its own line', () => {
    expect(rowOf('updateHabit', [field('title', 'Home → Work', 'Work · Home'), field('due_time', '20:00', '21:00')]).lines).toEqual([
      { before: 'Home → Work', after: 'Work · Home', renames: true }, { before: 'at 20:00', after: 'at 21:00' },
    ])
  })

  it('names the habit that one move changes, because the title only counts it', () => {
    const row = rowOf('rescheduleHabits', [field('due_date', '2026-10-28', '2026-10-29')])
    expect(row).toMatchObject({ label: 'Read', named: false, lines: [{ before: 'Today', after: 'Tomorrow' }] })
  })

  it.each([
    { name: 'the title names the habit', fields: [field('due_time', '20:00', '21:00')], named: true },
    { name: 'a new name stands in the lines', fields: [field('title', 'Read', 'Read more')], named: true },
  ])('knows where the name stands: $name', ({ fields, named }) => {
    expect(rowOf('updateHabit', fields).named).toBe(named)
  })

  it('shows a new emoji beside the name in the title, where the row of the name is gone', () => {
    const operation = makePendingAgentOperation({ capabilityId: 'habits.write', actionKey: 'updateHabit', changeTargetCount: 1, changes: [],
      items: [{ itemId: '0', entityId: 'read', entityName: 'Read', entityEmoji: '📖', stateFingerprint: 'a', fields: [field('due_time', '20:00', '21:00'), field('emoji', '📖', '📚')] }] })
    const { record, render } = createRenderers()
    renderPendingOperationCard({ card: createCard(), labels: buildPendingOperationCardLabels(operation, translateEnglish, value => value), render, pendingOperation: operation, onVerifyStepUp: vi.fn() })
    expect(record.frame!.title).toBe('📚 Read')
  })
})

describe.each([{ locale: 'en', messages: en }, { locale: 'pt-BR', messages: ptBR }])('a card that puts loose tasks into groups in $locale', ({ locale, messages }) => {
  function show(patch: Partial<PendingOperationCardActions> = {}, operation = makeOrganizedTasksPreview()) {
    const localized = buildPendingOperationCardLabels(operation, (key, values) => translateMessages(messages, key, values), (value) => value, locale)
    const { record, render } = createRenderers()
    renderPendingOperationCard({ card: { ...createCard(), ...patch }, labels: localized, render, onVerifyStepUp: vi.fn(), pendingOperation: operation })
    return record.frame!.items
  }

  it('shows every level of each group, and each change once at the place of its item', () => {
    expect(show().map((row) => `${'  '.repeat(row.depth ?? 0)}${row.icon ?? '-'} ${String(row.label)}`)).toEqual([
      '🏠 New home',
      '  🔑 Copy the keys',
      '  🏠 Kitchen',
      '    🚰 Pick the sink',
      '    ✍️ Sign the contract',
      '👟 Fix the shoes',
      '- Trip',
      '  🎫 Buy the ticket',
    ])
  })

  it('says how many come in, what was there already and what gets an icon, and no word about a parent that stays', () => {
    const { comesIn, staysInside, newIcon } = messages.chat.operation
    const one = String(new IntlMessageFormat(comesIn, locale).format({ count: 1 }))
    const rows = show()
    expect(rows.map((row) => row.meta)).toEqual([one, '', `${staysInside} · ${one}`, '', staysInside, newIcon, expect.any(String), ''])
    expect(rows.map((row) => row.meta).join(' ')).not.toContain(messages.habits.moveParent.toRoot)
  })

  it('names the tasks that stay as they are at the end, under one line, and drops them after the approval', () => {
    const operation = { ...makeOrganizedTasksPreview(), staysAlone: [{ entityId: 'dentist', name: 'Call the dentist', state: 'stays', emoji: '🦷' }, { entityId: 'pay', name: 'Pay the fine', state: 'stays' }] }
    const alone = show({}, operation).slice(-2)
    expect(alone.map((row) => [row.icon, row.label, row.stays, row.depth, row.meta, row.control])).toEqual([
      ['🦷', 'Call the dentist', true, undefined, messages.chat.operation.staysAlone, undefined],
      [undefined, 'Pay the fine', true, undefined, '', undefined],
    ])
    expect(show({ status: 'done' }, operation).map((row) => row.label)).not.toContain('Call the dentist')
  })

  it('says once for each group that it is done, after the approval', () => {
    const operation = { ...makeOrganizedTasksPreview(), changeTargetCount: 1, items: makeOrganizedTasksPreview().items!.slice(1, 2) }
    const rows = show({ status: 'done' }, operation)
    expect(rows.map((row) => [String(row.label), row.stays, row.status])).toEqual([
      ['Kitchen', undefined, 'done'], ['Pick the sink', undefined, undefined], ['Sign the contract', true, undefined],
    ])
  })
})
