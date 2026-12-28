import { agentExecuteOperationResponseSchema, pendingAgentOperationSchema, type AgentExecuteOperationResponse, type PendingAgentOperation, type PendingOperationSubItem } from '../types/ai'
import { createMockApiKeyCreateResponse } from '../__tests__/factories'
import { makePendingAgentOperation } from './chat-fixtures'

const emptyId = '00000000-0000-0000-0000-000000000000'

export function makeDatedTaskPreview(field = 'due_date', value: string | null = '2026-11-04'): PendingAgentOperation {
  const operation = makeCreateHabitsPreview(1)
  const item = operation.items![0]!
  return pendingAgentOperationSchema.parse({ ...operation, items: [{ ...item, habitType: 'Task',
    fields: [...item.fields, { ...item.fields[0]!, field, valueType: 'date', newValue: value, proposedValue: value }],
  }] })
}

export function makeRestartPlanPreview(): PendingAgentOperation {
  const operation = makeExistingHabitPreview('📖', 'rescheduleHabits')
  const dates = [
    ['Read', '2026-10-28', '2026-10-28'],
    ['Stretch', '2026-10-28', '2026-10-28'],
    ['Walk', '2026-10-26', '2026-10-28'],
    ['Practice', '2026-10-27', '2026-10-29'],
    ['Tidy', '2026-10-28', '2026-11-04'],
  ] as const
  const items = dates.map(([entityName, oldValue, newValue], index) => {
    const entityId = `00000000-0000-4000-8000-${String(index + 1).padStart(12, '0')}`
    return { ...operation.items![0]!, itemId: entityId, entityId, entityName,
      stateFingerprint: `restart-state-${index}`,
      fields: [{ ...operation.items![0]!.fields[0]!, entityId, entityName, oldValue, newValue, proposedValue: newValue }],
    }
  })
  return pendingAgentOperationSchema.parse({ ...operation, capabilityId: 'habits.bulk.write',
    displayName: 'bulk_reschedule_habits', changeTargetCount: items.length, items,
    changes: items.flatMap(item => item.fields.filter(field => field.oldValue !== field.newValue)),
    previewFingerprint: 'restart-preview',
  })
}

export function makeTypedHabitsPreview(types: readonly (string | null | undefined)[] = ['General', 'Habit', 'Task', 'Habit', 'Task']): PendingAgentOperation {
  const operation = makeCreateHabitsPreview(types.length)
  return pendingAgentOperationSchema.parse({ ...operation, items: operation.items!.map((item, index) => ({ ...item, habitType: types[index] })) })
}

export function makeExistingHabitPreview(entityEmoji?: string | null, actionKey = 'updateHabit', changesOnly = false): PendingAgentOperation {
  const entityId = '00000000-0000-4000-8000-000000000006'
  const entityName = 'Dentista'
  const fields = [{ entityId, entityName, entityEmoji, field: 'due_date', oldValue: '2026-10-28',
    newValue: '2026-11-04', proposedValue: '2026-11-04', valueType: 'date', isEditable: true }]
  return pendingAgentOperationSchema.parse({
    ...makeCreateHabitsPreview(1), capabilityId: 'habits.write', actionKey,
    changes: fields, changeTargetCount: 1,
    items: changesOnly ? null : [{ itemId: entityId, entityId, entityName, entityEmoji,
      stateFingerprint: 'existing-habit-state', removesData: actionKey === 'deleteHabit', fields }],
  })
}

export function makeBulkCreateExecutionResponse(statuses?: readonly ('Success' | 'Failed')[]): AgentExecuteOperationResponse {
  const successCount = statuses?.filter((status) => status === 'Success').length ?? 0
  return agentExecuteOperationResponseSchema.parse({
    operation: {
      operationId: 'bulk_create_habits', sourceName: 'bulk_create_habits', riskClass: 'Low',
      confirmationRequirement: 'FreshConfirmation', status: statuses ? 'Succeeded' : 'Failed',
      summary: 'Create habits', targetId: null,
      targetName: statuses ? `${successCount}/${statuses.length} habits created` : null,
      policyReason: statuses ? null : 'unexpected_error', pendingOperationId: null,
      payload: statuses ? { results: statuses.map((status, index) => ({
        index, status, habitId: status === 'Success' ? `00000000-0000-4000-8000-${String(index + 20).padStart(12, '0')}` : null,
        title: `Habit ${index + 1}`, error: status === 'Failed' ? 'Title cannot be empty.' : null,
        field: status === 'Failed' ? 'title' : null,
      })) } : null,
    },
    pendingOperation: null, policyDenial: null,
  })
}

export function makeCreateHabitsPreview(count = 12): PendingAgentOperation {
  return pendingAgentOperationSchema.parse({
    id: '00000000-0000-4000-8000-000000000001', capabilityId: 'habits.bulk.write',
    displayName: 'Bulk habit changes', summary: 'Create habits', riskClass: 'Low',
    confirmationRequirement: 'FreshConfirmation', expiresAtUtc: '2026-10-01T12:00:00Z',
    actionKey: 'createHabits', changes: [], changeTargetCount: count, previewFingerprint: 'create-preview',
    items: Array.from({ length: count }, (_, index) => ({
      itemId: String(index), entityId: null, entityName: `Habit ${index + 1}`,
      stateFingerprint: `create-state-${index}`, removesData: false,
      fields: [{ entityId: emptyId, entityName: `Habit ${index + 1}`, field: 'title',
        oldValue: null, newValue: `Habit ${index + 1}`, valueType: 'text',
        proposedValue: `Habit ${index + 1}`, isEditable: true }],
    })),
  })
}

export function makeSuggestionBatchPreview(update: 'none' | 'habit_id' | 'oldValue' = 'none'): PendingAgentOperation {
  const operation = makeCreateHabitsPreview(2)
  return pendingAgentOperationSchema.parse({ ...operation, actionKey: 'applyAccountChanges', capabilityId: 'chat.changes',
    items: operation.items!.map((item, index) => {
      const fields = [
        ...item.fields,
        ...[
          { field: 'frequency_unit', newValue: 'Day', proposedValue: 'Day', valueType: 'text' },
          { field: 'frequency_quantity', newValue: '1', proposedValue: 1, valueType: 'number' },
          { field: 'interval_weeks', newValue: '1', proposedValue: 1, valueType: 'number' },
          { field: 'due_date', newValue: '2026-10-27', proposedValue: '2026-10-27', valueType: 'date' },
          { field: 'due_time', newValue: '08:15', proposedValue: '08:15', valueType: 'time' },
          { field: 'checklist_items', newValue: '[]', proposedValue: [], valueType: 'text' },
          { field: 'due_end_time', newValue: '08:30', proposedValue: '08:30', valueType: 'time' },
          { field: 'reminder_enabled', newValue: 'False', proposedValue: false, valueType: 'boolean' },
          { field: 'reminder_times', newValue: '[]', proposedValue: [], valueType: 'text' },
          { field: 'parent_habit_id', newValue: 'No parent (top level)', proposedValue: null, valueType: 'text' },
        ].map((field) => ({ entityId: emptyId, entityName: item.entityName, oldValue: null, isEditable: true, ...field })),
      ]
      if (index === 1 && update === 'habit_id') fields.push({ ...item.fields[0]!, field: 'habit_id', newValue: '00000000-0000-4000-8000-000000000002' })
      return { ...item, fields: index === 1 && update === 'oldValue'
        ? fields.map((field) => field.field === 'reminder_enabled' ? { ...field, oldValue: 'True' } : field) : fields }
    }),
  })
}

export function makeDeleteHabitsPreview(count = 3): PendingAgentOperation {
  const items = Array.from({ length: count }, (_, index) => {
    const entityId = `00000000-0000-4000-8000-${String(index + 2).padStart(12, '0')}`
    const entityName = `Old habit ${index + 1}`
    return { itemId: entityId, entityId, entityName, stateFingerprint: `delete-state-${index}`,
      removesData: true, fields: [{ entityId, entityName, field: 'delete', oldValue: null,
        newValue: null, valueType: 'action', proposedValue: null, isEditable: false }] }
  })
  return pendingAgentOperationSchema.parse({
    id: '00000000-0000-4000-8000-000000000005', capabilityId: 'habits.bulk.delete',
    displayName: 'Delete habits', summary: 'Delete habits', riskClass: 'Destructive',
    confirmationRequirement: 'FreshConfirmation', expiresAtUtc: '2026-10-01T12:00:00Z',
    actionKey: 'deleteHabits', changes: items.slice(0, 10).flatMap((item) => item.fields),
    changeTargetCount: count, previewFingerprint: 'delete-preview', items,
  })
}

export function makeSameTitlePreview(): PendingAgentOperation {
  const rows = [
    { entityId: '00000000-0000-4000-8000-000000000061', entityName: 'Water', entityDetail: 'Morning, 5 of 6', rename: 'Agua' },
    { entityId: '00000000-0000-4000-8000-000000000062', entityName: 'Water', entityDetail: 'Evening, 6 of 6', rename: undefined },
    { entityId: '00000000-0000-4000-8000-000000000063', entityName: 'Stretch', entityDetail: undefined, rename: undefined },
  ]
  const items = rows.map(({ entityId, entityName, entityDetail, rename }, index) => ({
    itemId: String(index), entityId, entityName, entityDetail, stateFingerprint: `same-title-state-${index}`,
    removesData: !rename,
    fields: [rename
      ? { entityId, entityName, field: 'title', oldValue: entityName, newValue: rename, valueType: 'string', proposedValue: rename, isEditable: false }
      : { entityId, entityName, field: 'delete', oldValue: null, newValue: null, valueType: 'action', proposedValue: null, isEditable: false }],
  }))
  return pendingAgentOperationSchema.parse({
    id: '00000000-0000-4000-8000-000000000008', capabilityId: 'chat.changes', actionKey: 'applyAccountChanges',
    displayName: 'Account changes', summary: 'Account changes', riskClass: 'Destructive',
    confirmationRequirement: 'FreshConfirmation', expiresAtUtc: '2026-10-01T12:00:00Z',
    changes: items.flatMap((item) => item.fields), changeTargetCount: items.length, previewFingerprint: 'same-title-preview', items,
  })
}

export function makeMixedHabitsPreview(): PendingAgentOperation {
  const create = makeCreateHabitsPreview(2)
  const deletion = makeDeleteHabitsPreview()
  return { ...create, riskClass: 'Destructive', previewFingerprint: 'mixed-preview',
    items: [...create.items!, ...deletion.items!], changeTargetCount: 5 }
}

export function makeParentChoicePreview(count = 2): PendingAgentOperation {
  const operation = makeCreateHabitsPreview(count)
  return pendingAgentOperationSchema.parse({ ...operation, previewFingerprint: 'parent-choice-preview', items: operation.items!.map((item) => ({
    ...item,
    fields: [...item.fields, { entityId: emptyId, entityName: item.entityName,
      field: 'parent_habit_id', oldValue: null, newValue: 'Post Lunch',
      proposedValue: 'Post Lunch', valueType: 'text', isEditable: true }],
    validationErrors: [{ field: 'parent_habit_id', errorCode: 'parent_choice_required', error: 'Choose a parent habit or No parent.' }],
    fieldOptions: [{ field: 'parent_habit_id', required: true, options: [
      { value: '11111111-1111-1111-1111-111111111111', label: 'Post Lunch' },
      { value: '22222222-2222-2222-2222-222222222222', label: 'Post Lunch' },
      { value: null, label: 'No parent' },
    ] }],
  })) })
}

export function resolveParentChoicePreview(operation: PendingAgentOperation, itemId: string, value: string | null): PendingAgentOperation {
  return pendingAgentOperationSchema.parse({ ...operation,
    previewFingerprint: `${operation.previewFingerprint}-${itemId}`,
    items: operation.items!.map((item) => item.itemId !== itemId ? item : {
      ...item, fieldOptions: undefined,
      fields: item.fields.map((field) => field.field !== 'parent_habit_id' ? field : {
        ...field, proposedValue: value, newValue: value === null ? 'No parent' : 'Post Lunch',
      }),
    }),
  })
}

const eveningRoutinePreview = {
  "id": "00000000-0000-4000-8000-000000000001",
  "capabilityId": "habits.bulk.write",
  "displayName": "Bulk Habit Updates",
  "summary": "Bulk Create Habits requested via Chat",
  "riskClass": "Low",
  "confirmationRequirement": "FreshConfirmation",
  "expiresAtUtc": "2026-10-01T12:00:00Z",
  "changes": [],
  "changeTargetCount": 1,
  "items": [
    {
      "itemId": "0",
      "entityId": null,
      "entityName": "Evening routine",
      "fields": [
        {
          "entityId": "00000000-0000-0000-0000-000000000000",
          "entityName": "Evening routine",
          "field": "title",
          "oldValue": null,
          "newValue": "Evening routine",
          "valueType": "text",
          "proposedValue": "Evening routine",
          "isEditable": true
        },
        {
          "entityId": "00000000-0000-0000-0000-000000000000",
          "entityName": "Evening routine",
          "field": "due_time",
          "oldValue": null,
          "newValue": "21:30",
          "valueType": "time",
          "proposedValue": "21:30",
          "isEditable": true
        },
        {
          "entityId": "00000000-0000-0000-0000-000000000000",
          "entityName": "Evening routine",
          "field": "emoji",
          "oldValue": null,
          "newValue": "🌙",
          "valueType": "emoji",
          "proposedValue": "🌙",
          "isEditable": true
        },
        {
          "entityId": "00000000-0000-0000-0000-000000000000",
          "entityName": "Evening routine",
          "field": "frequency_quantity",
          "oldValue": null,
          "newValue": "1",
          "valueType": "number",
          "proposedValue": 1,
          "isEditable": true
        },
        {
          "entityId": "00000000-0000-0000-0000-000000000000",
          "entityName": "Evening routine",
          "field": "frequency_unit",
          "oldValue": null,
          "newValue": "Day",
          "valueType": "text",
          "proposedValue": "Day",
          "isEditable": true
        },
        {
          "entityId": "00000000-0000-0000-0000-000000000000",
          "entityName": "Evening routine",
          "field": "is_bad_habit",
          "oldValue": null,
          "newValue": "False",
          "valueType": "boolean",
          "proposedValue": false,
          "isEditable": true
        },
        {
          "entityId": "00000000-0000-0000-0000-000000000000",
          "entityName": "Evening routine",
          "field": "is_flexible",
          "oldValue": null,
          "newValue": "False",
          "valueType": "boolean",
          "proposedValue": false,
          "isEditable": true
        },
        {
          "entityId": "00000000-0000-0000-0000-000000000000",
          "entityName": "Evening routine",
          "field": "is_general",
          "oldValue": null,
          "newValue": "False",
          "valueType": "boolean",
          "proposedValue": false,
          "isEditable": true
        },
        {
          "entityId": "00000000-0000-0000-0000-000000000000",
          "entityName": "Evening routine",
          "field": "sub_habits",
          "oldValue": null,
          "newValue": "[{\"due_time\":\"21:30\",\"emoji\":\"\\uD83D\\uDCD6\",\"frequency_quantity\":1,\"frequency_unit\":\"Day\",\"is_bad_habit\":false,\"is_flexible\":false,\"is_general\":false,\"title\":\"Read for 20 minutes\"},{\"due_time\":\"21:30\",\"emoji\":\"\\uD83E\\uDDD8\",\"frequency_quantity\":1,\"frequency_unit\":\"Day\",\"is_bad_habit\":false,\"is_flexible\":false,\"is_general\":false,\"title\":\"Stretch for 10 minutes\"},{\"due_time\":\"23:00\",\"emoji\":\"\\uD83D\\uDECF\\uFE0F\",\"frequency_quantity\":1,\"frequency_unit\":\"Day\",\"is_bad_habit\":false,\"is_flexible\":false,\"is_general\":false,\"title\":\"Lights out\"}]",
          "valueType": "text",
          "proposedValue": [
            {
              "title": "Read for 20 minutes",
              "emoji": "📖",
              "frequency_unit": "Day",
              "frequency_quantity": 1,
              "due_time": "21:30",
              "is_bad_habit": false,
              "is_general": false,
              "is_flexible": false
            },
            {
              "title": "Stretch for 10 minutes",
              "emoji": "🧘",
              "frequency_unit": "Day",
              "frequency_quantity": 1,
              "due_time": "21:30",
              "is_bad_habit": false,
              "is_general": false,
              "is_flexible": false
            },
            {
              "title": "Lights out",
              "emoji": "🛏️",
              "frequency_unit": "Day",
              "frequency_quantity": 1,
              "due_time": "23:00",
              "is_bad_habit": false,
              "is_general": false,
              "is_flexible": false
            }
          ],
          "isEditable": true
        },
        {
          "entityId": "00000000-0000-0000-0000-000000000000",
          "entityName": "Evening routine",
          "field": "parent_habit_id",
          "oldValue": null,
          "newValue": "No parent",
          "valueType": "text",
          "proposedValue": null,
          "isEditable": true
        }
      ],
      "stateFingerprint": "evening-state",
      "removesData": false
    }
  ],
  "previewFingerprint": "evening-preview",
  "actionKey": "createHabits"
}

export function makeEveningRoutinePreview(locale = 'en'): PendingAgentOperation {
  const operation = pendingAgentOperationSchema.parse(eveningRoutinePreview)
  if (locale === 'en') return operation
  const titles: Readonly<Record<string, string>> = {
    'Evening routine': 'Rotina da noite', 'Read for 20 minutes': 'Ler por 20 minutos',
    'Stretch for 10 minutes': 'Alongar por 10 minutos', 'Lights out': 'Apagar as luzes',
  }
  return pendingAgentOperationSchema.parse(JSON.parse(JSON.stringify(operation).replace(
    /Evening routine|Read for 20 minutes|Stretch for 10 minutes|Lights out/g,
    (title) => titles[title]!,
  )))
}

export function makeNestedHabitPreview(depth: number, reuse: boolean): PendingAgentOperation {
  let child: Record<string, unknown> = { title: 'Read', ...(reuse ? { habit_id: '00000000-0000-4000-8000-000000000002' } : {}) }
  for (let level = 1; level < depth; level++) child = { title: 'Routine', sub_habits: [child] }
  const operation = makeCreateHabitsPreview(1)
  const item = operation.items![0]!
  const field = { ...item.fields[0]!, field: 'sub_habits', newValue: JSON.stringify([child]), proposedValue: [child] }
  return pendingAgentOperationSchema.parse({ ...operation, actionKey: 'createSubHabit', capabilityId: 'habits.write',
    changes: [field], items: [{ ...item, fields: [field] }],
  })
}

const REUSED_CHILD_HABIT_ID = '00000000-0000-4000-8000-0000000000a1'
const NESTED_REUSED_HABIT_ID = '00000000-0000-4000-8000-0000000000a2'

function reusedChildOldValue(title: string, emoji: string | null): Record<string, string | null> {
  return { title, habit_id: title, parent_habit_id: 'No parent', emoji }
}

function makeGroupedCreatePreview(children: readonly Record<string, unknown>[], storedChildren: readonly Record<string, unknown>[]): PendingAgentOperation {
  const operation = makeCreateHabitsPreview(1)
  const item = operation.items![0]!
  const base = { entityId: emptyId, entityName: 'Morning routine', oldValue: null, isEditable: true }
  const fields = [
    { ...base, field: 'title', newValue: 'Morning routine', valueType: 'text', proposedValue: 'Morning routine' },
    { ...base, field: 'frequency_unit', newValue: 'Day', valueType: 'text', proposedValue: 'Day' },
    { ...base, field: 'frequency_quantity', newValue: '1', valueType: 'number', proposedValue: 1 },
    { ...base, field: 'is_bad_habit', newValue: 'False', valueType: 'boolean', proposedValue: false },
    { ...base, field: 'parent_habit_id', newValue: 'No parent', valueType: 'text', proposedValue: null },
    { ...base, field: 'sub_habits', oldValue: JSON.stringify(storedChildren), newValue: JSON.stringify(children), valueType: 'text', proposedValue: children },
  ]
  return pendingAgentOperationSchema.parse({ ...operation, items: [{ ...item, entityName: 'Morning routine', fields }] })
}

/** `reusedChanges` holds the changes the proposal requests for the reused child, next to its `habit_id` and `title`. */
export function makeCreateWithReusedChildPreview({ storedEmoji = '🚶', proposedEmoji, reusedChanges = {} }: {
  storedEmoji?: string | null; proposedEmoji?: string; reusedChanges?: Readonly<Record<string, unknown>>
} = {}): PendingAgentOperation {
  return makeGroupedCreatePreview(
    [{ title: 'Drink a glass of water', emoji: '💧' }, { habit_id: REUSED_CHILD_HABIT_ID, title: 'Morning walk', ...(proposedEmoji ? { emoji: proposedEmoji } : {}), ...reusedChanges }],
    [{ title: null, emoji: null }, reusedChildOldValue('Morning walk', storedEmoji)],
  )
}

/** Mirrors the API bulk create preview that reuses an existing top-level habit while its parent is still a choice: each field carries the habit's stored value as `oldValue`. */
export function makeReusedHabitParentChoicePreview(): PendingAgentOperation {
  const operation = makeParentChoicePreview(1)
  const item = operation.items![0]!
  const base = { entityId: REUSED_CHILD_HABIT_ID, entityName: 'Morning walk', valueType: 'text', isEditable: true }
  return pendingAgentOperationSchema.parse({ ...operation, items: [{ ...item, entityId: REUSED_CHILD_HABIT_ID, entityName: 'Morning walk', fields: [
    { ...base, field: 'title', oldValue: 'Morning walk', newValue: 'Morning walk', proposedValue: 'Morning walk' },
    { ...base, field: 'habit_id', oldValue: 'Morning walk', newValue: 'Morning walk', proposedValue: REUSED_CHILD_HABIT_ID, isEditable: false },
    { ...base, field: 'parent_habit_id', oldValue: 'No parent', newValue: 'Post Lunch', proposedValue: 'Post Lunch' },
  ] }] })
}

function makeCreateWithNestedReusedChildPreview(): PendingAgentOperation {
  return makeGroupedCreatePreview(
    [{ title: 'Outdoors', sub_habits: [{ habit_id: NESTED_REUSED_HABIT_ID, title: 'Stretch' }] }, { habit_id: REUSED_CHILD_HABIT_ID, title: 'Morning walk' }],
    [{ title: null, sub_habits: JSON.stringify([reusedChildOldValue('Stretch', '🧘')]) }, reusedChildOldValue('Morning walk', '🚶')],
  )
}

export function withStoredChildren(operation: PendingAgentOperation, oldValue: string | null): PendingAgentOperation {
  return pendingAgentOperationSchema.parse({ ...operation, items: operation.items!.map((item) => ({ ...item,
    fields: item.fields.map((field) => field.field === 'sub_habits' ? { ...field, oldValue } : field) })) })
}

/** Each case lists the expected icon per child row label; `undefined` means the row has no emoji and shows its monogram. */
export const reusedChildIconCases: readonly { name: string; preview: () => PendingAgentOperation; icons: Readonly<Record<string, string | undefined>> }[] = [
  { name: 'a stored emoji after a new draft child', preview: () => makeCreateWithReusedChildPreview(), icons: { 'Drink a glass of water': '💧', 'Morning walk': '🚶' } },
  { name: 'no stored emoji', preview: () => makeCreateWithReusedChildPreview({ storedEmoji: null }), icons: { 'Drink a glass of water': '💧', 'Morning walk': undefined } },
  { name: 'a proposed emoji over the stored one', preview: () => makeCreateWithReusedChildPreview({ proposedEmoji: '🏃' }), icons: { 'Morning walk': '🏃' } },
  { name: 'a reused child nested under a new draft child', preview: makeCreateWithNestedReusedChildPreview, icons: { Outdoors: undefined, 'Morning walk': '🚶' } },
  ...[null, 'not json', '{"emoji":"🚶"}', '[null,"🚶"]'].map((oldValue) => ({
    name: `the stored list ${oldValue}`, preview: () => withStoredChildren(makeCreateWithReusedChildPreview(), oldValue), icons: { 'Morning walk': undefined },
  })),
]

/** The API binds reuse per habit in a bulk create, so each `grouped` entry says whether that habit groups an existing habit. */
export function makeReuseCreateBatchPreview(grouped: readonly boolean[], changeTargetCount = grouped.length): PendingAgentOperation {
  const groupedItem = makeCreateWithReusedChildPreview().items![0]!
  const operation = makeCreateHabitsPreview(grouped.length)
  return pendingAgentOperationSchema.parse({ ...operation, changeTargetCount, items: operation.items!.map((item, index) => grouped[index]
    ? { ...groupedItem, itemId: item.itemId, stateFingerprint: item.stateFingerprint } : item) })
}

export const childSchedulePreviewCases = [
  { name: 'weekday', child: { title: 'Tuesday child', frequency_unit: 'Day', frequency_quantity: 1, days: ['Tuesday'], is_flexible: false }, english: 'Tue', portuguese: 'Ter' },
  { name: 'one-time date', child: { title: 'Dated child', frequency_unit: 'OneTime', due_date: '2026-10-25', due_time: '21:30' }, english: 'Oct 25, 2026 · 21:30', portuguese: '25 de out. de 2026 · 21:30' },
  { name: 'week interval', child: { title: 'Fortnightly child', frequency_unit: 'Day', frequency_quantity: 1, days: ['Tuesday'], interval_weeks: 2, is_flexible: false }, english: 'Tue · Every 2 weeks', portuguese: 'Ter · A cada 2 semanas' },
  { name: 'end date and time', child: { title: 'Timed child', frequency_unit: 'Day', frequency_quantity: 1, due_time: '21:30', due_end_time: '23:00', end_date: '2026-10-25' }, english: 'Every day · 21:30 · Until 23:00 · Until Oct 25, 2026', portuguese: 'Todo dia · 21:30 · Até 23:00 · Até 25 de out. de 2026' },
] as const

export function makeChildSchedulePreview(child: Readonly<Record<string, unknown>>): PendingAgentOperation {
  const operation = makeEveningRoutinePreview()
  return pendingAgentOperationSchema.parse({ ...operation, items: operation.items!.map((item) => ({ ...item,
    fields: item.fields.map((field) => field.field === 'sub_habits'
      ? { ...field, newValue: JSON.stringify([child]), proposedValue: [child] } : field),
  })) })
}

export function makePlacementPreview(selected: 'sub_habit' | 'checklist_item' | 'new_parent' = 'checklist_item'): PendingAgentOperation {
  const operation = makeCreateHabitsPreview(2)
  const first = operation.items![0]!
  return pendingAgentOperationSchema.parse({ ...operation, items: [{ ...first,
    fields: [...first.fields, makeEveningRoutinePreview('en').items![0]!.fields.find((field) => field.field === 'sub_habits')!, ...[
      { field: 'parent_habit_id', newValue: 'Morning routine', proposedValue: '11111111-1111-4111-8111-111111111111', valueType: 'text' },
      { field: 'frequency_unit', newValue: 'Day', proposedValue: 'Day', valueType: 'text' },
      { field: 'frequency_quantity', newValue: '1', proposedValue: 1, valueType: 'number' },
      { field: 'due_time', newValue: '07:30', proposedValue: '07:30', valueType: 'time' },
      { field: 'reminder_enabled', newValue: 'True', proposedValue: true, valueType: 'boolean' },
      { field: 'tag_names', newValue: '["Health"]', proposedValue: ['Health'], valueType: 'text' },
      { field: 'goal_ids', newValue: '["22222222-2222-4222-8222-222222222222"]', proposedValue: ['22222222-2222-4222-8222-222222222222'], valueType: 'text' },
    ].map((field) => ({ entityId: emptyId, entityName: first.entityName, oldValue: null, isEditable: true, ...field }))],
    placement: {
      selected, recommended: 'checklist_item', reasonKey: 'chat.placement.destinationChecklist',
      reason: { en: 'You already keep 4 checklist items here.', 'pt-BR': 'Você já tem 4 itens no checklist aqui.' },
      alternatives: ['sub_habit', 'checklist_item', 'new_parent'].filter((value) => value !== selected),
      destinationId: '11111111-1111-4111-8111-111111111111', destinationName: 'Morning routine',
    },
  }, operation.items![1]!] })
}


export function makeReminderHabitPreview(reminder: 'enabled' | 'atTime' | 'before' | 'scheduled' | 'disabled'): PendingAgentOperation {
  const operation = makeCreateHabitsPreview(1)
  const item = operation.items![0]!
  const enabled = reminder !== 'disabled'
  const reminderTimes = reminder === 'scheduled' ? [] : [reminder === 'before' ? 15 : 0]
  const fields = makeSuggestionBatchPreview().items![0]!.fields.filter(field =>
    ['title', 'frequency_unit', 'frequency_quantity', 'due_time', 'reminder_enabled', 'reminder_times'].includes(field.field))
    .filter(field => reminder !== 'enabled' || field.field !== 'reminder_times')
    .map(field => {
      if (field.field === 'reminder_enabled') return { ...field, newValue: enabled ? 'True' : 'False', proposedValue: enabled }
      if (field.field === 'reminder_times') return { ...field, newValue: JSON.stringify(reminderTimes), proposedValue: reminderTimes }
      return field
    })
  if (reminder === 'scheduled') fields.push({ ...item.fields[0]!, field: 'scheduled_reminders', newValue: '[{"time":"20:00","when":"day_before"}]', proposedValue: [{ when: 'day_before', time: '20:00' }] })
  return pendingAgentOperationSchema.parse({ ...operation, items: [{ ...item, fields }] })
}

export const TICKET_TASK_TITLE = 'Concerto da Orquestra Sinfônica do Estado de São Paulo'
export const TICKET_TASK_DESCRIPTION = 'Ingresso: Setor B, fila 7, assento 12. Portas às 19:30.'

export function makeTicketTaskPreview(): PendingAgentOperation {
  const operation = makeCreateHabitsPreview(1)
  const item = operation.items![0]!
  const title = item.fields[0]!
  const fields = [
    { ...title, newValue: TICKET_TASK_TITLE, proposedValue: TICKET_TASK_TITLE },
    { ...title, field: 'frequency_unit', newValue: 'OneTime', proposedValue: 'OneTime' },
    { ...title, field: 'due_date', newValue: '2026-11-14', proposedValue: '2026-11-14', valueType: 'date' },
    { ...title, field: 'due_time', newValue: '20:00', proposedValue: '20:00', valueType: 'time' },
    { ...title, field: 'description', newValue: TICKET_TASK_DESCRIPTION, proposedValue: TICKET_TASK_DESCRIPTION },
    { ...title, field: 'reminder_enabled', newValue: 'True', proposedValue: true, valueType: 'boolean' },
    { ...title, field: 'reminder_times', newValue: '[15]', proposedValue: [15], valueType: 'list' },
  ].map(field => ({ ...field, entityName: TICKET_TASK_TITLE }))
  return pendingAgentOperationSchema.parse({ ...operation, expiresAtUtc: '2099-01-01T00:00:00Z', items: [{ ...item, entityName: TICKET_TASK_TITLE, habitType: 'Task', fields }] })
}

export function makeBulkUpdateHabitsPreview(count = 3): PendingAgentOperation {
  const items = Array.from({ length: count }, (_, index) => {
    const entityId = `00000000-0000-4000-8000-${String(index + 40).padStart(12, '0')}`
    const entityName = `Habit ${index + 1}`
    return { itemId: entityId, entityId, entityName, stateFingerprint: `update-state-${index}`, removesData: false,
      fields: [{ entityId, entityName, field: 'due_time', oldValue: '07:00', newValue: '08:00', valueType: 'time', proposedValue: '08:00', isEditable: false }] }
  })
  return pendingAgentOperationSchema.parse({
    id: '00000000-0000-4000-8000-000000000007', capabilityId: 'habits.bulk.write',
    displayName: 'Bulk habit changes', summary: 'Update habits', riskClass: 'Low',
    confirmationRequirement: 'FreshConfirmation', expiresAtUtc: '2026-10-01T12:00:00Z',
    actionKey: 'updateHabits', changes: items.flatMap((item) => item.fields),
    changeTargetCount: count, previewFingerprint: 'update-preview', items,
  })
}

export function makeBulkUpdateExecutionResponse(appliedCount: number, totalMatched: number, sourceName = 'bulk_update_habits'): AgentExecuteOperationResponse {
  const skippedCount = totalMatched - appliedCount
  const partial = appliedCount !== totalMatched
  return agentExecuteOperationResponseSchema.parse({
    operation: {
      operationId: sourceName, sourceName, riskClass: 'Low', confirmationRequirement: 'FreshConfirmation',
      status: 'Succeeded', summary: 'Update habits', targetId: null,
      targetName: `${sourceName === 'bulk_update_habit_emojis' ? 'Updated emojis for' : 'Updated'} ${appliedCount} of ${totalMatched} matching habit(s). Skipped ${skippedCount}. ${partial ? 'Partial result.' : 'Complete result.'}`,
      policyReason: null, pendingOperationId: null,
      payload: { applied_count: appliedCount, total_matched: totalMatched, skipped_count: skippedCount, partial,
        ...(sourceName === 'bulk_update_habit_emojis' ? { updated_count: appliedCount } : {}) },
    },
    pendingOperation: null, policyDenial: null,
  })
}

export const CREATED_API_KEY_SECRET = 'orb_bridge_secret'
const createdApiKeyName = 'thomas-hq actions bridge'

/** A held `manage_api_keys` creation, as the chat proposes it before the step-up. */
export function makeCreateApiKeyPreview(): PendingAgentOperation {
  const field = (name: string, newValue: string) => ({ entityId: '', entityName: createdApiKeyName, field: name, oldValue: null, newValue, valueType: 'string' })
  return pendingAgentOperationSchema.parse(makePendingAgentOperation({
    capabilityId: 'api-keys.manage', actionKey: 'createApiKey', riskClass: 'High', confirmationRequirement: 'StepUp', changeTargetCount: 1,
    items: [{ itemId: '0', entityId: null, entityName: createdApiKeyName, stateFingerprint: 'key-state-1',
      fields: [field('name', createdApiKeyName), field('scopes', 'read_habits, write_habits')] }],
  }))
}

/** The executed creation: `payload` is the `CreateApiKeyResponse` of orbit-api, with the secret in `key`. */
export function makeCreateApiKeyExecutionResponse(): AgentExecuteOperationResponse {
  return agentExecuteOperationResponseSchema.parse({
    operation: {
      operationId: 'manage_api_keys', sourceName: 'manage_api_keys', riskClass: 'High', confirmationRequirement: 'StepUp',
      status: 'Succeeded', targetId: 'key-1', targetName: createdApiKeyName,
      payload: createMockApiKeyCreateResponse({ name: createdApiKeyName, key: CREATED_API_KEY_SECRET, keyPrefix: 'orb_bridge', scopes: ['read_habits', 'write_habits'],
        expiresAtUtc: '2027-12-07T00:00:00Z', createdAtUtc: '2026-12-07T00:00:00Z' }),
    },
    pendingOperation: null, policyDenial: null,
  })
}

/** One card that fills a stored group, fills the stored group inside it, gives icons and makes one new group. `subItems` stands as the API sends it. */
export function makeOrganizedTasksPreview(): PendingAgentOperation {
  const id = (last: number) => `00000000-0000-4000-8000-0000000000b${last}`
  const [home, kitchen, contract, keys, sink, shoes, ticket] = [1, 2, 3, 4, 5, 6, 7].map(id) as [string, string, string, string, string, string, string]
  const fill = (itemId: string, entityId: string, entityName: string, parent: string | null, child: { title: string; habit_id: string; emoji: string }, subItems: PendingOperationSubItem[]) => {
    const base = { entityId, entityName, valueType: 'text', isEditable: false }
    return { itemId, entityId, entityName, entityEmoji: '🏠', stateFingerprint: itemId, subItems, fields: [
      { ...base, field: 'title', oldValue: entityName, newValue: entityName, proposedValue: entityName },
      { ...base, field: 'habit_id', oldValue: entityName, newValue: entityName, proposedValue: entityId },
      { ...base, field: 'sub_habits', oldValue: null, newValue: JSON.stringify([child]), proposedValue: [child], isEditable: true },
      { ...base, field: 'parent_habit_id', oldValue: parent ?? 'No parent', newValue: parent ?? 'No parent', proposedValue: parent ? home : null },
    ] }
  }
  const icon = (itemId: string, entityId: string, entityName: string, emoji: string) => ({ itemId, entityId, entityName, stateFingerprint: itemId,
    fields: [{ entityId, entityName, field: 'emoji', oldValue: null, newValue: emoji, proposedValue: emoji, valueType: 'text', isEditable: true }] })
  const trip = [{ title: 'Buy the ticket', habit_id: ticket, emoji: '🎫' }]
  const contents = [{ entityId: contract, name: 'Sign the contract', state: 'stays' }]
  return makePendingAgentOperation({ capabilityId: 'chat.changes', actionKey: 'applyAccountChanges', riskClass: 'Low', confirmationRequirement: 'None', changeTargetCount: 5, previewFingerprint: 'organized', items: [
    fill('home', home, 'New home', null, { title: 'Copy the keys', habit_id: keys, emoji: '🔑' }, [
      { entityId: keys, name: 'Copy the keys', state: 'moves', emoji: '🔑' },
      { entityId: kitchen, name: 'Kitchen', state: 'stays', emoji: '🏠', subItems: contents },
    ]),
    fill('kitchen', kitchen, 'Kitchen', 'New home', { title: 'Pick the sink', habit_id: sink, emoji: '🚰' }, [{ entityId: sink, name: 'Pick the sink', state: 'moves', emoji: '🚰' }, ...contents]),
    icon('contract', contract, 'Sign the contract', '✍️'),
    icon('shoes', shoes, 'Fix the shoes', '👟'),
    { itemId: 'trip', entityId: null, entityName: 'Trip', stateFingerprint: 'trip', subItems: [{ entityId: ticket, name: 'Buy the ticket', state: 'moves', emoji: '🎫' }], fields: [
      { entityId: emptyId, entityName: 'Trip', field: 'title', oldValue: null, newValue: 'Trip', proposedValue: 'Trip', valueType: 'text', isEditable: true },
      { entityId: emptyId, entityName: 'Trip', field: 'sub_habits', oldValue: null, newValue: JSON.stringify(trip), proposedValue: trip, valueType: 'text', isEditable: true },
      { entityId: emptyId, entityName: 'Trip', field: 'parent_habit_id', oldValue: null, newValue: 'No parent', proposedValue: null, valueType: 'text', isEditable: true },
    ] },
  ] })
}
