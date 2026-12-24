import { expectSmallSheetActions, sheetSlotButtons } from '@/__tests__/support/sheet-slots'
import React from 'react'
import type { ReactTestInstance } from 'react-test-renderer'
import { describe, expect, it, vi } from 'vitest'
import { createMockHabit } from '@orbit/shared/__tests__/factories'
import { enableTestFlags } from '@orbit/shared/test-support/flag-state'
import en from '@orbit/shared/i18n/en.json'
import ptBR from '@orbit/shared/i18n/pt-BR.json'
import { HabitListConfirmDialogs } from '@/components/habit-list/confirm-dialogs'
import { ChecklistCompletePrompt, LogDatePrompt } from '@/components/habits/habit-detail-prompts'

const TestRenderer = require('react-test-renderer')

vi.mock('@/components/ui/sheet', async () => await import('../../support/sheet-double'))
vi.mock('@/lib/use-app-theme', () => ({ useAppTheme: () => ({ currentScheme: 'purple', currentTheme: 'dark' }) }))
vi.mock('react-i18next', () => ({ useTranslation: () => ({ t: (key: string) => key }) }))

const date = '2026-09-12'
const root = createMockHabit({ id: 'root', title: 'Morning', scheduledDates: [date] })
const parent = createMockHabit({ id: 'parent', title: 'Stretch', parentId: root.id, scheduledDates: [date] })
const badRoot = createMockHabit({ id: 'bad-root', title: 'Sugar', isBadHabit: true, scheduledDates: [date] })
const badParent = createMockHabit({ id: 'bad-parent', title: 'Late snack', isBadHabit: true, parentId: root.id, scheduledDates: [date] })
const promptOf = (ancestorHabits: typeof root[], mode: 'log' | 'skip' = 'log', selectedCount = 1) => {
  const ancestors = ancestorHabits.map((habit) => ({ habit, mode }))
  return { ...ancestors[0]!, mode, childId: 'child', ancestors, selectedCount, date }
}
function catalogTranslator(messages: typeof en) {
  return (key: string, params?: Record<string, unknown>) => {
    const raw = key.split('.').reduce<unknown>((current, part) => (current && typeof current === 'object' ? (current as Record<string, unknown>)[part] : undefined), messages)
    if (typeof raw !== 'string') return key
    return raw.replace(/\{(\w+)\}/g, (_, token: string) => {
      const value = params?.[token]
      return typeof value === 'string' || typeof value === 'number' ? String(value) : ''
    })
  }
}
function treeCopySnapshot(tree: ReturnType<typeof TestRenderer.create>) {
  const texts = tree.root.findAll((node: ReactTestInstance) => typeof node.type === 'string' && String(node.type) === 'Text' && typeof node.props.children === 'string').map((node: ReactTestInstance) => String(node.props.children))
  const a11y = tree.root.findAll((node: ReactTestInstance) => typeof node.type === 'string' && typeof node.props.accessibilityLabel === 'string').map((node: ReactTestInstance) => String(node.props.accessibilityLabel))
  return [...sheetTitle(tree), ...labels(tree), ...texts, ...a11y].join(' | ')
}
const handlers = () => ({
  onSelectParentAncestor: vi.fn(), onConfirmDelete: vi.fn(), onCancelDelete: vi.fn(), onDeleteClosed: vi.fn(),
  onConfirmDuplicate: vi.fn(), onCancelDuplicate: vi.fn(), onCancelParent: vi.fn(), onConfirmParent: vi.fn(),
})
function mount(element: React.ReactElement) {
  let tree!: ReturnType<typeof TestRenderer.create>
  TestRenderer.act(() => { tree = TestRenderer.create(element) })
  return tree
}
function dialogs(spies: ReturnType<typeof handlers>, props: Partial<React.ComponentProps<typeof HabitListConfirmDialogs>>) {
  return mount(<HabitListConfirmDialogs t={(key) => key} parentPrompt={null} showDeleteConfirm={false} deletePending={false} deleteHabitName="" deleteDescendantCount={0} duplicateHabitName={null} {...spies} {...props} />)
}
const hosts = (tree: ReturnType<typeof TestRenderer.create>, testID: string): ReactTestInstance[] => tree.root.findAll((node: ReactTestInstance) => typeof node.type === 'string' && node.props.testID === testID)
const options = (tree: ReturnType<typeof TestRenderer.create>) => hosts(tree, 'option-card')
const answers = (tree: ReturnType<typeof TestRenderer.create>): ReactTestInstance[] => tree.root.findAll((node: ReactTestInstance) => typeof node.type === 'string' && /^button-(ghost|primary)-sm$/.test(String(node.props.testID)) && typeof node.props.onPress === 'function')
const labels = (tree: ReturnType<typeof TestRenderer.create>) => sheetSlotButtons(tree.root, 'SheetActions')
const sheetTitle = (tree: ReturnType<typeof TestRenderer.create>) => tree.root.findAll((node: ReactTestInstance) => String(node.type) === 'Sheet').map((node: ReactTestInstance) => node.props.title)
const sentences = (tree: ReturnType<typeof TestRenderer.create>, text: string) => tree.root.findAll((node: ReactTestInstance) => String(node.type) === 'Text' && node.props.children === text).map((node: ReactTestInstance) => node.props.children as string)
const press = (node: ReactTestInstance) => TestRenderer.act(() => { (node.props.onPress as () => void)() })
const mascots = (tree: ReturnType<typeof TestRenderer.create>) => tree.root.findAll((node: ReactTestInstance) => node.props.testID === 'orbit-mascot')

describe('Android habit prompts as one question', () => {
  it('asks the parent question as the sheet title, with the two answers as the sheet actions, the positive answer last', () => {
    enableTestFlags('orbit_guided_flows')
    const spies = handlers()
    const tree = dialogs(spies, { parentPrompt: promptOf([parent]) })
    expect(sheetTitle(tree)).toEqual(['habits.autoLogParentTitle'])
    expect(labels(tree)).toEqual(['habits.autoLogParentConfirm', 'common.notNow'])
    expect(options(tree)).toHaveLength(0)
    expectSmallSheetActions(tree.root)
    expect(mascots(tree)).toHaveLength(0)
    press(answers(tree)[0]!)
    expect(spies.onConfirmParent).toHaveBeenCalledOnce()
    expect(spies.onCancelParent).not.toHaveBeenCalled()
  })

  it('sends the cancel of the parent prompt from the first answer', () => {
    enableTestFlags('orbit_guided_flows')
    const spies = handlers()
    const tree = dialogs(spies, { parentPrompt: promptOf([parent]) })
    press(answers(tree)[1]!)
    expect(spies.onCancelParent).toHaveBeenCalledOnce()
    expect(spies.onConfirmParent).not.toHaveBeenCalled()
  })

  it('asks several ancestors with one confirm, the ancestor title and the choices in the body', () => {
    enableTestFlags('orbit_guided_flows')
    const spies = handlers()
    const tree = dialogs(spies, { parentPrompt: promptOf([parent, root]) })
    expect(sheetTitle(tree)).toEqual(['habits.autoLogParentTitle'])
    expect(labels(tree)).toEqual(['chat.pendingOp.action.applyChanges', 'common.notNow'])
    expect(hosts(tree, 'button-secondary-sm')).toHaveLength(0)
    const boxes: ReactTestInstance[] = tree.root.findAll((node: ReactTestInstance) => typeof node.type === 'string' && node.props.accessibilityRole === 'checkbox')
    expect(boxes).toHaveLength(2)
    press(boxes[1]!)
    expect(spies.onSelectParentAncestor).toHaveBeenCalledWith(1, true)
    press(answers(tree)[0]!)
    expect(spies.onConfirmParent).toHaveBeenCalledOnce()
  })

  it('titles the skip prompt with several ancestors as the skip title', () => {
    enableTestFlags('orbit_guided_flows')
    const tree = dialogs(handlers(), { parentPrompt: promptOf([parent, root], 'skip') })
    expect(sheetTitle(tree)).toEqual(['habits.autoSkipParentTitle'])
    expect(labels(tree)).toEqual(['chat.pendingOp.action.applyChanges', 'common.notNow'])
  })

  it('shows the same several ancestor sheet with the flag off', () => {
    const tree = dialogs(handlers(), { parentPrompt: promptOf([parent, root]) })
    expect(sheetTitle(tree)).toEqual(['habits.autoLogParentTitle'])
    expect(labels(tree)).toEqual(['chat.pendingOp.action.applyChanges', 'common.notNow'])
  })

  it('disables the confirm of several ancestors when no box is selected', () => {
    enableTestFlags('orbit_guided_flows')
    const spies = handlers()
    const tree = dialogs(spies, { parentPrompt: promptOf([parent, root], 'log', 0) })
    const confirm = answers(tree)[0]!
    expect((confirm.props.accessibilityState as { disabled?: boolean } | undefined)?.disabled ?? confirm.props.disabled).toBe(true)
    press(confirm)
    expect(spies.onConfirmParent).not.toHaveBeenCalled()
  })

  it('asks the duplicate question with quick options and sends the same request', () => {
    enableTestFlags('orbit_guided_flows')
    const spies = handlers()
    const tree = dialogs(spies, { duplicateHabitName: 'Read' })
    expect(sheetTitle(tree)).toEqual(['habits.duplicateConfirmTitle'])
    expect(labels(tree)).toEqual(['habits.duplicateConfirm', 'common.notNow'])
    press(answers(tree)[0]!)
    expect(spies.onConfirmDuplicate).toHaveBeenCalledOnce()
  })

  it('keeps the delete confirmation as a destructive confirmation with no quick option and no mascot', () => {
    enableTestFlags('orbit_guided_flows')
    const tree = dialogs(handlers(), { showDeleteConfirm: true, deleteHabitName: 'Read' })
    expect(sheetTitle(tree)).toEqual(['habits.deleteConfirmTitle'])
    expect(options(tree)).toHaveLength(0)
    expect(hosts(tree, 'button-destructive-sm')).toHaveLength(1)
    expect(mascots(tree)).toHaveLength(0)
  })

  it('asks the parent question with one confirm and no choice cards, without any flag', () => {
    const tree = dialogs(handlers(), { parentPrompt: promptOf([parent]) })
    expect(sheetTitle(tree)).toEqual(['habits.autoLogParentTitle'])
    expect(options(tree)).toHaveLength(0)
    expect(hosts(tree, 'button-primary-sm')).toHaveLength(1)
  })

  it('asks the checklist question after the last item, with or without the flag', () => {
    const off = mount(<ChecklistCompletePrompt open name="Read" onCancel={vi.fn()} onConfirm={vi.fn()} />)
    expect(sheetTitle(off)).toEqual(['habits.checklistCompleteTitle'])
    expect(sentences(off, 'habits.checklistCompleteMessage')).toEqual(['habits.checklistCompleteMessage'])
    expect(options(off)).toHaveLength(0)
    enableTestFlags('orbit_guided_flows')
    const onConfirm = vi.fn()
    const tree = mount(<ChecklistCompletePrompt open name="Read" onCancel={vi.fn()} onConfirm={onConfirm} />)
    expect(sheetTitle(tree)).toEqual(['habits.checklistCompleteTitle'])
    expect(sentences(tree, 'habits.checklistCompleteMessage')).toEqual(['habits.checklistCompleteMessage'])
    expect(labels(tree)).toEqual(['habits.checklistCompleteConfirm', 'common.notNow'])
    press(answers(tree)[0]!)
    expect(onConfirm).toHaveBeenCalledOnce()
  })

  it.each([['log', 'habits.detail.logDateQuestion', 'habits.detail.logDateConfirmLog'], ['unlog', 'habits.detail.logDateUnlogQuestion', 'habits.detail.logDateConfirmUnlog']] as const)('asks one question before a %s on another date', (intent, question, answer) => {
    enableTestFlags('orbit_guided_flows')
    const onConfirm = vi.fn()
    const tree = mount(<LogDatePrompt pending={{ habitId: 'h', intent, date, name: 'Read', permanent: false }} fallbackName="Read" fallbackDate={date} language="en" onCancel={vi.fn()} onConfirm={onConfirm} />)
    expect(sheetTitle(tree)).toEqual([question])
    expect(labels(tree)).toEqual([answer, 'common.notNow'])
    press(answers(tree)[0]!)
    expect(onConfirm).toHaveBeenCalledOnce()
  })

  it('keeps the confirmation for a removal that cannot be undone', () => {
    enableTestFlags('orbit_guided_flows')
    const tree = mount(<LogDatePrompt pending={{ habitId: 'h', intent: 'unlog', date, name: 'Read', permanent: true }} fallbackName="Read" fallbackDate={date} language="en" onCancel={vi.fn()} onConfirm={vi.fn()} />)
    expect(sheetTitle(tree)).toEqual(['habits.detail.logDateConfirmTitle'])
    expect(options(tree)).toHaveLength(0)
  })

  it.each([
    ['en', en, 'All sub-habits slipped', 'Log a slip on "Late snack" too?', 'Log slip'],
    ['pt-BR', ptBR, 'Todos os sub-hábitos tiveram deslize', 'Registrar um deslize em "Late snack" também?', 'Registrar deslize'],
  ] as const)('renders neutral slip copy across single, guided and bad-chain prompts in %s without completion wording', (_locale, messages, slipTitle, slipAsk, slipConfirm) => {
    const t = catalogTranslator(messages)
    const single = dialogs(handlers(), { t, parentPrompt: promptOf([badParent]) })
    expect(sheetTitle(single)).toEqual([slipTitle])
    expect(labels(single)).toEqual([slipConfirm, messages.common.notNow])
    expect(hosts(single, 'button-destructive-sm')).toHaveLength(0)
    expect(hosts(single, 'button-primary-sm')).toHaveLength(1)
    expect(mascots(single)).toHaveLength(0)
    expect(treeCopySnapshot(single)).toContain(slipAsk)
    expect(treeCopySnapshot(single)).not.toMatch(/\bcomplete\b|concluíd/i)
    expect(treeCopySnapshot(single)).not.toContain(messages.habits.autoLogParentConfirm)

    enableTestFlags('orbit_guided_flows')
    const guided = dialogs(handlers(), { t, parentPrompt: promptOf([badParent]) })
    expect(sheetTitle(guided)).toEqual([slipTitle])
    expect(labels(guided)).toEqual([slipConfirm, messages.common.notNow])
    expect(treeCopySnapshot(guided)).not.toMatch(/\bcomplete\b|concluíd/i)
    expect(treeCopySnapshot(guided)).not.toContain(messages.habits.autoLogParentConfirm)

    const chain = dialogs(handlers(), { t, parentPrompt: promptOf([badParent, badRoot]) })
    expect(sheetTitle(chain)).toEqual([slipTitle])
    expect(labels(chain)).toEqual([messages.chat.pendingOp.action.applyChanges, messages.common.notNow])
    const rowCaptions = chain.root.findAll((node: ReactTestInstance) => typeof node.type === 'string' && String(node.type) === 'Text' && node.props.children === slipConfirm)
    expect(rowCaptions).toHaveLength(2)
    expect(treeCopySnapshot(chain)).not.toMatch(/\bcomplete\b|concluíd/i)
    expect(treeCopySnapshot(chain)).not.toContain(messages.habits.autoLogParentConfirm)
  })

  it.each([
    ['en', en, 'All sub-habits slipped', 'Log a slip on "Late snack" too?', 'Would you like to log "Morning" as complete?', ['Log slip', 'Log']],
    ['pt-BR', ptBR, 'Todos os sub-hábitos tiveram deslize', 'Registrar um deslize em "Late snack" também?', 'Quer registrar "Morning" como concluído?', ['Registrar deslize', 'Registrar']],
  ] as const)('gives each ancestor row its own copy in a mixed bad-and-good chain in %s', (_locale, messages, slipTitle, badAsk, goodAsk, rowLabels) => {
    const t = catalogTranslator(messages)
    const tree = dialogs(handlers(), { t, parentPrompt: promptOf([badParent, root]) })
    expect(sheetTitle(tree)).toEqual([slipTitle])
    const boxes = tree.root.findAll((node: ReactTestInstance) => typeof node.type === 'string' && node.props.accessibilityRole === 'checkbox')
    expect(boxes.map((box: ReactTestInstance) => box.props.accessibilityLabel)).toEqual([badAsk, goodAsk])
    const actions = tree.root.findAll((node: ReactTestInstance) => typeof node.type === 'string' && String(node.type) === 'Text' && rowLabels.includes(node.props.children as never)).map((node: ReactTestInstance) => node.props.children)
    expect(actions).toEqual([...rowLabels])
  })

  it('keeps the skip copy when all children of a bad parent were skipped, with or without the flag', () => {
    const off = dialogs(handlers(), { parentPrompt: promptOf([badParent], 'skip') })
    expect(sheetTitle(off)).toEqual(['habits.autoSkipParentTitle'])
    expect(labels(off)).toEqual(['habits.autoSkipParentConfirm', 'common.notNow'])

    enableTestFlags('orbit_guided_flows')
    const on = dialogs(handlers(), { parentPrompt: promptOf([badParent], 'skip') })
    expect(sheetTitle(on)).toEqual(['habits.autoSkipParentTitle'])
    expect(labels(on)).toEqual(['habits.autoSkipParentConfirm', 'common.notNow'])
  })
})
