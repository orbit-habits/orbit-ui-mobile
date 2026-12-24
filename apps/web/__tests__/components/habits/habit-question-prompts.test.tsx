import { expectSmallSheetActions } from '@/__tests__/support/sheet-slots'
import { act, cleanup, fireEvent, render, screen } from '@testing-library/react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { createMockHabit } from '@orbit/shared/__tests__/factories'
import { enableTestFlags } from '@orbit/shared/test-support/flag-state'
import en from '@orbit/shared/i18n/en.json'
import ptBR from '@orbit/shared/i18n/pt-BR.json'
import { HabitListConfirmDialogs } from '@/components/habits/habit-list/confirm-dialogs'
import { ChecklistCompletePrompt, LogDatePrompt } from '@/components/habits/habit-detail-prompts'
import { useUIStore } from '@/stores/ui-store'

vi.mock('next-intl', () => ({ useTranslations: () => (key: string) => key }))

const date = '2026-09-12'
const root = createMockHabit({ id: 'root', title: 'Morning', scheduledDates: [date] })
const parent = createMockHabit({ id: 'parent', title: 'Stretch', parentId: root.id, scheduledDates: [date] })
const badRoot = createMockHabit({ id: 'bad-root', title: 'Sugar', isBadHabit: true, scheduledDates: [date] })
const badParent = createMockHabit({ id: 'bad-parent', title: 'Late snack', isBadHabit: true, parentId: root.id, scheduledDates: [date] })
const child = createMockHabit({ id: 'child', parentId: parent.id, scheduledDates: [date] })
const promptOf = (ancestorHabits: typeof root[], mode: 'log' | 'skip' = 'log', selectedCount = 1) => {
  const ancestors = ancestorHabits.map((habit) => ({ habit, mode }))
  return { ...ancestors[0]!, mode, childId: child.id, ancestors, selectedCount, date }
}

function catalogTranslator(messages: typeof en) {
  return (key: string, params?: Record<string, string | number | Date>) => {
    const raw = key.split('.').reduce<unknown>((current, part) => (current && typeof current === 'object' ? (current as Record<string, unknown>)[part] : undefined), messages)
    if (typeof raw !== 'string') return key
    return raw.replace(/\{(\w+)\}/g, (_, token: string) => String(params?.[token] ?? ''))
  }
}

function dialogCopySnapshot(dialog: HTMLElement) {
  const aria = [...dialog.querySelectorAll('[aria-label]')].map((node) => node.getAttribute('aria-label') ?? '')
  return [dialog.getAttribute('aria-label') ?? '', dialog.textContent, ...aria].join(' | ')
}

const handlers = () => ({
  onSelectParentAncestor: vi.fn(), onConfirmDelete: vi.fn(), onCancelDelete: vi.fn(), onDeleteClosed: vi.fn(),
  onConfirmDuplicate: vi.fn(), onCancelDuplicate: vi.fn(), onCancelParent: vi.fn(), onConfirmParent: vi.fn(),
})
type Handlers = ReturnType<typeof handlers>
function dialogs(spies: Handlers, props: Partial<React.ComponentProps<typeof HabitListConfirmDialogs>>) {
  return <HabitListConfirmDialogs t={(key) => key} parentPrompt={null} showDeleteConfirm={false} deletePending={false} deleteHabitName="" deleteDescendantCount={0} duplicateHabitName={null} {...spies} {...props} />
}
const answers = () => [...document.querySelectorAll<HTMLButtonElement>('[data-slot="sheet-actions"] button')]
const options = () => [...document.querySelectorAll<HTMLButtonElement>('[data-option-card]')]
const settle = () => act(() => vi.advanceTimersByTimeAsync(0))

beforeEach(() => { vi.useFakeTimers(); useUIStore.setState({ openOverlayIds: [] }) })
afterEach(() => { cleanup(); vi.useRealTimers() })

describe('web habit prompts as one question', () => {
  it('asks the parent question as the sheet title, with the two answers as the sheet actions, the positive answer first', async () => {
    enableTestFlags('orbit_guided_flows')
    const spies = handlers()
    render(dialogs(spies, { parentPrompt: promptOf([parent]) }))
    expect(screen.getByRole('dialog', { name: 'habits.autoLogParentTitle' })).toBeInTheDocument()
    expect(answers().map((answer) => answer.textContent)).toEqual(['habits.autoLogParentConfirm', 'common.notNow'])
    expect(options()).toHaveLength(0)
    expect(document.querySelector('[data-asset="orbit-mascot"]')).toBeNull()
    fireEvent.click(answers()[0]!)
    await settle()
    expect(spies.onConfirmParent).toHaveBeenCalledOnce()
    expect(spies.onCancelParent).not.toHaveBeenCalled()
  })

  it('sends the cancel of the parent prompt from the second answer', async () => {
    enableTestFlags('orbit_guided_flows')
    const spies = handlers()
    render(dialogs(spies, { parentPrompt: promptOf([parent]) }))
    fireEvent.click(answers()[1]!)
    await settle()
    expect(spies.onCancelParent).toHaveBeenCalledOnce()
    expect(spies.onConfirmParent).not.toHaveBeenCalled()
  })

  it('asks several ancestors with one confirm, the ancestor title and the choices in the body', async () => {
    enableTestFlags('orbit_guided_flows')
    const spies = handlers()
    render(dialogs(spies, { parentPrompt: promptOf([parent, root]) }))
    expect(screen.getByRole('dialog', { name: 'habits.autoLogParentTitle' })).toBeInTheDocument()
    expect(answers().map((answer) => answer.textContent)).toEqual(['chat.pendingOp.action.applyChanges', 'common.notNow'])
    expect(screen.getAllByRole('button')).toHaveLength(2)
    const boxes = screen.getAllByRole('checkbox')
    expect(boxes).toHaveLength(2)
    fireEvent.click(boxes[1]!)
    expect(spies.onSelectParentAncestor).toHaveBeenCalledWith(1, true)
    fireEvent.click(answers()[0]!)
    await settle()
    expect(spies.onConfirmParent).toHaveBeenCalledOnce()
  })

  it('titles the skip prompt with several ancestors as the skip title', () => {
    enableTestFlags('orbit_guided_flows')
    render(dialogs(handlers(), { parentPrompt: promptOf([parent, root], 'skip') }))
    expect(screen.getByRole('dialog', { name: 'habits.autoSkipParentTitle' })).toBeInTheDocument()
    expect(answers().map((answer) => answer.textContent)).toEqual(['chat.pendingOp.action.applyChanges', 'common.notNow'])
  })

  it('shows the same several ancestor sheet with the flag off', () => {
    enableTestFlags('orbit_guided_flows')
    render(dialogs(handlers(), { parentPrompt: promptOf([parent, root]) }))
    expect(screen.getByRole('dialog', { name: 'habits.autoLogParentTitle' })).toBeInTheDocument()
    expect(answers().map((answer) => answer.textContent)).toEqual(['chat.pendingOp.action.applyChanges', 'common.notNow'])
  })

  it('disables the confirm of several ancestors when no box is selected', async () => {
    enableTestFlags('orbit_guided_flows')
    const spies = handlers()
    render(dialogs(spies, { parentPrompt: promptOf([parent, root], 'log', 0) }))
    expect(answers()[0]!.disabled).toBe(true)
    fireEvent.click(answers()[0]!)
    await settle()
    expect(spies.onConfirmParent).not.toHaveBeenCalled()
  })

  it('draws each answer as a native button, so Enter and Space reach its handler, and fires only that handler', async () => {
    enableTestFlags('orbit_guided_flows')
    const spies = handlers()
    render(dialogs(spies, { duplicateHabitName: 'Read' }))
    const [, cancel] = answers()
    expect(answers().map((answer) => [answer.tagName, answer.type])).toEqual([['BUTTON', 'button'], ['BUTTON', 'button']])
    cancel!.focus()
    expect(document.activeElement).toBe(cancel)
    fireEvent.click(cancel!)
    await settle()
    expect(spies.onCancelDuplicate).toHaveBeenCalledOnce()
    expect(spies.onConfirmDuplicate).not.toHaveBeenCalled()
  })

  it('asks the duplicate question with quick options and sends the same request', async () => {
    enableTestFlags('orbit_guided_flows')
    const spies = handlers()
    render(dialogs(spies, { duplicateHabitName: 'Read' }))
    expect(screen.getByRole('dialog', { name: 'habits.duplicateConfirmTitle' })).toBeInTheDocument()
    expect(answers().map((answer) => answer.textContent)).toEqual(['habits.duplicateConfirm', 'common.notNow'])
    fireEvent.click(answers()[0]!)
    await settle()
    expect(spies.onConfirmDuplicate).toHaveBeenCalledOnce()
  })

  it('keeps the delete confirmation as a destructive confirmation with no quick option and no mascot', () => {
    enableTestFlags('orbit_guided_flows')
    render(dialogs(handlers(), { showDeleteConfirm: true, deleteHabitName: 'Read' }))
    expect(screen.getByRole('dialog', { name: 'habits.deleteConfirmTitle' })).toBeInTheDocument()
    expect(options()).toHaveLength(0)
    expect(screen.getByRole('button', { name: 'habits.deleteHabit' })).toBeInTheDocument()
    expect(document.querySelector('[data-asset="orbit-mascot"]')).toBeNull()
  })

  it('asks the checklist question after the last item', async () => {
    enableTestFlags('orbit_guided_flows')
    const onConfirm = vi.fn()
    render(<ChecklistCompletePrompt open name="Read" onCancel={vi.fn()} onConfirm={onConfirm} />)
    expect(screen.getByRole('dialog', { name: 'habits.checklistCompleteTitle' })).toBeInTheDocument()
    expect(screen.getByRole('dialog').querySelector('p')?.textContent).toBe('habits.checklistCompleteMessage')
    expect(answers().map((answer) => answer.textContent)).toEqual(['habits.checklistCompleteConfirm', 'common.notNow'])
    fireEvent.click(answers()[0]!)
    await settle()
    expect(onConfirm).toHaveBeenCalledOnce()
  })

  it.each([['log', 'habits.detail.logDateQuestion', 'habits.detail.logDateConfirmLog'], ['unlog', 'habits.detail.logDateUnlogQuestion', 'habits.detail.logDateConfirmUnlog']] as const)('asks one question before a %s on another date', async (intent, question, answer) => {
    enableTestFlags('orbit_guided_flows')
    const onConfirm = vi.fn()
    render(<LogDatePrompt pending={{ habitId: 'h', intent, date, name: 'Read', permanent: false }} fallbackName="Read" fallbackDate={date} language="en" onCancel={vi.fn()} onConfirm={onConfirm} />)
    expect(screen.getByRole('dialog', { name: question })).toBeInTheDocument()
    expect(answers().map((option) => option.textContent)).toEqual([answer, 'common.notNow'])
    fireEvent.click(answers()[0]!)
    await settle()
    expect(onConfirm).toHaveBeenCalledOnce()
  })

  it('keeps the confirmation for a removal that cannot be undone, and the current sheet with the flag off', () => {
    enableTestFlags('orbit_guided_flows')
    const view = render(<LogDatePrompt pending={{ habitId: 'h', intent: 'unlog', date, name: 'Read', permanent: true }} fallbackName="Read" fallbackDate={date} language="en" onCancel={vi.fn()} onConfirm={vi.fn()} />)
    expect(screen.getByRole('dialog', { name: 'habits.detail.logDateConfirmTitle' })).toBeInTheDocument()
    expect(screen.getByText('habits.detail.logDateConfirmPermanentUnlogMessage')).toBeInTheDocument()
    expect(options()).toHaveLength(0)
    view.unmount()
  })

  it('writes each question as a question and each answer in at most 4 words, in both locales', () => {
    for (const messages of [en, ptBR]) {
      const questions = [messages.habits.autoLogParentMessage, messages.habits.autoSkipParentMessage, messages.habits.autoSlipParentMessage, messages.habits.checklistCompleteMessage, messages.habits.duplicateConfirmTitle, messages.habits.detail.logDateQuestion, messages.habits.detail.logDateUnlogQuestion]
      for (const question of questions) expect(question.endsWith('?')).toBe(true)
      const answers = [messages.habits.autoLogParentConfirm, messages.habits.autoSkipParentConfirm, messages.habits.autoSlipParentConfirm, messages.habits.checklistCompleteConfirm, messages.habits.duplicateConfirm, messages.habits.detail.logDateConfirmLog, messages.habits.detail.logDateConfirmUnlog, messages.common.notNow]
      for (const answer of answers) expect(answer.split(' ').length).toBeLessThanOrEqual(4)
    }
  })

  it.each([
    ['en', en, 'All sub-habits slipped', 'Log a slip on "Late snack" too?', 'Log slip'],
    ['pt-BR', ptBR, 'Todos os sub-hábitos tiveram deslize', 'Registrar um deslize em "Late snack" também?', 'Registrar deslize'],
  ] as const)('renders neutral slip copy across single, guided and bad-chain prompts in %s without completion wording', (_locale, messages, slipTitle, slipAsk, slipConfirm) => {
    const t = catalogTranslator(messages)
    enableTestFlags('orbit_guided_flows')
    const guided = render(dialogs(handlers(), { t, parentPrompt: promptOf([badParent]) }))
    const guidedDialog = screen.getByRole('dialog', { name: slipTitle })
    expect(guidedDialog.querySelector('p')?.textContent).toBe(slipAsk)
    expect(answers().map((answer) => answer.textContent)).toEqual([slipConfirm, messages.common.notNow])
    expect(dialogCopySnapshot(guidedDialog)).not.toMatch(/\bcomplete\b|concluíd/i)
    expect(dialogCopySnapshot(guidedDialog)).not.toContain(messages.habits.autoLogParentConfirm)
    guided.unmount()

    render(dialogs(handlers(), { t, parentPrompt: promptOf([badParent, badRoot]) }))
    const chainDialog = screen.getByRole('dialog', { name: slipTitle })
    expect(answers().map((answer) => answer.textContent)).toEqual([messages.chat.pendingOp.action.applyChanges, messages.common.notNow])
    expect([...chainDialog.querySelectorAll('[data-slot="sheet-body"] [data-personal-text], [data-slot="sheet-body"] span.text-sm')].map((node) => node.textContent)).toEqual(['Late snack', slipConfirm, 'Sugar', slipConfirm])
    expect(dialogCopySnapshot(chainDialog)).not.toMatch(/\bcomplete\b|concluíd/i)
    expect(dialogCopySnapshot(chainDialog)).not.toContain(messages.habits.autoLogParentConfirm)
  })

  it.each([
    ['en', en, 'All sub-habits slipped', 'Log a slip on "Late snack" too?', 'Would you like to log "Morning" as complete?', ['Late snack', 'Log slip', 'Morning', 'Log']],
    ['pt-BR', ptBR, 'Todos os sub-hábitos tiveram deslize', 'Registrar um deslize em "Late snack" também?', 'Quer registrar "Morning" como concluído?', ['Late snack', 'Registrar deslize', 'Morning', 'Registrar']],
  ] as const)('gives each ancestor row its own copy in a mixed bad-and-good chain in %s', (_locale, messages, slipTitle, badAsk, goodAsk, rowTexts) => {
    const t = catalogTranslator(messages)
    render(dialogs(handlers(), { t, parentPrompt: promptOf([badParent, root]) }))
    const dialog = screen.getByRole('dialog', { name: slipTitle })
    expect(screen.getAllByRole('checkbox').map((box) => box.getAttribute('aria-label'))).toEqual([badAsk, goodAsk])
    expect([...dialog.querySelectorAll('[data-slot="sheet-body"] [data-personal-text], [data-slot="sheet-body"] span.text-sm')].map((node) => node.textContent)).toEqual([...rowTexts])
  })

  it('keeps the skip copy when all children of a bad parent were skipped', () => {
    enableTestFlags('orbit_guided_flows')
    render(dialogs(handlers(), { parentPrompt: promptOf([badParent], 'skip') }))
    expect(screen.getByRole('dialog', { name: 'habits.autoSkipParentTitle' })).toBeInTheDocument()
    expect(answers().map((answer) => answer.textContent)).toEqual(['habits.autoSkipParentConfirm', 'common.notNow'])
  })
})
