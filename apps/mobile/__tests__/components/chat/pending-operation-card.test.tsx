import * as Clipboard from 'expo-clipboard'
import { controlStyle, pressableStyle } from '@/__tests__/support/press-feedback'
import { restoreConversationPage } from '@orbit/shared/chat/conversation-restore'
import { COMPACT_FAILED_INDEXES, makeExecutedConversationPage, makeRevisedConversationPage, PROPOSED_HABIT_TITLE, REVISED_HABIT_ID, REVISED_HABIT_TITLE, storedOperationId, type StoredExecution } from '@orbit/shared/test-support/conversation-fixtures'
import { makeOfferedPreview, makeOfferedTaskPreview, makeOfferedChildPreview } from '@orbit/shared/test-support/ai-offer-fixtures'
import { makeDatedTaskPreview, makeRestartPlanPreview, makeTypedHabitsPreview, makeReminderHabitPreview, makeExistingHabitPreview, makeSuggestionBatchPreview, makePlacementPreview, makeCreateWithReusedChildPreview, reusedChildIconCases, childSchedulePreviewCases, makeChildSchedulePreview, makeOrganizedTasksPreview, makeEveningRoutinePreview, resolveParentChoicePreview, makeParentChoicePreview, makeBulkCreateExecutionResponse, makeCreateHabitsPreview, makeMixedHabitsPreview, makeDeleteHabitsPreview, makeSameTitlePreview, makeBulkUpdateHabitsPreview, makeBulkUpdateExecutionResponse, makeCreateApiKeyPreview, makeCreateApiKeyExecutionResponse, CREATED_API_KEY_SECRET, TICKET_TASK_DESCRIPTION, TICKET_TASK_TITLE } from '@orbit/shared/test-support/pending-operation-preview-fixtures'
import { formatLocaleDate } from '@orbit/shared/utils'
import { IntlMessageFormat } from 'intl-messageformat'
import en from '@orbit/shared/i18n/en.json'
import ptBR from '@orbit/shared/i18n/pt-BR.json'
import React from 'react'
import type { ReactTestInstance, ReactTestRenderer } from 'react-test-renderer'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { AccessibilityInfo, Pressable, ScrollView, StyleSheet, Text, TextInput, type TextStyle } from 'react-native'
import type { PendingAgentOperation } from '@orbit/shared/types/ai'
import type { PendingOperationRevisionResponse, RefreshPendingOperation, RevisePendingOperation } from '@orbit/shared/hooks'
import { makeHeldHabitMessage, makePendingAgentOperation, pendingWriteSummaryCases, makePendingWriteSummaryOperation, partialScheduleSummaryCases, makePartialScheduleSummaryOperation } from '@orbit/shared/test-support/chat-fixtures'
import { PendingOperationCard } from '@/components/chat/pending-operation-card'
import { controlName, renderedText as collectRenderedText } from '../../support/react-test-renderer'
import { createTokensV2 } from '@/lib/theme'
import { sheetTestControls } from '../../support/sheet-double'
import { focusHost, withFocusProvenance } from '../../support/focus-provenance'
import { __resetTestHostConfig, __setFocusImpl, __setTouchMode, __focusHost, __getFocusedNativeTag } from '../../../test-mocks/react-native'

const TestRenderer = require('react-test-renderer')

vi.unmock('@/components/ui/date-field')

function renderedText(node: unknown): string {
  return collectRenderedText(node).replace(/\u00a0/g, ' ')
}

vi.mock('react-native', async (importOriginal) => ({
  ...await importOriginal<typeof import('react-native')>(),
  I18nManager: { isRTL: false },
}))

const visibleLocale = vi.hoisted(() => ({ language: 'en', actual: false }))

function translateVisible(key: string, values?: Record<string, string | number>): string {
  const messages = visibleLocale.language === 'en' ? en : ptBR
  const message = key.split('.').reduce<unknown>((current, segment) => typeof current === 'object' && current !== null ? (current as Record<string, unknown>)[segment] : undefined, messages)
  return typeof message === 'string' ? new IntlMessageFormat(message, visibleLocale.language).format(values) as string : key
}

vi.mock('react-i18next', () => ({ useTranslation: () => ({ i18n: { language: visibleLocale.language }, t: (key: string, values?: Record<string, string | number>) => {
  if (visibleLocale.actual) return translateVisible(key, values)
  if (key === 'chat.preview.diff') return `${values?.field}: from ${values?.old} to ${values?.new}`
  if (key === 'chat.preview.more') return `and ${values?.count} more`
  if (key === 'chat.action.openEntity') return `Open details: ${values?.name}`
  return key
} }) }))

vi.mock('expo-router', () => ({ useRouter: () => ({ push: vi.fn() }) }))

vi.mock('@/lib/use-app-theme', () => ({
  useAppTheme: () => ({ currentScheme: 'purple', currentTheme: 'dark' }),
}))

vi.mock('@/components/ui/confirm-sheet', () => ({
  ConfirmSheet: (props: { open: boolean; onConfirm: () => void; title: string; confirmLabel: string; destructive: boolean }) =>
    props.open ? React.createElement('ConfirmSheet', props) : null,
}))
vi.mock('@/components/ui/sheet', async () => await import('../../support/sheet-double'))
vi.mock('@/hooks/use-profile', () => ({ useProfile: () => ({ profile: { uses24HourClock: false, timeZone: 'Pacific/Honolulu' } }) }))
vi.mock('@/components/ui/otp-input', () => ({
  OtpInput: ({ label, value, onChange }: { label: string; value: string; onChange: (value: string) => void }) =>
    <TextInput accessibilityLabel={label} value={value} onChangeText={onChange} />,
}))

function renderCard(overrides: Partial<PendingAgentOperation> = {}, onRevise?: RevisePendingOperation, onRefresh?: RefreshPendingOperation, onOpenTarget?: (entityId: string, actionType: string) => void, focusProvenance = false) {
  const handlers = {
    onConfirmExecute: vi.fn(),
    onPrepareStepUp: vi.fn(),
    onVerifyStepUp: vi.fn(),
  }
  let tree: any
  TestRenderer.act(() => {
    const card = <PendingOperationCard pendingOperation={makePendingAgentOperation(overrides)} onRevise={onRevise} onRefresh={onRefresh} onOpenTarget={onOpenTarget} {...handlers} />
    tree = TestRenderer.create(focusProvenance ? withFocusProvenance(card) : card)
  })
  return { tree, handlers }
}

function press(tree: any, label: string) {
  return tree.root.findAll((node: any) =>
    typeof node.props?.onPress === 'function' && (controlName(node).includes(label) || renderedText(node.props.children).includes(label)),
  )[0]
}

function radioThePersonTaps(tree: any, label: string) {
  return tree.root.findAll((node: any) => typeof node.props?.onPress === 'function' && node.props.accessibilityRole === 'radio' && node.props.accessibilityLabel === label)[0]
}

function previewDateTrigger(tree: ReactTestRenderer, label: string) {
  return tree.root.findAllByType(Pressable).find(node => typeof node.props.accessibilityLabel === 'string' && node.props.accessibilityLabel.startsWith(`${label},`))!
}

function selectPreviewDate(tree: ReactTestRenderer, label: string, date: string) {
  TestRenderer.act(() => (previewDateTrigger(tree, label).props.onPress as () => void)())
  TestRenderer.act(() => press(tree, formatLocaleDate(date, visibleLocale.language, { month: 'long', day: 'numeric', year: 'numeric' })).props.onPress())
}

beforeEach(() => { vi.clearAllMocks(); __resetTestHostConfig(); visibleLocale.actual = false; visibleLocale.language = 'en' })
afterEach(() => sheetTestControls.defer(false))

describe('PendingOperationCard (mobile)', () => {
  it.each(['approved', 'edited', 'expired'] as const)('restores a revised %s outcome without the original values or removed item', outcome => {
    const message = restoreConversationPage(makeRevisedConversationPage(outcome))[1]!
    const handlers = { onConfirmExecute: vi.fn(), onPrepareStepUp: vi.fn(), onVerifyStepUp: vi.fn(), onRevise: vi.fn() }
    let tree: ReturnType<typeof TestRenderer.create>
    TestRenderer.act(() => { tree = TestRenderer.create(<PendingOperationCard pendingOperation={message.pendingOperations![0]!} savedState={message.pendingOperationStates![storedOperationId]} {...handlers} />) })
    const text = renderedText(tree!.toJSON())
    expect(text).toContain(outcome === 'edited' ? 'chat.operation.edited' : `chat.conversation.${outcome}`)
    expect(text).not.toContain('Evening walk')
    expect(text).not.toContain('Read')
    expect(text).not.toContain('20:30')
    expect(tree!.root.findAll((node: { type: unknown }) => node.type === 'Pressable')).toHaveLength(0)
    expect(handlers.onConfirmExecute).not.toHaveBeenCalled()
    expect(handlers.onRevise).not.toHaveBeenCalled()
    TestRenderer.act(() => tree!.unmount())
  })

  it('rebuilds the done block after a cold restart from a stored execution', () => {
    visibleLocale.actual = true
    visibleLocale.language = 'pt-BR'
    const message = restoreConversationPage(makeExecutedConversationPage('stored'))[1]!
    const handlers = { onConfirmExecute: vi.fn(), onPrepareStepUp: vi.fn(), onVerifyStepUp: vi.fn(), onRevise: vi.fn(), onOpenTarget: vi.fn() }
    let tree: ReturnType<typeof TestRenderer.create>
    TestRenderer.act(() => { tree = TestRenderer.create(<PendingOperationCard pendingOperation={message.pendingOperations![0]!} savedState={message.pendingOperationStates![storedOperationId]} {...handlers} />) })
    const text = renderedText(tree!.toJSON())
    expect(text).not.toContain(ptBR.chat.conversation.approved)
    const row = tree!.root.findByProps({ testID: 'block-frame-item-0-done' })
    expect(row.findAllByType(Text).map((node: ReactTestInstance) => renderedText(node.props.children)).join(' ')).toContain(TICKET_TASK_TITLE)
    expect(text).toContain(ptBR.blockFrame.status.done)
    expect(text).toContain(TICKET_TASK_DESCRIPTION)
    for (const label of [ptBR.chat.operation.edit, ptBR.common.retry]) expect(press(tree, label)).toBeUndefined()
    TestRenderer.act(() => press(tree, ptBR.chat.action.open).props.onPress())
    expect(handlers.onOpenTarget).toHaveBeenCalledWith('00000000-0000-4000-8000-000000000020', 'CreateHabit')
    expect(handlers.onConfirmExecute).not.toHaveBeenCalled()
    TestRenderer.act(() => tree!.unmount())
  })

  it.each(['absent', 'truncated', 'truncatedFailure', 'failedWithoutPayload'] as const)('keeps the approved notice after a cold restart when the %s execution cannot report each item', execution => {
    const message = restoreConversationPage(makeExecutedConversationPage(execution))[1]!
    const handlers = { onConfirmExecute: vi.fn(), onPrepareStepUp: vi.fn(), onVerifyStepUp: vi.fn(), onRevise: vi.fn() }
    let tree: ReturnType<typeof TestRenderer.create>
    TestRenderer.act(() => { tree = TestRenderer.create(<PendingOperationCard pendingOperation={message.pendingOperations![0]!} savedState={message.pendingOperationStates![storedOperationId]} {...handlers} />) })
    const text = renderedText(tree!.toJSON())
    expect(text).toContain('chat.conversation.approved')
    expect(text).not.toContain(TICKET_TASK_TITLE)
    expect(text).not.toContain('blockFrame.status.done')
    expect(press(tree, 'common.retry')).toBeUndefined()
    TestRenderer.act(() => tree!.unmount())
  })

  function renderRestored(execution: StoredExecution, previewRevised?: boolean | 'omitted') {
    const message = restoreConversationPage(makeExecutedConversationPage(execution, previewRevised))[1]!
    const handlers = { onConfirmExecute: vi.fn(), onPrepareStepUp: vi.fn(), onVerifyStepUp: vi.fn(), onRevise: vi.fn(), onOpenTarget: vi.fn() }
    let tree: ReturnType<typeof TestRenderer.create>
    TestRenderer.act(() => { tree = TestRenderer.create(<PendingOperationCard pendingOperation={message.pendingOperations![0]!} savedState={message.pendingOperationStates![storedOperationId]} {...handlers} />) })
    return { tree: tree!, handlers }
  }

  function rowStatuses(tree: ReturnType<typeof TestRenderer.create>): Record<string, string> {
    return Object.fromEntries(tree.root.findAll((node: ReactTestInstance) => typeof node.type === 'string' && typeof node.props.testID === 'string' && node.props.testID.startsWith('block-frame-item-'))
      .map((node: ReactTestInstance) => /^block-frame-item-(.+)-(done|failed|pending)(?:-proposed)?$/.exec(node.props.testID as string)!)
      .map((match: RegExpExecArray) => [match[1]!, match[2]!]))
  }

  it('rebuilds the restored done block with the words the person approved after an edit', () => {
    visibleLocale.actual = true
    visibleLocale.language = 'pt-BR'
    const { tree, handlers } = renderRestored('revised')
    const text = renderedText(tree.toJSON())
    expect(text).toContain(REVISED_HABIT_TITLE)
    expect(text).not.toContain(PROPOSED_HABIT_TITLE)
    expect(rowStatuses(tree)).toEqual({ '0': 'done' })
    expect(text).toContain(ptBR.blockFrame.status.done)
    expect(press(tree, ptBR.chat.operation.edit)).toBeUndefined()
    TestRenderer.act(() => press(tree, ptBR.chat.action.open).props.onPress())
    expect(handlers.onOpenTarget).toHaveBeenCalledWith(REVISED_HABIT_ID, 'CreateHabit')
    TestRenderer.act(() => tree.unmount())
  })

  it('shows no pending copy on a restored done row whose revised preview kept only titles', () => {
    visibleLocale.actual = true
    visibleLocale.language = 'pt-BR'
    const { tree } = renderRestored('titleOnlyRevised')
    const text = renderedText(tree.toJSON())
    expect(text).toContain(REVISED_HABIT_TITLE)
    expect(rowStatuses(tree)).toEqual({ '0': 'done' })
    expect(text).toContain(ptBR.blockFrame.status.done)
    expect(text).not.toContain(ptBR.chat.operation.pending)
    TestRenderer.act(() => tree.unmount())
  })

  it('rebuilds a restored approval that the API marked unedited from the proposed words', () => {
    const { tree } = renderRestored('proposedOnly', false)
    expect(renderedText(tree.toJSON())).toContain(PROPOSED_HABIT_TITLE)
    expect(rowStatuses(tree)).toEqual({ '0': 'done' })
    TestRenderer.act(() => tree.unmount())
  })

  it('rebuilds every row of a restored batch that the API marked unedited', () => {
    const { tree } = renderRestored('batch', false)
    expect(rowStatuses(tree)).toEqual({ '0': 'done', '1': 'done', '2': 'done' })
    expect(renderedText(tree.toJSON())).not.toContain('chat.conversation.approved')
    TestRenderer.act(() => tree.unmount())
  })

  it.each([['batchWithRemovedItem', true], ['batchWithRemovedItem', 'omitted'], ['proposedOnly', 'omitted']] as const)(
    'keeps the approved notice after a cold restart when the %s outcome does not prove that the rows on screen ran (PreviewRevised %s)', (execution, previewRevised) => {
      const { tree } = renderRestored(execution, previewRevised)
      const text = renderedText(tree.toJSON())
      expect(text).toContain('chat.conversation.approved')
      expect(text).not.toContain(execution === 'proposedOnly' ? PROPOSED_HABIT_TITLE : 'Habit 1')
      expect(Object.values(rowStatuses(tree))).not.toContain('done')
      expect(text).not.toContain('blockFrame.status.done')
      TestRenderer.act(() => tree.unmount())
    })

  it('shows a restored bulk log as done when the unapplied habit already had the requested state', () => {
    visibleLocale.actual = true
    const { tree } = renderRestored('unchangedLog')
    expect(Object.values(rowStatuses(tree))).toEqual(['done', 'done'])
    expect(renderedText(tree.toJSON())).not.toContain('changes were saved')
    TestRenderer.act(() => tree.unmount())
  })

  it('shows the partial notice for a restored bulk log that really missed a habit', () => {
    visibleLocale.actual = true
    const { tree } = renderRestored('partialLog')
    expect(Object.values(rowStatuses(tree))).not.toContain('done')
    expect(renderedText(tree.toJSON())).toContain('Only 1 of 2 changes were saved. Ask Orbit to try the rest.')
    TestRenderer.act(() => tree.unmount())
  })

  it('shows each failed row of a restored compact batch', () => {
    visibleLocale.actual = true
    const { tree } = renderRestored('compact')
    const statuses = rowStatuses(tree)
    expect(Object.keys(statuses)).toHaveLength(100)
    expect(Object.entries(statuses).filter(([, status]) => status === 'failed').map(([id]) => Number(id))).toEqual(COMPACT_FAILED_INDEXES)
    expect(statuses['0']).toBe('done')
    const text = renderedText(tree.toJSON())
    expect(text).not.toContain(en.chat.conversation.approved)
    expect(text).toContain(en.chat.operation.batchFailed)
    expect(press(tree, en.common.retry)).toBeUndefined()
    TestRenderer.act(() => tree.unmount())
  })

  it.each(['partialUpdate', 'partialEmojis'] as const)('does not show a restored %s execution as done', execution => {
    visibleLocale.actual = true
    const { tree } = renderRestored(execution)
    expect(Object.values(rowStatuses(tree))).not.toContain('done')
    const text = renderedText(tree.toJSON())
    expect(text).not.toContain(en.blockFrame.status.done)
    expect(text).toContain('Only 2 of 3 changes were saved. Ask Orbit to try the rest.')
    TestRenderer.act(() => tree.unmount())
  })

  it.each([['en', 'Save', 'Only 2 of 3 changes were saved. Ask Orbit to try the rest.'], ['pt-BR', 'Salvar', 'Só 2 de 3 alterações foram salvas. Peça ao Orbit para tentar as que faltam.']])('does not show a live partial bulk update as done in %s', async (locale, approve, notice) => {
    visibleLocale.actual = true
    visibleLocale.language = locale
    const messages = locale === 'en' ? en : ptBR
    const { tree, handlers } = renderCard(makeBulkUpdateHabitsPreview(), undefined, undefined, vi.fn())
    handlers.onConfirmExecute.mockResolvedValue({ ok: true, response: makeBulkUpdateExecutionResponse(2, 3) })
    await TestRenderer.act(async () => { press(tree, approve).props.onPress(); await Promise.resolve() })
    const text = renderedText(tree.toJSON())
    expect(text).toContain(notice)
    expect(Object.values(rowStatuses(tree))).not.toContain('done')
    expect(text).not.toContain(messages.blockFrame.status.done)
    expect(press(tree, messages.chat.action.open)).toBeUndefined()
    expect(press(tree, messages.common.retry)).toBeUndefined()
  })

  it('shows the same-title detail under a rename row and a delete row and no detail for a unique title', () => {
    visibleLocale.actual = true
    const { tree } = renderCard(makeSameTitlePreview())
    const details = tree.root.findAllByProps({ 'data-slot': 'preview-item-detail' }).filter((node: ReactTestInstance) => typeof node.type === 'string')
    expect(details.map((node: ReactTestInstance) => renderedText(node.props.children))).toEqual(['Morning, 5 of 6', 'Evening, 6 of 6'])
    expect(press(tree, 'Agua')).toBeDefined()
    expect(press(tree, 'Water')).toBeDefined()
    expect(press(tree, 'Stretch')).toBeDefined()
  })

  it('still shows a complete bulk update as done on the live card and after a restart', async () => {
    visibleLocale.actual = true
    const { tree, handlers } = renderCard(makeBulkUpdateHabitsPreview())
    handlers.onConfirmExecute.mockResolvedValue({ ok: true, response: makeBulkUpdateExecutionResponse(3, 3) })
    await TestRenderer.act(async () => { press(tree, 'Save').props.onPress(); await Promise.resolve() })
    expect(Object.values(rowStatuses(tree))).toEqual(['done', 'done', 'done'])
    const restored = renderRestored('completeUpdate').tree
    expect(Object.values(rowStatuses(restored))).toEqual(['done', 'done', 'done'])
    expect(renderedText(restored.toJSON())).not.toContain('changes were saved')
    TestRenderer.act(() => restored.unmount())
  })

  it.each(['approved', 'edited', 'expired'] as const)('renders a restored %s preview read-only without an execution claim', recordedOutcome => {
    const handlers = { onConfirmExecute: vi.fn(), onPrepareStepUp: vi.fn(), onVerifyStepUp: vi.fn() }
    let tree: ReturnType<typeof TestRenderer.create>
    TestRenderer.act(() => { tree = TestRenderer.create(<PendingOperationCard pendingOperation={makePendingAgentOperation(preview)} savedState={{ recordedOutcome }} onRevise={vi.fn()} {...handlers} />) })
    expect(renderedText(tree!.toJSON())).toContain(recordedOutcome === 'edited' ? 'chat.operation.edited' : `chat.conversation.${recordedOutcome}`)
    expect(tree!.root.findAll((node: { type: unknown; props: { accessibilityLabel?: string } }) => node.type === 'Pressable' && /chat\.operation\.(approve|edit|reject|refresh)/.test(node.props.accessibilityLabel ?? ''))).toHaveLength(0)
    expect(handlers.onConfirmExecute).not.toHaveBeenCalled()
    TestRenderer.act(() => tree!.unmount())
  })

  it.each(['en', 'pt-BR'])('revises a task date with the calendar before approval in %s', async locale => {
    visibleLocale.actual = true
    visibleLocale.language = locale
    const messages = locale === 'en' ? en : ptBR
    const operation = makeDatedTaskPreview()
    const revised = makeDatedTaskPreview('due_date', '2026-11-05')
    revised.previewFingerprint = 'date-revised'
    const revise = vi.fn().mockResolvedValue({ ok: true, result: { cancelled: false, preview: revised } })
    const { tree, handlers } = renderCard(operation, revise)
    handlers.onConfirmExecute.mockResolvedValue({ ok: true, response: makeBulkCreateExecutionResponse(['Success']) })
    TestRenderer.act(() => tree.root.findAllByType(Pressable).find((node: ReactTestInstance) => node.props.accessibilityLabel === messages.chat.preview.edit)!.props.onPress())
    expect(renderedText(previewDateTrigger(tree, messages.chat.operation.field.due_date))).toContain(formatLocaleDate('2026-11-04', locale))
    selectPreviewDate(tree, messages.chat.operation.field.due_date, '2026-11-05')
    await TestRenderer.act(() => press(tree, messages.common.save).props.onPress())
    expect(revise).toHaveBeenCalledExactlyOnceWith(operation.id, { previewFingerprint: operation.previewFingerprint, items: [{ itemId: '0', edits: { due_date: '2026-11-05' } }] })
    expect(handlers.onConfirmExecute).not.toHaveBeenCalled()
    TestRenderer.act(() => tree.root.findAllByType(Pressable).find((node: ReactTestInstance) => node.props.accessibilityLabel === messages.chat.preview.edit)!.props.onPress())
    expect(renderedText(previewDateTrigger(tree, messages.chat.operation.field.due_date))).toContain(formatLocaleDate('2026-11-05', locale))
    await TestRenderer.act(() => press(tree, messages.common.cancel).props.onPress())
    await TestRenderer.act(() => press(tree, translateVisible('chat.operation.approveCount.createHabits', { count: 1 })).props.onPress())
    expect(handlers.onConfirmExecute).toHaveBeenCalledExactlyOnceWith(operation.id)
  })

  it.each(['date', 'start_date', 'end_date', 'deadline'])('edits the typed %s date and only offers optional clears', async field => {
    visibleLocale.actual = true
    const operation = makeDatedTaskPreview(field)
    const label = field === 'start_date' ? en.habits.form.startDate : field === 'deadline' ? en.goals.form.deadline : translateVisible(`chat.operation.field.${field}`)
    const revise = vi.fn().mockResolvedValue({ ok: false, error: 'invalid_revision' })
    const { tree } = renderCard(operation, revise)
    TestRenderer.act(() => press(tree, en.chat.preview.edit).props.onPress())
    selectPreviewDate(tree, label, '2026-11-05')
    const clear = press(tree, field === 'end_date' ? en.habits.form.removeEndDate : en.goals.form.removeDeadline)
    if (field === 'end_date' || field === 'deadline') TestRenderer.act(() => clear.props.onPress())
    else expect(clear).toBeUndefined()
    await TestRenderer.act(() => press(tree, en.common.save).props.onPress())
    expect(revise).toHaveBeenCalledWith(operation.id, { previewFingerprint: operation.previewFingerprint, items: [{ itemId: '0', edits: { [field]: clear ? null : '2026-11-05' } }] })
    expect(tree.root.findAllByType(Text).filter((node: ReactTestInstance) => node.props.accessibilityRole === 'alert').every((node: ReactTestInstance) => renderedText(node) === en.chat.operation.invalid)).toBe(true)
  })

  it.each(['en', 'pt-BR'])('groups mixed preview items once in %s', locale => {
    visibleLocale.actual = true
    visibleLocale.language = locale
    const { tree } = renderCard(makeTypedHabitsPreview(), vi.fn())
    const body = tree.root.findByProps({ testID: 'block-frame-body' })
    const headings = body.findAllByType(Text).filter((node: ReactTestInstance) => node.props.accessibilityRole === 'header')
    expect(headings.map((node: ReactTestInstance) => renderedText(node))).toEqual(locale === 'en' ? ['Tasks', 'Habits', 'Undated tasks'] : ['Tarefas', 'Hábitos', 'Tarefas sem data'])
    const text = renderedText(body)
    const ordered = ['Tasks', 'Habit 3', 'Habit 5', 'Habits', 'Habit 2', 'Habit 4', 'Undated tasks', 'Habit 1'].map(label => locale === 'en' ? label : ({ Tasks: 'Tarefas', Habits: 'Hábitos', 'Undated tasks': 'Tarefas sem data' }[label] ?? label))
    expect(ordered.map(label => text.indexOf(label))).toEqual(ordered.map(label => text.indexOf(label)).sort((first, second) => first - second))
    expect(tree.root.findAllByProps({ testID: 'block-frame-body' }).filter((node: ReactTestInstance) => typeof node.type === 'string')).toHaveLength(1)
    expect(tree.root.findAllByType(Pressable).filter((node: ReactTestInstance) => node.props.accessibilityLabel === translateVisible('chat.operation.approveCount.createHabits', { count: 5 }))).toHaveLength(1)
  })

  it.each(['approve', 'edit', 'reject'])('keeps %s on the whole grouped operation', async action => {
    visibleLocale.actual = true
    const operation = makeTypedHabitsPreview()
    const revise = vi.fn().mockResolvedValue({ ok: true, result: { cancelled: true, preview: null } })
    const { tree, handlers } = renderCard(operation, revise)
    handlers.onConfirmExecute.mockResolvedValue({ ok: true, response: makeBulkCreateExecutionResponse(['Success', 'Success', 'Success', 'Success', 'Success']) })
    if (action === 'approve') {
      await TestRenderer.act(() => press(tree, 'Create 5 habits').props.onPress())
      expect(handlers.onConfirmExecute).toHaveBeenCalledExactlyOnceWith(operation.id)
    } else if (action === 'reject') {
      await TestRenderer.act(() => press(tree, en.chat.preview.reject).props.onPress())
      expect(revise).toHaveBeenCalledExactlyOnceWith(operation.id, { previewFingerprint: operation.previewFingerprint, items: [] })
      expect(handlers.onConfirmExecute).not.toHaveBeenCalled()
    } else {
      TestRenderer.act(() => press(tree, en.chat.preview.edit).props.onPress())
      const names = tree.root.findAllByType(Pressable).filter((node: ReactTestInstance) => node.props.accessibilityRole === 'radio').map((node: ReactTestInstance) => node.props.accessibilityLabel)
      expect(names).toEqual(operation.items!.map(item => item.entityName))
      expect(handlers.onConfirmExecute).not.toHaveBeenCalled()
      expect(revise).not.toHaveBeenCalled()
    }
  })

  it('keeps reused item fields editable inside a mixed preview', async () => {
    visibleLocale.actual = true
    const operation = makeTypedHabitsPreview(['Task', 'Habit'])
    const existing = makeExistingHabitPreview().items![0]!
    operation.items![1] = { ...existing, habitType: 'Habit' }
    const revise = vi.fn().mockResolvedValue({ ok: true, result: { cancelled: false, preview: operation } })
    const { tree } = renderCard(operation, revise)
    expect(renderedText(tree.toJSON())).toContain('Wed, Nov 4')
    TestRenderer.act(() => press(tree, en.chat.preview.edit).props.onPress())
    const reused = tree.root.findAllByType(Pressable).find((node: ReactTestInstance) => node.props.accessibilityRole === 'radio' && node.props.accessibilityLabel === 'Dentista')!
    TestRenderer.act(() => reused.props.onPress())
    TestRenderer.act(() => press(tree, `${en.chat.operation.field.due_date}, Date 11/04/2026`).props.onPress())
    expect(press(tree, 'November 4, 2026').props.accessibilityState.selected).toBe(true)
    TestRenderer.act(() => press(tree, 'November 5, 2026').props.onPress())
    await TestRenderer.act(() => press(tree, en.common.save).props.onPress())
    expect(revise).toHaveBeenCalledWith(operation.id, {
      previewFingerprint: operation.previewFingerprint,
      items: [{ itemId: '0' }, { itemId: existing.itemId, edits: { due_date: '2026-11-05' } }],
    })
  })

  it.each(['Task', 'Habit', 'General', undefined, null, 'Future'])('keeps a flat preview for type %s', habitType => {
    const { tree } = renderCard(makeTypedHabitsPreview([habitType, habitType]))
    const body = tree.root.findByProps({ testID: 'block-frame-body' })
    expect(body.findAllByType(Text).filter((node: ReactTestInstance) => node.props.accessibilityRole === 'header')).toHaveLength(0)
    const text = renderedText(body)
    expect(text.indexOf('Habit 1')).toBeLessThan(text.indexOf('Habit 2'))
  })

  it.each(['updateHabit', 'skipHabit', 'rescheduleHabits', 'deleteHabit', 'logHabit'].flatMap(actionKey => [false, true].map(changesOnly => ({ actionKey, changesOnly }))))('shows the stored emoji for $actionKey with changesOnly=$changesOnly', ({ actionKey, changesOnly }) => {
    const { tree } = renderCard(makeExistingHabitPreview('🦷', actionKey, changesOnly))
    expect(renderedText(tree.toJSON())).toContain('🦷')
    expect(tree.root.findAllByType(Text).some((node: ReactTestInstance) => node.props.children === 'D')).toBe(false)
  })

  it.each([undefined, null, ''])('names its one item in the title with no letter tile when the stored emoji is %s', (emoji) => {
    const { tree } = renderCard(makeExistingHabitPreview(emoji))
    expect(tree.root.findAllByType(Text).some((node: ReactTestInstance) => node.props.children === 'D')).toBe(false)
    expect(renderedText(tree.toJSON())).toContain('Dentista')
  })

  it.each((['none', 'habit_id', 'oldValue'] as const).flatMap(update => ['en', 'pt-BR'].map(locale => ({ update, locale }))))('describes suggestion batch creates and preserves $update updates in $locale', ({ update, locale }) => {
    visibleLocale.actual = true
    visibleLocale.language = locale
    const messages = locale === 'en' ? en : ptBR
    const operation = makeSuggestionBatchPreview(update)
    const expected = locale === 'en' ? 'Every day · Tue, Oct 27 · at 8:15 AM · Until 8:30 AM' : 'Todo dia · ter., 27 de out. · às 8:15 AM · Até 8:30 AM'
    const { tree } = renderCard(operation)
    const first = tree.root.findByProps({ testID: 'block-frame-item-0-pending-proposed' })
    expect(first.findAllByType(Text).map((node: ReactTestInstance) => renderedText(node))).toContain(expected)
    const second = tree.root.findByProps({ testID: 'block-frame-item-1-pending-proposed' })
    if (update === 'none') expect(second.findAllByType(Text).map((node: ReactTestInstance) => renderedText(node))).not.toContain(expected)
    for (const outcome of [messages.chat.preview.summary.clearChecklist, messages.chat.preview.summary.stopReminders, messages.chat.preview.summary.clearReminders]) {
      expect(renderedText(first)).not.toContain(outcome)
      if (update === 'none') expect(renderedText(second)).not.toContain(outcome)
      else expect(renderedText(second)).toContain(outcome)
    }
  })

  it.each(['en', 'pt-BR'])('names nested reuse as one create in %s', (locale) => {
    visibleLocale.actual = true
    visibleLocale.language = locale
    const messages = locale === 'en' ? en : ptBR
    const reused = renderCard(makeCreateWithReusedChildPreview())
    const text = renderedText(reused.tree.toJSON())
    expect(text).toContain(locale === 'en' ? 'New parent habit' : 'Novo hábito principal')
    expect(text).toContain(locale === 'en' ? 'Create' : 'Criar')
    expect(text).not.toContain(locale === 'en' ? 'Change 1 habit' : 'Alterar 1 hábito')
    expect(text).toContain(messages.habits.frequency.everyDay)
  })

  it('lists no top-level outcome for the new habit that groups an existing habit', () => {
    visibleLocale.actual = true
    visibleLocale.language = 'en'
    const { tree } = renderCard(makeCreateWithReusedChildPreview())
    expect(renderedText(tree.toJSON())).not.toContain(en.habits.moveParent.toRoot)
  })

  it.each(reusedChildIconCases)('shows the child tiles from the preview with $name', ({ preview, icons }) => {
    const { tree } = renderCard(preview())
    for (const [label, icon] of Object.entries(icons)) {
      const row = tree.root.findAll((node: ReactTestInstance) => node.props.accessibilityRole === 'button' && node.props.accessibilityLabel === label)[0]!
      expect(row.findAllByType(Text)[0]!.props.children).toBe(icon ?? label[0])
    }
  })

  it.each(['en', 'pt-BR'])('shows no create outcome on the unchanged existing child in %s', (locale) => {
    visibleLocale.actual = true
    visibleLocale.language = locale
    const messages = locale === 'en' ? en : ptBR
    const { tree } = renderCard(makeCreateWithReusedChildPreview())
    const childTexts = (index: number) => [...new Set(tree.root.findByProps({ testID: `block-frame-item-0-child-${index}-pending-proposed` })
      .findAllByType(Text).map((node: ReactTestInstance) => renderedText(node)))]
    expect(childTexts(0)).toEqual(['💧', 'Drink a glass of water', messages.chat.operation.source.createHabit])
    expect(childTexts(1)).toEqual(['🚶', 'Morning walk'])
  })

  it.each(childSchedulePreviewCases.flatMap(scenario => ['en', 'pt-BR'].map(locale => ({ ...scenario, locale }))))('preserves the child $name schedule in $locale', (scenario) => {
    const { locale } = scenario
    visibleLocale.actual = true
    visibleLocale.language = locale
    const { tree } = renderCard(makeChildSchedulePreview(scenario.child))
    const row = tree.root.findByProps({ testID: 'block-frame-item-0-child-0-pending-proposed' })
    expect(renderedText(row)).toContain(scenario.child.title)
    expect(row.findAllByType(Text).map((node: ReactTestInstance) => renderedText(node))).toContain((locale === 'en' ? scenario.english.replace(/ · (\d{2}:\d{2})/g, ' · at $1') : scenario.portuguese.replace(/ · (\d{2}:\d{2})/g, ' · às $1')).replace('21:30', '9:30 PM').replace('23:00', '11:00 PM').replace('Oct 25, 2026 · at', 'Sun, Oct 25 · at').replace('25 de out. de 2026 · às', 'Dom., 25 de out. · às'))
  })

  it.each(['en', 'pt-BR'])('shows every level of a group and only a quiet line for what stays in %s', (locale) => {
    visibleLocale.actual = true
    visibleLocale.language = locale
    const { tree } = renderCard(makeOrganizedTasksPreview())
    const rows = tree.root.findAll((node: ReactTestInstance) => typeof node.type === 'string' && /^block-frame-item-.*-(pending(-proposed)?|stays)$/.test(String(node.props.testID)))
    const level = (title: string) => Number((StyleSheet.flatten(rows.find((row: ReactTestInstance) => renderedText(row).includes(title))!.props.style) as { paddingStart?: number }).paddingStart ?? 0) / 24
    expect(['New home', 'Copy the keys', 'Kitchen', 'Pick the sink', 'Sign the contract', 'Fix the shoes', 'Buy the ticket'].map(level)).toEqual([0, 1, 1, 2, 2, 0, 1])
    expect(renderedText(tree.toJSON())).toContain((locale === 'en' ? en : ptBR).chat.operation.staysInside)
  })

  it.each(['en', 'pt-BR'])('ends with the tasks that stay as they are, with no control, in %s', (locale) => {
    visibleLocale.actual = true
    visibleLocale.language = locale
    const { tree } = renderCard({ ...makeOrganizedTasksPreview(), staysAlone: [{ entityId: 'dentist', name: 'Call the dentist', state: 'stays', emoji: '🦷' }] })
    const row = tree.root.findByProps({ testID: 'block-frame-item-alone-dentist-stays' })
    expect(renderedText(row)).toContain('Call the dentist')
    expect(renderedText(row)).toContain((locale === 'en' ? en : ptBR).chat.operation.staysAlone)
    expect(row.findAll((node: ReactTestInstance) => node.props.accessibilityRole === 'button')).toHaveLength(0)
  })

  it.each(['en', 'pt-BR'])('shows every evening routine child and revises child removal in %s', async (locale) => {
    visibleLocale.actual = true
    visibleLocale.language = locale
    const operation = makeEveningRoutinePreview(locale)
    const children = operation.items![0]!.fields.find((field) => field.field === 'sub_habits')!.proposedValue as { title: string }[]
    const revised = { ...operation, previewFingerprint: 'removed-child', items: operation.items!.map((item) => ({ ...item, fields: item.fields.map((field) => field.field === 'sub_habits' ? { ...field, proposedValue: children.slice(1), newValue: JSON.stringify(children.slice(1)) } : field) })) }
    const revise = vi.fn().mockResolvedValue({ ok: true, result: { cancelled: false, preview: revised } })
    const { tree, handlers } = renderCard(operation, revise)
    for (const [index, child] of children.entries()) {
      const row = tree.root.findByProps({ testID: `block-frame-item-0-child-${index}-pending-proposed` })
      expect(StyleSheet.flatten(row.props.style).paddingStart).toBe(24)
      expect(renderedText(row)).toContain(child.title)
      expect(renderedText(row)).toContain(`${(locale === 'en' ? en : ptBR).habits.frequency.everyDay} · ${locale === 'en' ? 'at' : 'às'} ${index === 2 ? '11:00 PM' : '9:30 PM'}`)
    }
    const messages = locale === 'en' ? en : ptBR
    expect(renderedText(tree.toJSON())).not.toContain(messages.chat.preview.summary.buildHabit)
    const remove = tree.root.findAllByType(Pressable).find((node: ReactTestInstance) => node.props.accessibilityLabel === `${messages.chat.operation.remove} ${children[0]!.title}`)!
    await TestRenderer.act(() => { remove.props.onPress() })
    expect(revise).toHaveBeenCalledWith(operation.id, {
      previewFingerprint: operation.previewFingerprint,
      items: [{ itemId: '0', edits: { sub_habits: children.slice(1) } }],
    })
    expect(renderedText(tree.toJSON())).not.toContain(children[0]!.title)
    expect(renderedText(tree.toJSON())).toContain(children[1]!.title)
    expect(handlers.onConfirmExecute).not.toHaveBeenCalled()
  })

  it('retains all children after a failed removal and blocks actions while revising', async () => {
    visibleLocale.actual = true
    let complete!: (response: { ok: false; error: string }) => void
    const revise = vi.fn().mockReturnValue(new Promise((resolve) => { complete = resolve }))
    const { tree, handlers } = renderCard(makeEveningRoutinePreview(), revise)
    const remove = (title: string) => tree.root.findAllByType(Pressable).find((node: ReactTestInstance) => node.props.accessibilityLabel === `Remove ${title}`)!
    await TestRenderer.act(() => { remove('Read for 20 minutes').props.onPress() })
    expect(remove('Lights out').props.disabled).toBe(true)
    expect(press(tree, 'Create 1 habit').props.disabled).toBe(true)
    await TestRenderer.act(() => { complete({ ok: false, error: 'network_error' }) })
    expect(remove('Lights out').props.disabled).toBe(false)
    expect(renderedText(tree.toJSON())).toContain('Read for 20 minutes')
    expect(renderedText(tree.toJSON())).toContain('Stretch for 10 minutes')
    expect(handlers.onConfirmExecute).not.toHaveBeenCalled()
  })

  it.each([1, 3].flatMap(count => ['en', 'pt-BR'].map(locale => ({ count, locale }))))('names a create-only preview with $count habits in $locale', ({ count, locale }) => {
    visibleLocale.actual = true
    visibleLocale.language = locale
    const { tree } = renderCard(makeCreateHabitsPreview(count))
    expect(renderedText(tree.toJSON())).toContain(locale === 'en' ? count === 1 ? 'New habit' : `${count} new habits` : count === 1 ? 'Novo hábito' : `${count} novos hábitos`)
    expect(renderedText(tree.toJSON())).not.toContain((locale === 'en' ? en : ptBR).chat.pendingOp.capability['habits-bulk-write'])
  })

  it.each([0, null, undefined].flatMap(count => ['en', 'pt-BR'].map(locale => ({ count, locale }))))('renders a zero-target preview as a notice without approval with count $count in $locale', ({ count, locale }) => {
    visibleLocale.actual = true
    visibleLocale.language = locale
    const { tree, handlers } = renderCard({ ...makeCreateHabitsPreview(0), changeTargetCount: count })
    expect(tree.root.findAllByType(Pressable)).toHaveLength(0)
    expect(renderedText(tree.toJSON())).toContain((locale === 'en' ? en : ptBR).chat.operation.empty)
    expect(renderedText(tree.toJSON())).not.toContain('chat.pendingOp.pendingTitle')
    expect(handlers.onConfirmExecute).not.toHaveBeenCalled()
  })

  it.each(['done', 'failed'] as const)('keeps an empty operation settled as %s with its recovery', async status => {
    const operation = { ...makeCreateHabitsPreview(0), changeTargetCount: null, changes: [] }
    const handlers = { onConfirmExecute: vi.fn(), onPrepareStepUp: vi.fn(), onVerifyStepUp: vi.fn() }
    let tree!: ReactTestRenderer
    TestRenderer.act(() => { tree = TestRenderer.create(<PendingOperationCard pendingOperation={operation} savedState={{ status, canRetry: status === 'failed' }} {...handlers} />) })
    expect(renderedText(tree.root)).not.toContain('chat.operation.empty')
    if (status === 'done') {
      expect(renderedText(tree.root)).toContain('blockFrame.status.done')
      expect(press(tree, 'common.retry')).toBeUndefined()
    } else {
      expect(renderedText(tree.root)).toContain('chat.operationFailed')
      handlers.onConfirmExecute.mockReturnValue(new Promise(() => {}))
      await TestRenderer.act(() => { press(tree, 'common.retry').props.onPress() })
      expect(handlers.onConfirmExecute).toHaveBeenCalledWith(operation.id)
    }
  })

  it.each([null, undefined])('keeps plain confirmation when the producer has no item preview: %s', items => {
    const { tree } = renderCard({ ...makeCreateHabitsPreview(1), items, changes: null, changeTargetCount: null })
    expect(press(tree, 'chat.operation.approveCount')).toBeDefined()
  })

  it('disables every preview action and announces busy during deletion', () => {
    const { tree, handlers } = renderCard(makeDeleteHabitsPreview(10), vi.fn())
    handlers.onConfirmExecute.mockReturnValue(new Promise(() => {}))
    TestRenderer.act(() => press(tree, 'chat.operation.approveCount.deleteHabits').props.onPress())
    TestRenderer.act(() => tree.root.findByType('ConfirmSheet').props.onConfirm())
    expect(tree.root.findAllByType(Text).filter((node: ReactTestInstance) => node.props.children === 'blockFrame.status.acting')).toHaveLength(1)
    const actions = tree.root.findAllByType(Pressable).filter((node: ReactTestInstance) => (typeof node.props.accessibilityLabel === 'string' && node.props.accessibilityLabel.startsWith('chat.operation.remove')) || controlName(node).includes('chat.operation.reject') || controlName(node).includes('chat.operation.approveCount'))
    for (const action of actions) expect(action.props.disabled).toBe(true)
    expect(tree.root.findByProps({ testID: 'block-frame-body' }).props.accessibilityState).toEqual({ busy: true })
    expect(tree.root.findByProps({ testID: 'block-frame-body' }).props.accessibilityLiveRegion).toBe('polite')
    expect(handlers.onConfirmExecute).toHaveBeenCalledOnce()
  })

  it('clears a failed removal on stale approval before reporting an actual refresh failure', async () => {
    const refresh = vi.fn().mockResolvedValue({ ok: false, error: 'network_error' })
    const revise = vi.fn().mockResolvedValue({ ok: false, error: 'network_error' })
    const { tree, handlers } = renderCard(preview, revise, refresh)
    handlers.onConfirmExecute.mockResolvedValue({ ok: false, stale: true, error: 'stale_preview' })
    await TestRenderer.act(async () => { tree.root.findByProps({ accessibilityLabel: 'chat.operation.remove Run' }).props.onPress(); await Promise.resolve() })
    expect(renderedText(tree.toJSON())).toContain('chat.operation.invalid')
    expect(handlers.onConfirmExecute).not.toHaveBeenCalled()
    await TestRenderer.act(async () => { press(tree, 'chat.operation.approve').props.onPress(); await Promise.resolve() })
    expect(refresh).not.toHaveBeenCalled()
    expect(tree.root.findAllByType(Text).filter((node: ReactTestInstance) => node.props.children === 'chat.operation.stale')).toHaveLength(1)
    expect(renderedText(tree.toJSON())).not.toContain('chat.operation.refreshFailed')
    await TestRenderer.act(async () => { tree.root.findByProps({ accessibilityLabel: 'chat.operation.refresh' }).props.onPress(); await Promise.resolve() })
    expect(renderedText(tree.toJSON())).not.toContain('chat.operation.stale')
    expect(renderedText(tree.toJSON())).not.toContain('chat.operationFailed')
    expect(tree.root.findAllByType(Text).filter((node: ReactTestInstance) => node.props.children === 'chat.operation.refreshFailed')).toHaveLength(1)
  })

  describe.each(['en', 'pt-BR'])('batch recovery in %s', (locale) => {
    it('retries the same batch after a producer pre-write failure without failing unrun rows', async () => {
      visibleLocale.actual = true
      visibleLocale.language = locale
      const operation = makeCreateHabitsPreview(2)
      const messages = locale === 'en' ? en : ptBR
      const { tree, handlers } = renderCard(operation)
      handlers.onConfirmExecute.mockResolvedValueOnce({ ok: true, response: makeBulkCreateExecutionResponse() })
        .mockResolvedValueOnce({ ok: true, response: makeBulkCreateExecutionResponse(['Success', 'Success']) })
      await TestRenderer.act(async () => { press(tree, locale === 'en' ? 'Create 2 habits' : 'Criar 2 hábitos').props.onPress(); await Promise.resolve() })
      expect(press(tree, messages.common.retry)).toBeDefined()
      expect(renderedText(tree.toJSON())).not.toContain(messages.blockFrame.status.failed)
      expect(renderedText(tree.toJSON())).toContain(messages.chat.operationFailed)
      await TestRenderer.act(async () => { press(tree, messages.common.retry).props.onPress(); await Promise.resolve() })
      expect(tree.root.findByProps({ testID: 'block-frame-item-0-done' })).toBeDefined()
      expect(tree.root.findByProps({ testID: 'block-frame-item-1-done' })).toBeDefined()
      expect(handlers.onConfirmExecute.mock.calls).toEqual([[operation.id], [operation.id]])
      expect(press(tree, messages.common.retry)).toBeUndefined()
    })

    it.each([['Success', 'Failed'], ['Failed', 'Failed']] as const)('shows producer item outcomes %s and %s without retrying a consumed batch', async (first, second) => {
      visibleLocale.actual = true
      visibleLocale.language = locale
      const operation = makeCreateHabitsPreview(2)
      const messages = locale === 'en' ? en : ptBR
      const onOpenTarget = vi.fn()
      const { tree, handlers } = renderCard(operation, undefined, undefined, onOpenTarget)
      handlers.onConfirmExecute.mockResolvedValue({ ok: true, response: makeBulkCreateExecutionResponse([first, second]) })
      await TestRenderer.act(async () => { press(tree, locale === 'en' ? 'Create 2 habits' : 'Criar 2 hábitos').props.onPress(); await Promise.resolve() })
      expect(tree.root.findByProps({ testID: 'block-frame-item-0-' + (first === 'Success' ? 'done' : 'failed') })).toBeDefined()
      expect(tree.root.findByProps({ testID: 'block-frame-item-1-failed' })).toBeDefined()
      expect(press(tree, messages.common.retry)).toBeUndefined()
      expect(renderedText(tree.toJSON())).not.toContain(messages.chat.operationFailed)
      expect(renderedText(tree.toJSON())).toContain(messages.chat.operation.batchFailed)
      if (first === 'Success') {
        TestRenderer.act(() => press(tree, messages.chat.action.open).props.onPress())
        expect(onOpenTarget).toHaveBeenCalledWith('00000000-0000-4000-8000-000000000020', 'CreateHabit')
      }
    })
  })

  describe.each(['en', 'pt-BR'])('operation approval in %s', (locale) => {
    it.each(['Low', 'Destructive', 'High'] as const)('approves creation directly with %s internal risk', async (riskClass) => {
      visibleLocale.actual = true
      visibleLocale.language = locale
      const operation = { ...makeCreateHabitsPreview(), riskClass }
      const { tree, handlers } = renderCard(operation)
      handlers.onConfirmExecute.mockResolvedValue({ ok: true, response: { operation: { status: 'Succeeded' } } })
      const messages = locale === 'en' ? en : ptBR
      expect(renderedText(tree.toJSON())).not.toContain(messages.chat.operation.irreversible)
      expect(renderedText(tree.toJSON())).not.toContain(messages.chat.operation.confirmNote)
      await TestRenderer.act(async () => { press(tree, locale === 'en' ? 'Create 12 habits' : 'Criar 12 hábitos').props.onPress(); await Promise.resolve() })
      expect(handlers.onConfirmExecute).toHaveBeenCalledWith(operation.id)
      expect(tree.root.findAllByType('ConfirmSheet')).toHaveLength(0)
    })

    it('updates the action count after removing a proposed habit', async () => {
      visibleLocale.actual = true
      visibleLocale.language = locale
      const operation = makeCreateHabitsPreview()
      const items = operation.items!.slice(1)
      const revise = vi.fn().mockResolvedValue({ ok: true, result: { isSuccess: true, error: null, pendingOperationId: operation.id,
        cancelled: false, preview: { changes: [], items, changeTargetCount: 11, previewFingerprint: 'revised-create' } } })
      const { tree } = renderCard(operation, revise)
      await TestRenderer.act(async () => { tree.root.findByProps({ accessibilityLabel: `${locale === 'en' ? 'Remove' : 'Remover'} Habit 1` }).props.onPress(); await Promise.resolve() })
      expect(press(tree, locale === 'en' ? 'Create 11 habits' : 'Criar 11 hábitos')).toBeDefined()
      expect(press(tree, locale === 'en' ? 'Create 12 habits' : 'Criar 12 hábitos')).toBeUndefined()
    })

    it('approves the remaining creation directly after removing the last deletion', async () => {
      visibleLocale.actual = true
      visibleLocale.language = locale
      const mixed = makeMixedHabitsPreview()
      const items = mixed.items!.slice(0, 2)
      const operation = { ...mixed, items: mixed.items!.slice(0, 3), changeTargetCount: 3 }
      const revise = vi.fn().mockResolvedValue({ ok: true, result: { isSuccess: true, error: null, pendingOperationId: operation.id,
        cancelled: false, preview: { changes: [], items, changeTargetCount: 2, previewFingerprint: 'revised-mixed' } } })
      const { tree, handlers } = renderCard(operation, revise)
      handlers.onConfirmExecute.mockResolvedValue({ ok: true, response: { operation: { status: 'Succeeded' } } })
      await TestRenderer.act(async () => { tree.root.findByProps({ accessibilityLabel: `${locale === 'en' ? 'Remove' : 'Remover'} Old habit 1` }).props.onPress(); await Promise.resolve() })
      await TestRenderer.act(async () => { press(tree, locale === 'en' ? 'Create 2 habits' : 'Criar 2 hábitos').props.onPress(); await Promise.resolve() })
      expect(handlers.onConfirmExecute).toHaveBeenCalledWith(operation.id)
      const messages = locale === 'en' ? en : ptBR
      expect(renderedText(tree.toJSON())).not.toContain(messages.chat.operation.irreversible)
      expect(renderedText(tree.toJSON())).not.toContain(messages.chat.operation.confirmNote)
      expect(tree.root.findAllByType('ConfirmSheet')).toHaveLength(0)
    })

    it('marks only delete rows and confirms their count', () => {
      visibleLocale.actual = true
      visibleLocale.language = locale
      const operation = makeMixedHabitsPreview()
      const { tree, handlers } = renderCard(operation)
      const messages = locale === 'en' ? en : ptBR
      expect(tree.root.findAllByType(Text).filter((node: ReactTestInstance) => node.props.children === messages.chat.operation.irreversible)).toHaveLength(3)
      for (const item of operation.items!) {
        const row = tree.root.findByProps({ testID: `block-frame-item-${item.itemId}-pending-proposed` })
        expect(row.findAllByType(Text).some((node: ReactTestInstance) => node.props.children === messages.chat.operation.irreversible)).toBe(item.removesData === true)
      }
      expect(renderedText(tree.toJSON())).toContain(messages.chat.operation.confirmNote)
      TestRenderer.act(() => press(tree, messages.chat.pendingOp.action.applyChanges).props.onPress())
      expect(handlers.onConfirmExecute).not.toHaveBeenCalled()
      expect(tree.root.findByType('ConfirmSheet').props).toMatchObject({
        title: locale === 'en' ? 'Delete habits?' : 'Apagar hábitos?',
        message: locale === 'en' ? '3 habits and everything inside them leave your list. For 30 days, you can ask Orbit to bring them back.' : '3 hábitos e tudo o que há neles saem da sua lista. Por 30 dias, você pode pedir ao Orbit para trazer de volta.',
        confirmLabel: locale === 'en' ? 'Delete habits' : 'Apagar hábitos', destructive: true,
      })
    })
  })

  describe.each(['en', 'pt-BR'])('visible write summaries in %s', (locale) => {
    it.each(pendingWriteSummaryCases)('shows $name', (scenario) => {
      visibleLocale.actual = true
      visibleLocale.language = locale
      const operation = makePendingWriteSummaryOperation(scenario)
      const expected = locale === 'en' ? scenario.english.replace(/ · (\d{2}:\d{2})/g, ' · at $1') : scenario.portuguese.replace(/ · (\d{2}:\d{2})/g, ' · às $1')
      const { tree } = renderCard(operation)
      const metas = tree.root.findAllByProps({ testID: 'preview-item-meta' }).filter((node: ReactTestInstance) => typeof node.type === 'string')
      const metaOf = (node: ReactTestInstance) => String(node.type) === 'View' ? node.findAllByType(Text).map((part: ReactTestInstance) => renderedText(part.props.children)).join(' → ') : renderedText(node.props.children)
      expect(metas.filter((node: ReactTestInstance) => metaOf(node) === expected)).toHaveLength(1)
      expect(renderedText(tree.toJSON())).not.toContain(operation.items![0]!.entityId!)
    })

    it.each(partialScheduleSummaryCases)('shows only the changed schedule fields: $name', (scenario) => {
      visibleLocale.actual = true
      visibleLocale.language = locale
      const operation = makePartialScheduleSummaryOperation(scenario)
      const expected = locale === 'en' ? scenario.english.replace(/ · (\d{2}:\d{2})/g, ' · at $1') : scenario.portuguese.replace(/ · (\d{2}:\d{2})/g, ' · às $1')
      const { tree } = renderCard(operation)
      const metas = tree.root.findAllByProps({ testID: 'preview-item-meta' }).filter((node: ReactTestInstance) => typeof node.type === 'string')
      const metaOf = (node: ReactTestInstance) => String(node.type) === 'View' ? node.findAllByType(Text).map((part: ReactTestInstance) => renderedText(part.props.children)).join(' → ') : renderedText(node.props.children)
      expect(metas.filter((node: ReactTestInstance) => metaOf(node) === expected)).toHaveLength(1)
    })
  })

  it('renders one named habit with a cadence instead of field diffs', () => {
    const operation = makeHeldHabitMessage().pendingOperations![0]!
    const item = operation.items![0]!
    const fields = [
      ...item.fields,
      { ...item.fields[0]!, field: 'frequency_unit', newValue: 'Day' },
      { ...item.fields[0]!, field: 'frequency_quantity', newValue: '1', valueType: 'number' },
      { ...item.fields[0]!, field: 'emoji', newValue: '📚' },
    ]
    const { tree } = renderCard({ ...operation, changes: fields, items: [{ ...item, fields }] }, vi.fn())
    const text = renderedText(tree.toJSON())
    expect(text).toContain('habits.frequency.everyDay')
    expect(text).not.toContain('chat.operation.field')
    expect(text).not.toContain('from ')
    expect(tree.root.findAllByType(Text).filter((node: { props: { children?: unknown; importantForAccessibility?: string } }) => node.props.children === 'Beber água' && node.props.importantForAccessibility !== 'no-hide-descendants')).toHaveLength(1)
  })

  const firstItem = {
    itemId: 'habit-1', entityId: 'habit-1', entityName: 'Run', stateFingerprint: 'state-1',
    fields: [{ entityId: 'habit-1', entityName: 'Run', field: 'date', oldValue: null, newValue: '2026-09-26', valueType: 'date' }],
  }
  const secondItem = {
    itemId: 'habit-2', entityId: 'habit-2', entityName: 'Read', stateFingerprint: 'state-2',
    fields: [{ entityId: 'habit-2', entityName: 'Read', field: 'date', oldValue: null, newValue: '2026-09-26', valueType: 'date' }],
  }
  const preview = { riskClass: 'Low' as const, confirmationRequirement: 'None' as const,
    previewFingerprint: 'preview-1', items: [firstItem, secondItem], changeTargetCount: 2 }

  it('removes one item before approving the rest', async () => {
    const revise = vi.fn().mockResolvedValue({ ok: true, result: {
      isSuccess: true, error: null, pendingOperationId: 'pending-1', cancelled: false,
      preview: { changes: [], changeTargetCount: 1, items: [secondItem], previewFingerprint: 'preview-2' },
    } })
    const { tree, handlers } = renderCard(preview, revise)
    handlers.onConfirmExecute.mockResolvedValue({ ok: true, response: { operation: { status: 'Succeeded' } } })
    await TestRenderer.act(async () => {
      tree.root.findByProps({ accessibilityLabel: 'chat.operation.remove Run' }).props.onPress()
      await Promise.resolve()
    })
    expect(revise).toHaveBeenCalledWith('pending-1', {
      previewFingerprint: 'preview-1', items: [{ itemId: 'habit-2' }],
    })
    expect(renderedText(tree.toJSON())).not.toContain('Run')
    await TestRenderer.act(async () => {
      press(tree, 'chat.operation.approve').props.onPress()
      await Promise.resolve()
    })
    expect(handlers.onConfirmExecute).toHaveBeenCalledOnce()
  })

  it.each(['immediate', 'deferred'])('edits one field without executing with %s revision', async (timing) => {
    const editedItem = { ...firstItem, fields: [{ ...firstItem.fields[0]!, newValue: '2026-09-27' }] }
    const revision: PendingOperationRevisionResponse = { ok: true, result: {
      isSuccess: true, error: null, pendingOperationId: 'pending-1', cancelled: false,
      preview: { changes: [], changeTargetCount: 2, items: [editedItem, secondItem], previewFingerprint: 'preview-2' },
    } }
    let resolveRevision!: (result: PendingOperationRevisionResponse) => void
    const revise = vi.fn<RevisePendingOperation>().mockReturnValue(timing === 'immediate' ? Promise.resolve(revision)
      : new Promise<PendingOperationRevisionResponse>((resolve) => { resolveRevision = resolve }))
    const { tree, handlers } = renderCard(preview, revise)
    TestRenderer.act(() => press(tree, 'chat.operation.edit').props.onPress())
    selectPreviewDate(tree, 'chat.operation.field.date', '2026-09-27')
    await TestRenderer.act(async () => {
      press(tree, 'common.save').props.onPress()
      await Promise.resolve()
    })
    expect(revise).toHaveBeenCalledWith('pending-1', {
      previewFingerprint: 'preview-1',
      items: [{ itemId: 'habit-1', edits: { date: '2026-09-27' } }, { itemId: 'habit-2' }],
    })
    expect(handlers.onConfirmExecute).not.toHaveBeenCalled()
    if (timing === 'deferred') {
      expect(renderedText(tree.toJSON())).not.toContain('chat.operation.edited')
      expect(press(tree, 'common.save').props.disabled).toBe(true)
      await TestRenderer.act(async () => { resolveRevision(revision); await Promise.resolve() })
    }
    expect(renderedText(tree.toJSON())).toContain('chat.operation.edited')
    expect(handlers.onConfirmExecute).not.toHaveBeenCalled()
  })

  it('rejects every item and collapses the preview', async () => {
    const revise = vi.fn().mockResolvedValue({ ok: true, result: {
      isSuccess: true, error: null, pendingOperationId: null, preview: null, cancelled: true,
    } })
    const { tree, handlers } = renderCard(preview, revise)
    const announcement = tree.root.findByProps({ testID: 'preview-rejection-status' })
    expect(announcement.props.children).toBe('')
    await TestRenderer.act(async () => {
      press(tree, 'chat.operation.reject').props.onPress()
      await Promise.resolve()
    })
    expect(renderedText(tree.toJSON())).toContain('chat.operation.rejected')
    expect(tree.root.findByProps({ testID: 'preview-rejection-status' })).toBe(announcement)
    expect(announcement.props.accessibilityLiveRegion).toBe('polite')
    expect(renderedText(tree.toJSON())).not.toContain('chat.operation.approve')
    expect(handlers.onConfirmExecute).not.toHaveBeenCalled()
  })

  it('removing the last item removes approval', async () => {
    const revise = vi.fn().mockResolvedValueOnce({ ok: true, result: {
      isSuccess: true, error: null, pendingOperationId: 'pending-1', cancelled: false,
      preview: { changes: [], changeTargetCount: 1, items: [secondItem], previewFingerprint: 'preview-2' },
    } }).mockResolvedValueOnce({ ok: true, result: {
      isSuccess: true, error: null, pendingOperationId: null, preview: null, cancelled: true,
    } })
    const { tree, handlers } = renderCard(preview, revise)
    await TestRenderer.act(async () => {
      tree.root.findByProps({ accessibilityLabel: 'chat.operation.remove Run' }).props.onPress()
      await Promise.resolve()
    })
    await TestRenderer.act(async () => {
      tree.root.findByProps({ accessibilityLabel: 'chat.operation.remove Read' }).props.onPress()
      await Promise.resolve()
    })
    expect(revise).toHaveBeenLastCalledWith('pending-1', { previewFingerprint: 'preview-2', items: [] })
    expect(renderedText(tree.toJSON())).not.toContain('chat.operation.approve')
    expect(handlers.onConfirmExecute).not.toHaveBeenCalled()
  })

  it('keeps inferred emoji changes as a plain confirmation', () => {
    const revise = vi.fn()
    const { tree } = renderCard({ displayName: 'bulk_update_habit_emojis', items: null, previewFingerprint: null }, revise)
    expect(tree.root.findAllByProps({ accessibilityLabel: 'chat.operation.edit' })).toHaveLength(0)
    expect(tree.root.findAllByType(Pressable).filter((node: ReactTestInstance) => controlName(node).includes('chat.operation.reject')).length).toBeGreaterThan(0)
    expect(renderedText(tree.toJSON())).toContain('chat.operation.approve')
  })

  it('replaces a same-ID preview and clears an unsaved draft when its fingerprint changes', () => {
    const { tree, handlers } = renderCard(preview, vi.fn())
    TestRenderer.act(() => press(tree, 'chat.operation.edit').props.onPress())
    selectPreviewDate(tree, 'chat.operation.field.date', '2026-09-30')
    TestRenderer.act(() => tree.update(<PendingOperationCard pendingOperation={makePendingAgentOperation({ ...preview, items: [secondItem], changeTargetCount: 1, previewFingerprint: 'preview-other' })} onRevise={vi.fn()} {...handlers} />))
    expect(renderedText(tree.toJSON())).not.toContain('Run')
    expect(renderedText(tree.toJSON())).toContain('Read')
    expect(previewDateTrigger(tree, 'chat.operation.field.date')).toBeUndefined()
  })

  it('closes confirmation and blocks its old handler when the preview changes', async () => {
    const destructive = { ...preview, items: preview.items.map((item) => ({ ...item, removesData: true })), riskClass: 'Destructive' as const, confirmationRequirement: 'FreshConfirmation' as const }
    const { tree, handlers } = renderCard(destructive, vi.fn())
    TestRenderer.act(() => press(tree, 'chat.operation.approve').props.onPress())
    const oldConfirm = tree.root.findByType('ConfirmSheet').props.onConfirm

    TestRenderer.act(() => tree.update(<PendingOperationCard pendingOperation={makePendingAgentOperation({ ...destructive, previewFingerprint: 'preview-2', items: [secondItem] })} onRevise={vi.fn()} {...handlers} />))

    expect(tree.root.findAll((node: any) => node.type === 'ConfirmSheet')).toHaveLength(0)
    await TestRenderer.act(async () => { oldConfirm(); await Promise.resolve() })
    expect(handlers.onConfirmExecute).not.toHaveBeenCalled()
  })

  it('keeps confirmation open when the preview fingerprint is unchanged', () => {
    const destructive = { ...preview, items: preview.items.map((item) => ({ ...item, removesData: true })), riskClass: 'Destructive' as const, confirmationRequirement: 'FreshConfirmation' as const }
    const { tree, handlers } = renderCard(destructive, vi.fn())
    TestRenderer.act(() => press(tree, 'chat.operation.approve').props.onPress())
    TestRenderer.act(() => tree.update(<PendingOperationCard pendingOperation={makePendingAgentOperation({ ...destructive, items: [...destructive.items] })} onRevise={vi.fn()} {...handlers} />))
    expect(tree.root.findAll((node: any) => node.type === 'ConfirmSheet')).toHaveLength(1)
  })

  it('discards prepared step up when the preview changes', async () => {
    const highRisk = { ...preview, riskClass: 'High' as const, confirmationRequirement: 'StepUp' as const }
    const { tree, handlers } = renderCard(highRisk, vi.fn())
    handlers.onPrepareStepUp.mockResolvedValue({ ok: true, challengeId: 'challenge-1', confirmationToken: 'confirmation-1' })
    await TestRenderer.act(async () => { press(tree, 'chat.operation.stepUpAction').props.onPress(); await Promise.resolve() })
    expect(tree.root.findAllByType(TextInput).filter((node: any) => node.props.accessibilityLabel === 'stepUp.codeLabel')).toHaveLength(1)
    const oldVerify = tree.root.findAll((node: any) => node.props.prepared?.challengeId === 'challenge-1' && typeof node.props.onVerify === 'function')[0]?.props.onVerify

    TestRenderer.act(() => tree.update(<PendingOperationCard pendingOperation={makePendingAgentOperation({ ...highRisk, previewFingerprint: 'preview-2', items: [secondItem] })} onRevise={vi.fn()} {...handlers} />))

    expect(tree.root.findAllByType(TextInput).filter((node: any) => node.props.accessibilityLabel === 'stepUp.codeLabel')).toHaveLength(0)
    await oldVerify?.('pending-1', 'challenge-1', '123456', 'confirmation-1')
    expect(handlers.onVerifyStepUp).not.toHaveBeenCalled()
  })

  it('dismisses the native step-up sheet before removing it on preview replacement', async () => {
    sheetTestControls.defer(true)
    const highRisk = { ...preview, riskClass: 'High' as const, confirmationRequirement: 'StepUp' as const }
    const { tree, handlers } = renderCard(highRisk, vi.fn())
    handlers.onPrepareStepUp.mockResolvedValue({ ok: true, challengeId: 'challenge-1', confirmationToken: 'confirmation-1' })
    await TestRenderer.act(async () => { press(tree, 'chat.operation.stepUpAction').props.onPress(); await Promise.resolve() })

    TestRenderer.act(() => tree.update(<PendingOperationCard pendingOperation={makePendingAgentOperation({ ...highRisk, previewFingerprint: 'preview-2', items: [secondItem] })} onRevise={vi.fn()} {...handlers} />))

    expect(sheetTestControls.isDismissPending).toBe(true)
    expect(press(tree, 'common.cancel').props.disabled).toBe(true)
    expect(press(tree, 'stepUp.confirm').props.disabled).toBe(true)
    const dismiss = tree.root.find((node: any) => node.type === 'Pressable' && node.props.accessibilityLabel === 'attempt-dismiss')
    TestRenderer.act(() => dismiss.props.onPress())
    TestRenderer.act(() => sheetTestControls.completeDismissal())
    expect(tree.root.findAllByType(TextInput).filter((node: any) => node.props.accessibilityLabel === 'stepUp.codeLabel')).toHaveLength(0)
    expect(press(tree, 'chat.operation.stepUpAction').props.disabled).toBe(false)
    expect(handlers.onVerifyStepUp).not.toHaveBeenCalled()
  })

  it('removes the stale step-up sheet even when its native dismissal rejects', async () => {
    sheetTestControls.defer(true)
    const highRisk = { ...preview, riskClass: 'High' as const, confirmationRequirement: 'StepUp' as const }
    const { tree, handlers } = renderCard(highRisk, vi.fn())
    handlers.onPrepareStepUp.mockResolvedValue({ ok: true, challengeId: 'challenge-1', confirmationToken: 'confirmation-1' })
    await TestRenderer.act(async () => { press(tree, 'chat.operation.stepUpAction').props.onPress(); await Promise.resolve() })

    TestRenderer.act(() => tree.update(<PendingOperationCard pendingOperation={makePendingAgentOperation({ ...highRisk, previewFingerprint: 'preview-2', items: [secondItem] })} onRevise={vi.fn()} {...handlers} />))
    TestRenderer.act(() => sheetTestControls.rejectDismissal())

    expect(tree.root.findAllByType(TextInput).filter((node: any) => node.props.accessibilityLabel === 'stepUp.codeLabel')).toHaveLength(0)
    expect(press(tree, 'chat.operation.stepUpAction').props.disabled).toBe(false)
  })

  it('removes a stale editor even when its native dismissal rejects', async () => {
    const revise = vi.fn().mockResolvedValue({ ok: false, error: 'stale', stale: true })
    const { tree } = renderCard(preview, revise)
    TestRenderer.act(() => press(tree, 'chat.operation.edit').props.onPress())
    selectPreviewDate(tree, 'chat.operation.field.date', '2026-09-27')
    sheetTestControls.defer(true)
    await TestRenderer.act(async () => {
      press(tree, 'common.save').props.onPress()
      await Promise.resolve()
    })
    TestRenderer.act(() => sheetTestControls.rejectDismissal())

    expect(previewDateTrigger(tree, 'chat.operation.field.date')).toBeUndefined()
  })

  it('keeps a pending verification response from replacing the stale native dismissal', async () => {
    sheetTestControls.defer(true)
    const highRisk = { ...preview, riskClass: 'High' as const, confirmationRequirement: 'StepUp' as const }
    const { tree, handlers } = renderCard(highRisk, vi.fn())
    handlers.onPrepareStepUp.mockResolvedValue({ ok: true, challengeId: 'challenge-1', confirmationToken: 'confirmation-1' })
    let resolveVerification!: (result: unknown) => void
    handlers.onVerifyStepUp.mockImplementation(() => new Promise((resolve) => { resolveVerification = resolve }))
    await TestRenderer.act(async () => { press(tree, 'chat.operation.stepUpAction').props.onPress(); await Promise.resolve() })
    TestRenderer.act(() => tree.root.findByProps({ accessibilityLabel: 'stepUp.codeLabel' }).props.onChangeText('123456'))
    TestRenderer.act(() => press(tree, 'stepUp.confirm').props.onPress())
    expect(handlers.onVerifyStepUp).toHaveBeenCalledOnce()

    TestRenderer.act(() => tree.update(<PendingOperationCard pendingOperation={makePendingAgentOperation({ ...highRisk, previewFingerprint: 'preview-2', items: [secondItem] })} onRevise={vi.fn()} {...handlers} />))
    await TestRenderer.act(async () => { resolveVerification({ ok: true, response: { operation: { status: 'Succeeded' } } }); await Promise.resolve() })
    expect(sheetTestControls.isDismissPending).toBe(true)
    TestRenderer.act(() => sheetTestControls.completeDismissal())
    expect(tree.root.findAllByType(TextInput).filter((node: any) => node.props.accessibilityLabel === 'stepUp.codeLabel')).toHaveLength(0)
    expect(press(tree, 'chat.operation.stepUpAction').props.disabled).toBe(false)
  })

  it('keeps a draft when the editor switches to another item and back', () => {
    const { tree } = renderCard(preview, vi.fn())
    TestRenderer.act(() => press(tree, 'chat.operation.edit').props.onPress())
    selectPreviewDate(tree, 'chat.operation.field.date', '2026-09-30')
    TestRenderer.act(() => tree.root.findByProps({ accessibilityRole: 'radio', accessibilityLabel: 'Read' }).props.onPress())
    TestRenderer.act(() => tree.root.findByProps({ accessibilityRole: 'radio', accessibilityLabel: 'Run' }).props.onPress())
    expect(renderedText(previewDateTrigger(tree, 'chat.operation.field.date'))).toContain('09/30/2026')
    expect(tree.root.findAllByProps({ accessibilityLabel: 'common.search' })).toHaveLength(0)
  })

  function itemGroup(tree: ReactTestRenderer) {
    const groups = tree.root.findAll((node) => typeof node.type === 'string' && node.props.accessibilityRole === 'radiogroup' && node.props.accessibilityLabel === 'chat.operation.editTitle')
    expect(groups).toHaveLength(1)
    return groups[0]!
  }

  function itemRadios(group: ReactTestInstance) {
    return group.findAll((node) => typeof node.type === 'string' && node.props.accessibilityRole === 'radio')
  }

  it.each(['en', 'pt-BR'])('names the editable item group in %s', (locale) => {
    visibleLocale.actual = true
    visibleLocale.language = locale
    const { tree } = renderCard(preview, vi.fn())
    TestRenderer.act(() => press(tree, translateVisible('chat.operation.edit')).props.onPress())
    const groups = tree.root.findAll((node: ReactTestInstance) => typeof node.type === 'string' && node.props.accessibilityRole === 'radiogroup')
    expect(groups).toHaveLength(1)
    expect(groups[0].props.accessibilityLabel).toBe(translateVisible('chat.operation.editTitle'))
  })

  it('groups editable items and preserves checked selection on hardware focus entry', () => {
    __setTouchMode(false)
    const focused = vi.fn()
    __setFocusImpl(focused)
    const revise = vi.fn()
    const { tree } = renderCard(preview, revise, undefined, undefined, true)
    TestRenderer.act(() => press(tree, 'chat.operation.edit').props.onPress())
    const group = itemGroup(tree)
    const [run, read] = itemRadios(group)
    expect(run!.props.accessibilityState).toMatchObject({ checked: true })
    TestRenderer.act(() => focusHost(tree, read!))
    expect(run!.props.accessibilityState).toMatchObject({ checked: true })
    expect(read!.props.accessibilityState).toMatchObject({ checked: false })
    expect(focused).toHaveBeenCalledWith(expect.objectContaining({ accessibilityRole: 'radio', accessibilityLabel: 'Run' }))
    TestRenderer.act(() => focusHost(tree, run!))
    selectPreviewDate(tree, 'chat.operation.field.date', '2026-09-30')
    TestRenderer.act(() => focusHost(tree, read!))
    expect(read!.props.accessibilityState).toMatchObject({ checked: true })
    expect(run!.props.accessibilityState).toMatchObject({ checked: false })
    TestRenderer.act(run!.props.onPress)
    expect(renderedText(previewDateTrigger(tree, 'chat.operation.field.date'))).toContain('09/30/2026')
    expect(revise).not.toHaveBeenCalled()
    TestRenderer.act(() => press(tree, 'common.cancel').props.onPress())
    expect(tree.root.findAllByProps({ accessibilityRole: 'radiogroup' })).toHaveLength(0)
  })

  it('retains selection and valid hardware focus after filtering editable items', () => {
    __setTouchMode(false)
    const items = Array.from({ length: 9 }, (_, index) => ({ ...firstItem, itemId: `habit-${index}`, entityName: `Habit ${index}` }))
    const { tree } = renderCard({ ...preview, items, changeTargetCount: items.length }, vi.fn(), undefined, undefined, true)
    TestRenderer.act(() => press(tree, 'chat.operation.edit').props.onPress())
    const group = itemGroup(tree)
    const search = tree.root.findByProps({ accessibilityLabel: 'common.search' })
    TestRenderer.act(() => search.props.onChangeText('Habit 8'))
    const [last] = itemRadios(group)
    expect(itemRadios(group)).toHaveLength(1)
    TestRenderer.act(() => focusHost(tree, search))
    TestRenderer.act(() => focusHost(tree, last!))
    expect(last!.props.accessibilityState).toMatchObject({ checked: false })
    TestRenderer.act(last!.props.onPress)
    expect(last!.props.accessibilityState).toMatchObject({ checked: true })
    TestRenderer.act(() => search.props.onChangeText(''))
    expect(itemRadios(group)).toHaveLength(9)
    const first = itemRadios(group)[0]!
    TestRenderer.act(() => focusHost(tree, last!))
    TestRenderer.act(() => focusHost(tree, first))
    expect(first.props.accessibilityState).toMatchObject({ checked: true })
    TestRenderer.act(() => search.props.onChangeText('missing'))
    expect(itemRadios(group)).toHaveLength(0)
    TestRenderer.act(() => search.props.onChangeText(''))
    expect(itemRadios(group)[0]!.props.accessibilityState).toMatchObject({ checked: true })
  })

  it('keeps grouped items disabled with reasons while saving', async () => {
    let finishRevision!: (result: { ok: false; error: string }) => void
    const revise = vi.fn<RevisePendingOperation>(() => new Promise((resolve) => { finishRevision = resolve }))
    const { tree } = renderCard(preview, revise, undefined, undefined, true)
    TestRenderer.act(() => press(tree, 'chat.operation.edit').props.onPress())
    TestRenderer.act(() => tree.root.findByProps({ accessibilityRole: 'radio', accessibilityLabel: 'Read' }).props.onPress())
    selectPreviewDate(tree, 'chat.operation.field.date', '2026-09-30')
    TestRenderer.act(() => press(tree, 'common.save').props.onPress())
    expect(revise).toHaveBeenCalledWith('pending-1', {
      previewFingerprint: 'preview-1', items: [{ itemId: 'habit-1' }, { itemId: 'habit-2', edits: { date: '2026-09-30' } }],
    })
    const group = itemGroup(tree)
    const rows = itemRadios(group)
    expect(rows).toHaveLength(2)
    for (const row of rows) {
      expect(row.props.accessibilityState).toMatchObject({ disabled: true })
      expect(row.props.accessibilityLabel).toContain('blockFrame.status.acting')
      expect(row.props.focusable).toBe(true)
      TestRenderer.act(() => { (row.props.onPress as () => void)(); focusHost(tree, row) })
    }
    expect(rows[0]!.props.accessibilityState).toMatchObject({ checked: false })
    expect(rows[1]!.props.accessibilityState).toMatchObject({ checked: true })
    expect(press(tree, 'common.cancel').props.disabled).toBe(true)
    expect(previewDateTrigger(tree, 'chat.operation.field.date').props.disabled).toBe(true)
    await TestRenderer.act(async () => { finishRevision({ ok: false, error: 'invalid_revision' }); await Promise.resolve() })
    expect(itemRadios(group)[1]!.props.accessibilityState).toMatchObject({ checked: true })
    expect(itemRadios(group)[1]!.props.onPress).toBeTypeOf('function')
    expect(renderedText(previewDateTrigger(tree, 'chat.operation.field.date'))).toContain('09/30/2026')
  })

  it('shows one boolean editor label inside the switch and preserves its draft while saving', async () => {
    const booleanItem = { ...firstItem, fields: [{ ...firstItem.fields[0]!, field: 'reminder_enabled', valueType: 'boolean', newValue: 'true', proposedValue: true, isEditable: true }] }
    let finishRevision!: (result: PendingOperationRevisionResponse) => void
    const revise = vi.fn<RevisePendingOperation>(() => new Promise((resolve) => { finishRevision = resolve }))
    const { tree } = renderCard({ ...preview, items: [booleanItem], changeTargetCount: 1 }, revise)
    TestRenderer.act(() => press(tree, 'chat.operation.edit').props.onPress())
    const body = tree.root.findByProps({ testID: 'sheet-body-slot' }) as ReactTestInstance
    const label = 'chat.operation.field.reminder_enabled'
    expect(body.findAll((node: ReactTestInstance) => node.type === Text && (node.props.label ?? node.props.accessibilityLabel ?? node.props.children) === label)).toHaveLength(1)
    const control = body.findAll((node: ReactTestInstance) => node.type === Pressable)[0]!
    expect(control.props.accessibilityRole).toBe('switch')
    expect(control.props.accessibilityLabel).toBe(label)
    expect(control.findAll((node: ReactTestInstance) => node.type === Text && (node.props.label ?? node.props.accessibilityLabel ?? node.props.children) === label).length > 0).toBe(true)
    expect(control.props.accessibilityState).toMatchObject({ checked: true })
    TestRenderer.act(() => (control.props.onPress as () => void)())
    expect(control.props.accessibilityState).toMatchObject({ checked: false })
    TestRenderer.act(() => press(tree, 'common.save').props.onPress())
    expect(revise).toHaveBeenCalledWith('pending-1', {
      previewFingerprint: 'preview-1', items: [{ itemId: 'habit-1', edits: { reminder_enabled: false } }],
    })
    expect(control.props.disabled).toBe(true)
    await TestRenderer.act(async () => { finishRevision({ ok: false, error: 'invalid_revision' }); await Promise.resolve() })
    expect(control.props.disabled).toBe(false)
    expect(control.props.accessibilityState).toMatchObject({ checked: false })
  })

  it('uses theme foreground for every editor label and weekday chip', () => {
    const fields = [
      { ...firstItem.fields[0]!, field: 'reminder_enabled', valueType: 'boolean', newValue: 'true' },
      { ...firstItem.fields[0]!, field: 'days', valueType: 'text', newValue: 'Monday' },
    ]
    const { tree } = renderCard({ ...preview, items: [{ ...firstItem, fields }] }, vi.fn())
    TestRenderer.act(() => press(tree, 'chat.operation.edit').props.onPress())
    const body = tree.root.findByProps({ testID: 'sheet-body-slot' })
    const foreground = createTokensV2('purple', 'light').fg1
    for (const label of ['chat.operation.field.reminder_enabled', 'chat.operation.field.days']) {
      const text = body.findAllByType(Text).find((node: any) => (node.props.label ?? node.props.accessibilityLabel ?? node.props.children) === label)
      expect(text, label).toBeDefined()
      const color = StyleSheet.flatten(text?.props.style)?.color
      expect(color, label).toBe(label.endsWith('.days') ? foreground : createTokensV2('purple', 'dark').fg1)
    }
    expect(body.findAllByType(ScrollView)).toHaveLength(0)
  })

  it('toggles weekday chips inside their pill press fill and saves the chosen days', async () => {
    const revise = vi.fn().mockResolvedValue({ ok: false, error: 'invalid_revision' })
    const fields = [{ ...firstItem.fields[0]!, field: 'days', valueType: 'text', newValue: 'Monday' }]
    const { tree } = renderCard({ ...preview, items: [{ ...firstItem, fields }] }, revise)
    TestRenderer.act(() => press(tree, 'chat.operation.edit').props.onPress())
    const tokens = createTokensV2('purple', 'dark')
    const chip = (label: string) => tree.root.findAllByType(Pressable).find((node: ReactTestInstance) => node.props.accessibilityLabel === label)
    for (const label of ['dates.daysLong.monday', 'dates.daysLong.tuesday']) expect(controlStyle(chip(label)).height).toBeGreaterThanOrEqual(44)
    expect(chip('dates.daysLong.monday').props.accessibilityState).toMatchObject({ selected: true })
    expect(chip('dates.daysLong.tuesday').props.accessibilityState).toMatchObject({ selected: false })

    TestRenderer.act(() => chip('dates.daysLong.tuesday').props.onPress())
    TestRenderer.act(() => chip('dates.daysLong.monday').props.onPress())
    expect(chip('dates.daysLong.tuesday').props.accessibilityState).toMatchObject({ selected: true })
    expect(chip('dates.daysLong.monday').props.accessibilityState).toMatchObject({ selected: false })
    await TestRenderer.act(async () => {
      press(tree, 'common.save').props.onPress()
      await Promise.resolve()
    })
    expect(revise).toHaveBeenCalledWith('pending-1', {
      previewFingerprint: 'preview-1', items: [{ itemId: 'habit-1', edits: { days: ['Tuesday'] } }],
    })
  })

  it('paints the remove control press fill inside its round hit area', () => {
    const { tree } = renderCard(preview, vi.fn())
    const remove = tree.root.findAllByType(Pressable).find((node: any) => node.props.accessibilityLabel === 'chat.operation.remove Run')
    const tokens = createTokensV2('purple', 'dark')

    expect(pressableStyle(remove, true)).toMatchObject({ width: 48, height: 48, borderRadius: 999, overflow: 'hidden', backgroundColor: tokens.bgHover })
    expect(pressableStyle(remove, false).backgroundColor).toBe('transparent')
  })

  it('shows editor search only when more than eight items are available', () => {
    const items = Array.from({ length: 9 }, (_, index) => ({ ...firstItem, itemId: `habit-${index}`, entityName: `Habit ${index}` }))
    const { tree } = renderCard({ ...preview, items, changeTargetCount: items.length }, vi.fn())
    TestRenderer.act(() => press(tree, 'chat.operation.edit').props.onPress())
    expect(tree.root.findAllByType(TextInput).filter((node: any) => node.props.accessibilityLabel === 'common.search')).toHaveLength(1)
  })
  it('edits a complete typed checklist even when its display text is shortened', async () => {
    const checklist = [{ text: 'Pack shoes', is_checked: false }, { text: 'Pack water', is_checked: true }]
    const listItem = { ...firstItem, fields: [{ ...firstItem.fields[0]!, field: 'checklist_items',
      newValue: 'Pack shoes and more', proposedValue: checklist, isEditable: true }] }
    const revise = vi.fn().mockResolvedValue({ ok: true, result: { isSuccess: true, error: null,
      pendingOperationId: 'pending-1', cancelled: false,
      preview: { changes: [], changeTargetCount: 1, items: [listItem], previewFingerprint: 'preview-2' } } })
    const { tree } = renderCard({ ...preview, items: [listItem] }, revise)
    TestRenderer.act(() => press(tree, 'chat.operation.edit').props.onPress())
    TestRenderer.act(() => tree.root.findByProps({ accessibilityLabel: 'chat.operation.field.checklist_items 1' }).props.onChangeText('Pack a jacket'))
    await TestRenderer.act(async () => { press(tree, 'common.save').props.onPress(); await Promise.resolve() })
    expect(revise).toHaveBeenCalledWith('pending-1', {
      previewFingerprint: 'preview-1', items: [{ itemId: 'habit-1', edits: { checklist_items: [
        { text: 'Pack a jacket', is_checked: false }, { text: 'Pack water', is_checked: true },
      ] } }],
    })
  })

  it('hides editing when the server marks a field non-editable', () => {
    const locked = { ...firstItem, fields: [{ ...firstItem.fields[0]!, isEditable: false, proposedValue: '2026-09-26' }] }
    const { tree } = renderCard({ ...preview, items: [locked] }, vi.fn())
    expect(tree.root.findAllByProps({ accessibilityLabel: 'chat.operation.edit' })).toHaveLength(0)
  })

  it('edits numeric reminder offsets without changing their type', async () => {
    const listItem = { ...firstItem, fields: [{ ...firstItem.fields[0]!, field: 'reminder_times',
      proposedValue: [15, 30], isEditable: true }] }
    const revise = vi.fn().mockResolvedValue({ ok: false, error: 'invalid_revision' })
    const { tree } = renderCard({ ...preview, items: [listItem] }, revise)
    TestRenderer.act(() => press(tree, 'chat.operation.edit').props.onPress())
    const offset = tree.root.findByProps({ accessibilityLabel: 'chat.operation.field.reminder_times 1' })
    expect(offset.props.value).toBe('15')
    TestRenderer.act(() => offset.props.onChangeText('20'))
    await TestRenderer.act(async () => { press(tree, 'common.save').props.onPress(); await Promise.resolve() })
    expect(revise).toHaveBeenCalledWith('pending-1', {
      previewFingerprint: 'preview-1', items: [{ itemId: 'habit-1', edits: { reminder_times: [20, 30] } }],
    })
    expect(renderedText(tree.toJSON())).toContain('chat.operation.invalid')
  })

  it('edits due time through a localized TimeField and submits the wire value', async () => {
    const listItem = { ...firstItem, fields: [{ ...firstItem.fields[0]!, field: 'due_time',
      valueType: 'time', newValue: '19:30', proposedValue: '19:30', isEditable: true }] }
    const revise = vi.fn().mockResolvedValue({ ok: false, error: 'invalid_revision' })
    const { tree } = renderCard({ ...preview, items: [listItem] }, revise)
    TestRenderer.act(() => press(tree, 'chat.operation.edit').props.onPress())
    const dueTime = tree.root.findByProps({ accessibilityLabel: 'chat.operation.field.due_time' })
    expect(dueTime.props.value).toBe('7:30 pm')
    TestRenderer.act(() => dueTime.props.onChangeText('8:15 PM'))
    await TestRenderer.act(async () => { press(tree, 'common.save').props.onPress(); await Promise.resolve() })
    expect(revise).toHaveBeenCalledWith('pending-1', {
      previewFingerprint: 'preview-1', items: [{ itemId: 'habit-1', edits: { due_time: '20:15' } }],
    })
  })

  it('edits scheduled reminder rows and submits the complete typed list', async () => {
    const scheduled = [{ when: 'same_day', time: '08:00' }]
    const listItem = { ...firstItem, fields: [{ ...firstItem.fields[0]!, field: 'scheduled_reminders',
      newValue: 'One reminder', proposedValue: scheduled, isEditable: true }] }
    const revise = vi.fn().mockResolvedValue({ ok: false, error: 'invalid_revision' })
    const { tree } = renderCard({ ...preview, items: [listItem] }, revise)
    TestRenderer.act(() => press(tree, 'chat.operation.edit').props.onPress())
    const whenOf = () => (radioThePersonTaps(tree, 'chat.operation.list.dayBefore').props.accessibilityState.checked ? 'day_before' : 'same_day')
    expect(whenOf()).toBe('same_day')
    TestRenderer.act(() => radioThePersonTaps(tree, 'chat.operation.list.dayBefore').props.onPress())
    expect(whenOf()).toBe('day_before')
    TestRenderer.act(() => radioThePersonTaps(tree, 'chat.operation.list.sameDay').props.onPress())
    expect(whenOf()).toBe('same_day')
    TestRenderer.act(() => radioThePersonTaps(tree, 'chat.operation.list.dayBefore').props.onPress())
    expect(whenOf()).toBe('day_before')
    TestRenderer.act(() => tree.root.findByProps({ accessibilityLabel: 'chat.operation.field.scheduled_reminders 1: chat.operation.list.time' }).props.onChangeText('7:00 PM'))
    TestRenderer.act(() => press(tree, 'chat.operation.list.add').props.onPress())
    expect(tree.root.findAllByType(TextInput).filter((node: any) => node.props.accessibilityLabel === 'chat.operation.field.scheduled_reminders 2: chat.operation.list.time')).toHaveLength(1)
    TestRenderer.act(() => tree.root.findByProps({ accessibilityLabel: 'chat.operation.remove chat.operation.field.scheduled_reminders 2' }).props.onPress())
    expect(tree.root.findAllByType(TextInput).filter((node: any) => node.props.accessibilityLabel === 'chat.operation.field.scheduled_reminders 2: chat.operation.list.time')).toHaveLength(0)
    await TestRenderer.act(async () => { press(tree, 'common.save').props.onPress(); await Promise.resolve() })
    expect(revise).toHaveBeenCalledWith('pending-1', {
      previewFingerprint: 'preview-1', items: [{ itemId: 'habit-1', edits: {
        scheduled_reminders: [{ when: 'day_before', time: '19:00' }],
      } }],
    })
  })

  it('refreshes a stale preview and closes the old confirmation', async () => {
    const destructive = { ...preview, items: preview.items.map((item) => ({ ...item, removesData: true })), riskClass: 'Destructive' as const, confirmationRequirement: 'FreshConfirmation' as const }
    const revise = vi.fn().mockResolvedValue({ ok: false, error: 'stale_preview', stale: true })
    const refresh = vi.fn().mockResolvedValue({ ok: true, result: { isSuccess: true, error: null,
      pendingOperationId: 'pending-1', cancelled: false,
      preview: { changes: [], changeTargetCount: 1, items: [secondItem], previewFingerprint: 'preview-2' } } })
    const { tree, handlers } = renderCard(destructive, revise, refresh)
    TestRenderer.act(() => press(tree, 'chat.operation.approve').props.onPress())
    const oldConfirm = tree.root.findByType('ConfirmSheet').props.onConfirm
    await TestRenderer.act(async () => { tree.root.findByProps({ accessibilityLabel: 'chat.operation.remove Run' }).props.onPress(); await Promise.resolve() })
    expect(renderedText(tree.toJSON())).toContain('chat.operation.stale')
    await TestRenderer.act(async () => { oldConfirm(); await Promise.resolve() })
    expect(handlers.onConfirmExecute).not.toHaveBeenCalled()
    await TestRenderer.act(async () => { tree.root.findByProps({ accessibilityLabel: 'chat.operation.refresh' }).props.onPress(); await Promise.resolve() })
    expect(refresh).toHaveBeenCalledWith('pending-1')
    expect(renderedText(tree.toJSON())).toContain('Read')
    expect(tree.root.findAllByType('ConfirmSheet')).toHaveLength(0)
    await TestRenderer.act(async () => { oldConfirm(); await Promise.resolve() })
    expect(handlers.onConfirmExecute).not.toHaveBeenCalled()
  })

  it('requires a new confirmation after refresh returns the same fingerprint', async () => {
    const destructive = { ...preview, items: preview.items.map((item) => ({ ...item, removesData: true })), riskClass: 'Destructive' as const, confirmationRequirement: 'FreshConfirmation' as const }
    const revise = vi.fn().mockResolvedValue({ ok: false, error: 'stale_preview', stale: true })
    const refresh = vi.fn().mockResolvedValue({ ok: true, result: { isSuccess: true, error: null,
      pendingOperationId: 'pending-1', cancelled: false,
      preview: { changes: [], changeTargetCount: 2, items: [firstItem, secondItem].map((item) => ({ ...item, removesData: true })), previewFingerprint: 'preview-1' } } })
    const { tree, handlers } = renderCard(destructive, revise, refresh)
    TestRenderer.act(() => press(tree, 'chat.operation.approve').props.onPress())
    const oldConfirm = tree.root.findByType('ConfirmSheet').props.onConfirm
    await TestRenderer.act(async () => { tree.root.findByProps({ accessibilityLabel: 'chat.operation.remove Run' }).props.onPress(); await Promise.resolve() })
    await TestRenderer.act(async () => { tree.root.findByProps({ accessibilityLabel: 'chat.operation.refresh' }).props.onPress(); await Promise.resolve() })
    expect(refresh).toHaveBeenCalledWith('pending-1')
    expect(tree.root.findAllByType('ConfirmSheet')).toHaveLength(0)
    await TestRenderer.act(async () => { oldConfirm(); await Promise.resolve() })
    expect(handlers.onConfirmExecute).not.toHaveBeenCalled()
    TestRenderer.act(() => press(tree, 'chat.operation.approve').props.onPress())
    expect(tree.root.findAllByType('ConfirmSheet')).toHaveLength(1)
  })

  it('dismisses the native identity sheet when verification reports stale', async () => {
    sheetTestControls.defer(true)
    const highRisk = { ...preview, riskClass: 'High' as const, confirmationRequirement: 'StepUp' as const }
    const { tree, handlers } = renderCard(highRisk, vi.fn(), vi.fn())
    handlers.onPrepareStepUp.mockResolvedValue({ ok: true, challengeId: 'challenge-1', confirmationToken: 'confirmation-1' })
    handlers.onVerifyStepUp.mockResolvedValue({ ok: false, error: 'stale_preview', stale: true })
    await TestRenderer.act(async () => { press(tree, 'chat.operation.stepUpAction').props.onPress(); await Promise.resolve() })
    TestRenderer.act(() => tree.root.findByProps({ accessibilityLabel: 'stepUp.codeLabel' }).props.onChangeText('123456'))
    await TestRenderer.act(async () => { press(tree, 'stepUp.confirm').props.onPress(); await Promise.resolve() })
    expect(renderedText(tree.toJSON())).toContain('chat.operation.stale')
    expect(sheetTestControls.isDismissPending).toBe(true)
    TestRenderer.act(() => sheetTestControls.completeDismissal())
    expect(tree.root.findAllByType(TextInput).filter((node: any) => node.props.accessibilityLabel === 'stepUp.codeLabel')).toHaveLength(0)
  })

  it('discards prepared identity approval after refresh returns the same fingerprint', async () => {
    sheetTestControls.defer(true)
    const highRisk = { ...preview, riskClass: 'High' as const, confirmationRequirement: 'StepUp' as const }
    const revise = vi.fn().mockResolvedValue({ ok: false, error: 'stale_preview', stale: true })
    const refresh = vi.fn().mockResolvedValue({ ok: true, result: { isSuccess: true, error: null,
      pendingOperationId: 'pending-1', cancelled: false,
      preview: { changes: [], changeTargetCount: 2, items: [firstItem, secondItem], previewFingerprint: 'preview-1' } } })
    const { tree, handlers } = renderCard(highRisk, revise, refresh)
    handlers.onPrepareStepUp.mockResolvedValue({ ok: true, challengeId: 'challenge-1', confirmationToken: 'confirmation-1' })
    await TestRenderer.act(async () => { press(tree, 'chat.operation.stepUpAction').props.onPress(); await Promise.resolve() })
    const oldVerify = tree.root.findAll((node: any) => node.props.prepared?.challengeId === 'challenge-1' && typeof node.props.onVerify === 'function')[0]?.props.onVerify
    await TestRenderer.act(async () => { tree.root.findByProps({ accessibilityLabel: 'chat.operation.remove Run' }).props.onPress(); await Promise.resolve() })
    await TestRenderer.act(async () => { tree.root.findByProps({ accessibilityLabel: 'chat.operation.refresh' }).props.onPress(); await Promise.resolve() })
    expect(sheetTestControls.isDismissPending).toBe(true)
    TestRenderer.act(() => sheetTestControls.completeDismissal())
    expect(tree.root.findAllByType(TextInput).filter((node: any) => node.props.accessibilityLabel === 'stepUp.codeLabel')).toHaveLength(0)
    await oldVerify?.('pending-1', 'challenge-1', '123456', 'confirmation-1')
    expect(handlers.onVerifyStepUp).not.toHaveBeenCalled()
  })

  it('keeps approval blocked after refresh returns conflict', async () => {
    const revise = vi.fn().mockResolvedValue({ ok: false, error: 'stale_preview', stale: true })
    const refresh = vi.fn().mockResolvedValue({ ok: false, error: 'revision_conflict', stale: true })
    const { tree, handlers } = renderCard(preview, revise, refresh)
    await TestRenderer.act(async () => { tree.root.findByProps({ accessibilityLabel: 'chat.operation.remove Run' }).props.onPress(); await Promise.resolve() })
    await TestRenderer.act(async () => { tree.root.findByProps({ accessibilityLabel: 'chat.operation.refresh' }).props.onPress(); await Promise.resolve() })
    expect(renderedText(tree.toJSON())).toContain('chat.operation.staleUnavailable')
    expect(tree.root.findAllByProps({ accessibilityLabel: 'chat.operation.refresh' })).toHaveLength(0)
    expect(renderedText(tree.toJSON())).not.toContain('chat.operation.approve')
    expect(handlers.onConfirmExecute).not.toHaveBeenCalled()
  })

  it('offers refresh after approval finds a stale preview', async () => {
    const { tree, handlers } = renderCard(preview, vi.fn(), vi.fn())
    handlers.onConfirmExecute.mockResolvedValue({ ok: false, error: 'stale_preview', stale: true })
    await TestRenderer.act(async () => { press(tree, 'chat.operation.approve').props.onPress(); await Promise.resolve() })
    expect(tree.root.findAllByProps({ accessibilityLabel: 'chat.operation.refresh' }).length).toBeGreaterThan(0)
    expect(tree.root.findAllByProps({ accessibilityLabel: 'chat.operation.approve' })).toHaveLength(0)
  })

  it('hides risk and requires confirmation before a destructive operation', async () => {
    const { tree, handlers } = renderCard({ items: [{ ...firstItem, removesData: true }] })
    handlers.onConfirmExecute.mockResolvedValue({
      ok: true,
      response: { operation: { status: 'Succeeded' } },
    })

    expect(renderedText(tree.toJSON())).not.toContain('chat.operation.risk.destructive')
    expect(renderedText(tree.toJSON())).toContain('chat.operation.irreversible')
    TestRenderer.act(() => press(tree, 'chat.operation.approve').props.onPress())
    expect(handlers.onConfirmExecute).not.toHaveBeenCalled()
    await TestRenderer.act(async () => {
      tree.root.findByType('ConfirmSheet').props.onConfirm()
      await Promise.resolve()
    })
    expect(handlers.onConfirmExecute).toHaveBeenCalledWith('pending-1')
  })

  it('keeps the completed preview and opens its created habit', async () => {
    const onOpenTarget = vi.fn()
    const pendingOperation = makeHeldHabitMessage().pendingOperations![0]!
    const { tree, handlers } = renderCard(pendingOperation, vi.fn(), undefined, onOpenTarget)
    handlers.onConfirmExecute.mockResolvedValue({ ok: true, response: { operation: {
      operationId: 'operation-1', sourceName: 'CreateHabit', riskClass: 'Low',
      confirmationRequirement: 'None', status: 'Succeeded', targetId: 'habit-created', targetName: 'Beber água',
    } } })
    expect(renderedText(tree.toJSON())).toContain('Beber água')
    expect(tree.root.findAllByType(Pressable).filter((node: ReactTestInstance) => controlName(node).includes('chat.operation.edit')).length).toBeGreaterThan(0)
    expect(tree.root.findAllByType(Pressable).filter((node: ReactTestInstance) => controlName(node).includes('chat.operation.reject')).length).toBeGreaterThan(0)
    await TestRenderer.act(async () => { press(tree, 'chat.operation.approve').props.onPress(); await Promise.resolve() })
    expect(renderedText(tree.toJSON())).toContain('status.done')
    expect(tree.root.findAllByType(Pressable).filter((node: import('react-test-renderer').ReactTestInstance) =>
      node.props.accessibilityLabel === 'Open details: Beber água')).toHaveLength(1)
    TestRenderer.act(() => press(tree, 'chat.action.open').props.onPress())
    expect(onOpenTarget).toHaveBeenCalledWith('habit-created', 'CreateHabit')
  })

  it('shows an execution error and lets the same preview retry', async () => {
    const { tree, handlers } = renderCard(makeHeldHabitMessage().pendingOperations![0], vi.fn())
    handlers.onConfirmExecute.mockResolvedValueOnce({ ok: false, error: 'Could not save. Try again.' })
      .mockResolvedValueOnce({ ok: true, response: { operation: { status: 'Succeeded' } } })
    await TestRenderer.act(async () => { press(tree, 'chat.operation.approve').props.onPress(); await Promise.resolve() })
    expect(renderedText(tree.toJSON())).not.toContain('status.failed')
    expect(renderedText(tree.toJSON())).toContain('chat.operationFailed')
    await TestRenderer.act(async () => { press(tree, 'common.retry').props.onPress(); await Promise.resolve() })
    expect(renderedText(tree.toJSON())).toContain('status.done')
    expect(handlers.onConfirmExecute).toHaveBeenCalledTimes(2)
  })

  it('keeps a terminal operation failure in the preview with localized status', async () => {
    const { tree, handlers } = renderCard(makeHeldHabitMessage().pendingOperations![0], vi.fn())
    handlers.onConfirmExecute.mockResolvedValue({ ok: true, response: { operation: { status: 'Failed', summary: 'Habit could not be created.' } } })
    await TestRenderer.act(async () => { press(tree, 'chat.operation.approve').props.onPress(); await Promise.resolve() })
    expect(renderedText(tree.toJSON())).toContain('chat.operation.unavailableRecovery')
    expect(renderedText(tree.toJSON())).not.toContain('Habit could not be created.')
    expect(renderedText(tree.toJSON())).not.toContain('status.failed')
    expect(press(tree, 'common.retry')).toBeUndefined()
    expect(press(tree, 'chat.operation.approve')).toBeUndefined()
  })

  it('finishes a verified step up even when the native dismissal rejects', async () => {
    const { tree, handlers } = renderCard({ confirmationRequirement: 'StepUp', riskClass: 'High' })
    handlers.onPrepareStepUp.mockResolvedValue({ ok: true, challengeId: 'challenge-1', confirmationToken: 'confirmation-1' })
    handlers.onVerifyStepUp.mockResolvedValue({ ok: true, response: { operation: { status: 'Succeeded' } } })
    await TestRenderer.act(async () => { press(tree, 'chat.operation.stepUpAction').props.onPress(); await Promise.resolve() })
    TestRenderer.act(() => tree.root.findByProps({ accessibilityLabel: 'stepUp.codeLabel' }).props.onChangeText('123456'))
    sheetTestControls.defer(true)
    await TestRenderer.act(async () => { press(tree, 'stepUp.confirm').props.onPress(); await Promise.resolve() })
    TestRenderer.act(() => sheetTestControls.rejectDismissal())

    expect(renderedText(tree.toJSON())).toContain('status.done')
    expect(tree.root.findAllByType(TextInput).filter((node: any) => node.props.accessibilityLabel === 'stepUp.codeLabel')).toHaveLength(0)
  })

  it('hands step up to a sheet, verifies the code, and executes', async () => {
    const { tree, handlers } = renderCard({ confirmationRequirement: 'StepUp', riskClass: 'High' })
    handlers.onPrepareStepUp.mockResolvedValue({
      ok: true,
      challengeId: 'challenge-1',
      confirmationToken: 'confirmation-1',
    })
    handlers.onVerifyStepUp.mockResolvedValue({
      ok: true,
      response: { operation: { status: 'Succeeded' } },
    })

    expect(tree.root.findAll((node: any) => typeof node.props?.onChangeText === 'function')).toHaveLength(0)
    await TestRenderer.act(async () => {
      press(tree, 'chat.operation.stepUpAction').props.onPress()
      await Promise.resolve()
    })
    expect(handlers.onPrepareStepUp).toHaveBeenCalledWith('pending-1')
    const codeInput = tree.root.findByProps({ accessibilityLabel: 'stepUp.codeLabel' })
    TestRenderer.act(() => codeInput.props.onChangeText('123456'))
    await TestRenderer.act(async () => {
      press(tree, 'stepUp.confirm').props.onPress()
      await Promise.resolve()
    })
    expect(handlers.onVerifyStepUp).toHaveBeenCalledWith(
      'pending-1',
      'challenge-1',
      '123456',
      'confirmation-1',
    )
    expect(renderedText(tree.toJSON())).toContain('status.done')
  })

  it('rejects a legacy preview without executing', () => {
    const { tree, handlers } = renderCard()
    TestRenderer.act(() => press(tree, 'chat.operation.reject').props.onPress())

    expect(renderedText(tree.toJSON())).toContain('chat.operation.rejected')
    expect(handlers.onConfirmExecute).not.toHaveBeenCalled()
  })

  it.each([{ reason: 'invalid_offer', account: false }, { reason: 'plan_required:pro', account: true }])('does not mark a denied execution as done for $reason', async ({ reason, account }) => {
    const { tree, handlers } = renderCard({ riskClass: 'Low', confirmationRequirement: 'None' })
    handlers.onConfirmExecute.mockResolvedValue({
      ok: true,
      response: { operation: { status: 'Denied', policyReason: reason } },
    })
    await TestRenderer.act(async () => {
      press(tree, 'chat.operation.approve').props.onPress()
      await Promise.resolve()
    })

    expect(renderedText(tree.toJSON())).toContain(account ? 'chat.operation.status.Denied' : 'chat.operation.status.changeNotMade')
    expect(renderedText(tree.toJSON())).not.toContain('status.failed')
    expect(renderedText(tree.toJSON())).not.toContain('status.done')
  })
})

it('renames a proposed title inline, cancels with Escape and retains the full editor', async () => {
  const accessibilityFocus = vi.spyOn(AccessibilityInfo, 'sendAccessibilityEvent')
  const operation = makeCreateHabitsPreview(2)
  const revised = makeCreateHabitsPreview(2)
  revised.previewFingerprint = 'renamed-preview'
  revised.items![0]!.entityName = 'Read books'
  revised.items![0]!.fields[0]!.newValue = 'Read books'
  revised.items![0]!.fields[0]!.proposedValue = 'Read books'
  const revise = vi.fn().mockResolvedValue({ ok: true, result: { isSuccess: true, cancelled: false, pendingOperationId: operation.id, error: null, preview: revised } })
  const { tree, handlers } = renderCard(operation, revise)
  const title = () => tree.root.findAllByType(Pressable).find((node: ReactTestInstance) => node.props.accessibilityLabel === 'Habit 1')!
  expect(title().props.accessibilityState?.expanded).toBeUndefined()
  TestRenderer.act(() => title().props.onPress())
  let input = tree.root.findByType(TextInput)
  TestRenderer.act(() => input.props.onChangeText('Discard me'))
  TestRenderer.act(() => tree.root.findByProps({ testID: 'input-control' }).props.onKeyDown({ nativeEvent: { key: 'Escape' }, stopPropagation: vi.fn() }))
  expect(tree.root.findAllByType(TextInput)).toHaveLength(0)
  expect(revise).not.toHaveBeenCalled()
  expect.soft(accessibilityFocus).toHaveBeenCalledWith(expect.objectContaining({ __nativeTag: title().findAll((node: ReactTestInstance) => typeof node.props.__nativeTag === 'number')[0]!.props.__nativeTag }), 'focus')
  accessibilityFocus.mockClear()
  TestRenderer.act(() => title().props.onPress())
  input = tree.root.findByType(TextInput)
  expect(input.props.value).toBe('Habit 1')
  TestRenderer.act(() => input.props.onChangeText('Read books'))
  await TestRenderer.act(() => { input.props.onSubmitEditing(); input.props.onBlur() })
  expect(revise).toHaveBeenCalledExactlyOnceWith(operation.id, { previewFingerprint: 'create-preview', items: [{ itemId: '0', edits: { title: 'Read books' } }, { itemId: '1' }] })
  expect(renderedText(tree.root)).toContain('Read books')
  const renamed = tree.root.findAllByType(Pressable).find((node: ReactTestInstance) => node.props.accessibilityLabel === 'Read books')!
  expect.soft(accessibilityFocus).toHaveBeenCalledWith(expect.objectContaining({ __nativeTag: renamed.findAll((node: ReactTestInstance) => typeof node.props.__nativeTag === 'number')[0]!.props.__nativeTag }), 'focus')
  accessibilityFocus.mockRestore()
  expect(handlers.onConfirmExecute).not.toHaveBeenCalled()
  TestRenderer.act(() => press(tree, 'chat.operation.edit').props.onPress())
  expect(tree.root.findByType(TextInput).props.value).toBe('Read books')
})

it.each(['en', 'pt-BR'])('shows icons beside readable titles without chevrons or icon instructions in %s', locale => {
  visibleLocale.language = locale
  visibleLocale.actual = true
  const operation = makeCreateHabitsPreview(1)
  const item = operation.items![0]!
  item.fields.push({ ...item.fields[0]!, field: 'emoji', newValue: '🩺', proposedValue: '🩺' })
  const { tree } = renderCard(operation)
  expect(renderedText(tree.root)).toContain('🩺')
  expect(renderedText(tree.root)).toContain('Habit 1')
  const title = tree.root.findAllByType(Pressable).find((node: ReactTestInstance) => node.props.accessibilityLabel === 'Habit 1')!
  expect(title.props.accessibilityState.expanded).toBe(false)
  expect(title.findAll((node: ReactTestInstance) => String(node.type) === 'ChevronDown')).toHaveLength(0)
  expect(renderedText(tree.root)).not.toMatch(/Usar 🩺|Use 🩺/)
})

it('submits a title revision on blur and preserves a failed draft for retry', async () => {
  const operation = makeCreateHabitsPreview(1)
  const reviseTitle = vi.fn().mockResolvedValue({ ok: false, error: 'invalid_revision' })
  const { tree, handlers } = renderCard(operation, reviseTitle)
  TestRenderer.act(() => press(tree, 'Habit 1').props.onPress())
  const input = tree.root.findByType(TextInput)
  TestRenderer.act(() => input.props.onChangeText('Read books'))
  await TestRenderer.act(() => input.props.onBlur())
  expect(reviseTitle).toHaveBeenCalledExactlyOnceWith(operation.id, { previewFingerprint: 'create-preview', items: [{ itemId: '0', edits: { title: 'Read books' } }] })
  expect(tree.root.findByType(TextInput).props.value).toBe('Read books')
  const approve = () => press(tree, 'chat.operation.approveCount.createHabits')
  expect(renderedText(tree.root)).toContain('chat.operation.invalid')
  expect(approve().props.disabled).toBe(true)
  expect(handlers.onConfirmExecute).not.toHaveBeenCalled()
  TestRenderer.act(() => tree.root.findByType(TextInput).props.onChangeText('Habit 1'))
  expect(approve().props.disabled).toBe(false)
  TestRenderer.act(() => tree.root.findByType(TextInput).props.onChangeText('Read books'))
  expect(approve().props.disabled).toBe(true)
  const revised = makeCreateHabitsPreview(1)
  revised.previewFingerprint = 'accepted-title'
  revised.items![0]!.entityName = 'Read books'
  revised.items![0]!.fields[0]!.newValue = 'Read books'
  revised.items![0]!.fields[0]!.proposedValue = 'Read books'
  reviseTitle.mockResolvedValue({ ok: true, result: { isSuccess: true, cancelled: false, pendingOperationId: operation.id, error: null, preview: revised } })
  await TestRenderer.act(() => tree.root.findByType(TextInput).props.onSubmitEditing())
  expect(tree.root.findAllByType(TextInput)).toHaveLength(0)
  expect(approve().props.disabled).toBe(false)
})

it('discards an unmounted title draft after refreshing a stale rename with the same item id', async () => {
  const operation = makeCreateHabitsPreview(1)
  const refreshed = { ...makeCreateHabitsPreview(1), previewFingerprint: 'refreshed-preview' }
  const reviseTitle = vi.fn().mockResolvedValue({ ok: false, stale: true, error: 'stale_preview' })
  const refresh = vi.fn().mockResolvedValue({ ok: true, result: { isSuccess: true, cancelled: false, pendingOperationId: operation.id, error: null, preview: refreshed } })
  const { tree, handlers } = renderCard(operation, reviseTitle, refresh)
  handlers.onConfirmExecute.mockResolvedValue({ ok: true })
  TestRenderer.act(() => press(tree, 'Habit 1').props.onPress())
  const input = tree.root.findByType(TextInput)
  TestRenderer.act(() => input.props.onChangeText('Discarded draft'))
  await TestRenderer.act(() => input.props.onSubmitEditing())
  await TestRenderer.act(() => press(tree, 'chat.operation.refresh').props.onPress())
  expect(refresh).toHaveBeenCalledExactlyOnceWith(operation.id)
  expect(refreshed.items![0]!.itemId).toBe(operation.items![0]!.itemId)
  expect(tree.root.findAllByType(TextInput)).toHaveLength(0)
  expect(press(tree, 'Habit 1')).toBeDefined()
  const approve = press(tree, 'chat.operation.approveCount.createHabits')
  expect(approve.props.disabled).toBe(false)
  await TestRenderer.act(() => approve.props.onPress())
  expect(handlers.onConfirmExecute).toHaveBeenCalledWith(operation.id)
})

it('reveals full deletion names without opening the rename editor', () => {
  const operation = makeDeleteHabitsPreview(2)
  const names = ['Read every book about the places around the world before breakfast in the kitchen', 'Read every book about the places around the world before breakfast on the balcony']
  operation.items!.forEach((item, index) => { item.entityName = names[index]! })
  const { tree } = renderCard(operation)
  for (const name of names) {
    const control = () => tree.root.findAllByType(Pressable).find((node: ReactTestInstance) => node.props.accessibilityLabel === name)!
    TestRenderer.act(() => control().props.onPress())
    expect(control().props.accessibilityState.expanded).toBe(true)
    expect(renderedText(control())).toContain(name)
    expect(tree.root.findAllByType(TextInput)).toHaveLength(0)
    TestRenderer.act(() => control().props.onPress())
  }
})

describe('parent choice previews', () => {
  it.each(['en', 'pt-BR'])('requires only offered parents before approval in %s', async locale => {
    visibleLocale.actual = true
    visibleLocale.language = locale
    const revise = vi.fn().mockReturnValue(new Promise(() => {}))
    const operation = makeParentChoicePreview()
    const { tree, handlers } = renderCard(operation, revise)
    const groups = tree.root.findAll((node: ReactTestInstance) => node.type === ('View' as unknown) && node.props.accessibilityRole === 'radiogroup')
    expect(groups).toHaveLength(2)
    const radios = tree.root.findAll((node: ReactTestInstance) => node.type === ('Pressable' as unknown) && node.props.accessibilityRole === 'radio')
    expect(radios).toHaveLength(6)
    expect(press(tree, locale === 'en' ? 'Create 2 habits' : 'Criar 2 hábitos').props.disabled).toBe(true)
    expect(renderedText(tree.root)).toContain(locale === 'en' ? 'Choose where each item goes before approving.' : 'Escolha onde cada item fica antes de aprovar.')
    await TestRenderer.act(async () => { radios[0]!.props.onPress(); await Promise.resolve() })
    expect(revise).toHaveBeenCalledWith(operation.id, { previewFingerprint: operation.previewFingerprint, items: [
      { itemId: '0', edits: { parent_habit_id: '11111111-1111-1111-1111-111111111111' } }, { itemId: '1' },
    ] })
    expect(handlers.onConfirmExecute).not.toHaveBeenCalled()
  })
})

describe('parent choice revision', () => {
  const radios = (tree: ReactTestRenderer) => tree.root.findAll((node) => node.type === ('Pressable' as unknown) && node.props.accessibilityRole === 'radio')

  it.each(['11111111-1111-1111-1111-111111111111', null])('resolves every item through revision, including %s', async value => {
    const operation = makeParentChoicePreview()
    let accepted = operation
    const revise = vi.fn().mockImplementation((_id, request) => {
      const edit = request.items.find((item: { edits?: Record<string, unknown> }) => item.edits)
      accepted = resolveParentChoicePreview(accepted, edit.itemId, edit.edits.parent_habit_id)
      return Promise.resolve({ ok: true, result: { isSuccess: true, error: null, pendingOperationId: operation.id, preview: accepted, cancelled: false } })
    })
    const { tree, handlers } = renderCard(operation, revise)
    handlers.onConfirmExecute.mockResolvedValue({ ok: true })
    await TestRenderer.act(async () => { (radios(tree)[value === null ? 2 : 0]!.props.onPress as () => void)(); await Promise.resolve() })
    expect(radios(tree)).toHaveLength(3)
    expect(press(tree, 'chat.operation.approveCount').props.disabled).toBe(true)
    await TestRenderer.act(async () => { (radios(tree)[value === null ? 2 : 0]!.props.onPress as () => void)(); await Promise.resolve() })
    expect(radios(tree)).toHaveLength(0)
    expect(revise).toHaveBeenLastCalledWith(operation.id, { previewFingerprint: 'parent-choice-preview-0', items: [{ itemId: '0' }, { itemId: '1', edits: { parent_habit_id: value } }] })
    expect(press(tree, 'chat.operation.approveCount').props.disabled).toBe(false)
    await TestRenderer.act(async () => { press(tree, 'chat.operation.approveCount').props.onPress(); await Promise.resolve() })
    expect(handlers.onConfirmExecute).toHaveBeenCalledWith(operation.id)
  })

  it('shows a resolved parent name without choices', () => {
    const { tree } = renderCard(resolveParentChoicePreview(makeParentChoicePreview(1), '0', '11111111-1111-1111-1111-111111111111'), vi.fn())
    expect(radios(tree)).toHaveLength(0)
    expect(renderedText(tree.root)).toContain('Post Lunch')
    expect(press(tree, 'chat.operation.approveCount').props.disabled).toBe(false)
  })

  it('discards a late choice response after replacement', async () => {
    const operation = makeParentChoicePreview(1)
    const settled = vi.fn()
    let finish!: (response: PendingOperationRevisionResponse) => void
    const revise = vi.fn().mockReturnValue(new Promise<PendingOperationRevisionResponse>(resolve => { finish = resolve }))
    const { tree, handlers } = renderCard(operation, revise)
    const props = { ...handlers, onRevise: revise, onStateChange: settled }
    TestRenderer.act(() => { tree.update(<PendingOperationCard pendingOperation={operation} {...props} />) })
    await TestRenderer.act(async () => { (radios(tree)[0]!.props.onPress as () => void)(); await Promise.resolve() })
    const replacement = { ...makeParentChoicePreview(1), previewFingerprint: 'replacement' }
    replacement.items![0]!.fieldOptions![0]!.options = [{ value: null, label: 'No parent' }]
    TestRenderer.act(() => { tree.update(<PendingOperationCard pendingOperation={replacement} {...props} />) })
    await TestRenderer.act(async () => { finish({ ok: true, result: { isSuccess: true, error: null, pendingOperationId: operation.id, preview: { ...resolveParentChoicePreview(operation, '0', null), changes: [], changeTargetCount: 1 }, cancelled: false } }); await Promise.resolve() })
    expect(settled).not.toHaveBeenCalled()
    expect(radios(tree)).toHaveLength(1)
    expect(radios(tree)[0]!.props.accessibilityLabel).toBe('habits.moveParent.toRoot')
    expect(press(tree, 'chat.operation.approveCount').props.disabled).toBe(true)
  })

  it('retains unresolved options after a revision failure and replaces them on a new preview', async () => {
    const revise = vi.fn().mockResolvedValue({ ok: false, error: 'option_not_offered' })
    const { tree, handlers } = renderCard(makeParentChoicePreview(1), revise)
    await TestRenderer.act(async () => { (radios(tree)[0]!.props.onPress as () => void)(); await Promise.resolve() })
    expect(renderedText(tree.root)).toContain('chat.operation.invalid')
    expect(press(tree, 'chat.operation.approveCount').props.disabled).toBe(true)
    expect(radios(tree)).toHaveLength(3)
    const replacement = makeParentChoicePreview(1)
    replacement.previewFingerprint = 'replacement'
    replacement.items![0]!.fieldOptions![0]!.options = [{ value: null, label: 'No parent' }]
    TestRenderer.act(() => { tree.update(<PendingOperationCard pendingOperation={replacement} onRevise={revise} {...handlers} />) })
    expect(radios(tree)).toHaveLength(1)
    expect(radios(tree)[0]!.props.accessibilityLabel).toBe('habits.moveParent.toRoot')
    expect(press(tree, 'chat.operation.approveCount').props.disabled).toBe(true)
  })

  it('keeps older previews unchanged and permits rejection of an unresolved batch', async () => {
    const revise = vi.fn().mockResolvedValue({ ok: true, result: { isSuccess: true, error: null, pendingOperationId: null, preview: null, cancelled: true } })
    const { tree, handlers } = renderCard(makeCreateHabitsPreview(1), revise)
    expect(radios(tree)).toHaveLength(0)
    expect(press(tree, 'chat.operation.approveCount').props.disabled).toBe(false)
    TestRenderer.act(() => { tree.update(<PendingOperationCard pendingOperation={makeParentChoicePreview(1)} onRevise={revise} {...handlers} />) })
    await TestRenderer.act(async () => { press(tree, 'chat.operation.reject').props.onPress(); await Promise.resolve() })
    expect(revise).toHaveBeenCalledWith(expect.any(String), { previewFingerprint: 'parent-choice-preview', items: [] })
    expect(handlers.onConfirmExecute).not.toHaveBeenCalled()
  })
})

describe('parent choice keyboard focus', () => {
  const radios = (tree: ReactTestRenderer) => tree.root.findAll((node: ReactTestInstance) => node.type === ('Pressable' as unknown) && node.props.accessibilityRole === 'radio')
  it.each([2, 1, 0])('retains native focus through revision with continuation %i', async count => {
    __setTouchMode(false)
    const operation = makeParentChoicePreview(count || 1)
    let finish!: (response: PendingOperationRevisionResponse) => void
    const onRevise = vi.fn().mockReturnValue(new Promise<PendingOperationRevisionResponse>(resolve => { finish = resolve }))
    const { tree } = renderCard(operation, onRevise, undefined, undefined, true)
    const chosen = radios(tree)[0]!
    const chosenTag = chosen.props.__nativeTag as number
    TestRenderer.act(() => { __focusHost(chosenTag) })
    await TestRenderer.act(async () => { (chosen.props.onPress as () => void)(); await Promise.resolve() })
    expect.soft(__getFocusedNativeTag()).toBe(chosenTag)
    expect(onRevise).toHaveBeenCalledOnce()
    await TestRenderer.act(async () => { finish(count === 0 ? { ok: false, error: 'option_not_offered' } : { ok: true, result: { isSuccess: true, error: null, pendingOperationId: operation.id, preview: { ...resolveParentChoicePreview(operation, '0', '11111111-1111-1111-1111-111111111111'), changes: [], changeTargetCount: count || 1 }, cancelled: false } }); await Promise.resolve() })
    const destination = count === 2 ? radios(tree)[0]! : count === 0 ? radios(tree)[0]! : tree.root.findAll((node: ReactTestInstance) => node.type === ('Pressable' as unknown) && node.props.accessibilityRole === 'button' && controlName(node).includes('chat.operation.approveCount'))[0]!
    expect(__getFocusedNativeTag()).toBe(destination.props.__nativeTag)
  })
})

it('preserves native focus moved elsewhere during a parent revision', async () => {
  __setTouchMode(false)
  const operation = makeParentChoicePreview()
  let finish!: (response: PendingOperationRevisionResponse) => void
  const onRevise = vi.fn().mockReturnValue(new Promise<PendingOperationRevisionResponse>(resolve => { finish = resolve }))
  let tree!: ReactTestRenderer
  TestRenderer.act(() => { tree = TestRenderer.create(withFocusProvenance(<><Pressable accessibilityLabel="Elsewhere" /><PendingOperationCard pendingOperation={operation} onRevise={onRevise} onConfirmExecute={vi.fn()} onPrepareStepUp={vi.fn()} onVerifyStepUp={vi.fn()} /></>)) })
  const chosen = tree.root.findAll((node: ReactTestInstance) => node.type === ('Pressable' as unknown) && node.props.accessibilityRole === 'radio')[0]!
  TestRenderer.act(() => { __focusHost(chosen.props.__nativeTag as number) })
  await TestRenderer.act(async () => { (chosen.props.onPress as () => void)(); await Promise.resolve() })
  const elsewhere = tree.root.findAll((node: ReactTestInstance) => node.type === ('Pressable' as unknown) && node.props.accessibilityLabel === 'Elsewhere')[0]!
  TestRenderer.act(() => { __focusHost(elsewhere.props.__nativeTag as number) })
  await TestRenderer.act(async () => { finish({ ok: true, result: { isSuccess: true, error: null, pendingOperationId: operation.id, preview: { ...resolveParentChoicePreview(operation, '0', null), changes: [], changeTargetCount: 2 }, cancelled: false } }); await Promise.resolve() })
  expect(__getFocusedNativeTag()).toBe(elsewhere.props.__nativeTag)
})

it('edits an offered parent in Full Edit before saving the preview', async () => {
  const operation = makeParentChoicePreview(1)
  const onRevise = vi.fn().mockResolvedValue({ ok: false, error: 'invalid_revision' })
  const { tree } = renderCard(operation, onRevise)
  TestRenderer.act(() => { press(tree, 'chat.operation.edit').props.onPress() })
  const choices = tree.root.findAll((node: ReactTestInstance) => node.type === ('Pressable' as unknown) && node.props.accessibilityRole === 'radio')
  TestRenderer.act(() => { (choices.at(-1)!.props.onPress as () => void)() })
  expect(onRevise).not.toHaveBeenCalled()
  await TestRenderer.act(async () => { press(tree, 'common.save').props.onPress(); await Promise.resolve() })
  expect(onRevise).toHaveBeenCalledWith(operation.id, { previewFingerprint: operation.previewFingerprint, items: [{ itemId: '0', edits: { parent_habit_id: null } }] })
})


describe('placement preview (mobile)', () => {
  it('shows the placement recommendation and switches the retained batch in place', async () => {
    visibleLocale.actual = true
    const operation = makePlacementPreview()
    const next = { ...makePlacementPreview('new_parent'), previewFingerprint: 'placement-next' }
    const revisePlacement = vi.fn().mockResolvedValue({ ok: true, result: { isSuccess: true, error: null, pendingOperationId: operation.id, cancelled: false, preview: next } })
    const { tree } = renderCard(operation, revisePlacement)
    expect(renderedText(tree.toJSON())).toContain('You already keep 4 checklist items here.')
    const option = tree.root.findAll((node: ReactTestInstance) => node.type === Pressable && node.props.accessibilityRole === 'radio' && node.props.accessibilityLabel === 'New parent habit')[0]!
    await TestRenderer.act(async () => { option.props.onPress(); await Promise.resolve() })
    expect(revisePlacement).toHaveBeenCalledExactlyOnceWith(operation.id, {
      previewFingerprint: operation.previewFingerprint, items: [{ itemId: '0', placement: 'new_parent' }, { itemId: '1' }],
    })
    expect(tree.root.findAll((node: ReactTestInstance) => node.type === Pressable && node.props.accessibilityRole === 'radio' && node.props.accessibilityLabel === 'New parent habit')[0]!.props.accessibilityState.checked).toBe(true)
  })
})


describe('placement states (mobile)', () => {
  type PlacementRadio = ReactTestInstance & { props: { onPress: () => void; accessibilityState: { checked: boolean; disabled?: boolean } } }
  function radio(tree: ReactTestRenderer, label: string): PlacementRadio {
    return tree.root.findAll((node: ReactTestInstance) => node.type === Pressable
      && node.props.accessibilityRole === 'radio' && String(node.props.accessibilityLabel).startsWith(label))[0]! as PlacementRadio
  }

  beforeEach(() => { visibleLocale.actual = true })

  it.each(['en', 'pt-BR'])('switches through every placement and preserves the draft in %s', async (locale) => {
    visibleLocale.language = locale
    const operation = makePlacementPreview()
    const revisePlacement = vi.fn()
    const { tree, handlers } = renderCard(operation, revisePlacement)
    for (const value of ['sub_habit', 'new_parent', 'checklist_item'] as const) {
      const next = { ...makePlacementPreview(value), previewFingerprint: `placement-${value}` }
      revisePlacement.mockResolvedValue({ ok: true, result: { isSuccess: true, error: null, pendingOperationId: operation.id, cancelled: false, preview: next } })
      const label = translateVisible(`chat.placement.option.${value}`, { name: 'Morning routine' })
      await TestRenderer.act(async () => { radio(tree, label).props.onPress(); await Promise.resolve() })
      expect(radio(tree, label).props.accessibilityState.checked).toBe(true)
    }
    expect(revisePlacement.mock.calls.map((call) => call[1])).toEqual([
      { previewFingerprint: 'create-preview', items: [{ itemId: '0', placement: 'sub_habit' }, { itemId: '1' }] },
      { previewFingerprint: 'placement-sub_habit', items: [{ itemId: '0', placement: 'new_parent' }, { itemId: '1' }] },
      { previewFingerprint: 'placement-new_parent', items: [{ itemId: '0', placement: 'checklist_item' }, { itemId: '1' }] },
    ])
    const row = tree.root.findByProps({ testID: 'block-frame-item-0-pending-proposed' })
    expect(renderedText(row)).not.toContain('7:30 AM')
    expect(renderedText(tree.toJSON())).toContain((locale === 'en' ? en : ptBR).chat.placement.checklistNote)
    expect(renderedText(tree.toJSON())).toContain(locale === 'en' ? 'You already keep 4 checklist items here.' : 'Você já tem 4 itens no checklist aqui.')
    expect(handlers.onConfirmExecute).not.toHaveBeenCalled()
  })

  it('blocks parallel actions while switching and retries after an offline failure', async () => {
    let resolveSwitch!: (response: PendingOperationRevisionResponse) => void
    const revisePlacement = vi.fn().mockImplementationOnce(() => new Promise<PendingOperationRevisionResponse>((resolve) => { resolveSwitch = resolve }))
    const operation = makePlacementPreview()
    const { tree, handlers } = renderCard(operation, revisePlacement)
    TestRenderer.act(() => radio(tree, 'New parent habit').props.onPress())
    expect(press(tree, 'Create 2 habits').props.disabled).toBe(true)
    for (const label of ['New parent habit', 'Sub-habit in Morning routine', 'Checklist item in Morning routine']) expect(radio(tree, label).props.accessibilityState.disabled).toBe(true)
    TestRenderer.act(() => radio(tree, 'Sub-habit in Morning routine').props.onPress())
    expect(revisePlacement).toHaveBeenCalledTimes(1)
    await TestRenderer.act(async () => { resolveSwitch({ ok: false, error: 'Offline' }); await Promise.resolve() })
    expect(renderedText(tree.toJSON())).toContain(en.chat.operation.invalid)
    expect(radio(tree, 'Checklist item in Morning routine').props.accessibilityState.checked).toBe(true)
    const next = { ...makePlacementPreview('new_parent'), previewFingerprint: 'retried' }
    revisePlacement.mockResolvedValue({ ok: true, result: { isSuccess: true, error: null, pendingOperationId: operation.id, cancelled: false, preview: next } })
    await TestRenderer.act(async () => { radio(tree, 'New parent habit').props.onPress(); await Promise.resolve() })
    expect(radio(tree, 'New parent habit').props.accessibilityState.checked).toBe(true)
    expect(renderedText(tree.toJSON())).not.toContain(en.chat.operation.invalid)
    expect(handlers.onConfirmExecute).not.toHaveBeenCalled()
  })

  it('withholds approval when the preview expired and refresh cannot recover it', async () => {
    const revisePlacement = vi.fn().mockResolvedValue({ ok: false, error: 'pending_operation_not_found', stale: true })
    const refresh = vi.fn().mockResolvedValue({ ok: false, error: 'pending_operation_not_found', stale: true })
    const { tree, handlers } = renderCard(makePlacementPreview(), revisePlacement, refresh)
    await TestRenderer.act(async () => { radio(tree, 'New parent habit').props.onPress(); await Promise.resolve() })
    expect(renderedText(tree.toJSON())).toContain(en.chat.operation.stale)
    expect(press(tree, 'Create 2 habits')).toBeUndefined()
    await TestRenderer.act(async () => { press(tree, en.chat.operation.refresh).props.onPress(); await Promise.resolve() })
    expect(renderedText(tree.toJSON())).toContain(en.chat.operation.staleUnavailable)
    expect(press(tree, en.chat.operation.refresh)).toBeUndefined()
    expect(handlers.onConfirmExecute).not.toHaveBeenCalled()
  })

  it('keeps the selected placement when the person revises a field after switching', async () => {
    const operation = makePlacementPreview()
    const switched = { ...makePlacementPreview('new_parent'), previewFingerprint: 'switched' }
    const revisePlacement = vi.fn().mockResolvedValueOnce({ ok: true, result: { isSuccess: true, error: null, pendingOperationId: operation.id, cancelled: false, preview: switched } })
    const { tree } = renderCard(operation, revisePlacement)
    await TestRenderer.act(async () => { radio(tree, 'New parent habit').props.onPress(); await Promise.resolve() })
    const renamed = structuredClone(switched)
    renamed.previewFingerprint = 'renamed'
    renamed.items![0]!.fields[0]!.newValue = 'Read books'
    renamed.items![0]!.fields[0]!.proposedValue = 'Read books'
    revisePlacement.mockResolvedValueOnce({ ok: true, result: { isSuccess: true, error: null, pendingOperationId: operation.id, cancelled: false, preview: renamed } })
    TestRenderer.act(() => press(tree, en.chat.operation.edit).props.onPress())
    TestRenderer.act(() => tree.root.findByProps({ accessibilityLabel: en.chat.operation.field.title }).props.onChangeText('Read books'))
    await TestRenderer.act(async () => { press(tree, en.common.save).props.onPress(); await Promise.resolve() })
    expect(revisePlacement).toHaveBeenLastCalledWith(operation.id, {
      previewFingerprint: 'switched', items: [{ itemId: '0', edits: { title: 'Read books' } }, { itemId: '1' }],
    })
    expect(radio(tree, 'New parent habit').props.accessibilityState.checked).toBe(true)
    expect(tree.root.findAllByProps({ accessibilityLabel: en.chat.operation.field.title })).toHaveLength(0)
  })
})


it.each((['en', 'pt-BR'] as const).flatMap(locale => (['enabled', 'atTime', 'before', 'scheduled', 'disabled'] as const).map(reminder => ({ locale, reminder }))))('keeps the $reminder reminder and each time bound to its words in the create preview in $locale', ({ locale, reminder }) => {
  visibleLocale.actual = true
  visibleLocale.language = locale
  const operation = makeReminderHabitPreview(reminder)
  const { tree } = renderCard(operation)
  const meta = tree.root.findByProps({ testID: 'preview-item-meta' }).props.children as string
  const messages = locale === 'en' ? en : ptBR
  const expected = reminder === 'enabled' ? messages.chat.preview.summary.sendReminders
    : reminder === 'scheduled' ? translateVisible('chat.preview.summary.remindDayBefore', { time: '8:00 PM' })
    : translateVisible('chat.preview.summary.remindWhen', { when: reminder === 'before' ? messages.habits.form.reminder15min : messages.habits.form.reminderAtTime })
  const tokens = meta.replace(/\u00a0/g, ' ').split(' · ')
  expect.soft(tokens.filter(token => token === expected)).toHaveLength(reminder === 'disabled' ? 0 : 1)
  expect.soft(tokens).toHaveLength(reminder === 'disabled' ? 2 : 3)
  expect(meta).toContain(locale === 'en' ? 'at\u00a08:15\u00a0AM' : 'às\u00a08:15\u00a0AM')
  expect(meta).toContain(locale === 'en' ? 'Every day' : 'Todo dia')
  for (const run of meta.split(' ')) expect(run.split('\u00a0').length).toBeLessThanOrEqual(3)
  TestRenderer.act(() => tree.unmount())
})


describe('restart plan preview', () => {
  beforeEach(() => {
    visibleLocale.actual = true
    vi.useFakeTimers({ toFake: ['Date'] })
    vi.setSystemTime(new Date('2026-10-29T06:00:00Z'))
  })
  afterEach(() => { vi.useRealTimers(); visibleLocale.actual = false; visibleLocale.language = 'en' })

  it.each(['en', 'pt-BR'])('keeps a single unchanged date visible and rejects the complete restart in %s', async locale => {
    visibleLocale.language = locale
    const messages = locale === 'en' ? en : ptBR
    const operation = makeRestartPlanPreview()
    const onRevise = vi.fn().mockResolvedValue({ ok: true, result: { cancelled: true, preview: null } })
    const single = renderCard({ ...operation, items: operation.items!.slice(0, 1), changes: [], changeTargetCount: 1 }, onRevise)
    expect(renderedText(single.tree.toJSON())).toContain(messages.dates.today)
    TestRenderer.act(() => single.tree.unmount())
    const { tree, handlers } = renderCard(operation, onRevise)
    await TestRenderer.act(async () => { press(tree, messages.chat.operation.reject).props.onPress(); await Promise.resolve() })
    expect(onRevise).toHaveBeenCalledExactlyOnceWith(operation.id, { previewFingerprint: operation.previewFingerprint, items: [] })
    expect(renderedText(tree.toJSON())).toContain(translateVisible('chat.operation.rejected', { count: 5 }))
    for (const item of operation.items!) expect(renderedText(tree.toJSON())).not.toContain(item.entityName)
    expect(handlers.onConfirmExecute).not.toHaveBeenCalled()
  })

  it.each(['en', 'pt-BR'])('names the one habit that moves, and strikes out only its old day after an edit in %s', async locale => {
    visibleLocale.language = locale
    const messages = locale === 'en' ? en : ptBR
    const plan = makeRestartPlanPreview()
    const [item] = plan.items!.slice(2, 3)
    const operation = { ...plan, items: [item!], changes: [], changeTargetCount: 1 }
    const revised = { ...item!, fields: item!.fields.map(field => ({ ...field, newValue: '2026-10-30', proposedValue: '2026-10-30' })) }
    const onRevise = vi.fn().mockResolvedValue({ ok: true, result: { cancelled: false, preview: { ...operation, items: [revised], previewFingerprint: 'edited' } } })
    const { tree } = renderCard(operation, onRevise)
    const struck = () => tree.root.findAllByType(Text).filter((node: ReactTestInstance) => (StyleSheet.flatten(node.props.style as TextStyle) as TextStyle | undefined)?.textDecorationLine === 'line-through').map((node: ReactTestInstance) => renderedText(node))
    const old = locale === 'en' ? 'Mon, Oct 26' : 'Seg., 26 de out.'
    expect(renderedText(tree.toJSON())).toContain(item!.entityName)
    expect(struck()).toEqual([old])
    TestRenderer.act(() => press(tree, messages.chat.operation.edit).props.onPress())
    selectPreviewDate(tree, messages.chat.operation.field.due_date, '2026-10-30')
    await TestRenderer.act(async () => { press(tree, messages.common.save).props.onPress(); await Promise.resolve() })
    expect(tree.root.findAllByType(Text).map((node: ReactTestInstance) => renderedText(node))).toContain(messages.chat.operation.edited)
    expect(struck()).toEqual([old])
    TestRenderer.act(() => tree.unmount())
  })

  it.each(['en', 'pt-BR'])('renders each proposed date and preserves the batch when editing in %s', async locale => {
    visibleLocale.language = locale
    const messages = locale === 'en' ? en : ptBR
    const operation = makeRestartPlanPreview()
    const items = operation.items!
    const revised = items.map((item, index) => index === 0 ? { ...item, fields: item.fields.map(field => ({ ...field, newValue: '2026-10-30', proposedValue: '2026-10-30' })) } : item)
    const onRevise = vi.fn().mockResolvedValue({ ok: true, result: { cancelled: false, preview: { ...operation, items: revised, previewFingerprint: 'restart-edited' } } })
    const { tree, handlers } = renderCard(operation, onRevise)
    handlers.onConfirmExecute.mockResolvedValue({ ok: true, response: { operation: { status: 'Succeeded' } } })
    const expected = locale === 'en' ? ['Today', 'Today', 'Mon, Oct 26 → Today', 'Tue, Oct 27 → Tomorrow', 'Today → Wed, Nov 4'] : ['Hoje', 'Hoje', 'Seg., 26 de out. → Hoje', 'Ter., 27 de out. → Amanhã', 'Hoje → Qua., 4 de nov.']
    const summaries = () => items.map(item => tree.root.find((node: ReactTestInstance) => typeof node.props.testID === 'string' && node.props.testID.startsWith(`block-frame-item-${item.itemId}-`))).map(row => row.findAllByType(Text).map((node: ReactTestInstance) => renderedText(node)))
    const [first, second] = summaries()
    expect(first).toContain(expected[0])
    expect(second).not.toContain(expected[1])
    summaries().slice(2).forEach((texts, index) => expect(texts).toEqual(expect.arrayContaining(expected[index + 2]!.split(' → '))))
    TestRenderer.act(() => press(tree, messages.chat.operation.edit).props.onPress())
    selectPreviewDate(tree, messages.chat.operation.field.due_date, '2026-10-30')
    await TestRenderer.act(async () => { press(tree, messages.common.save).props.onPress(); await Promise.resolve() })
    expect(onRevise).toHaveBeenCalledWith(operation.id, {
      previewFingerprint: operation.previewFingerprint,
      items: items.map((item, index) => ({ itemId: item.itemId, ...(index === 0 ? { edits: { due_date: '2026-10-30' } } : {}) })),
    })
    const editedExpected = [`${messages.chat.operation.edited} · ${locale === 'en' ? 'Today → Fri, Oct 30' : 'Hoje → Sex., 30 de out.'}`, ...expected.slice(1)]
    summaries().forEach((texts, index) => expect(texts).toContain(editedExpected[index]))
    expect(handlers.onConfirmExecute).not.toHaveBeenCalled()
    await TestRenderer.act(async () => { press(tree, translateVisible('chat.operation.approveCount.rescheduleHabits', { count: 5 })).props.onPress(); await Promise.resolve() })
    expect(handlers.onConfirmExecute).toHaveBeenCalledExactlyOnceWith(operation.id)
  })
})


it.each(['en', 'pt-BR'])('shows the producer repeat reminder text in the preview in %s', (locale) => {
  visibleLocale.actual = true
  visibleLocale.language = locale
  const operation = makeReminderHabitPreview('enabled')
  const text = locale === 'en' ? 'Every 30 minutes; active 8:00 AM to 8:00 PM' : 'A cada 30 minutos; das 08:00 às 20:00'
  operation.items![0]!.fields.push({ entityId: 'habit', entityName: 'Water', field: 'repeat_reminder', oldValue: null, newValue: text, valueType: 'string', isEditable: false })
  const { tree } = renderCard(operation)
  expect((tree.root.findByProps({ testID: 'preview-item-meta' }).props.children as string).replace(/\u00a0/g, ' ')).toContain(text)
  TestRenderer.act(() => tree.unmount())
})


it.each(['en', 'pt-BR'])('labels editable goal progress visibly and accessibly in %s', async locale => {
  visibleLocale.actual = true
  visibleLocale.language = locale
  const messages = locale === 'en' ? en : ptBR
  const operation = { ...makePendingWriteSummaryOperation(pendingWriteSummaryCases.find(scenario => scenario.name === 'set goal progress')!),
    displayName: 'update_goal_progress', actionKey: 'updateGoalProgress', previewFingerprint: 'goal-preview' }
  const onRevise = vi.fn().mockResolvedValue({ ok: false, error: 'invalid_revision' })
  const { tree, handlers } = renderCard(operation, onRevise)
  TestRenderer.act(() => press(tree, messages.chat.operation.edit).props.onPress())
  const editor = tree.root.findAllByType(TextInput).find((node: ReactTestInstance) => node.props.accessibilityLabel === messages.goals.progress)
  expect(editor).toBeDefined()
  expect(tree.root.findAllByType(Text).some((node: ReactTestInstance) => renderedText(node) === messages.goals.progress)).toBe(true)
  expect(editor.props.value).toBe('100')
  TestRenderer.act(() => editor.props.onChangeText('110'))
  await TestRenderer.act(() => press(tree, messages.common.save).props.onPress())
  expect(onRevise).toHaveBeenCalledExactlyOnceWith(operation.id, {
    previewFingerprint: 'goal-preview', items: [{ itemId: operation.items![0]!.itemId, edits: { current_value: 110 } }],
  })
  expect(handlers.onConfirmExecute).not.toHaveBeenCalled()
  TestRenderer.act(() => tree.unmount())
})

describe('offered preview fields on Android', () => {
  beforeEach(() => { visibleLocale.actual = true; visibleLocale.language = 'en' })
  beforeEach(() => { vi.useFakeTimers({ toFake: ['Date'] }); vi.setSystemTime(new Date('2026-10-29T12:00:00Z')) })
  afterEach(() => { vi.useRealTimers() })
  it.each(['en', 'pt-BR'])('keeps a child reminder removed when saving the open Edit draft in %s', async locale => {
    visibleLocale.language = locale
    const messages = locale === 'en' ? en : ptBR
    const operation = makeOfferedChildPreview()
    const revised = makeOfferedChildPreview(0)
    const onRevise = vi.fn().mockResolvedValueOnce({ ok: true, result: { isSuccess: true, error: null,
      pendingOperationId: operation.id, cancelled: false, preview: { ...revised, previewFingerprint: 'preview-two' } } })
      .mockResolvedValue({ ok: false, error: 'network_error' })
    const { tree, handlers } = renderCard(operation, onRevise)
    await TestRenderer.act(() => press(tree, messages.chat.operation.edit).props.onPress())
    await TestRenderer.act(() => tree.root.findByProps({ accessibilityLabel: `${messages.chat.operation.field.title} 1` }).props.onChangeText('Read slowly'))
    const removals = tree.root.findAllByType(Pressable).filter((node: ReactTestInstance) => node.props.accessibilityLabel === `${messages.chat.operation.remove} ${messages.chat.operation.field.scheduled_reminders}`)
    expect(removals).toHaveLength(2)
    await TestRenderer.act(() => removals[0]!.props.onPress())
    expect(onRevise).toHaveBeenCalledExactlyOnceWith(operation.id, {
      previewFingerprint: 'preview-one', items: [{ itemId: '0', removeSuggestedFields: ['sub_habits/0/reminder_enabled', 'sub_habits/0/scheduled_reminders'] }],
    })
    await TestRenderer.act(() => press(tree, messages.common.save).props.onPress())
    expect(onRevise).toHaveBeenLastCalledWith(operation.id, {
      previewFingerprint: 'preview-two', items: [{ itemId: '0', edits: { sub_habits: [
        { title: 'Read slowly' }, { title: 'Stretch', reminder_enabled: true, scheduled_reminders: [{ time: '20:00', when: 'same_day' }] },
      ] } }],
    })
    expect(handlers.onConfirmExecute).not.toHaveBeenCalled()
    await TestRenderer.act(() => tree.unmount())
  })
  it.each(['en', 'pt-BR'])('shows the suggested task once and removes its reminder through Edit in %s', async locale => {
    vi.useFakeTimers({ toFake: ['Date'] })
    vi.setSystemTime(new Date('2026-10-29T12:00:00Z'))
    visibleLocale.language = locale
    const messages = locale === 'en' ? en : ptBR
    const operation = makeOfferedTaskPreview()
    const items = operation.items!.map(item => ({ ...item, fields: item.fields.filter(field => !['reminder_enabled', 'scheduled_reminders'].includes(field.field)) }))
    const onRevise = vi.fn().mockResolvedValue({ ok: true, result: { isSuccess: true, error: null, pendingOperationId: operation.id, cancelled: false,
      preview: { changes: items[0]!.fields, items, changeTargetCount: 1, previewFingerprint: 'preview-two' } } })
    const { tree, handlers } = renderCard(operation, onRevise)
    const summaries = tree.root.findAllByProps({ testID: 'preview-item-meta' }).filter((node: ReactTestInstance) => typeof node.type === 'string')
    expect(summaries).toHaveLength(1)
    expect(renderedText(tree.toJSON())).toContain(messages.habits.form.newTask)
    expect(renderedText(tree.toJSON())).not.toMatch(/True|False|\[\{|reminder_enabled|scheduled_reminders/)
    expect(renderedText(summaries[0])).toContain(locale === 'en' ? 'Thu, Dec 31' : 'Qui., 31 de dez.')
    expect(renderedText(summaries[0])).toContain('8:30 PM')
    expect(renderedText(summaries[0])).toContain(locale === 'en' ? 'Remind me the same day at 7:30 PM' : 'Lembrar no mesmo dia às 7:30 PM')
    await TestRenderer.act(() => press(tree, messages.chat.operation.edit).props.onPress())
    expect(tree.root.findAllByType(Pressable).filter((node: ReactTestInstance) => node.props.accessibilityLabel === `${messages.chat.operation.remove} ${messages.chat.operation.field.reminder_enabled}`)).toHaveLength(0)
    await TestRenderer.act(() => tree.root.findAllByType(Pressable).find((node: ReactTestInstance) => node.props.accessibilityLabel === `${messages.chat.operation.remove} ${messages.chat.operation.field.scheduled_reminders}`)!.props.onPress())
    expect(onRevise).toHaveBeenCalledExactlyOnceWith(operation.id, {
      previewFingerprint: 'preview-one', items: [{ itemId: '0', removeSuggestedFields: ['reminder_enabled', 'scheduled_reminders'] }],
    })
    expect(renderedText(tree.root.findAllByProps({ testID: 'preview-item-meta' })[0])).not.toContain('7:30')
    expect(handlers.onConfirmExecute).not.toHaveBeenCalled()
    await TestRenderer.act(() => tree.unmount())
    vi.useRealTimers()
  })
  it('retains the suggested reminder and its removal control after a failed revision', async () => {
    const operation = makeOfferedTaskPreview()
    const onRevise = vi.fn().mockResolvedValue({ ok: false, error: 'network_error' })
    const { tree, handlers } = renderCard(operation, onRevise)
    await TestRenderer.act(() => press(tree, en.chat.operation.edit).props.onPress())
    const removal = () => tree.root.findAllByType(Pressable).find((node: ReactTestInstance) => node.props.accessibilityLabel === 'Remove Scheduled reminders')!
    await TestRenderer.act(() => removal().props.onPress())
    expect(onRevise).toHaveBeenCalledOnce()
    expect(removal().props.disabled).toBe(false)
    expect(renderedText(tree.root.findAllByProps({ testID: 'preview-item-meta' })[0])).toContain('7:30')
    expect(handlers.onConfirmExecute).not.toHaveBeenCalled()
    await TestRenderer.act(() => tree.unmount())
  })
  it('clears optional active hours through their time controls before saving', async () => {
    const operation = makeOfferedPreview()
    const onRevise = vi.fn().mockResolvedValue({ ok: false, error: 'invalid_revision' })
    const { tree, handlers } = renderCard(operation, onRevise)
    for (const field of ['active_start', 'active_end'] as const) {
      if (field === 'active_start') await TestRenderer.act(() => press(tree, en.chat.operation.edit).props.onPress())
      await TestRenderer.act(() => tree.root.findByProps({ accessibilityLabel: en.chat.operation.field[field] }).props.onChangeText(''))
    }
    await TestRenderer.act(() => press(tree, en.common.save).props.onPress())
    expect(onRevise).toHaveBeenCalledWith(operation.id, { previewFingerprint: 'preview-one', items: [{ itemId: '0', edits: { repeat_reminder: { interval_minutes: 120 } } }] })
    expect(handlers.onConfirmExecute).not.toHaveBeenCalled()
    await TestRenderer.act(() => tree.unmount())
  })
  it('keeps a relative reminder numeric after clearing the input', async () => {
    const operation = makeOfferedPreview()
    const field = { ...operation.items![0]!.fields[2]!, field: 'relative_reminders', proposedValue: [{ minutes_before: 15 }] }
    operation.items![0]!.fields = [field]
    const onRevise = vi.fn().mockResolvedValue({ ok: false, error: 'invalid_revision' })
    const { tree, handlers } = renderCard(operation, onRevise)
    await TestRenderer.act(() => press(tree, en.chat.operation.edit).props.onPress())
    const input = () => tree.root.findAll((node: ReactTestInstance) => typeof node.type === 'string' && node.props.keyboardType === 'number-pad')[0]!
    await TestRenderer.act(() => input().props.onChangeText(''))
    expect(input()).toBeDefined()
    await TestRenderer.act(() => input().props.onChangeText('30'))
    await TestRenderer.act(() => press(tree, en.common.save).props.onPress())
    expect(onRevise).toHaveBeenCalledWith(operation.id, { previewFingerprint: 'preview-one', items: [{ itemId: '0', edits: { relative_reminders: [{ minutes_before: 30 }] } }] })
    expect(handlers.onConfirmExecute).not.toHaveBeenCalled()
    await TestRenderer.act(() => tree.unmount())
  })
  it('edits the typed repeat reminder without executing the operation', async () => {
    const operation = makeOfferedPreview()
    const onRevise = vi.fn().mockResolvedValue({ ok: true, result: { isSuccess: true, error: null, pendingOperationId: operation.id, cancelled: false, preview: { changes: operation.changes, items: operation.items, changeTargetCount: 1, previewFingerprint: 'preview-two' } } })
    const { tree, handlers } = renderCard(operation, onRevise)
    expect(renderedText(tree.toJSON())).toContain('Every 2 hours')
    await TestRenderer.act(() => press(tree, en.chat.operation.edit).props.onPress())
    await TestRenderer.act(() => tree.root.findByProps({ accessibilityLabel: en.chat.operation.field.interval_minutes }).props.onChangeText('180'))
    await TestRenderer.act(() => press(tree, en.common.save).props.onPress())
    expect(onRevise).toHaveBeenCalledWith(operation.id, { previewFingerprint: 'preview-one', items: [{ itemId: '0', edits: { repeat_reminder: { interval_minutes: 180, active_start: '08:00', active_end: '22:00' } } }] })
    expect(handlers.onConfirmExecute).not.toHaveBeenCalled()
    await TestRenderer.act(() => tree.unmount())
  })
  it('removes the full offered reminder group and preserves the requested title', async () => {
    const operation = makeOfferedPreview()
    const items = operation.items!.map(item => ({ ...item, fields: item.fields.filter(field => field.provenance !== 'suggested') }))
    const onRevise = vi.fn().mockResolvedValue({ ok: true, result: { isSuccess: true, error: null, pendingOperationId: operation.id, cancelled: false, preview: { changes: items[0]!.fields, items, changeTargetCount: 1, previewFingerprint: 'preview-two' } } })
    const { tree, handlers } = renderCard(operation, onRevise)
    await TestRenderer.act(() => press(tree, en.chat.operation.edit).props.onPress())
    await TestRenderer.act(() => tree.root.findAllByType(Pressable).find((node: ReactTestInstance) => node.props.accessibilityLabel === 'Remove Repeat reminder')!.props.onPress())
    expect(onRevise).toHaveBeenCalledExactlyOnceWith(operation.id, { previewFingerprint: 'preview-one', items: [{ itemId: '0', removeSuggestedFields: ['reminder_enabled', 'repeat_reminder'] }] })
    expect(renderedText(tree.toJSON())).not.toContain('Every 2 hours')
    expect(renderedText(tree.toJSON())).toContain('Water')
    expect(handlers.onConfirmExecute).not.toHaveBeenCalled()
    await TestRenderer.act(() => tree.unmount())
  })
})

describe('created API key', () => {
  it('shows the secret once with copy and never from the saved state', async () => {
    const onStateChange = vi.fn()
    const handlers = { onConfirmExecute: vi.fn(), onPrepareStepUp: vi.fn(), onVerifyStepUp: vi.fn() }
    handlers.onPrepareStepUp.mockResolvedValue({ ok: true, challengeId: 'challenge-1', confirmationToken: 'confirmation-1' })
    handlers.onVerifyStepUp.mockResolvedValue({ ok: true, response: makeCreateApiKeyExecutionResponse() })
    let tree: any
    TestRenderer.act(() => { tree = TestRenderer.create(<PendingOperationCard pendingOperation={makeCreateApiKeyPreview()} onStateChange={onStateChange} {...handlers} />) })
    await TestRenderer.act(async () => { press(tree, 'chat.operation.stepUpAction').props.onPress(); await Promise.resolve() })
    TestRenderer.act(() => tree.root.findByProps({ accessibilityLabel: 'stepUp.codeLabel' }).props.onChangeText('123456'))
    await TestRenderer.act(async () => { press(tree, 'stepUp.confirm').props.onPress(); await Promise.resolve() })

    expect(renderedText(tree.toJSON())).toContain(CREATED_API_KEY_SECRET)
    await TestRenderer.act(async () => { press(tree, 'orbitMcp.copy').props.onPress(); await Promise.resolve() })
    expect(Clipboard.setStringAsync).toHaveBeenCalledWith(CREATED_API_KEY_SECRET)
    const savedState = onStateChange.mock.calls.at(-1)?.[0]
    expect(JSON.stringify(savedState)).not.toContain(CREATED_API_KEY_SECRET)

    TestRenderer.act(() => tree.update(<PendingOperationCard key="restored" pendingOperation={makeCreateApiKeyPreview()} savedState={savedState} {...handlers} />))
    expect(renderedText(tree.toJSON())).toContain('status.done')
    expect(renderedText(tree.toJSON())).not.toContain(CREATED_API_KEY_SECRET)
    await TestRenderer.act(() => tree.unmount())
  })
})

it.each(['approve', 'reject'] as const)('blurs a focused composer input when pressing %s on the card', async (action) => {
  const operation = makePendingAgentOperation()
  const onRevise = vi.fn().mockResolvedValue({ ok: true, result: { isSuccess: true, error: null, pendingOperationId: operation.id, cancelled: true } })
  const onConfirmExecute = vi.fn().mockResolvedValue({ ok: true, response: { operation: { capabilityId: operation.capabilityId, sourceName: 'update_habit', status: 'Succeeded', targetId: 'h1', summary: 'Updated' } } })
  let tree!: ReactTestRenderer
  TestRenderer.act(() => {
    tree = TestRenderer.create(<>
      <TextInput accessibilityLabel="Composer" />
      <PendingOperationCard pendingOperation={operation} onRevise={onRevise} onConfirmExecute={onConfirmExecute} onPrepareStepUp={vi.fn()} onVerifyStepUp={vi.fn()} />
    </>)
  })
  const composer = tree.root.findAll((node: ReactTestInstance) => node.type === ('TextInput' as unknown) && node.props.accessibilityLabel === 'Composer')[0]!
  TestRenderer.act(() => { __focusHost(composer.props.__nativeTag as number) })
  expect(__getFocusedNativeTag()).toBe(composer.props.__nativeTag)
  const label = action === 'approve' ? 'chat.operation.approve' : 'chat.operation.reject'
  await TestRenderer.act(async () => { press(tree, label).props.onPress(); await Promise.resolve() })
  expect(__getFocusedNativeTag()).toBeNull()
  await TestRenderer.act(() => tree.unmount())
})
