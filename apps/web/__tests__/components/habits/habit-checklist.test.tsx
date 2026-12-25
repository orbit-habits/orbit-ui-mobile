import { personalText } from '@/__tests__/support/personal-text'
import { describe, it, expect, vi, beforeEach } from 'vitest'
import { render, screen, fireEvent, waitFor, act, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import React from 'react'
import { createTranslator } from 'next-intl'
import en from '@orbit/shared/i18n/en.json'
import ptBR from '@orbit/shared/i18n/pt-BR.json'
import { HabitChecklist } from '@/components/habits/habit-checklist'
import type { ChecklistItem } from '@orbit/shared/types/habit'
import { MAX_CHECKLIST_ITEMS } from '@orbit/shared/validation'

const locale = vi.hoisted(() => ({ portuguese: false, english: false }))

vi.mock('next-intl', async (importOriginal) => ({
  ...(await importOriginal<typeof import('next-intl')>()),
  useTranslations: () => {
    if (locale.english) return createTranslator({ locale: 'en', messages: en })
    if (locale.portuguese) return createTranslator({ locale: 'pt-BR', messages: ptBR })
    const t = (key: string, params?: Record<string, unknown>) => {
      if (params && Object.keys(params).length > 0) {
        return `${key}(${JSON.stringify(params)})`
      }
      return key
    }
    return t
  },
}))

function ProposedChecklistHarness() {
  const [items, setItems] = React.useState<ChecklistItem[]>([{ text: 'Proposed step', isChecked: false }])
  const [proposedCount, setProposedCount] = React.useState(1)
  return <HabitChecklist items={items} editable proposedItemCount={proposedCount} onItemsChange={(next) => { setProposedCount(0); setItems(next) }} />
}

function makeItems(overrides?: Partial<ChecklistItem>[]): ChecklistItem[] {
  const defaults: ChecklistItem[] = [
    { text: 'Step 1', isChecked: false },
    { text: 'Step 2', isChecked: true },
    { text: 'Step 3', isChecked: false },
  ]
  if (!overrides) return defaults
  return overrides.map((o, i) => ({ ...defaults[i % defaults.length]!, ...o }) as ChecklistItem)
}

describe('HabitChecklist', () => {
  beforeEach(() => {
    vi.clearAllMocks()
    locale.portuguese = false
    locale.english = false
  })

  describe('rendering', () => {
    it('renders without crashing with empty items', () => {
      const { container } = render(<HabitChecklist items={[]} />)
      expect(screen.queryByRole('progressbar')).toBeNull()
      expect(container).toBeEmptyDOMElement()
    })

    it('retains the add control in an empty editor', () => {
      render(<HabitChecklist items={[]} editable />)
      expect(screen.getByRole('textbox', { name: 'habits.form.checklistPlaceholder' })).toBeVisible()
    })

    it('renders all checklist item texts', () => {
      const items = makeItems()
      render(<HabitChecklist items={items} />)
      expect(screen.getByText(personalText('Step 1'))).toBeDefined()
      expect(screen.getByText(personalText('Step 2'))).toBeDefined()
      expect(screen.getByText(personalText('Step 3'))).toBeDefined()
    })
  })

  describe('interactive mode', () => {
    it('renders checkboxes in interactive mode', () => {
      const items = makeItems()
      render(<HabitChecklist items={items} interactive />)
      const checkboxes = screen.getAllByRole('checkbox')
      expect(checkboxes).toHaveLength(3)
    })

    it('shows checklist progress on the normalized shared scale', () => {
      const items = makeItems()
      render(<HabitChecklist items={items} interactive />)
      const progressbar = screen.getByRole('progressbar')
      expect(progressbar).toBeDefined()
      expect(progressbar.getAttribute('aria-valuenow')).toBe(String(1 / 3))
      expect(progressbar.getAttribute('aria-valuemax')).toBe('1')
    })

    it('shows progress counter text', () => {
      const items = makeItems()
      render(<HabitChecklist items={items} interactive />)
      expect(screen.getByText('1/3')).toBeDefined()
    })

    it('calls onToggle when checkbox is clicked', () => {
      const onToggle = vi.fn()
      const items = makeItems()
      render(<HabitChecklist items={items} interactive onToggle={onToggle} />)
      const checkboxes = screen.getAllByRole('checkbox')
      fireEvent.click(checkboxes[0]!)
      expect(onToggle).toHaveBeenCalledExactlyOnceWith(0)
    })

    it('checks the actual item body exactly once without a disclosure for readable text', () => {
      const onToggle = vi.fn()
      const onItemsChange = vi.fn()
      render(<HabitChecklist items={makeItems()} interactive onToggle={onToggle} onItemsChange={onItemsChange} />)
      fireEvent.click(screen.getByRole('button', { name: 'Step 3' }))
      expect(onToggle).toHaveBeenCalledExactlyOnceWith(2)
      expect(onItemsChange).not.toHaveBeenCalled()
      expect(screen.getByRole('button', { name: 'Step 3' })).not.toHaveAttribute('aria-expanded')
    })

    it('shows reset button when at least one item is checked', () => {
      const items = makeItems()
      render(<HabitChecklist items={items} interactive />)
      expect(screen.getByLabelText('habits.form.resetChecklist')).toBeDefined()
    })

    it('calls onReset when reset button is clicked', () => {
      const onReset = vi.fn()
      const items = makeItems()
      render(<HabitChecklist items={items} interactive onReset={onReset} />)
      fireEvent.click(screen.getByLabelText('habits.form.resetChecklist'))
      expect(onReset).toHaveBeenCalledOnce()
    })

    it('keeps structural clear in the editor', () => {
      render(<HabitChecklist items={makeItems()} interactive />)
      expect(screen.queryByLabelText('habits.form.clearChecklist')).toBeNull()
    })

    it('does not show reset when no items are checked', () => {
      const items = [
        { text: 'A', isChecked: false },
        { text: 'B', isChecked: false },
      ]
      render(<HabitChecklist items={items} interactive />)
      expect(screen.queryByLabelText('habits.form.resetChecklist')).toBeNull()
    })

    it('keeps checked items readable without striking their labels', () => {
      const items = [{ text: 'Done task', isChecked: true }]
      render(<HabitChecklist items={items} interactive />)
      const span = screen.getByText(personalText('Done task'))
      expect(span).toBeVisible()
      expect(screen.getByRole('checkbox', { name: 'Done task' })).toBeChecked()
      expect(getComputedStyle(span).textDecorationLine).not.toBe('line-through')
    })

    it('shows complete progress when all items are checked', () => {
      const items = [
        { text: 'A', isChecked: true },
        { text: 'B', isChecked: true },
      ]
      render(<HabitChecklist items={items} interactive />)
      const progressbar = screen.getByRole('progressbar')
      expect(progressbar.getAttribute('aria-valuenow')).toBe('1')
      expect(progressbar).toHaveAttribute('data-complete', 'true')
    })
  })

  describe('editable mode', () => {
    it('localizes the editable drag instructions in Portuguese', () => {
      locale.portuguese = true
      render(<HabitChecklist items={[{ text: 'Preparar café', isChecked: false }]} editable />)
      const row = screen.getByRole('button', { name: 'Mover Preparar café' })
      expect(document.getElementById(row.getAttribute('aria-describedby')!)?.textContent).toContain('barra de espaço')
      expect(document.getElementById(row.getAttribute('aria-describedby')!)?.textContent).not.toContain('To pick up')
    })

    it('localizes each editable sortable role in Portuguese', () => {
      locale.portuguese = true
      const { container } = render(<HabitChecklist items={makeItems()} editable />)
      const sortables = container.querySelectorAll('[aria-roledescription]')
      expect(sortables).toHaveLength(3)
      for (const sortable of sortables) expect(sortable).toHaveAttribute('aria-roledescription', 'item reordenável')
    })

    it('names the checklist item in a Portuguese keyboard drag announcement', async () => {
      locale.portuguese = true
      const { container } = render(<HabitChecklist items={[{ text: 'Preparar café', isChecked: false }]} editable />)
      const sortable = container.querySelector<HTMLElement>('[aria-roledescription]')!
      sortable.focus()
      fireEvent.keyDown(sortable, { key: ' ', code: 'Space' })
      await waitFor(() => expect(screen.getByRole('status')).toHaveTextContent('Preparar café selecionado para mover.'))
      await act(async () => { await new Promise((resolve) => setTimeout(resolve, 0)) })
      fireEvent.keyDown(document, { key: 'Escape', code: 'Escape' })
      await waitFor(() => expect(screen.getByRole('status')).toHaveTextContent('Movimento de Preparar café cancelado.'))
    })

    it.each(['en', 'pt-BR'])('announces a keyboard return and unchanged drop in %s after an owner render', async (language) => {
      locale.portuguese = language === 'pt-BR'
      locale.english = language === 'en'
      const name = 'Preparar café'
      const target = 'Lavar a xícara'
      const items = [{ text: name, isChecked: false }, { text: target, isChecked: false }]
      const onItemsChange = vi.fn()
      const { container, rerender } = render(<HabitChecklist items={items} editable onItemsChange={onItemsChange} />)
      const rows = container.querySelectorAll<HTMLElement>('[aria-roledescription]')
      vi.spyOn(rows[0]!.parentElement!, 'getBoundingClientRect').mockReturnValue(new DOMRect(0, 0, 200, 80))
      vi.spyOn(rows[1]!.parentElement!, 'getBoundingClientRect').mockReturnValue(new DOMRect(0, 100, 200, 80))
      const live = screen.getByRole('status')
      rows[0]!.focus()
      fireEvent.keyDown(rows[0]!, { key: ' ', code: 'Space' })
      await waitFor(() => expect(live).toHaveTextContent(language === 'pt-BR' ? `${name} selecionado para mover.` : `${name} picked up to move.`))
      await act(async () => { await new Promise((resolve) => setTimeout(resolve, 0)) })
      fireEvent.keyDown(document, { code: 'ArrowDown' })
      const previous = language === 'pt-BR' ? `${name} movido sobre ${target}.` : `${name} moved over ${target}.`
      await waitFor(() => expect(live).toHaveTextContent(previous))
      rerender(<HabitChecklist items={items} editable proposedItemCount={1} onItemsChange={onItemsChange} />)
      fireEvent.keyDown(document, { code: 'ArrowUp' })
      await waitFor(() => expect(live).toHaveTextContent(language === 'pt-BR' ? `${name} voltou para a posição inicial.` : `${name} is back in its starting position.`))
      expect(live).not.toHaveTextContent(previous)
      fireEvent.keyDown(document, { code: 'Space' })
      await waitFor(() => expect(live).toHaveTextContent(language === 'pt-BR' ? `${name} solto na posição inicial.` : `${name} dropped in its starting position.`))
      expect(onItemsChange).not.toHaveBeenCalled()
      expect(screen.getAllByRole('textbox').map((input) => (input as HTMLInputElement).value).slice(0, 2)).toEqual([name, target])
    })

    it('keeps an item on one logical line, and saves its form with Enter', () => {
      const onItemsChange = vi.fn()
      const onSubmit = vi.fn((event: React.FormEvent) => event.preventDefault())
      render(<form onSubmit={onSubmit}><HabitChecklist items={makeItems()} editable onItemsChange={onItemsChange} /></form>)
      const field = screen.getByDisplayValue('Step 1')
      fireEvent.change(field, { target: { value: 'Pack\nthe bag' } })
      expect(onItemsChange).toHaveBeenCalledWith(expect.arrayContaining([expect.objectContaining({ text: 'Pack the bag' })]))
      fireEvent.keyDown(field, { key: 'Enter' })
      expect(onSubmit).toHaveBeenCalledOnce()
    })

    it('keeps each row mounted through an optimistic reorder and its rollback', () => {
      const original = makeItems().slice(0, 2)
      function ChecklistHarness() {
        const [items, setItems] = React.useState(original)
        return <>
          <button onClick={() => setItems([original[1]!, original[0]!])}>Move</button>
          <button onClick={() => setItems(original)}>Reject</button>
          <HabitChecklist items={items} editable onItemsChange={setItems} />
        </>
      }

      render(<ChecklistHarness />)
      const firstInput = screen.getByDisplayValue('Step 1')
      const secondInput = screen.getByDisplayValue('Step 2')
      secondInput.focus()
      fireEvent.click(screen.getByText('Move'))
      expect(screen.getByDisplayValue('Step 2')).toBe(secondInput)
      expect(document.activeElement).toBe(secondInput)
      fireEvent.click(screen.getByText('Reject'))
      expect(screen.getByDisplayValue('Step 1')).toBe(firstInput)
      expect(screen.getByDisplayValue('Step 2')).toBe(secondInput)
      expect(document.activeElement).toBe(secondInput)
    })

    it('restores row identity after a rejected positional removal', () => {
      const original = makeItems().slice(0, 2)
      function ChecklistHarness() {
        const [items, setItems] = React.useState(original)
        return <>
          <button onClick={() => setItems(original)}>Reject</button>
          <HabitChecklist items={items} editable onItemsChange={setItems} />
        </>
      }

      render(<ChecklistHarness />)
      const secondInput = screen.getByDisplayValue('Step 2')
      secondInput.focus()
      fireEvent.click(screen.getAllByLabelText('habits.form.removeChecklistItem')[0]!)
      expect(screen.getByDisplayValue('Step 2')).toBe(secondInput)
      fireEvent.click(screen.getByText('Reject'))
      expect(screen.getByDisplayValue('Step 2')).toBe(secondInput)
      expect(document.activeElement).toBe(secondInput)
    })

    it('keeps focus on the same row when an earlier item is removed', () => {
      function ChecklistHarness() {
        const [items, setItems] = React.useState<ChecklistItem[]>([
          { text: 'First item', isChecked: false },
          { text: 'Second item', isChecked: false },
        ])
        return <HabitChecklist items={items} editable onItemsChange={setItems} />
      }

      render(<ChecklistHarness />)
      const secondInput = screen.getByDisplayValue('Second item')
      secondInput.focus()
      fireEvent.click(screen.getAllByLabelText('habits.form.removeChecklistItem')[0]!)

      expect(screen.getByDisplayValue('Second item')).toBe(secondInput)
      expect(document.activeElement).toBe(secondInput)
    })

    it('renders input fields for each item in editable mode', () => {
      const items = makeItems()
      render(<HabitChecklist items={items} editable />)
      const inputs = screen.getAllByRole('textbox')
      expect(inputs).toHaveLength(4)
    })

    it('renders the add item input', () => {
      render(<HabitChecklist items={[]} editable />)
      expect(screen.getByPlaceholderText('habits.form.checklistPlaceholder')).toBeDefined()
    })

    it.each(['en', 'pt-BR'])('uses a named shared field and ghost small add pill in %s', (language) => {
      locale.portuguese = language === 'pt-BR'
      locale.english = language === 'en'
      const messages = language === 'pt-BR' ? ptBR : en
      render(<HabitChecklist items={[]} editable />)
      const input = screen.getByRole('textbox', { name: messages.habits.form.checklistPlaceholder })
      expect(input.closest('[data-input-root]')).not.toBeNull()
      const add = screen.getByRole('button', { name: messages.common.add })
      expect(add).toHaveAttribute('data-variant', 'ghost')
      expect(add).toHaveAttribute('data-size', 'sm')
      expect(add.querySelector('svg')).toHaveAttribute('width', '20')
      expect(add).toBeDisabled()
    })

    it('adds trimmed text, clears the field and suppresses the outer form submit on Enter', () => {
      const submit = vi.fn()
      function ChecklistHarness() {
        const [items, setItems] = React.useState<ChecklistItem[]>([])
        return <form onSubmit={submit}><HabitChecklist items={items} editable onItemsChange={setItems} /></form>
      }
      render(<ChecklistHarness />)
      const input = screen.getByPlaceholderText('habits.form.checklistPlaceholder')
      fireEvent.change(input, { target: { value: '  Prepare coffee  ' } })
      expect(screen.getByRole('button', { name: 'common.add' })).toBeEnabled()
      expect(fireEvent.keyDown(input, { key: 'Enter' })).toBe(false)
      expect(screen.getByDisplayValue('Prepare coffee')).toBeDefined()
      expect(input).toHaveValue('')
      expect(screen.getByRole('button', { name: 'common.add' })).toBeDisabled()
      expect(submit).not.toHaveBeenCalled()
    })

    it('calls onItemsChange when typing in an item', () => {
      const onItemsChange = vi.fn()
      const items = [{ text: 'Original', isChecked: false }]
      render(<HabitChecklist items={items} editable onItemsChange={onItemsChange} />)
      const input = screen.getByDisplayValue('Original')
      fireEvent.change(input, { target: { value: 'Updated' } })
      expect(onItemsChange).toHaveBeenCalledWith([{ text: 'Updated', isChecked: false }])
    })

    it('adds a new item on add button click', () => {
      const onItemsChange = vi.fn()
      render(<HabitChecklist items={[]} editable onItemsChange={onItemsChange} />)
      const input = screen.getByPlaceholderText('habits.form.checklistPlaceholder')
      fireEvent.change(input, { target: { value: 'New item' } })
      const addButton = screen.getByLabelText('common.add')
      fireEvent.click(addButton)
      expect(onItemsChange).toHaveBeenCalledWith([{ text: 'New item', isChecked: false }])
    })

    it('adds a new item on Enter key', () => {
      const onItemsChange = vi.fn()
      render(<HabitChecklist items={[]} editable onItemsChange={onItemsChange} />)
      const input = screen.getByPlaceholderText('habits.form.checklistPlaceholder')
      fireEvent.change(input, { target: { value: 'New item' } })
      fireEvent.keyDown(input, { key: 'Enter' })
      expect(onItemsChange).toHaveBeenCalledWith([{ text: 'New item', isChecked: false }])
    })

    it('disables add button when new item text is empty', () => {
      render(<HabitChecklist items={[]} editable />)
      const addButton = screen.getByLabelText('common.add')
      expect(addButton.hasAttribute('disabled')).toBe(true)
    })

    it('does not add item with only whitespace', () => {
      const onItemsChange = vi.fn()
      render(<HabitChecklist items={[]} editable onItemsChange={onItemsChange} />)
      const input = screen.getByPlaceholderText('habits.form.checklistPlaceholder')
      fireEvent.change(input, { target: { value: '   ' } })
      const addButton = screen.getByLabelText('common.add')
      fireEvent.click(addButton)
      expect(onItemsChange).not.toHaveBeenCalled()
    })

    it('removes an item on delete click', () => {
      const onItemsChange = vi.fn()
      const items = [
        { text: 'Keep', isChecked: false },
        { text: 'Remove', isChecked: false },
      ]
      render(<HabitChecklist items={items} editable onItemsChange={onItemsChange} />)
      const removeButtons = screen.getAllByLabelText('habits.form.removeChecklistItem')
      fireEvent.click(removeButtons[1]!)
      expect(onItemsChange).toHaveBeenCalledWith([{ text: 'Keep', isChecked: false }])
    })

    it('duplicates an item on duplicate click', () => {
      const onItemsChange = vi.fn()
      const items = [{ text: 'Original', isChecked: true }]
      render(<HabitChecklist items={items} editable onItemsChange={onItemsChange} />)
      const dupButton = screen.getByLabelText('habits.form.duplicateChecklistItem')
      fireEvent.click(dupButton)
      expect(onItemsChange).toHaveBeenCalledWith([
        { text: 'Original', isChecked: true },
        { text: 'Original', isChecked: false },
      ])
    })

    it('shows the count and the clear action in a header above the first item', () => {
      const items = [{ text: 'Something', isChecked: false }]
      const { container } = render(<HabitChecklist items={items} editable />)
      const header = container.querySelector('[data-checklist-header]')!
      expect(within(header as HTMLElement).getByRole('button', { name: 'habits.form.clearChecklist' })).toBeDefined()
      expect(header).toHaveTextContent('habits.form.templateItemCount({"count":1})')
      expect(container.querySelector('[data-checklist-add-row]')).not.toContainElement(screen.getByRole('button', { name: 'habits.form.clearChecklist' }))
    })

    it('shows no header and no clear action for an empty list', () => {
      const { container } = render(<HabitChecklist items={[]} editable />)
      expect(container.querySelector('[data-checklist-header]')).toBeNull()
      expect(screen.queryByRole('button', { name: 'habits.form.clearChecklist' })).toBeNull()
    })

    it('asks before it clears and keeps every item until the confirm', async () => {
      locale.english = true
      const onItemsChange = vi.fn()
      const items = [
        { text: 'A', isChecked: false },
        { text: 'B', isChecked: true },
      ]
      render(<HabitChecklist items={items} editable onItemsChange={onItemsChange} />)
      fireEvent.click(screen.getByRole('button', { name: 'Clear checklist' }))
      const dialog = screen.getByRole('dialog')
      expect(dialog).toHaveTextContent('Clear checklist?')
      expect(dialog).toHaveTextContent('This deletes all 2 items.')
      await waitFor(() => expect(within(dialog).getByRole('button', { name: 'Cancel' })).toHaveFocus())
      expect(onItemsChange).not.toHaveBeenCalled()
      await act(async () => { fireEvent.click(within(dialog).getByRole('button', { name: 'Clear' })) })
      await waitFor(() => expect(onItemsChange).toHaveBeenCalledWith([]))
      expect(onItemsChange).toHaveBeenCalledTimes(1)
    })

    it('keeps every item when the confirmation is cancelled', async () => {
      locale.english = true
      const onItemsChange = vi.fn()
      render(<HabitChecklist items={makeItems()} editable onItemsChange={onItemsChange} />)
      fireEvent.click(screen.getByRole('button', { name: 'Clear checklist' }))
      await act(async () => { fireEvent.click(within(screen.getByRole('dialog')).getByRole('button', { name: 'Cancel' })) })
      await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull())
      expect(onItemsChange).not.toHaveBeenCalled()
    })

    it('does not show progress bar in editable mode', () => {
      const items = makeItems()
      render(<HabitChecklist items={items} editable />)
      expect(screen.queryByRole('progressbar')).toBeNull()
    })

    it('states and enforces the fifty item ceiling', () => {
      const onItemsChange = vi.fn()
      const items = Array.from({ length: MAX_CHECKLIST_ITEMS }, (_, index) => ({
        text: `Step ${index + 1}`,
        isChecked: false,
      }))

      render(<HabitChecklist items={items} editable onItemsChange={onItemsChange} />)

      expect(screen.getByText('habits.form.checklistItemLimit')).toBeDefined()
      expect(screen.getByPlaceholderText('habits.form.checklistPlaceholder')).toBeDisabled()
      expect(screen.getByLabelText('common.add')).toBeDisabled()
      expect(screen.getAllByLabelText('habits.form.duplicateChecklistItem')[0]).toBeDisabled()
      expect(onItemsChange).not.toHaveBeenCalled()
    })

    it('keeps a proposed checklist input mounted and focused with all typed letters when edited', async () => {
      const user = userEvent.setup()
      render(<ProposedChecklistHarness />)
      const input = screen.getByDisplayValue('Proposed step') as HTMLInputElement
      const wrapper = input.closest('fieldset')!
      expect(wrapper).toHaveAttribute('data-proposed')
      input.focus()
      input.setSelectionRange(0, input.value.length)
      await user.keyboard('sexta')
      expect([screen.getByDisplayValue('sexta') === input, document.activeElement === input, input.closest('fieldset') === wrapper, wrapper.hasAttribute('data-proposed')]).toEqual([true, true, true, false])
    })
  })
})
