import { restoreConversationPage } from '@orbit/shared/chat/conversation-restore'
import { COMPACT_FAILED_INDEXES, makeExecutedConversationPage, makeRevisedConversationPage, PROPOSED_HABIT_TITLE, REVISED_HABIT_ID, REVISED_HABIT_TITLE, storedOperationId, type StoredExecution } from '@orbit/shared/test-support/conversation-fixtures'
import { makeOfferedPreview, makeOfferedTaskPreview, makeOfferedChildPreview } from '@orbit/shared/test-support/ai-offer-fixtures'
import { makeDatedTaskPreview, makeRestartPlanPreview, makeTypedHabitsPreview, makeReminderHabitPreview, makeExistingHabitPreview, makeSuggestionBatchPreview, makePlacementPreview, makeCreateWithReusedChildPreview, reusedChildIconCases, childSchedulePreviewCases, makeChildSchedulePreview, makeOrganizedTasksPreview, makeEveningRoutinePreview, resolveParentChoicePreview, makeParentChoicePreview, makeBulkCreateExecutionResponse, makeCreateHabitsPreview, makeMixedHabitsPreview, makeDeleteHabitsPreview, makeSameTitlePreview, makeBulkUpdateHabitsPreview, makeBulkUpdateExecutionResponse, makeCreateApiKeyPreview, makeCreateApiKeyExecutionResponse, CREATED_API_KEY_SECRET, TICKET_TASK_DESCRIPTION, TICKET_TASK_TITLE } from '@orbit/shared/test-support/pending-operation-preview-fixtures'
import { formatLocaleDate } from '@orbit/shared/utils'
import { IntlMessageFormat } from 'intl-messageformat'
import { personalText } from '@/__tests__/support/personal-text'
import en from '@orbit/shared/i18n/en.json'
import ptBR from '@orbit/shared/i18n/pt-BR.json'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { act, fireEvent, render, screen, waitFor, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { makeHeldHabitMessage, makePendingAgentOperation, pendingWriteSummaryCases, makePendingWriteSummaryOperation, partialScheduleSummaryCases, makePartialScheduleSummaryOperation } from '@orbit/shared/test-support/chat-fixtures'
import type { PendingOperationExecutionResult, PendingOperationRevisionResponse, PendingOperationStepUpPreparationResult } from '@orbit/shared/hooks'
import { PendingOperationCard } from '@/components/chat/pending-operation-card'
import { sheetTestControls } from '../../support/sheet-double'

const capturedSheet = vi.hoisted(() => ({ onConfirm: undefined as (() => void) | undefined }))
const capturedVerification = vi.hoisted(() => ({ onVerify: undefined as ((id: string, challengeId: string, code: string, token: string) => Promise<unknown>) | undefined }))
const capturedCard = vi.hoisted(() => ({ isCurrent: undefined as (() => boolean) | undefined }))
const visibleLocale = vi.hoisted(() => ({ language: 'en', actual: false }))

function translateVisible(key: string, values?: Record<string, string | number>): string {
  const messages = visibleLocale.language === 'en' ? en : ptBR
  const message = key.split('.').reduce<unknown>((current, segment) => typeof current === 'object' && current !== null ? (current as Record<string, unknown>)[segment] : undefined, messages)
  return typeof message === 'string' ? new IntlMessageFormat(message, visibleLocale.language).format(values) as string : key
}

vi.mock('next-intl', () => ({ useLocale: () => visibleLocale.language, useTranslations: (namespace?: string) => (key: string, values?: Record<string, string | number>) => {
  if (visibleLocale.actual) return translateVisible(namespace ? `${namespace}.${key}` : key, values)
  if (key === 'chat.preview.diff') return `${values?.field}: from ${values?.old} to ${values?.new}`
  if (key === 'chat.preview.more') return `and ${values?.count} more`
  if (key === 'chat.action.openEntity') return `Open details: ${values?.name}`
  return key
} }))
vi.mock('@/hooks/use-pending-operation-card-state', async (importOriginal) => {
  const original = await importOriginal<typeof import('@/hooks/use-pending-operation-card-state')>()
  return {
    ...original,
    usePendingOperationCardState: (props: Parameters<typeof original.usePendingOperationCardState>[0]) => {
      const card = original.usePendingOperationCardState(props)
      capturedCard.isCurrent = card.isCurrent
      return card
    },
    usePendingOperationStepUpVerification: (props: Parameters<typeof original.usePendingOperationStepUpVerification>[0]) => {
      capturedVerification.onVerify = props.onVerify
      return original.usePendingOperationStepUpVerification(props)
    },
  }
})
vi.mock('@/components/ui/confirm-sheet', () => ({
  ConfirmSheet: ({ open, onConfirm, title, message, confirmLabel, destructive }: { open: boolean; onConfirm: () => void; title: string; message: string; confirmLabel: string; destructive: boolean }) =>
    open ? (capturedSheet.onConfirm = onConfirm, <div role="dialog" aria-label={title} data-destructive={destructive}><button type="button" onClick={onConfirm}>confirm-sheet</button><p>{message}</p><span>{confirmLabel}</span></div>) : null,
}))
vi.mock('@/components/ui/sheet', async () => await import('../../support/sheet-double'))
vi.mock('@/hooks/use-profile', () => ({ useProfile: () => ({ profile: { uses24HourClock: false, timeZone: 'Pacific/Honolulu' } }) }))
vi.mock('@/components/ui/otp-input', () => ({
  OtpInput: ({ label, value, onChange }: { label: string; value: string; onChange: (value: string) => void }) =>
    <input aria-label={label} value={value} onChange={(event) => onChange(event.target.value)} />,
}))

function previewDateTrigger(label: string) {
  return screen.getByRole('button', { name: new RegExp(`^${label},`) })
}

function selectPreviewDate(label: string, date: string) {
  fireEvent.click(previewDateTrigger(label))
  fireEvent.click(screen.getByRole('button', { name: formatLocaleDate(date, visibleLocale.language, { month: 'long', day: 'numeric', year: 'numeric' }) }))
}

const confirm = vi.fn()
const prepareStepUp = vi.fn()
const verifyStepUp = vi.fn()
const revise = vi.fn()
const firstItem = {
  itemId: 'habit-1', entityId: 'habit-1', entityName: 'Run', stateFingerprint: 'state-1',
  fields: [{ entityId: 'habit-1', entityName: 'Run', field: 'date', oldValue: null, newValue: '2026-09-26', valueType: 'date' }],
}
const secondItem = {
  itemId: 'habit-2', entityId: 'habit-2', entityName: 'Read', stateFingerprint: 'state-2',
  fields: [{ entityId: 'habit-2', entityName: 'Read', field: 'date', oldValue: null, newValue: '2026-09-26', valueType: 'date' }],
}
const preview = makePendingAgentOperation({
  riskClass: 'Low', confirmationRequirement: 'None', previewFingerprint: 'preview-1',
  items: [firstItem, secondItem], changeTargetCount: 2,
})

describe('PendingOperationCard', () => {
  it.each(['approved', 'edited', 'expired'] as const)('restores a revised %s outcome without the original values or removed item', outcome => {
    const message = restoreConversationPage(makeRevisedConversationPage(outcome))[1]!
    render(<PendingOperationCard pendingOperation={message.pendingOperations![0]!} savedState={message.pendingOperationStates![storedOperationId]} onRevise={revise} onConfirmExecute={confirm} onPrepareStepUp={prepareStepUp} onVerifyStepUp={verifyStepUp} />)
    expect(screen.getByText(outcome === 'edited' ? 'chat.operation.edited' : `chat.conversation.${outcome}`)).toBeInTheDocument()
    expect(screen.queryByText('Evening walk')).not.toBeInTheDocument()
    expect(screen.queryByText('Read')).not.toBeInTheDocument()
    expect(document.body.textContent).not.toContain('20:30')
    expect(screen.queryByRole('button')).not.toBeInTheDocument()
    expect(confirm).not.toHaveBeenCalled()
    expect(revise).not.toHaveBeenCalled()
  })

  it('rebuilds the done block after a cold restart from a stored execution', () => {
    visibleLocale.actual = true
    visibleLocale.language = 'pt-BR'
    const onOpenTarget = vi.fn()
    const message = restoreConversationPage(makeExecutedConversationPage('stored'))[1]!
    render(<PendingOperationCard pendingOperation={message.pendingOperations![0]!} savedState={message.pendingOperationStates![storedOperationId]} onOpenTarget={onOpenTarget} onRevise={revise} onConfirmExecute={confirm} onPrepareStepUp={prepareStepUp} onVerifyStepUp={verifyStepUp} />)
    expect(screen.queryByText(ptBR.chat.conversation.approved)).not.toBeInTheDocument()
    const row = screen.getByText(personalText(TICKET_TASK_TITLE)).closest('[data-status]')! as HTMLElement
    expect(row).toHaveAttribute('data-status', 'done')
    expect(within(row).getByText(ptBR.blockFrame.status.done)).toBeInTheDocument()
    expect(row).toHaveTextContent(TICKET_TASK_DESCRIPTION)
    expect(screen.queryByRole('button', { name: new RegExp(`^(Criar|${ptBR.chat.operation.edit}|Recusar|${ptBR.common.retry})`) })).not.toBeInTheDocument()
    fireEvent.click(within(row).getByRole('button', { name: translateVisible('chat.action.openEntity', { name: TICKET_TASK_TITLE }) }))
    expect(onOpenTarget).toHaveBeenCalledWith('00000000-0000-4000-8000-000000000020', 'CreateHabit')
    expect(confirm).not.toHaveBeenCalled()
  })

  it.each(['absent', 'truncated', 'truncatedFailure', 'failedWithoutPayload'] as const)('keeps the approved notice after a cold restart when the %s execution cannot report each item', execution => {
    const message = restoreConversationPage(makeExecutedConversationPage(execution))[1]!
    render(<PendingOperationCard pendingOperation={message.pendingOperations![0]!} savedState={message.pendingOperationStates![storedOperationId]} onRevise={revise} onConfirmExecute={confirm} onPrepareStepUp={prepareStepUp} onVerifyStepUp={verifyStepUp} />)
    expect(screen.getByText('chat.conversation.approved')).toBeInTheDocument()
    expect(screen.queryByText(personalText(TICKET_TASK_TITLE))).not.toBeInTheDocument()
    expect(screen.queryByText('blockFrame.status.done')).not.toBeInTheDocument()
    expect(screen.queryByRole('button', { name: 'common.retry' })).not.toBeInTheDocument()
  })

  function renderRestored(execution: StoredExecution, onOpenTarget = vi.fn(), previewRevised?: boolean | 'omitted') {
    const message = restoreConversationPage(makeExecutedConversationPage(execution, previewRevised))[1]!
    render(<PendingOperationCard pendingOperation={message.pendingOperations![0]!} savedState={message.pendingOperationStates![storedOperationId]} onOpenTarget={onOpenTarget} onRevise={revise} onConfirmExecute={confirm} onPrepareStepUp={prepareStepUp} onVerifyStepUp={verifyStepUp} />)
  }

  it('rebuilds the restored done block with the words the person approved after an edit', () => {
    visibleLocale.actual = true
    visibleLocale.language = 'pt-BR'
    const onOpenTarget = vi.fn()
    renderRestored('revised', onOpenTarget)
    expect(screen.queryByText(personalText(PROPOSED_HABIT_TITLE))).not.toBeInTheDocument()
    const row = screen.getByText(personalText(REVISED_HABIT_TITLE)).closest('[data-status]')! as HTMLElement
    expect(row).toHaveAttribute('data-status', 'done')
    expect(within(row).getByText(ptBR.blockFrame.status.done)).toBeInTheDocument()
    fireEvent.click(within(row).getByRole('button', { name: translateVisible('chat.action.openEntity', { name: REVISED_HABIT_TITLE }) }))
    expect(onOpenTarget).toHaveBeenCalledWith(REVISED_HABIT_ID, 'CreateHabit')
    expect(screen.queryByRole('button', { name: ptBR.chat.operation.edit })).not.toBeInTheDocument()
  })

  it('shows no pending copy on a restored done row whose revised preview kept only titles', () => {
    visibleLocale.actual = true
    visibleLocale.language = 'pt-BR'
    renderRestored('titleOnlyRevised')
    const row = screen.getByText(personalText(REVISED_HABIT_TITLE)).closest('[data-status]')! as HTMLElement
    expect(row).toHaveAttribute('data-status', 'done')
    expect(within(row).getByText(ptBR.blockFrame.status.done)).toBeInTheDocument()
    expect(screen.queryByText(ptBR.chat.operation.pending)).not.toBeInTheDocument()
  })

  it('rebuilds a restored approval that the API marked unedited from the proposed words', () => {
    renderRestored('proposedOnly', vi.fn(), false)
    expect(screen.getByText(personalText(PROPOSED_HABIT_TITLE)).closest('[data-status]')).toHaveAttribute('data-status', 'done')
  })

  it('rebuilds every row of a restored batch that the API marked unedited', () => {
    renderRestored('batch', vi.fn(), false)
    expect(document.querySelectorAll('[data-status="done"]')).toHaveLength(3)
    expect(screen.queryByText('chat.conversation.approved')).not.toBeInTheDocument()
  })

  it.each([['batchWithRemovedItem', true], ['batchWithRemovedItem', 'omitted'], ['proposedOnly', 'omitted']] as const)(
    'keeps the approved notice after a cold restart when the %s outcome does not prove that the rows on screen ran (PreviewRevised %s)', (execution, previewRevised) => {
      renderRestored(execution, vi.fn(), previewRevised)
      expect(screen.getByText('chat.conversation.approved')).toBeInTheDocument()
      expect(screen.queryByText(personalText(execution === 'proposedOnly' ? PROPOSED_HABIT_TITLE : 'Habit 1'))).not.toBeInTheDocument()
      expect(document.querySelector('[data-status="done"]')).toBeNull()
      expect(screen.queryByText('blockFrame.status.done')).not.toBeInTheDocument()
    })

  it('shows a restored bulk log as done when the unapplied habit already had the requested state', () => {
    visibleLocale.actual = true
    renderRestored('unchangedLog')
    expect(document.querySelectorAll('[data-status="done"]')).toHaveLength(2)
    expect(screen.queryByText(/changes were saved/)).not.toBeInTheDocument()
  })

  it('shows the partial notice for a restored bulk log that really missed a habit', () => {
    visibleLocale.actual = true
    renderRestored('partialLog')
    expect(document.querySelector('[data-status="done"]')).toBeNull()
    expect(screen.getByText('Only 1 of 2 changes were saved. Ask Orbit to try the rest.')).toBeInTheDocument()
  })

  it('shows each failed row of a restored compact batch', () => {
    visibleLocale.actual = true
    renderRestored('compact')
    expect(screen.queryByText(en.chat.conversation.approved)).not.toBeInTheDocument()
    const rows = document.querySelectorAll('[data-status]')
    expect([...rows].filter(row => row.getAttribute('data-status') === 'failed')).toHaveLength(COMPACT_FAILED_INDEXES.length)
    for (const index of COMPACT_FAILED_INDEXES) expect(screen.getByText(personalText(`Habit ${index + 1}`)).closest('[data-status]')).toHaveAttribute('data-status', 'failed')
    expect(screen.getByText(personalText('Habit 1')).closest('[data-status]')).toHaveAttribute('data-status', 'done')
    expect(screen.getByText(en.chat.operation.batchFailed)).toBeInTheDocument()
    expect(screen.queryByRole('button', { name: en.common.retry })).not.toBeInTheDocument()
  })

  it.each(['partialUpdate', 'partialEmojis'] as const)('does not show a restored %s execution as done', execution => {
    visibleLocale.actual = true
    renderRestored(execution)
    expect(document.querySelector('[data-status="done"]')).toBeNull()
    expect(screen.queryByText(en.blockFrame.status.done)).not.toBeInTheDocument()
    expect(screen.getByText('Only 2 of 3 changes were saved. Ask Orbit to try the rest.')).toBeInTheDocument()
  })

  it.each([['en', 'Save', 'Only 2 of 3 changes were saved. Ask Orbit to try the rest.'], ['pt-BR', 'Salvar', 'Só 2 de 3 alterações foram salvas. Peça ao Orbit para tentar as que faltam.']])('does not show a live partial bulk update as done in %s', async (locale, approve, notice) => {
    visibleLocale.actual = true
    visibleLocale.language = locale
    const messages = locale === 'en' ? en : ptBR
    confirm.mockResolvedValue({ ok: true, response: makeBulkUpdateExecutionResponse(2, 3) })
    render(<PendingOperationCard pendingOperation={makeBulkUpdateHabitsPreview()} onOpenTarget={vi.fn()} onRevise={revise} onConfirmExecute={confirm} onPrepareStepUp={prepareStepUp} onVerifyStepUp={verifyStepUp} />)
    fireEvent.click(screen.getByRole('button', { name: approve }))
    await waitFor(() => expect(screen.getByText(notice)).toBeInTheDocument())
    expect(document.querySelector('[data-status="done"]')).toBeNull()
    expect(screen.queryByText(messages.blockFrame.status.done)).not.toBeInTheDocument()
    expect(screen.queryByRole('button', { name: messages.chat.action.open })).not.toBeInTheDocument()
    expect(screen.queryByRole('button', { name: messages.common.retry })).not.toBeInTheDocument()
  })

  it('shows the same-title detail under a rename row and a delete row and no detail for a unique title', () => {
    visibleLocale.actual = true
    render(<PendingOperationCard pendingOperation={makeSameTitlePreview()} onRevise={revise} onConfirmExecute={confirm} onPrepareStepUp={prepareStepUp} onVerifyStepUp={verifyStepUp} />)
    const details = Array.from(document.querySelectorAll('[data-preview-item-detail]')).map(node => node.textContent)
    expect(details).toEqual(['Morning, 5 of 6', 'Evening, 6 of 6'])
    expect(screen.getByRole('button', { name: 'Agua' })).toBeInTheDocument()
    expect(screen.getAllByRole('button', { name: 'Water' })).toHaveLength(1)
    expect(screen.getByRole('button', { name: 'Stretch' }).querySelector('[data-preview-item-detail]')).toBeNull()
  })

  it('still shows a complete bulk update as done on the live card and after a restart', async () => {
    visibleLocale.actual = true
    confirm.mockResolvedValue({ ok: true, response: makeBulkUpdateExecutionResponse(3, 3) })
    const { unmount } = render(<PendingOperationCard pendingOperation={makeBulkUpdateHabitsPreview()} onRevise={revise} onConfirmExecute={confirm} onPrepareStepUp={prepareStepUp} onVerifyStepUp={verifyStepUp} />)
    fireEvent.click(screen.getByRole('button', { name: 'Save' }))
    await waitFor(() => expect(document.querySelectorAll('[data-status="done"]')).toHaveLength(3))
    unmount()
    renderRestored('completeUpdate')
    expect(document.querySelectorAll('[data-status="done"]')).toHaveLength(3)
    expect(screen.queryByText(/changes were saved/)).not.toBeInTheDocument()
  })

  it.each(['approved', 'edited', 'expired'] as const)('renders a restored %s preview read-only without an execution claim', recordedOutcome => {
    render(<PendingOperationCard pendingOperation={preview} savedState={{ recordedOutcome }} onRevise={revise} onConfirmExecute={confirm} onPrepareStepUp={prepareStepUp} onVerifyStepUp={verifyStepUp} />)
    expect(screen.getByText(recordedOutcome === 'edited' ? 'chat.operation.edited' : `chat.conversation.${recordedOutcome}`)).toBeInTheDocument()
    expect(screen.queryByRole('button', { name: /chat\.operation\.(approve|edit|reject|refresh)/ })).not.toBeInTheDocument()
    expect(confirm).not.toHaveBeenCalled()
    expect(revise).not.toHaveBeenCalled()
  })

  it.each(['en', 'pt-BR'])('revises a task date with the calendar before approval in %s', async locale => {
    visibleLocale.actual = true
    visibleLocale.language = locale
    const messages = locale === 'en' ? en : ptBR
    const operation = makeDatedTaskPreview()
    const revised = makeDatedTaskPreview('due_date', '2026-11-05')
    revised.previewFingerprint = 'date-revised'
    revise.mockResolvedValue({ ok: true, result: { cancelled: false, preview: revised } })
    confirm.mockResolvedValue({ ok: true, response: makeBulkCreateExecutionResponse(['Success']) })
    render(<PendingOperationCard pendingOperation={operation} onRevise={revise} onConfirmExecute={confirm} onPrepareStepUp={prepareStepUp} onVerifyStepUp={verifyStepUp} />)
    fireEvent.click(screen.getByRole('button', { name: messages.chat.preview.edit }))
    expect(previewDateTrigger(messages.chat.operation.field.due_date)).toHaveTextContent(formatLocaleDate('2026-11-04', locale))
    selectPreviewDate(messages.chat.operation.field.due_date, '2026-11-05')
    fireEvent.click(screen.getByRole('button', { name: messages.common.save }))
    await waitFor(() => expect(revise).toHaveBeenCalledExactlyOnceWith(operation.id, { previewFingerprint: operation.previewFingerprint, items: [{ itemId: '0', edits: { due_date: '2026-11-05' } }] }))
    await waitFor(() => expect(screen.queryByRole('dialog')).not.toBeInTheDocument())
    expect(confirm).not.toHaveBeenCalled()
    fireEvent.click(screen.getByRole('button', { name: messages.chat.preview.edit }))
    expect(previewDateTrigger(messages.chat.operation.field.due_date)).toHaveTextContent(formatLocaleDate('2026-11-05', locale))
    fireEvent.click(screen.getByRole('button', { name: messages.common.cancel }))
    fireEvent.click(screen.getByRole('button', { name: translateVisible('chat.operation.approveCount.createHabits', { count: 1 }) }))
    await waitFor(() => expect(confirm).toHaveBeenCalledExactlyOnceWith(operation.id))
  })

  it.each(['date', 'start_date', 'end_date', 'deadline'])('edits the typed %s date and only offers optional clears', async field => {
    visibleLocale.actual = true
    const operation = makeDatedTaskPreview(field)
    const label = field === 'start_date' ? en.habits.form.startDate : field === 'deadline' ? en.goals.form.deadline : translateVisible(`chat.operation.field.${field}`)
    revise.mockResolvedValue({ ok: false, error: 'invalid_revision' })
    render(<PendingOperationCard pendingOperation={operation} onRevise={revise} onConfirmExecute={confirm} onPrepareStepUp={prepareStepUp} onVerifyStepUp={verifyStepUp} />)
    fireEvent.click(screen.getByRole('button', { name: en.chat.preview.edit }))
    selectPreviewDate(label, '2026-11-05')
    const clear = screen.queryByRole('button', { name: field === 'end_date' ? en.habits.form.removeEndDate : en.goals.form.removeDeadline })
    if (field === 'end_date' || field === 'deadline') {
      fireEvent.click(clear!)
      expect(previewDateTrigger(label)).toHaveFocus()
    } else expect(clear).not.toBeInTheDocument()
    fireEvent.click(screen.getByRole('button', { name: en.common.save }))
    await waitFor(() => expect(revise).toHaveBeenCalledWith(operation.id, { previewFingerprint: operation.previewFingerprint, items: [{ itemId: '0', edits: { [field]: clear ? null : '2026-11-05' } }] }))
    expect((await screen.findAllByRole('alert')).every(alert => alert.textContent === en.chat.operation.invalid)).toBe(true)
  })

  it.each(['en', 'pt-BR'])('groups mixed preview items once in %s', locale => {
    visibleLocale.actual = true
    visibleLocale.language = locale
    const { container } = render(<PendingOperationCard pendingOperation={makeTypedHabitsPreview()} onRevise={revise} onConfirmExecute={confirm} onPrepareStepUp={prepareStepUp} onVerifyStepUp={verifyStepUp} />)
    const headings = screen.getAllByRole('heading', { level: 4 })
    expect(headings.map(heading => heading.textContent)).toEqual(locale === 'en' ? ['Tasks', 'Habits', 'Undated tasks'] : ['Tarefas', 'Hábitos', 'Tarefas sem data'])
    const readingOrder = Array.from(container.querySelectorAll('h4, button[aria-label^="Habit "]')).map(node => node.getAttribute('aria-label') ?? node.textContent)
    expect(readingOrder).toEqual(['Tasks', 'Habit 3', 'Habit 5', 'Habits', 'Habit 2', 'Habit 4', 'Undated tasks', 'Habit 1'].map(text => locale === 'en' ? text : ({ Tasks: 'Tarefas', Habits: 'Hábitos', 'Undated tasks': 'Tarefas sem data' }[text] ?? text)))
    expect(container.querySelectorAll('[data-conversation-block]')).toHaveLength(1)
    expect(screen.getAllByRole('button', { name: translateVisible('chat.operation.approveCount.createHabits', { count: 5 }) })).toHaveLength(1)
  })

  it.each(['approve', 'edit', 'reject'])('keeps %s on the whole grouped operation', async action => {
    visibleLocale.actual = true
    const operation = makeTypedHabitsPreview()
    confirm.mockResolvedValue({ ok: true, response: makeBulkCreateExecutionResponse(['Success', 'Success', 'Success', 'Success', 'Success']) })
    revise.mockResolvedValue({ ok: true, result: { cancelled: true, preview: null } })
    render(<PendingOperationCard pendingOperation={operation} onRevise={revise} onConfirmExecute={confirm} onPrepareStepUp={prepareStepUp} onVerifyStepUp={verifyStepUp} />)
    if (action === 'approve') {
      fireEvent.click(screen.getByRole('button', { name: 'Create 5 habits' }))
      await waitFor(() => expect(confirm).toHaveBeenCalledExactlyOnceWith(operation.id))
    } else if (action === 'reject') {
      fireEvent.click(screen.getByRole('button', { name: en.chat.preview.reject }))
      await waitFor(() => expect(revise).toHaveBeenCalledExactlyOnceWith(operation.id, { previewFingerprint: operation.previewFingerprint, items: [] }))
      expect(confirm).not.toHaveBeenCalled()
    } else {
      fireEvent.click(screen.getByRole('button', { name: en.chat.preview.edit }))
      expect(screen.getAllByRole('radio').map(radio => radio.getAttribute('aria-label'))).toEqual(operation.items!.map(item => item.entityName))
      expect(confirm).not.toHaveBeenCalled()
      expect(revise).not.toHaveBeenCalled()
    }
  })

  it('keeps reused item fields editable inside a mixed preview', async () => {
    visibleLocale.actual = true
    const operation = makeTypedHabitsPreview(['Task', 'Habit'])
    const existing = makeExistingHabitPreview().items![0]!
    operation.items![1] = { ...existing, habitType: 'Habit' }
    revise.mockResolvedValue({ ok: true, result: { cancelled: false, preview: operation } })
    render(<PendingOperationCard pendingOperation={operation} onRevise={revise} onConfirmExecute={confirm} onPrepareStepUp={prepareStepUp} onVerifyStepUp={verifyStepUp} />)
    expect(screen.getByText('Wed, Nov 4')).toBeInTheDocument()
    fireEvent.click(screen.getByRole('button', { name: en.chat.preview.edit }))
    fireEvent.click(screen.getByRole('radio', { name: 'Dentista' }))
    fireEvent.click(screen.getByRole('button', { name: `${en.chat.operation.field.due_date}, Date 11/04/2026` }))
    expect(screen.getByRole('button', { name: 'November 4, 2026' })).toHaveAttribute('aria-pressed', 'true')
    fireEvent.click(screen.getByRole('button', { name: 'November 5, 2026' }))
    fireEvent.click(screen.getByRole('button', { name: en.common.save }))
    await waitFor(() => expect(revise).toHaveBeenCalledWith(operation.id, {
      previewFingerprint: operation.previewFingerprint,
      items: [{ itemId: '0' }, { itemId: existing.itemId, edits: { due_date: '2026-11-05' } }],
    }))
  })

  it.each(['Task', 'Habit', 'General', undefined, null, 'Future'])('keeps a flat preview for type %s', habitType => {
    const { container } = render(<PendingOperationCard pendingOperation={makeTypedHabitsPreview([habitType, habitType])} onConfirmExecute={confirm} onPrepareStepUp={prepareStepUp} onVerifyStepUp={verifyStepUp} />)
    expect(screen.queryAllByRole('heading', { level: 4 })).toHaveLength(0)
    expect(Array.from(container.querySelectorAll('button[aria-label^="Habit "]')).map(node => node.getAttribute('aria-label'))).toEqual(['Habit 1', 'Habit 2'])
  })

  it.each(['updateHabit', 'skipHabit', 'rescheduleHabits', 'deleteHabit', 'logHabit'].flatMap(actionKey => [false, true].map(changesOnly => ({ actionKey, changesOnly }))))('shows the stored emoji for $actionKey with changesOnly=$changesOnly', ({ actionKey, changesOnly }) => {
    const { container } = render(<PendingOperationCard pendingOperation={makeExistingHabitPreview('🦷', actionKey, changesOnly)} onConfirmExecute={confirm} onPrepareStepUp={prepareStepUp} onVerifyStepUp={verifyStepUp} />)
    expect(container.textContent).toMatch(/🦷\s*Dentista/)
    expect(screen.queryByText('D')).not.toBeInTheDocument()
  })

  it.each([undefined, null, ''])('names its one item in the title with no letter tile when the stored emoji is %s', (emoji) => {
    render(<PendingOperationCard pendingOperation={makeExistingHabitPreview(emoji)} onConfirmExecute={confirm} onPrepareStepUp={prepareStepUp} onVerifyStepUp={verifyStepUp} />)
    expect(screen.getByText('Dentista')).toBeInTheDocument()
    expect(screen.queryByText('D')).not.toBeInTheDocument()
  })

  it.each((['none', 'habit_id', 'oldValue'] as const).flatMap(update => ['en', 'pt-BR'].map(locale => ({ update, locale }))))('describes suggestion batch creates and preserves $update updates in $locale', ({ update, locale }) => {
    visibleLocale.actual = true
    visibleLocale.language = locale
    const messages = locale === 'en' ? en : ptBR
    const operation = makeSuggestionBatchPreview(update)
    const expected = locale === 'en' ? 'Every day · Tue, Oct 27 · at 8:15 AM · Until 8:30 AM' : 'Todo dia · ter., 27 de out. · às 8:15 AM · Até 8:30 AM'
    render(<PendingOperationCard pendingOperation={operation} onConfirmExecute={confirm} onPrepareStepUp={prepareStepUp} onVerifyStepUp={verifyStepUp} />)
    expect(screen.getAllByText(expected)).toHaveLength(1)
    if (update === 'none') expect(screen.getByText(expected).tagName).toBe('STRONG')
    for (const outcome of [messages.chat.preview.summary.clearChecklist, messages.chat.preview.summary.stopReminders, messages.chat.preview.summary.clearReminders]) {
      if (update === 'none') expect(screen.queryByText(outcome, { exact: false })).not.toBeInTheDocument()
      else expect(screen.getByText(outcome, { exact: false })).toBeInTheDocument()
    }
  })

  it.each(['en', 'pt-BR'])('names nested reuse as one create in %s', (locale) => {
    visibleLocale.actual = true
    visibleLocale.language = locale
    const messages = locale === 'en' ? en : ptBR
    render(<PendingOperationCard pendingOperation={makeCreateWithReusedChildPreview()} onConfirmExecute={confirm} onPrepareStepUp={prepareStepUp} onVerifyStepUp={verifyStepUp} />)
    expect(screen.getByRole('heading', { name: locale === 'en' ? 'New parent habit' : 'Novo hábito principal' })).toBeInTheDocument()
    expect(screen.getByRole('button', { name: locale === 'en' ? 'Create 1 habit' : 'Criar 1 hábito' })).toBeInTheDocument()
    expect(screen.getByText(messages.habits.frequency.everyDay)).toBeInTheDocument()
  })

  it('lists no top-level outcome for the new habit that groups an existing habit', () => {
    visibleLocale.actual = true
    visibleLocale.language = 'en'
    render(<PendingOperationCard pendingOperation={makeCreateWithReusedChildPreview()} onConfirmExecute={confirm} onPrepareStepUp={prepareStepUp} onVerifyStepUp={verifyStepUp} />)
    expect(screen.queryByText(en.habits.moveParent.toRoot, { exact: false })).not.toBeInTheDocument()
  })

  it.each(reusedChildIconCases)('shows the child tiles from the preview with $name', ({ preview, icons }) => {
    render(<PendingOperationCard pendingOperation={preview()} onConfirmExecute={confirm} onPrepareStepUp={prepareStepUp} onVerifyStepUp={verifyStepUp} />)
    for (const [label, icon] of Object.entries(icons)) {
      const content = document.getElementById(screen.getByRole('button', { name: label }).getAttribute('aria-controls')!)
      const [first] = content!.children
      expect(first?.textContent).toBe(icon ?? label[0])
    }
  })

  it.each(['en', 'pt-BR'])('shows no create outcome on the unchanged existing child in %s', (locale) => {
    visibleLocale.actual = true
    visibleLocale.language = locale
    const messages = locale === 'en' ? en : ptBR
    const { container } = render(<PendingOperationCard pendingOperation={makeCreateWithReusedChildPreview()} onConfirmExecute={confirm} onPrepareStepUp={prepareStepUp} onVerifyStepUp={verifyStepUp} />)
    const rows = [...container.querySelectorAll('[data-depth]')]
    const row = (title: string) => rows.find((candidate) => candidate.textContent.includes(title))!
    expect(row('Drink a glass of water').querySelector('[data-preview-item-meta]')?.textContent).toBe(messages.chat.operation.source.createHabit)
    expect(row('Morning walk').querySelector('[data-preview-item-meta]')).toBeNull()
    expect(row('Morning walk').textContent).toBe('🚶Morning walk')
  })

  it.each(childSchedulePreviewCases.flatMap(scenario => ['en', 'pt-BR'].map(locale => ({ ...scenario, locale }))))('preserves the child $name schedule in $locale', (scenario) => {
    const { locale } = scenario
    visibleLocale.actual = true
    visibleLocale.language = locale
    const { container } = render(<PendingOperationCard pendingOperation={makeChildSchedulePreview(scenario.child)} onConfirmExecute={confirm} onPrepareStepUp={prepareStepUp} onVerifyStepUp={verifyStepUp} />)
    const row = container.querySelector('[data-depth]')!
    expect(row.textContent).toContain(scenario.child.title)
    expect(within(row as HTMLElement).getByText((locale === 'en' ? scenario.english.replace(/ · (\d{2}:\d{2})/g, ' · at $1') : scenario.portuguese.replace(/ · (\d{2}:\d{2})/g, ' · às $1')).replace('21:30', '9:30 PM').replace('23:00', '11:00 PM').replace('Oct 25, 2026 · at', 'Sun, Oct 25 · at').replace('25 de out. de 2026 · às', 'Dom., 25 de out. · às'))).toBeInTheDocument()
  })

  it.each(['en', 'pt-BR'])('shows every level of a group and only a quiet line for what stays in %s', (locale) => {
    visibleLocale.actual = true
    visibleLocale.language = locale
    const { container } = render(<PendingOperationCard pendingOperation={makeOrganizedTasksPreview()} onRevise={revise} onConfirmExecute={confirm} onPrepareStepUp={prepareStepUp} onVerifyStepUp={verifyStepUp} />)
    const depth = (title: string) => [...container.querySelectorAll('.cv-change')].find((row) => row.textContent.includes(title))!.getAttribute('data-depth')
    expect(['New home', 'Copy the keys', 'Kitchen', 'Pick the sink', 'Sign the contract', 'Fix the shoes', 'Buy the ticket'].map(depth)).toEqual([null, '1', '1', '2', '2', null, '1'])
    expect(container.textContent).toContain((locale === 'en' ? en : ptBR).chat.operation.staysInside)
  })

  it.each(['en', 'pt-BR'])('shows every evening routine child and revises child removal in %s', async (locale) => {
    visibleLocale.actual = true
    visibleLocale.language = locale
    const operation = makeEveningRoutinePreview(locale)
    const children = operation.items![0]!.fields.find((field) => field.field === 'sub_habits')!.proposedValue as { title: string }[]
    const revised = { ...operation, previewFingerprint: 'removed-child', items: operation.items!.map((item) => ({ ...item, fields: item.fields.map((field) => field.field === 'sub_habits' ? { ...field, proposedValue: children.slice(1), newValue: JSON.stringify(children.slice(1)) } : field) })) }
    revise.mockResolvedValue({ ok: true, result: { cancelled: false, preview: revised } })
    const { container } = render(<PendingOperationCard pendingOperation={operation} onRevise={revise} onConfirmExecute={confirm} onPrepareStepUp={prepareStepUp} onVerifyStepUp={verifyStepUp} />)
    expect(container.querySelectorAll('[data-depth]')).toHaveLength(3)
    expect(screen.getAllByText(`${(locale === 'en' ? en : ptBR).habits.frequency.everyDay} · ${locale === 'en' ? 'at' : 'às'} 9:30 PM`)).toHaveLength(3)
    expect(screen.getByText(`${(locale === 'en' ? en : ptBR).habits.frequency.everyDay} · ${locale === 'en' ? 'at' : 'às'} 11:00 PM`)).toBeInTheDocument()
    for (const child of children) expect(screen.getByText(personalText(child.title))).toBeInTheDocument()
    const messages = locale === 'en' ? en : ptBR
    expect(container.textContent).not.toContain(messages.chat.preview.summary.buildHabit)
    fireEvent.click(screen.getByRole('button', { name: `${messages.chat.operation.remove} ${children[0]!.title}` }))
    await waitFor(() => expect(revise).toHaveBeenCalledWith(operation.id, {
      previewFingerprint: operation.previewFingerprint,
      items: [{ itemId: '0', edits: { sub_habits: children.slice(1) } }],
    }))
    await waitFor(() => expect(container.querySelectorAll('[data-depth]')).toHaveLength(2))
    expect(screen.queryByText(personalText(children[0]!.title))).not.toBeInTheDocument()
    expect(confirm).not.toHaveBeenCalled()
  })

  it('retains all children after a failed removal and blocks actions while revising', async () => {
    visibleLocale.actual = true
    const operation = makeEveningRoutinePreview()
    let complete!: (response: { ok: false; error: string }) => void
    revise.mockReturnValue(new Promise((resolve) => { complete = resolve }))
    const { container } = render(<PendingOperationCard pendingOperation={operation} onRevise={revise} onConfirmExecute={confirm} onPrepareStepUp={prepareStepUp} onVerifyStepUp={verifyStepUp} />)
    fireEvent.click(screen.getByRole('button', { name: 'Remove Read for 20 minutes' }))
    expect(screen.getByRole('button', { name: 'Remove Lights out' })).toBeDisabled()
    expect(screen.getByRole('button', { name: 'Create 1 habit' })).toBeDisabled()
    complete({ ok: false, error: 'network_error' })
    await waitFor(() => expect(screen.getByRole('button', { name: 'Remove Lights out' })).toBeEnabled())
    expect(container.querySelectorAll('[data-depth]')).toHaveLength(3)
    expect(screen.getByText(personalText('Read for 20 minutes'))).toBeInTheDocument()
    expect(confirm).not.toHaveBeenCalled()
  })

  it.each([1, 3].flatMap(count => ['en', 'pt-BR'].map(locale => ({ count, locale }))))('names a create-only preview with $count habits in $locale', ({ count, locale }) => {
    visibleLocale.actual = true
    visibleLocale.language = locale
    render(<PendingOperationCard pendingOperation={makeCreateHabitsPreview(count)} onConfirmExecute={confirm} onPrepareStepUp={prepareStepUp} onVerifyStepUp={verifyStepUp} />)
    expect(screen.getByRole('heading', { name: locale === 'en' ? count === 1 ? 'New habit' : `${count} new habits` : count === 1 ? 'Novo hábito' : `${count} novos hábitos` })).toBeInTheDocument()
    expect(screen.queryByText((locale === 'en' ? en : ptBR).chat.pendingOp.capability['habits-bulk-write'])).not.toBeInTheDocument()
  })

  it.each([0, null, undefined].flatMap(count => ['en', 'pt-BR'].map(locale => ({ count, locale }))))('renders a zero-target preview as a notice without approval with count $count in $locale', ({ count, locale }) => {
    visibleLocale.actual = true
    visibleLocale.language = locale
    render(<PendingOperationCard pendingOperation={{ ...makeCreateHabitsPreview(0), changeTargetCount: count }} onConfirmExecute={confirm} onPrepareStepUp={prepareStepUp} onVerifyStepUp={verifyStepUp} />)
    expect(screen.queryByRole('button')).not.toBeInTheDocument()
    expect(screen.queryByText('0')).not.toBeInTheDocument()
    expect(screen.getByRole('status')).toHaveTextContent((locale === 'en' ? en : ptBR).chat.operation.empty)
    expect(confirm).not.toHaveBeenCalled()
  })

  it.each(['done', 'failed'] as const)('keeps an empty operation settled as %s with its recovery', async status => {
    const operation = { ...makeCreateHabitsPreview(0), changeTargetCount: null, changes: [] }
    render(<PendingOperationCard pendingOperation={operation} savedState={{ status, canRetry: status === 'failed' }} onConfirmExecute={confirm} onPrepareStepUp={prepareStepUp} onVerifyStepUp={verifyStepUp} />)
    expect(screen.queryByText('chat.operation.empty')).not.toBeInTheDocument()
    if (status === 'done') {
      expect(screen.getByText('status.done')).toBeInTheDocument()
      expect(screen.queryByRole('button', { name: 'common.retry' })).not.toBeInTheDocument()
    } else {
      expect(screen.getByText('chat.operationFailed')).toBeInTheDocument()
      confirm.mockReturnValue(new Promise(() => {}))
      fireEvent.click(screen.getByRole('button', { name: 'common.retry' }))
      await waitFor(() => expect(confirm).toHaveBeenCalledWith(operation.id))
    }
  })

  it.each([null, undefined])('keeps plain confirmation when the producer has no item preview: %s', items => {
    const operation = { ...makeCreateHabitsPreview(1), items, changes: null, changeTargetCount: null }
    render(<PendingOperationCard pendingOperation={operation} onConfirmExecute={confirm} onPrepareStepUp={prepareStepUp} onVerifyStepUp={verifyStepUp} />)
    expect(screen.getByRole('button', { name: /chat.operation.approveCount/ })).toBeInTheDocument()
  })

  it('disables every preview action and announces busy during deletion', async () => {
    confirm.mockReturnValue(new Promise(() => {}))
    const { container } = render(<PendingOperationCard pendingOperation={makeDeleteHabitsPreview(10)} onRevise={revise} onConfirmExecute={confirm} onPrepareStepUp={prepareStepUp} onVerifyStepUp={verifyStepUp} />)
    fireEvent.click(container.querySelector('button[data-variant="primary"]')!)
    fireEvent.click(screen.getByRole('button', { name: 'confirm-sheet' }))
    await waitFor(() => expect(screen.getAllByText('status.acting')).toHaveLength(1))
    for (const button of container.querySelectorAll('[data-action-row] button, button[aria-label^="chat.operation.remove"]')) expect(button).toBeDisabled()
    expect(container.querySelector('[data-state="acting"]')).toHaveAttribute('aria-busy', 'true')
    expect(confirm).toHaveBeenCalledOnce()
  })

  it('clears a failed removal on stale approval before reporting an actual refresh failure', async () => {
    confirm.mockResolvedValue({ ok: false, stale: true, error: 'stale_preview' })
    const refresh = vi.fn().mockResolvedValue({ ok: false, error: 'network_error' })
    revise.mockResolvedValue({ ok: false, error: 'network_error' })
    render(<PendingOperationCard pendingOperation={preview} onRevise={revise} onRefresh={refresh} onConfirmExecute={confirm} onPrepareStepUp={prepareStepUp} onVerifyStepUp={verifyStepUp} />)
    fireEvent.click(screen.getByRole('button', { name: 'chat.operation.remove Run' }))
    await screen.findByText('chat.operation.invalid')
    expect(confirm).not.toHaveBeenCalled()
    fireEvent.click(screen.getByRole('button', { name: 'chat.operation.approve' }))
    await screen.findByRole('button', { name: 'chat.operation.refresh' })
    expect(refresh).not.toHaveBeenCalled()
    expect(screen.getAllByText('chat.operation.stale')).toHaveLength(1)
    expect(screen.queryByText('chat.operation.refreshFailed')).not.toBeInTheDocument()
    fireEvent.click(screen.getByRole('button', { name: 'chat.operation.refresh' }))
    await screen.findByText('chat.operation.refreshFailed')
    expect(screen.getAllByText('chat.operation.refreshFailed')).toHaveLength(1)
    expect(screen.queryByText('chat.operation.stale')).not.toBeInTheDocument()
    expect(screen.queryByText('chat.operationFailed')).not.toBeInTheDocument()
  })

  describe.each(['en', 'pt-BR'])('batch recovery in %s', (locale) => {
    it('retries the same batch after a producer pre-write failure without failing unrun rows', async () => {
      visibleLocale.actual = true
      visibleLocale.language = locale
      const operation = makeCreateHabitsPreview(2)
      const messages = locale === 'en' ? en : ptBR
      confirm.mockResolvedValueOnce({ ok: true, response: makeBulkCreateExecutionResponse() })
        .mockResolvedValueOnce({ ok: true, response: makeBulkCreateExecutionResponse(['Success', 'Success']) })
      const onStateChange = vi.fn()
      render(<PendingOperationCard pendingOperation={operation} onStateChange={onStateChange} onConfirmExecute={confirm} onPrepareStepUp={prepareStepUp} onVerifyStepUp={verifyStepUp} />)
      fireEvent.click(screen.getByRole('button', { name: locale === 'en' ? 'Create 2 habits' : 'Criar 2 hábitos' }))
      const retry = await screen.findByRole('button', { name: messages.common.retry })
      expect(screen.queryByText(messages.blockFrame.status.failed)).not.toBeInTheDocument()
      expect(screen.getByText(messages.chat.operationFailed)).toBeInTheDocument()
      expect(onStateChange).toHaveBeenLastCalledWith(expect.objectContaining({ status: 'failed', canRetry: true }))
      fireEvent.click(retry)
      await waitFor(() => expect(screen.getAllByText(messages.blockFrame.status.done)).toHaveLength(2))
      expect(confirm.mock.calls).toEqual([[operation.id], [operation.id]])
      expect(screen.queryByRole('button', { name: messages.common.retry })).not.toBeInTheDocument()
    })

    it.each([['Success', 'Failed'], ['Failed', 'Failed']] as const)('shows producer item outcomes %s and %s without retrying a consumed batch', async (first, second) => {
      visibleLocale.actual = true
      visibleLocale.language = locale
      const operation = makeCreateHabitsPreview(2)
      const messages = locale === 'en' ? en : ptBR
      const onOpenTarget = vi.fn()
      confirm.mockResolvedValue({ ok: true, response: makeBulkCreateExecutionResponse([first, second]) })
      render(<PendingOperationCard pendingOperation={operation} onOpenTarget={onOpenTarget} onConfirmExecute={confirm} onPrepareStepUp={prepareStepUp} onVerifyStepUp={verifyStepUp} />)
      fireEvent.click(screen.getByRole('button', { name: locale === 'en' ? 'Create 2 habits' : 'Criar 2 hábitos' }))
      await waitFor(() => expect(screen.getByText(personalText('Habit 2')).closest('[data-status]')).toHaveAttribute('data-status', 'failed'))
      const firstRow = screen.getByText(personalText('Habit 1')).closest('[data-status]')! as HTMLElement
      expect(firstRow).toHaveAttribute('data-status', first === 'Success' ? 'done' : 'failed')
      expect(screen.queryByRole('button', { name: messages.common.retry })).not.toBeInTheDocument()
      expect(screen.queryByText(messages.chat.operationFailed)).not.toBeInTheDocument()
      expect(screen.getByText(messages.chat.operation.batchFailed)).toBeInTheDocument()
      if (first === 'Success') {
        fireEvent.click(within(firstRow).getByRole('button', { name: translateVisible('chat.action.openEntity', { name: 'Habit 1' }) }))
        expect(onOpenTarget).toHaveBeenCalledWith('00000000-0000-4000-8000-000000000020', 'CreateHabit')
      }
    })
  })

  describe.each(['en', 'pt-BR'])('operation approval in %s', (locale) => {
    it.each(['Low', 'Destructive', 'High'] as const)('approves creation directly with %s internal risk', async (riskClass) => {
      visibleLocale.actual = true
      visibleLocale.language = locale
      const operation = { ...makeCreateHabitsPreview(), riskClass }
      confirm.mockResolvedValue({ ok: true, response: { operation: { status: 'Succeeded' } } })
      render(<PendingOperationCard pendingOperation={operation} onConfirmExecute={confirm} onPrepareStepUp={prepareStepUp} onVerifyStepUp={verifyStepUp} />)
      const messages = locale === 'en' ? en : ptBR
      expect(screen.queryByText(messages.chat.operation.irreversible)).not.toBeInTheDocument()
      expect(screen.queryByText(messages.chat.operation.confirmNote)).not.toBeInTheDocument()
      fireEvent.click(screen.getByRole('button', { name: locale === 'en' ? 'Create 12 habits' : 'Criar 12 hábitos' }))
      await waitFor(() => expect(confirm).toHaveBeenCalledWith(operation.id))
      expect(screen.queryByRole('dialog')).not.toBeInTheDocument()
    })

    it('updates the action count after removing a proposed habit', async () => {
      visibleLocale.actual = true
      visibleLocale.language = locale
      const operation = makeCreateHabitsPreview()
      const items = operation.items!.slice(1)
      revise.mockResolvedValue({ ok: true, result: { isSuccess: true, error: null, pendingOperationId: operation.id,
        cancelled: false, preview: { changes: [], items, changeTargetCount: 11, previewFingerprint: 'revised-create' } } })
      render(<PendingOperationCard pendingOperation={operation} onRevise={revise} onConfirmExecute={confirm} onPrepareStepUp={prepareStepUp} onVerifyStepUp={verifyStepUp} />)
      fireEvent.click(screen.getByRole('button', { name: `${locale === 'en' ? 'Remove' : 'Remover'} Habit 1` }))
      await screen.findByRole('button', { name: locale === 'en' ? 'Create 11 habits' : 'Criar 11 hábitos' })
      expect(screen.queryByRole('button', { name: locale === 'en' ? 'Create 12 habits' : 'Criar 12 hábitos' })).not.toBeInTheDocument()
    })

    it('approves the remaining creation directly after removing the last deletion', async () => {
      visibleLocale.actual = true
      visibleLocale.language = locale
      const mixed = makeMixedHabitsPreview()
      const items = mixed.items!.slice(0, 2)
      const operation = { ...mixed, items: mixed.items!.slice(0, 3), changeTargetCount: 3 }
      revise.mockResolvedValue({ ok: true, result: { isSuccess: true, error: null, pendingOperationId: operation.id,
        cancelled: false, preview: { changes: [], items, changeTargetCount: 2, previewFingerprint: 'revised-mixed' } } })
      confirm.mockResolvedValue({ ok: true, response: { operation: { status: 'Succeeded' } } })
      render(<PendingOperationCard pendingOperation={operation} onRevise={revise} onConfirmExecute={confirm} onPrepareStepUp={prepareStepUp} onVerifyStepUp={verifyStepUp} />)
      fireEvent.click(screen.getByRole('button', { name: `${locale === 'en' ? 'Remove' : 'Remover'} Old habit 1` }))
      fireEvent.click(await screen.findByRole('button', { name: locale === 'en' ? 'Create 2 habits' : 'Criar 2 hábitos' }))
      await waitFor(() => expect(confirm).toHaveBeenCalledWith(operation.id))
      const messages = locale === 'en' ? en : ptBR
      expect(screen.queryByText(messages.chat.operation.irreversible)).not.toBeInTheDocument()
      expect(screen.queryByText(messages.chat.operation.confirmNote)).not.toBeInTheDocument()
      expect(screen.queryByRole('dialog')).not.toBeInTheDocument()
    })

    it('marks only delete rows and confirms their count', () => {
      visibleLocale.actual = true
      visibleLocale.language = locale
      const operation = makeMixedHabitsPreview()
      render(<PendingOperationCard pendingOperation={operation} onConfirmExecute={confirm} onPrepareStepUp={prepareStepUp} onVerifyStepUp={verifyStepUp} />)
      const messages = locale === 'en' ? en : ptBR
      expect(screen.getAllByText(messages.chat.operation.irreversible)).toHaveLength(3)
      for (const item of operation.items!) {
        const row = screen.getByText(personalText(item.entityName)).closest('[data-proposed]')! as HTMLElement
        expect(within(row).queryByText(messages.chat.operation.irreversible) !== null).toBe(item.removesData === true)
      }
      expect(screen.getByText(messages.chat.operation.confirmNote)).toBeInTheDocument()
      fireEvent.click(screen.getByRole('button', { name: messages.chat.pendingOp.action.applyChanges }))
      expect(confirm).not.toHaveBeenCalled()
      expect(screen.getByRole('dialog', { name: locale === 'en' ? 'Delete habits?' : 'Apagar hábitos?' })).toHaveAttribute('data-destructive', 'true')
      expect(screen.getByText(locale === 'en' ? '3 habits and everything inside them leave your list. For 30 days, you can ask Orbit to bring them back.' : '3 hábitos e tudo o que há neles saem da sua lista. Por 30 dias, você pode pedir ao Orbit para trazer de volta.')).toBeInTheDocument()
      expect(screen.getByText(locale === 'en' ? 'Delete habits' : 'Apagar hábitos')).toBeInTheDocument()
    })
  })

  describe.each(['en', 'pt-BR'])('visible write summaries in %s', (locale) => {
    it.each(pendingWriteSummaryCases)('shows $name', (scenario) => {
      visibleLocale.actual = true
      visibleLocale.language = locale
      const operation = makePendingWriteSummaryOperation(scenario)
      const expected = locale === 'en' ? scenario.english.replace(/ · (\d{2}:\d{2})/g, ' · at $1') : scenario.portuguese.replace(/ · (\d{2}:\d{2})/g, ' · às $1')
      render(<PendingOperationCard pendingOperation={operation} onConfirmExecute={confirm} onPrepareStepUp={prepareStepUp} onVerifyStepUp={verifyStepUp} />)
      expect(screen.getByText(expected)).toBeInTheDocument()
      expect(screen.getAllByText('Read')).toHaveLength(1)
      expect(screen.queryByText(operation.items![0]!.entityId!)).not.toBeInTheDocument()
    })

    it.each(partialScheduleSummaryCases)('shows only the changed schedule fields: $name', (scenario) => {
      visibleLocale.actual = true
      visibleLocale.language = locale
      const operation = makePartialScheduleSummaryOperation(scenario)
      const expected = locale === 'en' ? scenario.english.replace(/ · (\d{2}:\d{2})/g, ' · at $1') : scenario.portuguese.replace(/ · (\d{2}:\d{2})/g, ' · às $1')
      render(<PendingOperationCard pendingOperation={operation} onConfirmExecute={confirm} onPrepareStepUp={prepareStepUp} onVerifyStepUp={verifyStepUp} />)
      expect(document.querySelector('[data-preview-item-meta]')?.textContent.replaceAll('\u00a0', ' ')).toBe(expected)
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
    render(<PendingOperationCard pendingOperation={{ ...operation, changes: fields, items: [{ ...item, fields }] }} onRevise={revise} onConfirmExecute={confirm} onPrepareStepUp={prepareStepUp} onVerifyStepUp={verifyStepUp} />)
    expect(screen.getAllByText(personalText('Beber água'))).toHaveLength(1)
    expect(screen.getByText(/habits.frequency.everyDay/)).toBeInTheDocument()
    expect(screen.queryByText('Day')).not.toBeInTheDocument()
    expect(screen.queryByText(/chat.operation.field/)).not.toBeInTheDocument()
    expect(screen.queryByText(/from .* to/)).not.toBeInTheDocument()
  })

  afterEach(() => sheetTestControls.defer(false))
  beforeEach(() => {
    visibleLocale.actual = false
    visibleLocale.language = 'en'
    capturedSheet.onConfirm = undefined
    capturedVerification.onVerify = undefined
    capturedCard.isCurrent = undefined
    confirm.mockReset()
    prepareStepUp.mockReset()
    verifyStepUp.mockReset()
    revise.mockReset()
  })

  it('hides risk and requires a sheet before a destructive operation', async () => {
    confirm.mockResolvedValue({ ok: true, response: { operation: { status: 'Succeeded' } } })
    render(<PendingOperationCard pendingOperation={makePendingAgentOperation({ items: [{ ...firstItem, removesData: true }] })} onConfirmExecute={confirm} onPrepareStepUp={prepareStepUp} onVerifyStepUp={verifyStepUp} />)

    expect(screen.queryByText('chat.operation.risk.destructive')).not.toBeInTheDocument()
    expect(screen.getByText('chat.operation.irreversible')).toBeInTheDocument()
    fireEvent.click(screen.getByRole('button', { name: 'chat.operation.approve' }))
    expect(confirm).not.toHaveBeenCalled()
    fireEvent.click(screen.getByRole('button', { name: 'confirm-sheet' }))

    await waitFor(() => expect(confirm).toHaveBeenCalledWith('pending-1'))
  })

  it.each(['immediate', 'deferred'])('hands step up to a sheet, verifies the code, and executes with %s preparation', async (timing) => {
    const preparation: PendingOperationStepUpPreparationResult = {
      ok: true,
      challengeId: 'challenge-1',
      confirmationToken: 'confirmation-1',
    }
    let resolvePreparation!: (result: PendingOperationStepUpPreparationResult) => void
    prepareStepUp.mockReturnValue(timing === 'immediate' ? Promise.resolve(preparation)
      : new Promise<PendingOperationStepUpPreparationResult>((resolve) => { resolvePreparation = resolve }))
    verifyStepUp.mockResolvedValue({
      ok: true,
      response: { operation: { status: 'Succeeded' } },
    })
    render(<PendingOperationCard pendingOperation={makePendingAgentOperation({ confirmationRequirement: 'StepUp', riskClass: 'High' })} onConfirmExecute={confirm} onPrepareStepUp={prepareStepUp} onVerifyStepUp={verifyStepUp} />)

    expect(screen.queryByRole('textbox')).not.toBeInTheDocument()
    fireEvent.click(screen.getByRole('button', { name: 'chat.operation.stepUpAction' }))
    await waitFor(() => expect(prepareStepUp).toHaveBeenCalledWith('pending-1'))
    if (timing === 'deferred') {
      expect(screen.queryByRole('textbox', { name: 'stepUp.codeLabel' })).not.toBeInTheDocument()
      expect(verifyStepUp).not.toHaveBeenCalled()
    }
    const codeInput = screen.findByRole('textbox', { name: 'stepUp.codeLabel' })
    if (timing === 'deferred') await act(async () => { resolvePreparation(preparation) })
    fireEvent.change(await codeInput, {
      target: { value: '123456' },
    })
    fireEvent.click(screen.getByRole('button', { name: 'stepUp.confirm' }))

    await waitFor(() => expect(verifyStepUp).toHaveBeenCalledWith(
      'pending-1',
      'challenge-1',
      '123456',
      'confirmation-1',
    ))
    expect(await screen.findByText('status.done')).toBeInTheDocument()
  })

  it('rejects a legacy preview without executing', () => {
    render(<PendingOperationCard pendingOperation={makePendingAgentOperation()} onConfirmExecute={confirm} onPrepareStepUp={prepareStepUp} onVerifyStepUp={verifyStepUp} />)
    fireEvent.click(screen.getByRole('button', { name: 'chat.operation.reject' }))
    expect(screen.queryByText('chat.operation.pendingTitle')).not.toBeInTheDocument()
    expect(confirm).not.toHaveBeenCalled()
  })

  it.each([{ reason: 'invalid_offer', account: false }, { reason: 'plan_required:pro', account: true }])('does not mark a denied execution as done for $reason', async ({ reason, account }) => {
    confirm.mockResolvedValue({ ok: true, response: { operation: { status: 'Denied', policyReason: reason } } })
    render(<PendingOperationCard pendingOperation={makePendingAgentOperation({ riskClass: 'Low', confirmationRequirement: 'None' })} onConfirmExecute={confirm} onPrepareStepUp={prepareStepUp} onVerifyStepUp={verifyStepUp} />)
    fireEvent.click(screen.getByRole('button', { name: 'chat.operation.approve' }))
    await waitFor(() => expect(screen.getByText(account ? 'chat.operation.status.Denied' : 'chat.operation.status.changeNotMade')).toBeInTheDocument())
  })

  it('keeps the completed preview and opens its created habit', async () => {
    const onOpenTarget = vi.fn()
    const pendingOperation = makeHeldHabitMessage().pendingOperations![0]!
    confirm.mockResolvedValue({ ok: true, response: { operation: {
      operationId: 'operation-1', sourceName: 'CreateHabit', riskClass: 'Low',
      confirmationRequirement: 'None', status: 'Succeeded', targetId: 'habit-created', targetName: 'Beber água',
    } } })
    render(<PendingOperationCard pendingOperation={pendingOperation} onRevise={revise} onConfirmExecute={confirm} onPrepareStepUp={prepareStepUp} onVerifyStepUp={verifyStepUp} onOpenTarget={onOpenTarget} />)
    expect(screen.getByText(personalText('Beber água'))).toBeInTheDocument()
    expect(screen.getByRole('button', { name: 'chat.operation.edit' })).toBeInTheDocument()
    expect(screen.getByRole('button', { name: 'chat.operation.reject' })).toBeInTheDocument()
    expect(screen.queryByText(/chat.operation.risk/)).not.toBeInTheDocument()
    fireEvent.click(screen.getByRole('button', { name: 'chat.operation.approve' }))
    await waitFor(() => expect(screen.getByText('status.done')).toBeInTheDocument())
    const open = screen.getByRole('button', { name: 'Open details: Beber água' })
    expect(open).toHaveTextContent('chat.action.open')
    fireEvent.click(open)
    expect(onOpenTarget).toHaveBeenCalledWith('habit-created', 'CreateHabit')
  })

  it('shows an execution error and lets the same preview retry', async () => {
    confirm.mockResolvedValueOnce({ ok: false, error: 'Could not save. Try again.' })
      .mockResolvedValueOnce({ ok: true, response: { operation: { status: 'Succeeded' } } })
    render(<PendingOperationCard pendingOperation={makeHeldHabitMessage().pendingOperations![0]!} onRevise={revise} onConfirmExecute={confirm} onPrepareStepUp={prepareStepUp} onVerifyStepUp={verifyStepUp} />)
    fireEvent.click(screen.getByRole('button', { name: 'chat.operation.approve' }))
    await waitFor(() => expect(screen.getByText('chat.operationFailed')).toBeInTheDocument())
    expect(screen.queryByText('status.failed')).not.toBeInTheDocument()
    fireEvent.click(screen.getByRole('button', { name: 'common.retry' }))
    await waitFor(() => expect(screen.getByText('status.done')).toBeInTheDocument())
    expect(confirm).toHaveBeenCalledTimes(2)
  })

  it('keeps a terminal operation failure in the preview with localized status', async () => {
    confirm.mockResolvedValue({ ok: true, response: { operation: { status: 'Failed', summary: 'Habit could not be created.' } } })
    render(<PendingOperationCard pendingOperation={makeHeldHabitMessage().pendingOperations![0]!} onRevise={revise} onConfirmExecute={confirm} onPrepareStepUp={prepareStepUp} onVerifyStepUp={verifyStepUp} />)
    fireEvent.click(screen.getByRole('button', { name: 'chat.operation.approve' }))
    await waitFor(() => expect(screen.getByText('chat.operation.unavailableRecovery')).toBeInTheDocument())
    expect(screen.queryByText('Habit could not be created.')).not.toBeInTheDocument()
    expect(screen.queryByText('status.failed')).not.toBeInTheDocument()
    expect(screen.queryByRole('button', { name: 'common.retry' })).not.toBeInTheDocument()
    expect(screen.queryByRole('button', { name: 'chat.operation.approve' })).not.toBeInTheDocument()
  })

  it.each(['immediate', 'deferred'])('removes one item before approval executes the remaining preview with %s revision', async (timing) => {
    const revision: PendingOperationRevisionResponse = { ok: true, result: {
      isSuccess: true, error: null, pendingOperationId: 'pending-1', cancelled: false,
      preview: { changes: [], changeTargetCount: 1, items: [secondItem], previewFingerprint: 'preview-2' },
    } }
    let resolveRevision!: (result: PendingOperationRevisionResponse) => void
    revise.mockReturnValue(timing === 'immediate' ? Promise.resolve(revision)
      : new Promise<PendingOperationRevisionResponse>((resolve) => { resolveRevision = resolve }))
    confirm.mockResolvedValue({ ok: true, response: { operation: { status: 'Succeeded' } } })
    render(<PendingOperationCard pendingOperation={preview} onRevise={revise} onConfirmExecute={confirm} onPrepareStepUp={prepareStepUp} onVerifyStepUp={verifyStepUp} />)
    expect(confirm).not.toHaveBeenCalled()
    fireEvent.click(screen.getByRole('button', { name: 'chat.operation.remove Run' }))
    await waitFor(() => expect(revise).toHaveBeenCalledWith('pending-1', {
      previewFingerprint: 'preview-1', items: [{ itemId: 'habit-2' }],
    }))
    if (timing === 'deferred') {
      expect(screen.getByText('Run')).toBeInTheDocument()
      expect(screen.getByText('Read')).toBeInTheDocument()
      expect(screen.getByRole('button', { name: 'chat.operation.approve' })).toBeDisabled()
      expect(confirm).not.toHaveBeenCalled()
      resolveRevision(revision)
    }
    await waitFor(() => {
      expect(screen.queryByText('Run')).not.toBeInTheDocument()
      expect(screen.getByText('Read')).toBeInTheDocument()
      expect(capturedCard.isCurrent?.()).toBe(true)
      expect(screen.getByRole('button', { name: 'chat.operation.approve' })).toBeEnabled()
    })
    expect(revise).toHaveBeenCalledOnce()
    expect(confirm).not.toHaveBeenCalled()
    fireEvent.click(screen.getByRole('button', { name: 'chat.operation.approve' }))
    expect(await screen.findByText('status.done')).toBeInTheDocument()
    expect(screen.queryByText('Run')).not.toBeInTheDocument()
    expect(screen.getByText('Read')).toBeInTheDocument()
    expect(confirm).toHaveBeenCalledExactlyOnceWith('pending-1')
  })

  it.each(['immediate', 'deferred'])('edits one item and sends only the changed field before approval with %s revision', async (timing) => {
    const editedItem = { ...firstItem, fields: [{ ...firstItem.fields[0]!, newValue: '2026-09-27' }] }
    const revision: PendingOperationRevisionResponse = { ok: true, result: {
      isSuccess: true, error: null, pendingOperationId: 'pending-1', cancelled: false,
      preview: { changes: [], changeTargetCount: 2, items: [editedItem, secondItem], previewFingerprint: 'preview-2' },
    } }
    let resolveRevision!: (result: PendingOperationRevisionResponse) => void
    revise.mockReturnValue(timing === 'immediate' ? Promise.resolve(revision)
      : new Promise<PendingOperationRevisionResponse>((resolve) => { resolveRevision = resolve }))
    render(<PendingOperationCard pendingOperation={preview} onRevise={revise} onConfirmExecute={confirm} onPrepareStepUp={prepareStepUp} onVerifyStepUp={verifyStepUp} />)
    fireEvent.click(screen.getAllByRole('button', { name: 'chat.operation.edit' })[0]!)
    selectPreviewDate('chat.operation.field.date', '2026-09-27')
    fireEvent.click(screen.getByRole('button', { name: 'common.save' }))
    await waitFor(() => expect(revise).toHaveBeenCalledWith('pending-1', {
      previewFingerprint: 'preview-1',
      items: [{ itemId: 'habit-1', edits: { date: '2026-09-27' } }, { itemId: 'habit-2' }],
    }))
    expect(confirm).not.toHaveBeenCalled()
    if (timing === 'deferred') {
      expect(screen.queryByText(/chat.operation.edited/)).not.toBeInTheDocument()
      expect(screen.getByRole('button', { name: 'common.save' })).toBeDisabled()
      resolveRevision(revision)
    }
    expect(await screen.findByText(/chat.operation.edited/)).toBeInTheDocument()
    expect(screen.getAllByRole('group', { name: 'chat.preview.proposed' })).toHaveLength(1)
    expect(confirm).not.toHaveBeenCalled()
  })

  it('collapses the rejected preview with no approval action', async () => {
    revise.mockResolvedValue({ ok: true, result: {
      isSuccess: true, error: null, pendingOperationId: null, preview: null, cancelled: true,
    } })
    render(<PendingOperationCard pendingOperation={preview} onRevise={revise} onConfirmExecute={confirm} onPrepareStepUp={prepareStepUp} onVerifyStepUp={verifyStepUp} />)
    const announcement = document.querySelector('[data-preview-rejection-status]')
    expect(announcement).toBeInTheDocument()
    expect(announcement).toBeEmptyDOMElement()
    fireEvent.click(screen.getByRole('button', { name: 'chat.operation.reject' }))
    await waitFor(() => expect(screen.getByRole('status')).toHaveTextContent('chat.operation.rejected'))
    expect(screen.getByRole('status')).toBe(announcement)
    expect(screen.queryByText('Run')).not.toBeInTheDocument()
    expect(screen.queryByText('Read')).not.toBeInTheDocument()
    expect(screen.queryByRole('button', { name: 'chat.operation.refresh' })).not.toBeInTheDocument()
    expect(screen.queryByRole('button', { name: 'chat.operation.approve' })).not.toBeInTheDocument()
    expect(confirm).not.toHaveBeenCalled()
  })

  it('removing every item leaves no approval action', async () => {
    revise.mockResolvedValueOnce({ ok: true, result: {
      isSuccess: true, error: null, pendingOperationId: 'pending-1', cancelled: false,
      preview: { changes: [], changeTargetCount: 1, items: [secondItem], previewFingerprint: 'preview-2' },
    } }).mockResolvedValueOnce({ ok: true, result: {
      isSuccess: true, error: null, pendingOperationId: null, preview: null, cancelled: true,
    } })
    render(<PendingOperationCard pendingOperation={preview} onRevise={revise} onConfirmExecute={confirm} onPrepareStepUp={prepareStepUp} onVerifyStepUp={verifyStepUp} />)
    fireEvent.click(screen.getByRole('button', { name: 'chat.operation.remove Run' }))
    await waitFor(() => expect(screen.queryByText('Run')).not.toBeInTheDocument())
    fireEvent.click(screen.getByRole('button', { name: 'chat.operation.remove Read' }))
    await waitFor(() => expect(screen.queryByRole('button', { name: 'chat.operation.approve' })).not.toBeInTheDocument())
    expect(revise).toHaveBeenLastCalledWith('pending-1', { previewFingerprint: 'preview-2', items: [] })
    expect(confirm).not.toHaveBeenCalled()
  })

  it('keeps inferred emoji changes as a plain confirmation', () => {
    render(<PendingOperationCard pendingOperation={makePendingAgentOperation({
      displayName: 'bulk_update_habit_emojis', items: null, previewFingerprint: null,
    })} onRevise={revise} onConfirmExecute={confirm} onPrepareStepUp={prepareStepUp} onVerifyStepUp={verifyStepUp} />)
    expect(screen.queryByRole('button', { name: 'chat.operation.edit' })).not.toBeInTheDocument()
    expect(screen.getByRole('button', { name: 'chat.operation.reject' })).toBeEnabled()
    expect(screen.getByRole('button', { name: 'chat.operation.approve' })).toBeEnabled()
  })

  it('replaces a same-ID preview and drops its unsaved edit when the fingerprint changes', () => {
    const { rerender } = render(<PendingOperationCard pendingOperation={preview} onRevise={revise} onConfirmExecute={confirm} onPrepareStepUp={prepareStepUp} onVerifyStepUp={verifyStepUp} />)
    fireEvent.click(screen.getAllByRole('button', { name: 'chat.operation.edit' })[0]!)
    selectPreviewDate('chat.operation.field.date', '2026-09-30')

    const replacement = makePendingAgentOperation({ ...preview, previewFingerprint: 'preview-other', items: [secondItem], changeTargetCount: 1 })
    rerender(<PendingOperationCard pendingOperation={replacement} onRevise={revise} onConfirmExecute={confirm} onPrepareStepUp={prepareStepUp} onVerifyStepUp={verifyStepUp} />)

    expect(screen.queryByText('Run')).not.toBeInTheDocument()
    expect(screen.getByText('Read')).toBeInTheDocument()
    expect(screen.queryByRole('button', { name: /^chat.operation.field.date,/ })).not.toBeInTheDocument()
  })

  it('closes confirmation and blocks its old handler when the preview changes', () => {
    const destructive = makePendingAgentOperation({ ...preview, items: preview.items!.map((item) => ({ ...item, removesData: true })), riskClass: 'Destructive', confirmationRequirement: 'FreshConfirmation' })
    const { rerender } = render(<PendingOperationCard pendingOperation={destructive} onRevise={revise} onConfirmExecute={confirm} onPrepareStepUp={prepareStepUp} onVerifyStepUp={verifyStepUp} />)
    fireEvent.click(screen.getByRole('button', { name: 'chat.operation.approve' }))
    expect(screen.getByRole('button', { name: 'confirm-sheet' })).toBeInTheDocument()
    const oldConfirm = capturedSheet.onConfirm

    rerender(<PendingOperationCard pendingOperation={{ ...destructive, previewFingerprint: 'preview-2', items: [secondItem] }} onRevise={revise} onConfirmExecute={confirm} onPrepareStepUp={prepareStepUp} onVerifyStepUp={verifyStepUp} />)

    expect(screen.queryByRole('button', { name: 'confirm-sheet' })).not.toBeInTheDocument()
    expect(screen.getByText('Read')).toBeInTheDocument()
    oldConfirm?.()
    expect(confirm).not.toHaveBeenCalled()
  })

  it('keeps confirmation open when the preview fingerprint is unchanged', () => {
    const destructive = makePendingAgentOperation({ ...preview, items: preview.items!.map((item) => ({ ...item, removesData: true })), riskClass: 'Destructive', confirmationRequirement: 'FreshConfirmation' })
    const { rerender } = render(<PendingOperationCard pendingOperation={destructive} onRevise={revise} onConfirmExecute={confirm} onPrepareStepUp={prepareStepUp} onVerifyStepUp={verifyStepUp} />)
    fireEvent.click(screen.getByRole('button', { name: 'chat.operation.approve' }))
    rerender(<PendingOperationCard pendingOperation={{ ...destructive, items: [...destructive.items!] }} onRevise={revise} onConfirmExecute={confirm} onPrepareStepUp={prepareStepUp} onVerifyStepUp={verifyStepUp} />)
    expect(screen.getByRole('button', { name: 'confirm-sheet' })).toBeInTheDocument()
  })

  it('discards prepared step up when the preview changes', async () => {
    prepareStepUp.mockResolvedValue({ ok: true, challengeId: 'challenge-1', confirmationToken: 'confirmation-1' })
    const highRisk = makePendingAgentOperation({ ...preview, riskClass: 'High', confirmationRequirement: 'StepUp' })
    const { rerender } = render(<PendingOperationCard pendingOperation={highRisk} onRevise={revise} onConfirmExecute={confirm} onPrepareStepUp={prepareStepUp} onVerifyStepUp={verifyStepUp} />)
    fireEvent.click(screen.getByRole('button', { name: 'chat.operation.stepUpAction' }))
    expect(await screen.findByRole('textbox', { name: 'stepUp.codeLabel' })).toBeInTheDocument()

    rerender(<PendingOperationCard pendingOperation={{ ...highRisk, previewFingerprint: 'preview-2', items: [secondItem] }} onRevise={revise} onConfirmExecute={confirm} onPrepareStepUp={prepareStepUp} onVerifyStepUp={verifyStepUp} />)

    expect(screen.queryByRole('textbox', { name: 'stepUp.codeLabel' })).not.toBeInTheDocument()
    await capturedVerification.onVerify?.('pending-1', 'challenge-1', '123456', 'confirmation-1')
    expect(verifyStepUp).not.toHaveBeenCalled()
  })

  it('dismisses the step-up sheet before removing it on preview replacement', async () => {
    sheetTestControls.defer(true)
    prepareStepUp.mockResolvedValue({ ok: true, challengeId: 'challenge-1', confirmationToken: 'confirmation-1' })
    const highRisk = makePendingAgentOperation({ ...preview, riskClass: 'High', confirmationRequirement: 'StepUp' })
    const { rerender } = render(<PendingOperationCard pendingOperation={highRisk} onRevise={revise} onConfirmExecute={confirm} onPrepareStepUp={prepareStepUp} onVerifyStepUp={verifyStepUp} />)
    fireEvent.click(screen.getByRole('button', { name: 'chat.operation.stepUpAction' }))
    expect(await screen.findByRole('textbox', { name: 'stepUp.codeLabel' })).toBeInTheDocument()

    rerender(<PendingOperationCard pendingOperation={{ ...highRisk, previewFingerprint: 'preview-2', items: [secondItem] }} onRevise={revise} onConfirmExecute={confirm} onPrepareStepUp={prepareStepUp} onVerifyStepUp={verifyStepUp} />)

    expect(sheetTestControls.isDismissPending).toBe(true)
    const cancel = screen.getByText('common.cancel').closest('button')
    expect(cancel).toHaveTextContent('common.cancel')
    expect(cancel).toBeDisabled()
    expect(screen.getByText('stepUp.confirm').closest('button')).toBeDisabled()
    fireEvent.click(screen.getByText('close-overlay'))
    act(() => sheetTestControls.completeDismissal())
    expect(screen.queryByRole('textbox', { name: 'stepUp.codeLabel' })).not.toBeInTheDocument()
    expect(screen.getByRole('button', { name: 'chat.operation.stepUpAction' })).toBeEnabled()
    expect(verifyStepUp).not.toHaveBeenCalled()
  })

  it('keeps a pending verification response from replacing the stale sheet dismissal', async () => {
    sheetTestControls.defer(true)
    prepareStepUp.mockResolvedValue({ ok: true, challengeId: 'challenge-1', confirmationToken: 'confirmation-1' })
    let resolveVerification!: (result: unknown) => void
    verifyStepUp.mockImplementation(() => new Promise((resolve) => { resolveVerification = resolve }))
    const highRisk = makePendingAgentOperation({ ...preview, riskClass: 'High', confirmationRequirement: 'StepUp' })
    const { rerender } = render(<PendingOperationCard pendingOperation={highRisk} onRevise={revise} onConfirmExecute={confirm} onPrepareStepUp={prepareStepUp} onVerifyStepUp={verifyStepUp} />)
    fireEvent.click(screen.getByRole('button', { name: 'chat.operation.stepUpAction' }))
    fireEvent.change(await screen.findByRole('textbox', { name: 'stepUp.codeLabel' }), { target: { value: '123456' } })
    fireEvent.click(screen.getByRole('button', { name: 'stepUp.confirm' }))
    expect(verifyStepUp).toHaveBeenCalledOnce()

    rerender(<PendingOperationCard pendingOperation={{ ...highRisk, previewFingerprint: 'preview-2', items: [secondItem] }} onRevise={revise} onConfirmExecute={confirm} onPrepareStepUp={prepareStepUp} onVerifyStepUp={verifyStepUp} />)
    await act(async () => { resolveVerification({ ok: true, response: { operation: { status: 'Succeeded' } } }) })
    expect(sheetTestControls.isDismissPending).toBe(true)
    act(() => sheetTestControls.completeDismissal())
    expect(screen.queryByRole('textbox', { name: 'stepUp.codeLabel' })).not.toBeInTheDocument()
    expect(screen.getByRole('button', { name: 'chat.operation.stepUpAction' })).toBeEnabled()
  })

  it('shows one boolean editor label inside the switch and preserves its draft while saving', async () => {
    const booleanItem = { ...firstItem, fields: [{ ...firstItem.fields[0]!, field: 'reminder_enabled', valueType: 'boolean', newValue: 'true', proposedValue: true, isEditable: true }] }
    let finishRevision!: (result: PendingOperationRevisionResponse) => void
    revise.mockImplementation(() => new Promise((resolve) => { finishRevision = resolve }))
    render(<PendingOperationCard pendingOperation={makePendingAgentOperation({ ...preview, items: [booleanItem], changeTargetCount: 1 })} onRevise={revise} onConfirmExecute={confirm} onPrepareStepUp={prepareStepUp} onVerifyStepUp={verifyStepUp} />)
    fireEvent.click(screen.getByRole('button', { name: 'chat.operation.edit' }))
    const body = screen.getByRole('dialog', { name: 'chat.operation.editTitle: Run' })
    const label = 'chat.operation.field.reminder_enabled'
    expect(within(body).getAllByText(label)).toHaveLength(1)
    const control = within(body).getByRole('switch', { name: label })
    expect(within(control).getByText(label)).toBeInTheDocument()
    expect(control).toBeChecked()
    fireEvent.click(control)
    expect(control).not.toBeChecked()
    fireEvent.click(screen.getByRole('button', { name: 'common.save' }))
    expect(revise).toHaveBeenCalledWith('pending-1', {
      previewFingerprint: 'preview-1', items: [{ itemId: 'habit-1', edits: { reminder_enabled: false } }],
    })
    expect(control).toBeDisabled()
    await act(async () => { finishRevision({ ok: false, error: 'invalid_revision' }) })
    expect(control).toBeEnabled()
    expect(control).not.toBeChecked()
  })

  it('keeps an unsaved edit when switching items', () => {
    render(<PendingOperationCard pendingOperation={preview} onRevise={revise} onConfirmExecute={confirm} onPrepareStepUp={prepareStepUp} onVerifyStepUp={verifyStepUp} />)
    fireEvent.click(screen.getAllByRole('button', { name: 'chat.operation.edit' })[0]!)
    selectPreviewDate('chat.operation.field.date', '2026-09-30')
    fireEvent.click(screen.getByRole('radio', { name: 'Read' }))
    fireEvent.click(screen.getByRole('radio', { name: 'Run' }))
    expect(previewDateTrigger('chat.operation.field.date')).toHaveTextContent('09/30/2026')
    expect(screen.queryByRole('textbox', { name: 'common.search' })).not.toBeInTheDocument()
  })

  it.each(['en', 'pt-BR'])('names the editable item group in %s', (locale) => {
    visibleLocale.actual = true
    visibleLocale.language = locale
    render(<PendingOperationCard pendingOperation={preview} onRevise={revise} onConfirmExecute={confirm} onPrepareStepUp={prepareStepUp} onVerifyStepUp={verifyStepUp} />)
    fireEvent.click(screen.getAllByRole('button', { name: translateVisible('chat.operation.edit') })[0]!)
    expect(screen.getByRole('radiogroup', { name: translateVisible('chat.operation.editTitle') })).toBeInTheDocument()
  })

  it('groups editable items with one tab stop and keyboard selection', async () => {
    const user = userEvent.setup()
    render(<PendingOperationCard pendingOperation={preview} onRevise={revise} onConfirmExecute={confirm} onPrepareStepUp={prepareStepUp} onVerifyStepUp={verifyStepUp} />)
    await user.click(screen.getAllByRole('button', { name: 'chat.operation.edit' })[0]!)
    const group = screen.getByRole('radiogroup', { name: 'chat.operation.editTitle' })
    const run = within(group).getByRole('radio', { name: 'Run' })
    const read = within(group).getByRole('radio', { name: 'Read' })
    expect(run).toHaveAttribute('tabindex', '0')
    expect(read).toHaveAttribute('tabindex', '-1')
    selectPreviewDate('chat.operation.field.date', '2026-09-30')
    run.focus()
    await user.keyboard('{ArrowDown}')
    expect(read).toHaveFocus()
    expect(read).toHaveAttribute('aria-checked', 'true')
    expect(read).toHaveAttribute('tabindex', '0')
    expect(run).toHaveAttribute('tabindex', '-1')
    await user.keyboard('{ArrowRight}')
    expect(run).toHaveFocus()
    await user.keyboard('{End}')
    expect(read).toHaveFocus()
    await user.keyboard('{Home}')
    expect(run).toHaveFocus()
    await user.keyboard('{ArrowUp}')
    expect(read).toHaveFocus()
    await user.keyboard('{ArrowLeft}')
    expect(run).toHaveFocus()
    expect(previewDateTrigger('chat.operation.field.date')).toHaveTextContent('09/30/2026')
    await user.tab()
    expect(previewDateTrigger('chat.operation.field.date')).toHaveFocus()
    expect(revise).not.toHaveBeenCalled()
    await user.click(read)
    expect(read).toHaveAttribute('aria-checked', 'true')
    await user.click(screen.getByRole('button', { name: 'common.cancel' }))
    expect(screen.queryByRole('radiogroup')).not.toBeInTheDocument()
  })

  it('retains selection and a valid keyboard entry after filtering editable items', async () => {
    const user = userEvent.setup()
    const items = Array.from({ length: 9 }, (_, index) => ({ ...firstItem, itemId: `habit-${index}`, entityName: `Habit ${index}` }))
    render(<PendingOperationCard pendingOperation={makePendingAgentOperation({ ...preview, items, changeTargetCount: items.length })} onRevise={revise} onConfirmExecute={confirm} onPrepareStepUp={prepareStepUp} onVerifyStepUp={verifyStepUp} />)
    await user.click(screen.getAllByRole('button', { name: 'chat.operation.edit' })[0]!)
    const group = screen.getByRole('radiogroup', { name: 'chat.operation.editTitle' })
    const search = screen.getByRole('textbox', { name: 'common.search' })
    await user.type(search, 'Habit 8')
    const last = within(group).getByRole('radio', { name: 'Habit 8' })
    expect(within(group).getAllByRole('radio')).toHaveLength(1)
    expect(last).toHaveAttribute('aria-checked', 'false')
    expect(last).toHaveAttribute('tabindex', '0')
    await user.tab()
    expect(last).toHaveFocus()
    await user.keyboard(' ')
    expect(last).toHaveAttribute('aria-checked', 'true')
    await user.clear(search)
    expect(within(group).getAllByRole('radio')).toHaveLength(9)
    expect(last).toHaveAttribute('tabindex', '0')
    await user.type(search, 'missing')
    expect(within(group).queryAllByRole('radio')).toHaveLength(0)
    await user.clear(search)
    expect(within(group).getByRole('radio', { name: 'Habit 8' })).toHaveAttribute('aria-checked', 'true')
    expect(within(group).getAllByRole('radio').filter((row) => row.tabIndex === 0)).toHaveLength(1)
  })

  it('keeps grouped items disabled with reasons while saving', async () => {
    let finishRevision!: (result: { ok: false; error: string }) => void
    revise.mockImplementation(() => new Promise((resolve) => { finishRevision = resolve }))
    render(<PendingOperationCard pendingOperation={preview} onRevise={revise} onConfirmExecute={confirm} onPrepareStepUp={prepareStepUp} onVerifyStepUp={verifyStepUp} />)
    fireEvent.click(screen.getAllByRole('button', { name: 'chat.operation.edit' })[0]!)
    fireEvent.click(screen.getByRole('radio', { name: 'Read' }))
    selectPreviewDate('chat.operation.field.date', '2026-09-30')
    fireEvent.click(screen.getByRole('button', { name: 'common.save' }))
    expect(revise).toHaveBeenCalledWith('pending-1', {
      previewFingerprint: 'preview-1', items: [{ itemId: 'habit-1' }, { itemId: 'habit-2', edits: { date: '2026-09-30' } }],
    })
    const group = screen.getByRole('radiogroup', { name: 'chat.operation.editTitle' })
    const rows = within(group).getAllByRole('radio')
    expect(rows).toHaveLength(2)
    for (const row of rows) {
      expect(row).toHaveAttribute('aria-disabled', 'true')
      expect(row).toHaveAccessibleName(/blockFrame.status.acting/)
      expect(row.tabIndex).toBe(row.getAttribute('aria-checked') === 'true' ? 0 : -1)
      fireEvent.click(row)
      fireEvent.keyDown(row, { key: 'ArrowDown' })
    }
    expect(rows[0]).toHaveAttribute('aria-checked', 'false')
    expect(rows[1]).toHaveAttribute('aria-checked', 'true')
    expect(screen.getByRole('button', { name: 'common.cancel' })).toBeDisabled()
    expect(previewDateTrigger('chat.operation.field.date')).toBeDisabled()
    await act(async () => finishRevision({ ok: false, error: 'invalid_revision' }))
    expect(within(group).getByRole('radio', { name: 'Read' })).toHaveAttribute('tabindex', '0')
    expect(previewDateTrigger('chat.operation.field.date')).toHaveTextContent('09/30/2026')
  })

  it('offers search only above the established record filter threshold', () => {
    const items = Array.from({ length: 9 }, (_, index) => ({
      ...firstItem, itemId: `habit-${index}`, entityName: `Habit ${index}`,
    }))
    render(<PendingOperationCard pendingOperation={makePendingAgentOperation({ ...preview, items, changeTargetCount: items.length })} onRevise={revise} onConfirmExecute={confirm} onPrepareStepUp={prepareStepUp} onVerifyStepUp={verifyStepUp} />)
    fireEvent.click(screen.getAllByRole('button', { name: 'chat.operation.edit' })[0]!)
    expect(screen.getByRole('textbox', { name: 'common.search' })).toBeInTheDocument()
  })

  it('edits a complete typed checklist even when the display text is shortened', async () => {
    const checklist = [{ text: 'Pack shoes', is_checked: false }, { text: 'Pack water', is_checked: true }]
    const listItem = { ...firstItem, fields: [{ ...firstItem.fields[0]!, field: 'checklist_items',
      newValue: 'Pack shoes and more', proposedValue: checklist, isEditable: true }] }
    revise.mockResolvedValue({ ok: true, result: { isSuccess: true, error: null,
      pendingOperationId: 'pending-1', cancelled: false,
      preview: { changes: [], changeTargetCount: 1, items: [listItem], previewFingerprint: 'preview-2' } } })
    render(<PendingOperationCard pendingOperation={makePendingAgentOperation({ ...preview, items: [listItem] })} onRevise={revise} onConfirmExecute={confirm} onPrepareStepUp={prepareStepUp} onVerifyStepUp={verifyStepUp} />)
    fireEvent.click(screen.getAllByRole('button', { name: 'chat.operation.edit' })[0]!)
    fireEvent.change(screen.getByRole('textbox', { name: 'chat.operation.field.checklist_items 1' }), { target: { value: 'Pack a jacket' } })
    fireEvent.click(screen.getByRole('button', { name: 'common.save' }))
    await waitFor(() => expect(revise).toHaveBeenCalledWith('pending-1', {
      previewFingerprint: 'preview-1', items: [{ itemId: 'habit-1', edits: { checklist_items: [
        { text: 'Pack a jacket', is_checked: false }, { text: 'Pack water', is_checked: true },
      ] } }],
    }))
  })

  it('hides editing when the server marks the field non-editable', () => {
    const locked = { ...firstItem, fields: [{ ...firstItem.fields[0]!, isEditable: false, proposedValue: '2026-09-26' }] }
    render(<PendingOperationCard pendingOperation={makePendingAgentOperation({ ...preview, items: [locked] })} onRevise={revise} onConfirmExecute={confirm} onPrepareStepUp={prepareStepUp} onVerifyStepUp={verifyStepUp} />)
    expect(screen.queryByRole('button', { name: 'chat.operation.edit' })).not.toBeInTheDocument()
  })

  it('edits numeric reminder offsets without changing their type', async () => {
    const listItem = { ...firstItem, fields: [{ ...firstItem.fields[0]!, field: 'reminder_times',
      proposedValue: [15, 30], isEditable: true }] }
    revise.mockResolvedValue({ ok: false, error: 'invalid_revision' })
    render(<PendingOperationCard pendingOperation={makePendingAgentOperation({ ...preview, items: [listItem] })} onRevise={revise} onConfirmExecute={confirm} onPrepareStepUp={prepareStepUp} onVerifyStepUp={verifyStepUp} />)
    fireEvent.click(screen.getByRole('button', { name: 'chat.operation.edit' }))
    const offset = screen.getByRole('spinbutton', { name: 'chat.operation.field.reminder_times 1' })
    expect(offset).toHaveValue(15)
    fireEvent.change(offset, { target: { value: '20' } })
    fireEvent.click(screen.getByRole('button', { name: 'common.save' }))
    await waitFor(() => expect(revise).toHaveBeenCalledWith('pending-1', {
      previewFingerprint: 'preview-1', items: [{ itemId: 'habit-1', edits: { reminder_times: [20, 30] } }],
    }))
    expect(await screen.findByRole('alert')).toHaveTextContent('chat.operation.invalid')
  })

  it('edits due time through a localized TimeField and submits the wire value', async () => {
    const listItem = { ...firstItem, fields: [{ ...firstItem.fields[0]!, field: 'due_time',
      valueType: 'time', newValue: '19:30', proposedValue: '19:30', isEditable: true }] }
    revise.mockResolvedValue({ ok: false, error: 'invalid_revision' })
    render(<PendingOperationCard pendingOperation={makePendingAgentOperation({ ...preview, items: [listItem] })} onRevise={revise} onConfirmExecute={confirm} onPrepareStepUp={prepareStepUp} onVerifyStepUp={verifyStepUp} />)
    fireEvent.click(screen.getByRole('button', { name: 'chat.operation.edit' }))
    const dueTime = screen.getByRole('textbox', { name: 'chat.operation.field.due_time' })
    expect(dueTime).toHaveValue('7:30 pm')
    fireEvent.change(dueTime, { target: { value: '8:15 PM' } })
    fireEvent.click(screen.getByRole('button', { name: 'common.save' }))
    await waitFor(() => expect(revise).toHaveBeenCalledWith('pending-1', {
      previewFingerprint: 'preview-1', items: [{ itemId: 'habit-1', edits: { due_time: '20:15' } }],
    }))
  })

  it('toggles weekday chips and submits the days left selected', async () => {
    const daysItem = { ...firstItem, fields: [{ ...firstItem.fields[0]!, field: 'days', valueType: 'text', newValue: 'Monday' }] }
    revise.mockResolvedValue({ ok: false, error: 'invalid_revision' })
    render(<PendingOperationCard pendingOperation={makePendingAgentOperation({ ...preview, items: [daysItem] })} onRevise={revise} onConfirmExecute={confirm} onPrepareStepUp={prepareStepUp} onVerifyStepUp={verifyStepUp} />)
    fireEvent.click(screen.getByRole('button', { name: 'chat.operation.edit' }))
    expect(screen.getByRole('button', { name: 'dates.daysLong.monday' })).toHaveAttribute('aria-pressed', 'true')
    expect(screen.getByRole('button', { name: 'dates.daysLong.tuesday' })).toHaveAttribute('aria-pressed', 'false')
    fireEvent.click(screen.getByRole('button', { name: 'dates.daysLong.tuesday' }))
    fireEvent.click(screen.getByRole('button', { name: 'dates.daysLong.monday' }))
    expect(screen.getByRole('button', { name: 'dates.daysLong.tuesday' })).toHaveAttribute('aria-pressed', 'true')
    expect(screen.getByRole('button', { name: 'dates.daysLong.monday' })).toHaveAttribute('aria-pressed', 'false')
    fireEvent.click(screen.getByRole('button', { name: 'common.save' }))
    await waitFor(() => expect(revise).toHaveBeenCalledWith('pending-1', {
      previewFingerprint: 'preview-1', items: [{ itemId: 'habit-1', edits: { days: ['Tuesday'] } }],
    }))
  })

  it('edits scheduled reminder rows and submits the complete typed list', async () => {
    const scheduled = [{ when: 'same_day', time: '08:00' }]
    const listItem = { ...firstItem, fields: [{ ...firstItem.fields[0]!, field: 'scheduled_reminders',
      newValue: 'One reminder', proposedValue: scheduled, isEditable: true }] }
    revise.mockResolvedValue({ ok: false, error: 'invalid_revision' })
    render(<PendingOperationCard pendingOperation={makePendingAgentOperation({ ...preview, items: [listItem] })} onRevise={revise} onConfirmExecute={confirm} onPrepareStepUp={prepareStepUp} onVerifyStepUp={verifyStepUp} />)
    fireEvent.click(screen.getByRole('button', { name: 'chat.operation.edit' }))
    fireEvent.click(screen.getByRole('radio', { name: 'chat.operation.list.dayBefore' }))
    fireEvent.click(screen.getByRole('radio', { name: 'chat.operation.list.sameDay' }))
    fireEvent.click(screen.getByRole('radio', { name: 'chat.operation.list.dayBefore' }))
    fireEvent.change(screen.getByRole('textbox', { name: 'chat.operation.field.scheduled_reminders 1: chat.operation.list.time' }), { target: { value: '7:00 PM' } })
    fireEvent.click(screen.getByRole('button', { name: 'chat.operation.list.add' }))
    expect(screen.getByRole('textbox', { name: 'chat.operation.field.scheduled_reminders 2: chat.operation.list.time' })).toBeInTheDocument()
    fireEvent.click(screen.getByRole('button', { name: 'chat.operation.remove chat.operation.field.scheduled_reminders 2' }))
    expect(screen.queryByRole('textbox', { name: 'chat.operation.field.scheduled_reminders 2: chat.operation.list.time' })).not.toBeInTheDocument()
    fireEvent.click(screen.getByRole('button', { name: 'common.save' }))
    await waitFor(() => expect(revise).toHaveBeenCalledWith('pending-1', {
      previewFingerprint: 'preview-1', items: [{ itemId: 'habit-1', edits: {
        scheduled_reminders: [{ when: 'day_before', time: '19:00' }],
      } }],
    }))
  })

  it('refreshes a stale preview and closes the old confirmation', async () => {
    const destructive = makePendingAgentOperation({ ...preview, items: preview.items!.map((item) => ({ ...item, removesData: true })), riskClass: 'Destructive', confirmationRequirement: 'FreshConfirmation' })
    revise.mockResolvedValue({ ok: false, error: 'stale_preview', stale: true })
    const refresh = vi.fn().mockResolvedValue({ ok: true, result: { isSuccess: true, error: null,
      pendingOperationId: 'pending-1', cancelled: false,
      preview: { changes: [], changeTargetCount: 1, items: [secondItem], previewFingerprint: 'preview-2' } } })
    render(<PendingOperationCard pendingOperation={destructive} onRevise={revise} onRefresh={refresh} onConfirmExecute={confirm} onPrepareStepUp={prepareStepUp} onVerifyStepUp={verifyStepUp} />)
    fireEvent.click(screen.getByRole('button', { name: 'chat.operation.approve' }))
    const oldConfirm = capturedSheet.onConfirm
    fireEvent.click(screen.getByRole('button', { name: 'chat.operation.remove Run' }))
    await waitFor(() => expect(screen.getByText('chat.operation.stale')).toBeInTheDocument())
    expect(screen.queryByRole('button', { name: 'chat.operation.approve' })).not.toBeInTheDocument()
    oldConfirm?.()
    expect(confirm).not.toHaveBeenCalled()
    fireEvent.click(screen.getByRole('button', { name: 'chat.operation.refresh' }))
    await waitFor(() => expect(refresh).toHaveBeenCalledWith('pending-1'))
    await waitFor(() => expect(screen.getByText('Read')).toBeInTheDocument())
    expect(screen.queryByRole('button', { name: 'confirm-sheet' })).not.toBeInTheDocument()
    oldConfirm?.()
    expect(confirm).not.toHaveBeenCalled()
  })

  it('requires a new confirmation after refresh returns the same fingerprint', async () => {
    const destructive = makePendingAgentOperation({ ...preview, items: preview.items!.map((item) => ({ ...item, removesData: true })), riskClass: 'Destructive', confirmationRequirement: 'FreshConfirmation' })
    revise.mockResolvedValue({ ok: false, error: 'stale_preview', stale: true })
    const refresh = vi.fn().mockResolvedValue({ ok: true, result: { isSuccess: true, error: null,
      pendingOperationId: 'pending-1', cancelled: false,
      preview: { changes: [], changeTargetCount: 2, items: [firstItem, secondItem].map((item) => ({ ...item, removesData: true })), previewFingerprint: 'preview-1' } } })
    render(<PendingOperationCard pendingOperation={destructive} onRevise={revise} onRefresh={refresh} onConfirmExecute={confirm} onPrepareStepUp={prepareStepUp} onVerifyStepUp={verifyStepUp} />)
    fireEvent.click(screen.getByRole('button', { name: 'chat.operation.approve' }))
    const oldConfirm = capturedSheet.onConfirm
    fireEvent.click(screen.getByRole('button', { name: 'chat.operation.remove Run' }))
    await waitFor(() => expect(screen.getByText('chat.operation.stale')).toBeInTheDocument())
    fireEvent.click(screen.getByRole('button', { name: 'chat.operation.refresh' }))
    await waitFor(() => expect(screen.getByRole('button', { name: 'chat.operation.approve' })).toBeInTheDocument())
    expect(screen.queryByRole('button', { name: 'confirm-sheet' })).not.toBeInTheDocument()
    oldConfirm?.()
    expect(confirm).not.toHaveBeenCalled()
    fireEvent.click(screen.getByRole('button', { name: 'chat.operation.approve' }))
    expect(screen.getByRole('button', { name: 'confirm-sheet' })).toBeInTheDocument()
  })

  it('dismisses the identity sheet when verification reports stale', async () => {
    sheetTestControls.defer(true)
    prepareStepUp.mockResolvedValue({ ok: true, challengeId: 'challenge-1', confirmationToken: 'confirmation-1' })
    let resolveVerification!: (result: PendingOperationExecutionResult) => void
    verifyStepUp.mockImplementation(() => new Promise<PendingOperationExecutionResult>((resolve) => { resolveVerification = resolve }))
    const highRisk = makePendingAgentOperation({ ...preview, riskClass: 'High', confirmationRequirement: 'StepUp' })
    render(<PendingOperationCard pendingOperation={highRisk} onRevise={revise} onRefresh={vi.fn()} onConfirmExecute={confirm} onPrepareStepUp={prepareStepUp} onVerifyStepUp={verifyStepUp} />)
    fireEvent.click(screen.getByRole('button', { name: 'chat.operation.stepUpAction' }))
    fireEvent.change(await screen.findByRole('textbox', { name: 'stepUp.codeLabel' }), { target: { value: '123456' } })
    const verifyButton = screen.getByRole('button', { name: 'stepUp.confirm' })
    fireEvent.click(verifyButton)
    expect(verifyButton).toBeDisabled()
    expect(sheetTestControls.isDismissPending).toBe(false)
    expect(screen.queryByText('chat.operation.stale')).not.toBeInTheDocument()
    await act(async () => { resolveVerification({ ok: false, error: 'stale_preview', stale: true }) })
    expect(screen.getByText('chat.operation.stale')).toBeInTheDocument()
    expect(sheetTestControls.isDismissPending).toBe(true)
    expect(verifyButton).toBeDisabled()
    act(() => sheetTestControls.completeDismissal())
    expect(sheetTestControls.isDismissPending).toBe(false)
    expect(screen.queryByRole('textbox', { name: 'stepUp.codeLabel' })).not.toBeInTheDocument()
    expect(screen.queryByRole('button', { name: 'chat.operation.stepUpAction' })).not.toBeInTheDocument()
    expect(confirm).not.toHaveBeenCalled()
  })

  it('discards prepared identity approval after refresh returns the same fingerprint', async () => {
    sheetTestControls.defer(true)
    prepareStepUp.mockResolvedValue({ ok: true, challengeId: 'challenge-1', confirmationToken: 'confirmation-1' })
    revise.mockResolvedValue({ ok: false, error: 'stale_preview', stale: true })
    const refresh = vi.fn().mockResolvedValue({ ok: true, result: { isSuccess: true, error: null,
      pendingOperationId: 'pending-1', cancelled: false,
      preview: { changes: [], changeTargetCount: 2, items: [firstItem, secondItem], previewFingerprint: 'preview-1' } } })
    const highRisk = makePendingAgentOperation({ ...preview, riskClass: 'High', confirmationRequirement: 'StepUp' })
    render(<PendingOperationCard pendingOperation={highRisk} onRevise={revise} onRefresh={refresh} onConfirmExecute={confirm} onPrepareStepUp={prepareStepUp} onVerifyStepUp={verifyStepUp} />)
    fireEvent.click(screen.getByRole('button', { name: 'chat.operation.stepUpAction' }))
    expect(await screen.findByRole('textbox', { name: 'stepUp.codeLabel' })).toBeInTheDocument()
    const oldVerify = capturedVerification.onVerify
    fireEvent.click(screen.getByRole('button', { name: 'chat.operation.remove Run' }))
    await waitFor(() => expect(screen.getByText('chat.operation.stale')).toBeInTheDocument())
    fireEvent.click(screen.getByRole('button', { name: 'chat.operation.refresh' }))
    await waitFor(() => expect(screen.getByRole('button', { name: 'chat.operation.stepUpAction' })).toBeInTheDocument())
    await waitFor(() => expect(sheetTestControls.isDismissPending).toBe(true))
    act(() => sheetTestControls.completeDismissal())
    await oldVerify?.('pending-1', 'challenge-1', '123456', 'confirmation-1')
    expect(verifyStepUp).not.toHaveBeenCalled()
    expect(screen.queryByRole('textbox', { name: 'stepUp.codeLabel' })).not.toBeInTheDocument()
  })

  it('keeps approval blocked after refresh returns conflict', async () => {
    revise.mockResolvedValue({ ok: false, error: 'stale_preview', stale: true })
    const refresh = vi.fn().mockResolvedValue({ ok: false, error: 'revision_conflict', stale: true })
    render(<PendingOperationCard pendingOperation={preview} onRevise={revise} onRefresh={refresh} onConfirmExecute={confirm} onPrepareStepUp={prepareStepUp} onVerifyStepUp={verifyStepUp} />)
    fireEvent.click(screen.getByRole('button', { name: 'chat.operation.remove Run' }))
    await waitFor(() => expect(screen.getByRole('button', { name: 'chat.operation.refresh' })).toBeInTheDocument())
    fireEvent.click(screen.getByRole('button', { name: 'chat.operation.refresh' }))
    await waitFor(() => expect(screen.getByText('chat.operation.staleUnavailable')).toBeInTheDocument())
    expect(screen.queryByRole('button', { name: 'chat.operation.refresh' })).not.toBeInTheDocument()
    expect(screen.queryByRole('button', { name: 'chat.operation.approve' })).not.toBeInTheDocument()
    expect(confirm).not.toHaveBeenCalled()
  })

  it('offers refresh after approval finds a stale preview', async () => {
    confirm.mockResolvedValue({ ok: false, error: 'stale_preview', stale: true })
    render(<PendingOperationCard pendingOperation={preview} onRevise={revise} onRefresh={vi.fn()} onConfirmExecute={confirm} onPrepareStepUp={prepareStepUp} onVerifyStepUp={verifyStepUp} />)
    fireEvent.click(screen.getByRole('button', { name: 'chat.operation.approve' }))
    await waitFor(() => expect(screen.getByRole('button', { name: 'chat.operation.refresh' })).toBeInTheDocument())
    expect(screen.queryByRole('button', { name: 'chat.operation.approve' })).not.toBeInTheDocument()
  })
})

it('renames a proposed title inline, cancels with Escape and retains the full editor', async () => {
  confirm.mockClear()
  revise.mockClear()
  const operation = makeCreateHabitsPreview(2)
  const revised = makeCreateHabitsPreview(2)
  revised.previewFingerprint = 'renamed-preview'
  revised.items![0]!.entityName = 'Read books'
  revised.items![0]!.fields[0]!.newValue = 'Read books'
  revised.items![0]!.fields[0]!.proposedValue = 'Read books'
  revise.mockResolvedValue({ ok: true, result: { isSuccess: true, cancelled: false, pendingOperationId: operation.id, error: null, preview: revised } })
  confirm.mockResolvedValue({ ok: true })
  render(<PendingOperationCard pendingOperation={operation} onRevise={revise} onConfirmExecute={confirm} onPrepareStepUp={prepareStepUp} onVerifyStepUp={verifyStepUp} />)
  const title = screen.getByRole('button', { name: 'Habit 1' })
  expect(title).not.toHaveAttribute('aria-expanded')
  fireEvent.click(title)
  let input = screen.getByRole('textbox', { name: 'chat.operation.field.title' })
  fireEvent.change(input, { target: { value: 'Discard me' } })
  fireEvent.keyDown(input, { key: 'Escape' })
  expect(screen.queryByRole('textbox')).not.toBeInTheDocument()
  expect(revise).not.toHaveBeenCalled()
  expect.soft(screen.getByRole('button', { name: 'Habit 1' })).toHaveFocus()
  fireEvent.click(screen.getByRole('button', { name: 'Habit 1' }))
  input = screen.getByRole('textbox', { name: 'chat.operation.field.title' })
  expect(input).toHaveValue('Habit 1')
  fireEvent.change(input, { target: { value: 'Read books' } })
  fireEvent.keyDown(input, { key: 'Enter' })
  fireEvent.blur(input)
  expect.soft(await screen.findByRole('button', { name: 'Read books' })).toHaveFocus()
  expect(screen.getAllByRole('group', { name: 'chat.preview.proposed' })).toHaveLength(1)
  expect(revise).toHaveBeenCalledExactlyOnceWith(operation.id, { previewFingerprint: 'create-preview', items: [{ itemId: '0', edits: { title: 'Read books' } }, { itemId: '1' }] })
  expect(confirm).not.toHaveBeenCalled()
  fireEvent.click(screen.getByRole('button', { name: 'chat.operation.edit' }))
  expect(screen.getByRole('textbox', { name: 'chat.operation.field.title' })).toHaveValue('Read books')
  fireEvent.click(screen.getByRole('button', { name: 'common.cancel' }))
  fireEvent.click(screen.getByRole('button', { name: 'chat.operation.approveCount.createHabits' }))
  await waitFor(() => expect(confirm).toHaveBeenCalledWith(operation.id))
})

it.each(['en', 'pt-BR'])('shows icons beside readable titles without chevrons or icon instructions in %s', locale => {
  visibleLocale.language = locale
  visibleLocale.actual = true
  const operation = makeCreateHabitsPreview(1)
  const item = operation.items![0]!
  item.fields.push({ ...item.fields[0]!, field: 'emoji', newValue: '🩺', proposedValue: '🩺' })
  const { container } = render(<PendingOperationCard pendingOperation={operation} onConfirmExecute={confirm} onPrepareStepUp={prepareStepUp} onVerifyStepUp={verifyStepUp} />)
  expect(screen.getByText('🩺').closest('[data-personal-text-action]')).toHaveTextContent('Habit 1')
  expect(screen.getByRole('button', { name: 'Habit 1' })).toHaveAttribute('aria-expanded', 'false')
  expect(screen.getByText('🩺').parentElement?.querySelector('svg')).toBeNull()
  expect(container.textContent).not.toMatch(/Usar 🩺|Use 🩺/)
})

it('submits a title revision on blur and preserves a failed draft for retry', async () => {
  confirm.mockClear()
  visibleLocale.actual = false
  const operation = makeCreateHabitsPreview(1)
  const reviseTitle = vi.fn().mockResolvedValue({ ok: false, error: 'invalid_revision' })
  render(<PendingOperationCard pendingOperation={operation} onRevise={reviseTitle} onConfirmExecute={confirm} onPrepareStepUp={prepareStepUp} onVerifyStepUp={verifyStepUp} />)
  fireEvent.click(screen.getByRole('button', { name: 'Habit 1' }))
  const input = screen.getByRole('textbox', { name: 'chat.operation.field.title' })
  fireEvent.change(input, { target: { value: 'Read books' } })
  fireEvent.blur(input)
  await waitFor(() => expect(reviseTitle).toHaveBeenCalledExactlyOnceWith(operation.id, { previewFingerprint: 'create-preview', items: [{ itemId: '0', edits: { title: 'Read books' } }] }))
  await waitFor(() => expect(input).toBeEnabled())
  expect(input).toHaveValue('Read books')
  const approve = screen.getByRole('button', { name: 'chat.operation.approveCount.createHabits' })
  expect(screen.getByText('chat.operation.invalid')).toBeInTheDocument()
  expect(approve).toBeDisabled()
  fireEvent.click(approve)
  expect(confirm).not.toHaveBeenCalled()
  fireEvent.change(input, { target: { value: 'Habit 1' } })
  expect(approve).toBeEnabled()
  fireEvent.change(input, { target: { value: 'Read books' } })
  expect(approve).toBeDisabled()
  const revised = makeCreateHabitsPreview(1)
  revised.previewFingerprint = 'accepted-title'
  revised.items![0]!.entityName = 'Read books'
  revised.items![0]!.fields[0]!.newValue = 'Read books'
  revised.items![0]!.fields[0]!.proposedValue = 'Read books'
  reviseTitle.mockResolvedValue({ ok: true, result: { isSuccess: true, cancelled: false, pendingOperationId: operation.id, error: null, preview: revised } })
  fireEvent.keyDown(input, { key: 'Enter' })
  await screen.findByRole('button', { name: 'Read books' })
  expect(approve).toBeEnabled()
})

it('discards an unmounted title draft after refreshing a stale rename with the same item id', async () => {
  visibleLocale.actual = false
  confirm.mockClear()
  confirm.mockResolvedValue({ ok: true })
  const operation = makeCreateHabitsPreview(1)
  const refreshed = { ...makeCreateHabitsPreview(1), previewFingerprint: 'refreshed-preview' }
  const reviseTitle = vi.fn().mockResolvedValue({ ok: false, stale: true, error: 'stale_preview' })
  const refresh = vi.fn().mockResolvedValue({ ok: true, result: { isSuccess: true, cancelled: false, pendingOperationId: operation.id, error: null, preview: refreshed } })
  render(<PendingOperationCard pendingOperation={operation} onRevise={reviseTitle} onRefresh={refresh} onConfirmExecute={confirm} onPrepareStepUp={prepareStepUp} onVerifyStepUp={verifyStepUp} />)
  fireEvent.click(screen.getByRole('button', { name: 'Habit 1' }))
  const input = screen.getByRole('textbox', { name: 'chat.operation.field.title' })
  fireEvent.change(input, { target: { value: 'Discarded draft' } })
  fireEvent.keyDown(input, { key: 'Enter' })
  fireEvent.click(await screen.findByRole('button', { name: 'chat.operation.refresh' }))
  await screen.findByRole('button', { name: 'Habit 1' })
  expect(refresh).toHaveBeenCalledExactlyOnceWith(operation.id)
  expect(refreshed.items![0]!.itemId).toBe(operation.items![0]!.itemId)
  expect(screen.queryByRole('textbox')).not.toBeInTheDocument()
  const approve = screen.getByRole('button', { name: 'chat.operation.approveCount.createHabits' })
  expect(approve).toBeEnabled()
  fireEvent.click(approve)
  await waitFor(() => expect(confirm).toHaveBeenCalledWith(operation.id))
})

it('reveals full deletion names without opening the rename editor', () => {
  revise.mockClear()
  const operation = makeDeleteHabitsPreview(2)
  const names = ['Read every book about the places around the world before breakfast in the kitchen', 'Read every book about the places around the world before breakfast on the balcony']
  operation.items!.forEach((item, index) => { item.entityName = names[index]! })
  const { container } = render(<PendingOperationCard pendingOperation={operation} onRevise={revise} onConfirmExecute={confirm} onPrepareStepUp={prepareStepUp} onVerifyStepUp={verifyStepUp} />)
  for (const name of names) {
    const control = screen.getByRole('button', { name })
    fireEvent.click(control)
    expect(container.querySelector('[data-personal-text-expanded]')).toHaveTextContent(name)
    expect(screen.queryByRole('textbox')).not.toBeInTheDocument()
    fireEvent.click(control)
  }
  expect(revise).not.toHaveBeenCalled()
})

describe('parent choice previews', () => {
  beforeEach(() => { visibleLocale.actual = false; visibleLocale.language = 'en'; revise.mockReset(); confirm.mockReset() })
  it.each(['en', 'pt-BR'])('requires only offered parents before approval in %s', async locale => {
    visibleLocale.actual = true
    visibleLocale.language = locale
    const operation = makeParentChoicePreview()
    render(<PendingOperationCard pendingOperation={operation} onRevise={revise} onConfirmExecute={confirm} onPrepareStepUp={prepareStepUp} onVerifyStepUp={verifyStepUp} />)
    expect(screen.getAllByRole('radiogroup')).toHaveLength(2)
    expect(screen.getAllByRole('radio')).toHaveLength(6)
    const approve = () => screen.getByRole('button', { name: locale === 'en' ? 'Create 2 habits' : 'Criar 2 hábitos' })
    expect(approve()).toBeDisabled()
    expect(approve()).toHaveAccessibleDescription(locale === 'en' ? 'Choose where each item goes before approving.' : 'Escolha onde cada item fica antes de aprovar.')
    fireEvent.click(screen.getAllByRole('radio', { name: 'Post Lunch' })[0]!)
    expect(revise).toHaveBeenCalledWith(operation.id, { previewFingerprint: operation.previewFingerprint, items: [
      { itemId: '0', edits: { parent_habit_id: '11111111-1111-1111-1111-111111111111' } }, { itemId: '1' },
    ] })
  })
})

describe('parent choice revision', () => {
  beforeEach(() => { visibleLocale.actual = false; visibleLocale.language = 'en'; revise.mockReset(); confirm.mockReset() })
  it.each(['11111111-1111-1111-1111-111111111111', null])('resolves every item through revision, including %s', async value => {
    const operation = makeParentChoicePreview()
    let accepted = operation
    revise.mockImplementation((_id, request) => {
      const edit = request.items.find((item: { edits?: Record<string, unknown> }) => item.edits)
      accepted = resolveParentChoicePreview(accepted, edit.itemId, edit.edits.parent_habit_id)
      return Promise.resolve({ ok: true, result: { isSuccess: true, error: null, pendingOperationId: operation.id, preview: accepted, cancelled: false } })
    })
    confirm.mockResolvedValue({ ok: true })
    const settled = vi.fn()
    render(<PendingOperationCard pendingOperation={operation} onRevise={revise} onStateChange={settled} onConfirmExecute={confirm} onPrepareStepUp={prepareStepUp} onVerifyStepUp={verifyStepUp} />)
    const choose = () => value === null ? screen.getAllByRole('radio', { name: 'habits.moveParent.toRoot' })[0]! : screen.getAllByRole('radio', { name: 'Post Lunch' })[0]!
    fireEvent.click(choose())
    await waitFor(() => expect(screen.getAllByRole('radiogroup')).toHaveLength(1))
    expect(screen.getByRole('button', { name: /approveCount/ })).toBeDisabled()
    expect(settled).toHaveBeenLastCalledWith(expect.objectContaining({ operation: expect.objectContaining({ previewFingerprint: accepted.previewFingerprint }) }))
    fireEvent.click(choose())
    await waitFor(() => expect(screen.queryByRole('radiogroup')).not.toBeInTheDocument())
    expect(revise).toHaveBeenLastCalledWith(operation.id, { previewFingerprint: 'parent-choice-preview-0', items: [{ itemId: '0' }, { itemId: '1', edits: { parent_habit_id: value } }] })
    fireEvent.click(screen.getByRole('button', { name: /approveCount/ }))
    await waitFor(() => expect(confirm).toHaveBeenCalledWith(operation.id))
  })

  it('shows a resolved parent name without choices', () => {
    const operation = resolveParentChoicePreview(makeParentChoicePreview(1), '0', '11111111-1111-1111-1111-111111111111')
    render(<PendingOperationCard pendingOperation={operation} onRevise={revise} onConfirmExecute={confirm} onPrepareStepUp={prepareStepUp} onVerifyStepUp={verifyStepUp} />)
    expect(screen.queryByRole('radiogroup')).not.toBeInTheDocument()
    expect(screen.getByText(/Post Lunch/)).toBeInTheDocument()
    expect(screen.getByRole('button', { name: /approveCount/ })).toBeEnabled()
  })

  it('discards a late choice response after replacement', async () => {
    const operation = makeParentChoicePreview(1)
    const settled = vi.fn()
    let finish!: (response: PendingOperationRevisionResponse) => void
    revise.mockReturnValue(new Promise<PendingOperationRevisionResponse>(resolve => { finish = resolve }))
    const props = { onRevise: revise, onStateChange: settled, onConfirmExecute: confirm, onPrepareStepUp: prepareStepUp, onVerifyStepUp: verifyStepUp }
    const view = render(<PendingOperationCard pendingOperation={operation} {...props} />)
    fireEvent.click(screen.getAllByRole('radio')[0]!)
    const replacement = { ...makeParentChoicePreview(1), previewFingerprint: 'replacement' }
    replacement.items![0]!.fieldOptions![0]!.options = [{ value: null, label: 'No parent' }]
    view.rerender(<PendingOperationCard pendingOperation={replacement} {...props} />)
    await act(async () => { finish({ ok: true, result: { isSuccess: true, error: null, pendingOperationId: operation.id, preview: { ...resolveParentChoicePreview(operation, '0', null), changes: [], changeTargetCount: 1 }, cancelled: false } }) })
    expect(settled).not.toHaveBeenCalled()
    expect(screen.queryByRole('radio', { name: 'Post Lunch' })).not.toBeInTheDocument()
    expect(screen.getAllByRole('radio')).toHaveLength(1)
    expect(screen.getByRole('button', { name: /approveCount/ })).toBeDisabled()
  })

  it('retains unresolved options after a revision failure and replaces them on a new preview', async () => {
    revise.mockResolvedValue({ ok: false, error: 'option_not_offered' })
    const operation = makeParentChoicePreview(1)
    const props = { onRevise: revise, onConfirmExecute: confirm, onPrepareStepUp: prepareStepUp, onVerifyStepUp: verifyStepUp }
    const view = render(<PendingOperationCard pendingOperation={operation} {...props} />)
    fireEvent.click(screen.getAllByRole('radio')[0]!)
    await waitFor(() => expect(screen.getByText('chat.operation.invalid')).toBeInTheDocument())
    expect(screen.getByRole('button', { name: /approveCount/ })).toBeDisabled()
    expect(screen.getAllByRole('radio')).toHaveLength(3)
    const replacement = makeParentChoicePreview(1)
    replacement.previewFingerprint = 'replacement'
    replacement.items![0]!.fieldOptions![0]!.options = [{ value: null, label: 'No parent' }]
    view.rerender(<PendingOperationCard pendingOperation={replacement} {...props} />)
    expect(screen.queryByRole('radio', { name: 'Post Lunch' })).not.toBeInTheDocument()
    expect(screen.getAllByRole('radio')).toHaveLength(1)
    expect(screen.getByRole('button', { name: /approveCount/ })).toBeDisabled()
  })

  it('keeps older previews unchanged and permits rejection of an unresolved batch', async () => {
    const props = { onRevise: revise, onConfirmExecute: confirm, onPrepareStepUp: prepareStepUp, onVerifyStepUp: verifyStepUp }
    const view = render(<PendingOperationCard pendingOperation={makeCreateHabitsPreview(1)} {...props} />)
    expect(screen.queryByRole('radiogroup')).not.toBeInTheDocument()
    expect(screen.getByRole('button', { name: /approveCount/ })).toBeEnabled()
    view.rerender(<PendingOperationCard pendingOperation={makeParentChoicePreview(1)} {...props} />)
    revise.mockResolvedValue({ ok: true, result: { isSuccess: true, error: null, pendingOperationId: null, preview: null, cancelled: true } })
    fireEvent.click(screen.getByRole('button', { name: 'chat.operation.reject' }))
    await waitFor(() => expect(revise).toHaveBeenCalledWith(expect.any(String), { previewFingerprint: 'parent-choice-preview', items: [] }))
    expect(confirm).not.toHaveBeenCalled()
  })
})

describe('parent choice keyboard focus', () => {
  beforeEach(() => { visibleLocale.actual = false; visibleLocale.language = 'en' })
  it.each([2, 1])('continues after resolving a choice with %i items', async count => {
    const operation = makeParentChoicePreview(count)
    let finish!: (response: PendingOperationRevisionResponse) => void
    const onRevise = vi.fn().mockReturnValue(new Promise<PendingOperationRevisionResponse>(resolve => { finish = resolve }))
    render(<PendingOperationCard pendingOperation={operation} onRevise={onRevise} onConfirmExecute={confirm} onPrepareStepUp={prepareStepUp} onVerifyStepUp={verifyStepUp} />)
    const chosen = screen.getAllByRole('radio')[0]!
    chosen.focus()
    await userEvent.keyboard('{Enter}')
    expect.soft(chosen).toHaveFocus()
    expect(onRevise).toHaveBeenCalledOnce()
    await act(async () => { finish({ ok: true, result: { isSuccess: true, error: null, pendingOperationId: operation.id, preview: { ...resolveParentChoicePreview(operation, '0', '11111111-1111-1111-1111-111111111111'), changes: [], changeTargetCount: count || 1 }, cancelled: false } }) })
    await waitFor(() => expect(count === 2 ? screen.getAllByRole('radio')[0] : screen.getByRole('button', { name: /approveCount/ })).toHaveFocus())
  })

  it('keeps the chosen option focused after a failed revision', async () => {
    let finish!: (response: PendingOperationRevisionResponse) => void
    const onRevise = vi.fn().mockReturnValue(new Promise<PendingOperationRevisionResponse>(resolve => { finish = resolve }))
    render(<PendingOperationCard pendingOperation={makeParentChoicePreview()} onRevise={onRevise} onConfirmExecute={confirm} onPrepareStepUp={prepareStepUp} onVerifyStepUp={verifyStepUp} />)
    const chosen = screen.getAllByRole('radio')[0]!
    chosen.focus()
    await userEvent.keyboard('{Enter}')
    expect.soft(chosen).toHaveFocus()
    await act(async () => { finish({ ok: false, error: 'option_not_offered' }) })
    expect(screen.getAllByRole('radio')[0]).toHaveFocus()
  })

  it('preserves focus moved outside the preview during revision', async () => {
    const operation = makeParentChoicePreview()
    let finish!: (response: PendingOperationRevisionResponse) => void
    const onRevise = vi.fn().mockReturnValue(new Promise<PendingOperationRevisionResponse>(resolve => { finish = resolve }))
    render(<><button>Elsewhere</button><PendingOperationCard pendingOperation={operation} onRevise={onRevise} onConfirmExecute={confirm} onPrepareStepUp={prepareStepUp} onVerifyStepUp={verifyStepUp} /></>)
    screen.getAllByRole('radio')[0]!.focus()
    await userEvent.keyboard('{Enter}')
    screen.getByRole('button', { name: 'Elsewhere' }).focus()
    await act(async () => { finish({ ok: true, result: { isSuccess: true, error: null, pendingOperationId: operation.id, preview: { ...resolveParentChoicePreview(operation, '0', null), changes: [], changeTargetCount: 2 }, cancelled: false } }) })
    expect(screen.getByRole('button', { name: 'Elsewhere' })).toHaveFocus()
  })
})

it('edits an offered parent in Full Edit before saving the preview', async () => {
  visibleLocale.actual = false
  const operation = makeParentChoicePreview(1)
  const onRevise = vi.fn().mockResolvedValue({ ok: false, error: 'invalid_revision' })
  render(<PendingOperationCard pendingOperation={operation} onRevise={onRevise} onConfirmExecute={confirm} onPrepareStepUp={prepareStepUp} onVerifyStepUp={verifyStepUp} />)
  fireEvent.click(screen.getByRole('button', { name: 'chat.operation.edit' }))
  const groups = screen.getAllByRole('radiogroup')
  fireEvent.click(within(groups.at(-1)!).getByRole('radio', { name: 'habits.moveParent.toRoot' }))
  expect(onRevise).not.toHaveBeenCalled()
  fireEvent.click(screen.getByRole('button', { name: 'common.save' }))
  await waitFor(() => expect(onRevise).toHaveBeenCalledWith(operation.id, { previewFingerprint: operation.previewFingerprint, items: [{ itemId: '0', edits: { parent_habit_id: null } }] }))
})


describe('placement preview', () => {
  beforeEach(() => { visibleLocale.actual = true; visibleLocale.language = 'en'; revise.mockReset() })

  it('shows the placement recommendation and switches the retained batch in place', async () => {
    const operation = makePlacementPreview()
    const next = { ...makePlacementPreview('new_parent'), previewFingerprint: 'placement-next' }
    revise.mockResolvedValue({ ok: true, result: { isSuccess: true, error: null, pendingOperationId: operation.id, cancelled: false, preview: next } })
    render(<PendingOperationCard pendingOperation={operation} onRevise={revise} onConfirmExecute={confirm} onPrepareStepUp={prepareStepUp} onVerifyStepUp={verifyStepUp} />)
    const group = screen.getByRole('radiogroup', { name: 'Placement for Habit 1' })
    expect(within(group).getAllByRole('radio')).toHaveLength(3)
    expect(screen.getByText(/You already keep 4 checklist items here/)).toBeInTheDocument()
    fireEvent.click(within(group).getByRole('radio', { name: 'New parent habit' }))
    await waitFor(() => expect(revise).toHaveBeenCalledExactlyOnceWith(operation.id, {
      previewFingerprint: operation.previewFingerprint, items: [{ itemId: '0', placement: 'new_parent' }, { itemId: '1' }],
    }))
    await waitFor(() => expect(screen.getByRole('radio', { name: 'New parent habit' })).toHaveAttribute('aria-checked', 'true'))
  })
})


describe('placement states', () => {
  beforeEach(() => { visibleLocale.actual = true; visibleLocale.language = 'en'; revise.mockReset(); confirm.mockReset() })

  it.each(['en', 'pt-BR'])('switches through every placement and preserves the draft in %s', async (locale) => {
    visibleLocale.language = locale
    const operation = makePlacementPreview()
    const settled = vi.fn()
    render(<PendingOperationCard pendingOperation={operation} onRevise={revise} onStateChange={settled} onConfirmExecute={confirm} onPrepareStepUp={prepareStepUp} onVerifyStepUp={verifyStepUp} />)
    for (const value of ['sub_habit', 'new_parent', 'checklist_item'] as const) {
      const next = { ...makePlacementPreview(value), previewFingerprint: `placement-${value}` }
      revise.mockResolvedValue({ ok: true, result: { isSuccess: true, error: null, pendingOperationId: operation.id, cancelled: false, preview: next } })
      const label = translateVisible(`chat.placement.option.${value}`, { name: 'Morning routine' })
      fireEvent.click(screen.getByRole('radio', { name: new RegExp(`^${label}`) }))
      await waitFor(() => expect(screen.getByRole('radio', { name: new RegExp(`^${label}`) })).toHaveAttribute('aria-checked', 'true'))
      const patch = settled.mock.lastCall![0]
      expect(patch.operation.items[0].fields).toEqual(operation.items![0]!.fields)
      expect(patch.operation.items[1]).toEqual(operation.items![1])
      expect(patch.operation.items[0].placement.recommended).toBe('checklist_item')
    }
    expect(revise.mock.calls.map((call) => call[1])).toEqual([
      { previewFingerprint: 'create-preview', items: [{ itemId: '0', placement: 'sub_habit' }, { itemId: '1' }] },
      { previewFingerprint: 'placement-sub_habit', items: [{ itemId: '0', placement: 'new_parent' }, { itemId: '1' }] },
      { previewFingerprint: 'placement-new_parent', items: [{ itemId: '0', placement: 'checklist_item' }, { itemId: '1' }] },
    ])
    const row = screen.getByRole('radiogroup', { name: translateVisible('chat.placement.group', { name: 'Habit 1' }) }).closest('[data-proposed]')!
    expect(row.textContent).not.toContain('7:30 AM')
    expect(screen.getByText((locale === 'en' ? en : ptBR).chat.placement.checklistNote)).toBeInTheDocument()
    expect(confirm).not.toHaveBeenCalled()
  })

  it('blocks parallel actions while switching and retries after an offline failure', async () => {
    let resolveSwitch!: (response: PendingOperationRevisionResponse) => void
    revise.mockImplementationOnce(() => new Promise<PendingOperationRevisionResponse>((resolve) => { resolveSwitch = resolve }))
    const operation = makePlacementPreview()
    render(<PendingOperationCard pendingOperation={operation} onRevise={revise} onConfirmExecute={confirm} onPrepareStepUp={prepareStepUp} onVerifyStepUp={verifyStepUp} />)
    fireEvent.click(screen.getByRole('radio', { name: 'New parent habit' }))
    expect(screen.getByRole('button', { name: 'Create 2 habits' })).toBeDisabled()
    for (const radio of screen.getAllByRole('radio')) expect(radio).toHaveAttribute('aria-disabled', 'true')
    fireEvent.click(screen.getByRole('radio', { name: /Sub-habit in Morning routine/ }))
    expect(revise).toHaveBeenCalledTimes(1)
    await act(async () => { resolveSwitch({ ok: false, error: 'Offline' }); await Promise.resolve() })
    expect(screen.getByText(en.chat.operation.invalid)).toBeInTheDocument()
    expect(screen.getByRole('radio', { name: /Checklist item in Morning routine/ })).toHaveAttribute('aria-checked', 'true')
    const next = { ...makePlacementPreview('new_parent'), previewFingerprint: 'retried' }
    revise.mockResolvedValue({ ok: true, result: { isSuccess: true, error: null, pendingOperationId: operation.id, cancelled: false, preview: next } })
    fireEvent.click(screen.getByRole('radio', { name: 'New parent habit' }))
    await waitFor(() => expect(screen.getByRole('radio', { name: 'New parent habit' })).toHaveAttribute('aria-checked', 'true'))
    expect(screen.queryByText(en.chat.operation.invalid)).not.toBeInTheDocument()
    expect(confirm).not.toHaveBeenCalled()
  })

  it('withholds approval when the preview expired and refresh cannot recover it', async () => {
    revise.mockResolvedValue({ ok: false, error: 'pending_operation_not_found', stale: true })
    const refresh = vi.fn().mockResolvedValue({ ok: false, error: 'pending_operation_not_found', stale: true })
    render(<PendingOperationCard pendingOperation={makePlacementPreview()} onRevise={revise} onRefresh={refresh} onConfirmExecute={confirm} onPrepareStepUp={prepareStepUp} onVerifyStepUp={verifyStepUp} />)
    fireEvent.click(screen.getByRole('radio', { name: 'New parent habit' }))
    await waitFor(() => expect(screen.getByText(en.chat.operation.stale)).toBeInTheDocument())
    expect(screen.queryByRole('button', { name: 'Create 2 habits' })).not.toBeInTheDocument()
    fireEvent.click(screen.getByRole('button', { name: en.chat.operation.refresh }))
    await waitFor(() => expect(screen.getByText(en.chat.operation.staleUnavailable)).toBeInTheDocument())
    expect(screen.queryByRole('button', { name: en.chat.operation.refresh })).not.toBeInTheDocument()
    expect(confirm).not.toHaveBeenCalled()
  })

  it('keeps the selected placement when the person revises a field after switching', async () => {
    const operation = makePlacementPreview()
    const switched = { ...makePlacementPreview('new_parent'), previewFingerprint: 'switched' }
    revise.mockResolvedValueOnce({ ok: true, result: { isSuccess: true, error: null, pendingOperationId: operation.id, cancelled: false, preview: switched } })
    render(<PendingOperationCard pendingOperation={operation} onRevise={revise} onConfirmExecute={confirm} onPrepareStepUp={prepareStepUp} onVerifyStepUp={verifyStepUp} />)
    fireEvent.click(screen.getByRole('radio', { name: 'New parent habit' }))
    await waitFor(() => expect(screen.getByRole('radio', { name: 'New parent habit' })).toHaveAttribute('aria-checked', 'true'))
    const renamed = structuredClone(switched)
    renamed.previewFingerprint = 'renamed'
    renamed.items![0]!.fields[0]!.newValue = 'Read books'
    renamed.items![0]!.fields[0]!.proposedValue = 'Read books'
    revise.mockResolvedValueOnce({ ok: true, result: { isSuccess: true, error: null, pendingOperationId: operation.id, cancelled: false, preview: renamed } })
    fireEvent.click(screen.getByRole('button', { name: en.chat.operation.edit }))
    fireEvent.change(screen.getByRole('textbox', { name: en.chat.operation.field.title }), { target: { value: 'Read books' } })
    fireEvent.click(screen.getByRole('button', { name: en.common.save }))
    await waitFor(() => expect(revise).toHaveBeenLastCalledWith(operation.id, {
      previewFingerprint: 'switched', items: [{ itemId: '0', edits: { title: 'Read books' } }, { itemId: '1' }],
    }))
    await waitFor(() => expect(screen.queryByRole('textbox', { name: en.chat.operation.field.title })).not.toBeInTheDocument())
    expect(screen.getByRole('radio', { name: 'New parent habit' })).toHaveAttribute('aria-checked', 'true')
  })
})


it.each((['en', 'pt-BR'] as const).flatMap(locale => (['enabled', 'atTime', 'before', 'scheduled', 'disabled'] as const).map(reminder => ({ locale, reminder }))))('keeps the $reminder reminder and each time bound to its words in the create preview in $locale', ({ locale, reminder }) => {
  visibleLocale.actual = true
  visibleLocale.language = locale
  const operation = makeReminderHabitPreview(reminder)
  const { container } = render(<PendingOperationCard pendingOperation={operation} onConfirmExecute={confirm} onPrepareStepUp={prepareStepUp} onVerifyStepUp={verifyStepUp} />)
  const meta = container.querySelector('[data-preview-item-meta]')!.textContent!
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
    const onConfirmExecute = vi.fn()
    const single = render(<PendingOperationCard pendingOperation={{ ...operation, items: operation.items!.slice(0, 1), changes: [], changeTargetCount: 1 }} onRevise={onRevise} onConfirmExecute={onConfirmExecute} onPrepareStepUp={prepareStepUp} onVerifyStepUp={verifyStepUp} />)
    expect(single.container.querySelector('[data-preview-item-meta]')).toHaveTextContent(messages.dates.today)
    single.unmount()
    const { container } = render(<PendingOperationCard pendingOperation={operation} onRevise={onRevise} onConfirmExecute={onConfirmExecute} onPrepareStepUp={prepareStepUp} onVerifyStepUp={verifyStepUp} />)
    fireEvent.click(screen.getByRole('button', { name: messages.chat.operation.reject }))
    await waitFor(() => expect(onRevise).toHaveBeenCalledExactlyOnceWith(operation.id, { previewFingerprint: operation.previewFingerprint, items: [] }))
    await waitFor(() => expect(screen.getByRole('status')).toHaveTextContent(translateVisible('chat.operation.rejected', { count: 5 })))
    expect(container.querySelectorAll('[data-preview-item-meta]')).toHaveLength(0)
    expect(onConfirmExecute).not.toHaveBeenCalled()
  })

  it.each(['en', 'pt-BR'])('names the one habit that moves, and strikes out only its old day after an edit in %s', async locale => {
    visibleLocale.language = locale
    const messages = locale === 'en' ? en : ptBR
    const plan = makeRestartPlanPreview()
    const [item] = plan.items!.slice(2, 3)
    const operation = { ...plan, items: [item!], changes: [], changeTargetCount: 1 }
    const revised = { ...item!, fields: item!.fields.map(field => ({ ...field, newValue: '2026-10-30', proposedValue: '2026-10-30' })) }
    const onRevise = vi.fn().mockResolvedValue({ ok: true, result: { cancelled: false, preview: { ...operation, items: [revised], previewFingerprint: 'edited' } } })
    const { container } = render(<PendingOperationCard pendingOperation={operation} onRevise={onRevise} onConfirmExecute={vi.fn()} onPrepareStepUp={prepareStepUp} onVerifyStepUp={verifyStepUp} />)
    const old = locale === 'en' ? 'Mon, Oct 26' : 'Seg., 26 de out.'
    expect(screen.getByRole('button', { name: item!.entityName })).toBeInTheDocument()
    expect(container.querySelector('s')!.textContent.replace(/\u00a0/g, ' ')).toBe(old)
    fireEvent.click(screen.getByRole('button', { name: messages.chat.operation.edit }))
    selectPreviewDate(messages.chat.operation.field.due_date, '2026-10-30')
    fireEvent.click(screen.getByRole('button', { name: messages.common.save }))
    expect(await screen.findByText(messages.chat.operation.edited, { exact: true })).toBeInTheDocument()
    expect(container.querySelector('s')!.textContent.replace(/\u00a0/g, ' ')).toBe(old)
    expect(container.querySelector('strong')!.textContent.replace(/\u00a0/g, ' ')).toBe(locale === 'en' ? 'Fri, Oct 30' : 'Sex., 30 de out.')
  })

  it.each(['en', 'pt-BR'])('renders each proposed date and preserves the batch when editing in %s', async locale => {
    visibleLocale.language = locale
    const messages = locale === 'en' ? en : ptBR
    const operation = makeRestartPlanPreview()
    const items = operation.items!
    const revised = items.map((item, index) => index === 0 ? { ...item, fields: item.fields.map(field => ({ ...field, newValue: '2026-10-30', proposedValue: '2026-10-30' })) } : item)
    const onRevise = vi.fn().mockResolvedValue({ ok: true, result: { cancelled: false, preview: { ...operation, items: revised, previewFingerprint: 'restart-edited' } } })
    const onConfirmExecute = vi.fn().mockResolvedValue({ ok: true, response: { operation: { status: 'Succeeded' } } })
    const { container } = render(<PendingOperationCard pendingOperation={operation} onRevise={onRevise} onConfirmExecute={onConfirmExecute} onPrepareStepUp={prepareStepUp} onVerifyStepUp={verifyStepUp} />)
    const expected = locale === 'en' ? ['Today', 'Today', 'Mon, Oct 26 → Today', 'Tue, Oct 27 → Tomorrow', 'Today → Wed, Nov 4'] : ['Hoje', 'Hoje', 'Seg., 26 de out. → Hoje', 'Ter., 27 de out. → Amanhã', 'Hoje → Qua., 4 de nov.']
    expect(Array.from(container.querySelectorAll('[data-preview-item-meta]'), row => row.textContent.replace(/\u00a0/g, ' '))).toEqual(expected.slice(1))
    fireEvent.click(screen.getByRole('button', { name: messages.chat.operation.edit }))
    selectPreviewDate(messages.chat.operation.field.due_date, '2026-10-30')
    fireEvent.click(screen.getByRole('button', { name: messages.common.save }))
    await waitFor(() => expect(onRevise).toHaveBeenCalledWith(operation.id, {
      previewFingerprint: operation.previewFingerprint,
      items: items.map((item, index) => ({ itemId: item.itemId, ...(index === 0 ? { edits: { due_date: '2026-10-30' } } : {}) })),
    }))
    await waitFor(() => expect(screen.queryByRole('dialog')).not.toBeInTheDocument())
    expect(Array.from(container.querySelectorAll('[data-preview-item-meta]'), row => row.textContent.replace(/\u00a0/g, ' '))).toEqual([`${messages.chat.operation.edited} · ${locale === 'en' ? 'Today → Fri, Oct 30' : 'Hoje → Sex., 30 de out.'}`, ...expected.slice(1)])
    expect(onConfirmExecute).not.toHaveBeenCalled()
    fireEvent.click(screen.getByRole('button', { name: translateVisible('chat.operation.approveCount.rescheduleHabits', { count: 5 }) }))
    await waitFor(() => expect(onConfirmExecute).toHaveBeenCalledExactlyOnceWith(operation.id))
  })
})


it.each(['en', 'pt-BR'])('shows the producer repeat reminder text in the preview in %s', (locale) => {
  visibleLocale.actual = true
  visibleLocale.language = locale
  const operation = makeReminderHabitPreview('enabled')
  const text = locale === 'en' ? 'Every 30 minutes; active 8:00 AM to 8:00 PM' : 'A cada 30 minutos; das 08:00 às 20:00'
  operation.items![0]!.fields.push({ entityId: 'habit', entityName: 'Water', field: 'repeat_reminder', oldValue: null, newValue: text, valueType: 'string', isEditable: false })
  const { container } = render(<PendingOperationCard pendingOperation={operation} onConfirmExecute={confirm} onPrepareStepUp={prepareStepUp} onVerifyStepUp={verifyStepUp} />)
  expect(container.querySelector('[data-preview-item-meta]')!.textContent!.replace(/\u00a0/g, ' ')).toContain(text)
})


it.each(['en', 'pt-BR'])('labels editable goal progress visibly and accessibly in %s', async locale => {
  visibleLocale.actual = true
  visibleLocale.language = locale
  const messages = locale === 'en' ? en : ptBR
  const operation = { ...makePendingWriteSummaryOperation(pendingWriteSummaryCases.find(scenario => scenario.name === 'set goal progress')!),
    displayName: 'update_goal_progress', actionKey: 'updateGoalProgress', previewFingerprint: 'goal-preview' }
  const onRevise = vi.fn().mockResolvedValue({ ok: false, error: 'invalid_revision' })
  const onExecute = vi.fn()
  render(<PendingOperationCard pendingOperation={operation} onRevise={onRevise} onConfirmExecute={onExecute} onPrepareStepUp={prepareStepUp} onVerifyStepUp={verifyStepUp} />)
  fireEvent.click(screen.getByRole('button', { name: messages.chat.operation.edit }))
  const editor = screen.getByRole('spinbutton', { name: messages.goals.progress })
  expect(screen.getByText(messages.goals.progress, { selector: 'label' })).toBeVisible()
  expect(editor).toHaveAccessibleName(messages.goals.progress)
  expect(editor).toHaveValue(100)
  fireEvent.change(editor, { target: { value: '110' } })
  fireEvent.click(screen.getByRole('button', { name: messages.common.save }))
  await waitFor(() => expect(onRevise).toHaveBeenCalledExactlyOnceWith(operation.id, {
    previewFingerprint: 'goal-preview', items: [{ itemId: operation.items![0]!.itemId, edits: { current_value: 110 } }],
  }))
  expect(onExecute).not.toHaveBeenCalled()
})

describe('offered preview fields', () => {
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
    render(<PendingOperationCard pendingOperation={operation} onRevise={onRevise} onConfirmExecute={confirm} onPrepareStepUp={prepareStepUp} onVerifyStepUp={verifyStepUp} />)
    fireEvent.click(screen.getByRole('button', { name: messages.chat.operation.edit }))
    fireEvent.change(screen.getByRole('textbox', { name: `${messages.chat.operation.field.title} 1` }), { target: { value: 'Read slowly' } })
    const removals = within(screen.getByRole('dialog')).getAllByRole('button', { name: `${messages.chat.operation.remove} ${messages.chat.operation.field.scheduled_reminders}` })
    expect(removals).toHaveLength(2)
    fireEvent.click(removals[0]!)
    await waitFor(() => expect(onRevise).toHaveBeenCalledExactlyOnceWith(operation.id, {
      previewFingerprint: 'preview-one', items: [{ itemId: '0', removeSuggestedFields: ['sub_habits/0/reminder_enabled', 'sub_habits/0/scheduled_reminders'] }],
    }))
    await waitFor(() => expect(within(screen.getByRole('dialog')).getByRole('button', { name: messages.common.save })).toBeEnabled())
    fireEvent.click(within(screen.getByRole('dialog')).getByRole('button', { name: messages.common.save }))
    await waitFor(() => expect(onRevise).toHaveBeenLastCalledWith(operation.id, {
      previewFingerprint: 'preview-two', items: [{ itemId: '0', edits: { sub_habits: [
        { title: 'Read slowly' }, { title: 'Stretch', reminder_enabled: true, scheduled_reminders: [{ time: '20:00', when: 'same_day' }] },
      ] } }],
    }))
    expect(confirm).not.toHaveBeenCalled()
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
    render(<PendingOperationCard pendingOperation={operation} onRevise={onRevise} onConfirmExecute={confirm} onPrepareStepUp={prepareStepUp} onVerifyStepUp={verifyStepUp} />)
    expect(document.querySelectorAll('[data-preview-item-meta]')).toHaveLength(1)
    expect(screen.getByText(messages.habits.form.newTask)).toBeVisible()
    expect(screen.getByText('🎆')).toBeVisible()
    const summary = document.querySelector('[data-preview-item-meta]')!.textContent!.replace(/\u00a0/g, ' ')
    expect(summary).toContain(locale === 'en' ? 'Thu, Dec 31' : 'Qui., 31 de dez.')
    expect(summary).toContain('8:30 PM')
    expect(summary).toContain(locale === 'en' ? 'Remind me the same day at 7:30 PM' : 'Lembrar no mesmo dia às 7:30 PM')
    expect(document.body.textContent).not.toMatch(/True|False|\[\{|reminder_enabled|scheduled_reminders/)
    fireEvent.click(screen.getByRole('button', { name: messages.chat.operation.edit }))
    expect(within(screen.getByRole('dialog')).queryByRole('button', { name: `${messages.chat.operation.remove} ${messages.chat.operation.field.reminder_enabled}` })).not.toBeInTheDocument()
    fireEvent.click(within(screen.getByRole('dialog')).getByRole('button', { name: `${messages.chat.operation.remove} ${messages.chat.operation.field.scheduled_reminders}` }))
    await waitFor(() => expect(onRevise).toHaveBeenCalledExactlyOnceWith(operation.id, {
      previewFingerprint: 'preview-one', items: [{ itemId: '0', removeSuggestedFields: ['reminder_enabled', 'scheduled_reminders'] }],
    }))
    expect(document.querySelector('[data-preview-item-meta]')!.textContent).not.toMatch(/7:30/)
    expect(screen.getByText('🎆')).toBeVisible()
    expect(confirm).not.toHaveBeenCalled()
    vi.useRealTimers()
  })
  it('retains the suggested reminder and its removal control after a failed revision', async () => {
    const operation = makeOfferedTaskPreview()
    const onRevise = vi.fn().mockResolvedValue({ ok: false, error: 'network_error' })
    render(<PendingOperationCard pendingOperation={operation} onRevise={onRevise} onConfirmExecute={confirm} onPrepareStepUp={prepareStepUp} onVerifyStepUp={verifyStepUp} />)
    fireEvent.click(screen.getByRole('button', { name: en.chat.operation.edit }))
    const removal = () => within(screen.getByRole('dialog')).getByRole('button', { name: 'Remove Scheduled reminders' })
    fireEvent.click(removal())
    await waitFor(() => expect(onRevise).toHaveBeenCalledOnce())
    await waitFor(() => expect(removal()).toBeEnabled())
    expect(document.querySelector('[data-preview-item-meta]')).toHaveTextContent('7:30')
    expect(screen.getByText('🎆')).toBeVisible()
    expect(confirm).not.toHaveBeenCalled()
  })
  it('clears optional active hours through their time controls before saving', async () => {
    const operation = makeOfferedPreview()
    const onRevise = vi.fn().mockResolvedValue({ ok: false, error: 'invalid_revision' })
    render(<PendingOperationCard pendingOperation={operation} onRevise={onRevise} onConfirmExecute={confirm} onPrepareStepUp={prepareStepUp} onVerifyStepUp={verifyStepUp} />)
    fireEvent.click(screen.getByRole('button', { name: en.chat.operation.edit }))
    const times = ['active_start', 'active_end'] as const
    for (const field of times) fireEvent.change(screen.getByRole('textbox', { name: en.chat.operation.field[field] }), { target: { value: '' } })
    fireEvent.click(within(screen.getByRole('dialog')).getByRole('button', { name: en.common.save }))
    await waitFor(() => expect(onRevise).toHaveBeenCalledWith(operation.id, { previewFingerprint: 'preview-one', items: [{ itemId: '0', edits: { repeat_reminder: { interval_minutes: 120 } } }] }))
  })
  it('keeps a relative reminder numeric after clearing the input', async () => {
    const operation = makeOfferedPreview()
    const field = { ...operation.items![0]!.fields[2]!, field: 'relative_reminders', proposedValue: [{ minutes_before: 15 }] }
    operation.items![0]!.fields = [field]
    const onRevise = vi.fn().mockResolvedValue({ ok: false, error: 'invalid_revision' })
    render(<PendingOperationCard pendingOperation={operation} onRevise={onRevise} onConfirmExecute={confirm} onPrepareStepUp={prepareStepUp} onVerifyStepUp={verifyStepUp} />)
    fireEvent.click(screen.getByRole('button', { name: en.chat.operation.edit }))
    fireEvent.change(screen.getByRole('spinbutton'), { target: { value: '' } })
    fireEvent.change(screen.getByRole('spinbutton'), { target: { value: '30' } })
    fireEvent.click(within(screen.getByRole('dialog')).getByRole('button', { name: en.common.save }))
    await waitFor(() => expect(onRevise).toHaveBeenCalledWith(operation.id, { previewFingerprint: 'preview-one', items: [{ itemId: '0', edits: { relative_reminders: [{ minutes_before: 30 }] } }] }))
  })
  it('edits the typed repeat reminder without executing the operation', async () => {
    const operation = makeOfferedPreview()
    const onRevise = vi.fn().mockResolvedValue({ ok: true, result: { isSuccess: true, error: null, pendingOperationId: operation.id, cancelled: false, preview: { changes: operation.changes, items: operation.items, changeTargetCount: 1, previewFingerprint: 'preview-two' } } })
    const execute = vi.fn()
    render(<PendingOperationCard pendingOperation={operation} onRevise={onRevise} onConfirmExecute={execute} onPrepareStepUp={prepareStepUp} onVerifyStepUp={verifyStepUp} />)
    expect(document.querySelector('[data-preview-item-meta]')).toHaveTextContent('Every 2 hours')
    fireEvent.click(screen.getByRole('button', { name: en.chat.operation.edit }))
    fireEvent.change(screen.getByRole('spinbutton', { name: en.chat.operation.field.interval_minutes }), { target: { value: '180' } })
    fireEvent.click(within(screen.getByRole('dialog')).getByRole('button', { name: en.common.save }))
    await waitFor(() => expect(onRevise).toHaveBeenCalledWith(operation.id, { previewFingerprint: 'preview-one', items: [{ itemId: '0', edits: { repeat_reminder: { interval_minutes: 180, active_start: '08:00', active_end: '22:00' } } }] }))
    expect(execute).not.toHaveBeenCalled()
  })
  it('removes the full offered reminder group and preserves the requested title', async () => {
    const operation = makeOfferedPreview()
    const items = operation.items!.map(item => ({ ...item, fields: item.fields.filter(field => field.provenance !== 'suggested') }))
    const onRevise = vi.fn().mockResolvedValue({ ok: true, result: { isSuccess: true, error: null, pendingOperationId: operation.id, cancelled: false, preview: { changes: items[0]!.fields, items, changeTargetCount: 1, previewFingerprint: 'preview-two' } } })
    const execute = vi.fn()
    render(<PendingOperationCard pendingOperation={operation} onRevise={onRevise} onConfirmExecute={execute} onPrepareStepUp={prepareStepUp} onVerifyStepUp={verifyStepUp} />)
    fireEvent.click(screen.getByRole('button', { name: en.chat.operation.edit }))
    fireEvent.click(within(screen.getByRole('dialog')).getByRole('button', { name: 'Remove Repeat reminder' }))
    await waitFor(() => expect(screen.queryByText('Every 2 hours')).not.toBeInTheDocument())
    expect(onRevise).toHaveBeenCalledExactlyOnceWith(operation.id, { previewFingerprint: 'preview-one', items: [{ itemId: '0', removeSuggestedFields: ['reminder_enabled', 'repeat_reminder'] }] })
    expect(screen.getByText('Water')).toBeVisible()
    expect(execute).not.toHaveBeenCalled()
  })
})

describe('created API key', () => {
  beforeEach(() => { visibleLocale.actual = false; visibleLocale.language = 'en' })
  it('shows the secret once with copy and never from the saved state', async () => {
    const writeText = vi.fn().mockResolvedValue(undefined)
    Object.defineProperty(navigator, 'clipboard', { configurable: true, value: { writeText } })
    prepareStepUp.mockResolvedValue({ ok: true, challengeId: 'challenge-1', confirmationToken: 'confirmation-1' })
    verifyStepUp.mockResolvedValue({ ok: true, response: makeCreateApiKeyExecutionResponse() })
    const onStateChange = vi.fn()
    const handlers = { onConfirmExecute: confirm, onPrepareStepUp: prepareStepUp, onVerifyStepUp: verifyStepUp }
    const view = render(<PendingOperationCard pendingOperation={makeCreateApiKeyPreview()} onStateChange={onStateChange} {...handlers} />)
    fireEvent.click(screen.getByRole('button', { name: 'chat.operation.stepUpAction' }))
    fireEvent.change(await screen.findByRole('textbox', { name: 'stepUp.codeLabel' }), { target: { value: '123456' } })
    fireEvent.click(screen.getByRole('button', { name: 'stepUp.confirm' }))

    expect(await screen.findByText(CREATED_API_KEY_SECRET)).toBeInTheDocument()
    fireEvent.click(screen.getByRole('button', { name: 'orbitMcp.copy' }))
    await waitFor(() => expect(writeText).toHaveBeenCalledWith(CREATED_API_KEY_SECRET))
    const savedState = onStateChange.mock.calls.at(-1)?.[0]
    expect(JSON.stringify(savedState)).not.toContain(CREATED_API_KEY_SECRET)

    view.unmount()
    render(<PendingOperationCard pendingOperation={makeCreateApiKeyPreview()} savedState={savedState} {...handlers} />)
    expect(screen.getByText('status.done')).toBeInTheDocument()
    expect(screen.queryByText(CREATED_API_KEY_SECRET)).not.toBeInTheDocument()
  })
})
