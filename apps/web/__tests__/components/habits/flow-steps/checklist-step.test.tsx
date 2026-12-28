import { useEffect, useState } from 'react'
import { act, fireEvent, render, screen, within } from '@testing-library/react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { createTranslator } from 'next-intl'
import en from '@orbit/shared/i18n/en.json'
import ptBR from '@orbit/shared/i18n/pt-BR.json'
import type { FlowStepView } from '@orbit/shared/contracts/flow'
import type { ChecklistTemplate } from '@orbit/shared/types/checklist-template'
import type { ChecklistItem } from '@orbit/shared/types/habit'
import { MAX_CHECKLIST_ITEMS } from '@orbit/shared/validation'
import { StepFrame } from '@/__tests__/support/step-frame'
import { useChecklistStepView } from '@/components/habits/flow-steps/checklist-step'

const state = vi.hoisted(() => ({
  locale: 'pt-BR' as 'en' | 'pt-BR',
  templates: [] as ChecklistTemplate[],
  loading: false,
  templatesError: false,
  refetchTemplates: vi.fn(),
  create: vi.fn(),
  remove: vi.fn(),
  items: [] as ChecklistItem[],
  view: null as FlowStepView | null,
}))

vi.mock('next-intl', async (importOriginal) => {
  const actual = await importOriginal<typeof import('next-intl')>()
  return { ...actual, useLocale: () => state.locale, useTranslations: () => actual.createTranslator({ locale: state.locale, messages: state.locale === 'en' ? en : ptBR }) }
})
vi.mock('@/lib/posthog', () => ({ captureGuidedFlowEvent: vi.fn() }))
vi.mock('@/hooks/use-checklist-templates', () => ({
  useChecklistTemplates: () => ({ data: state.templates, isLoading: state.loading, isError: state.templatesError, refetch: state.refetchTemplates }),
  useCreateChecklistTemplate: () => ({ mutateAsync: state.create, isPending: false }),
  useDeleteChecklistTemplate: () => ({ mutate: state.remove }),
}))

const copy = (locale: 'en' | 'pt-BR') => createTranslator({ locale, messages: locale === 'en' ? en : ptBR })
const noop = () => {}

function Harness({ initial = [], proposedItemCount, onContinue = noop }: Readonly<{ initial?: ChecklistItem[]; proposedItemCount?: number; onContinue?: () => void }>) {
  const [items, setItems] = useState(initial)
  useEffect(() => { state.items = items })
  const view = useChecklistStepView({ items, onItemsChange: setItems, proposedItemCount, onContinue })
  useEffect(() => { state.view = view })
  return <StepFrame view={view} />
}

const heading = () => screen.getByRole('heading', { level: 1 })
const press = async (name: string | RegExp) => { await act(async () => { fireEvent.click(screen.getByRole('button', { name })) }) }
const pick = async (name: string | RegExp) => { await act(async () => { fireEvent.click(screen.getByRole('radio', { name })) }) }
const confirmClear = async () => {
  await press('Limpar checklist')
  await act(async () => { fireEvent.click(within(screen.getByRole('dialog')).getByRole('button', { name: 'Limpar' })) })
  await act(async () => { await new Promise((resolve) => setTimeout(resolve, 400)) })
}
const items = (...texts: string[]): ChecklistItem[] => texts.map((text) => ({ text, isChecked: false }))
const template = (id: string, name: string, ...entries: string[]): ChecklistTemplate => ({ id, name, items: entries })

function stubMedia(reduced: boolean) {
  vi.stubGlobal('matchMedia', (query: string) => ({ matches: reduced && query.includes('reduce'), media: query, addEventListener: noop, removeEventListener: noop }))
}

beforeEach(() => {
  state.locale = 'pt-BR'
  state.templates = []
  state.loading = false
  state.templatesError = false
  state.refetchTemplates = vi.fn()
  state.create.mockReset()
  state.remove.mockReset()
  stubMedia(false)
})
afterEach(() => { vi.unstubAllGlobals(); vi.useRealTimers() })

describe('the checklist step', () => {
  it.each(['pt-BR', 'en'] as const)('asks the question with its line, the two quick options and the item editor in %s', (locale) => {
    state.locale = locale
    const t = copy(locale)
    render(<Harness />)
    expect(heading()).toHaveTextContent(t('habits.flow.optional.checklist'))
    expect(heading()).toHaveAccessibleDescription(t('habits.flow.checklist.line'))
    expect(screen.getByRole('radio', { name: t('habits.flow.optional.no') })).toBeEnabled()
    expect(screen.getByRole('radio', { name: t('habits.flow.checklist.useTemplate') })).toBeEnabled()
    expect(screen.getByRole('textbox', { name: t('habits.form.checklistPlaceholder') })).toBeInTheDocument()
  })

  it('advances on Não when the list is empty', async () => {
    const onContinue = vi.fn()
    render(<Harness onContinue={onContinue} />)
    await pick('Não')
    expect(onContinue).toHaveBeenCalledTimes(1)
  })

  it('stays on the question while the arrow keys move between Não and Usar modelo', async () => {
    const onContinue = vi.fn()
    render(<Harness onContinue={onContinue} />)
    for (const [from, to] of [['Não', 'Usar modelo'], ['Usar modelo', 'Não']] as const) {
      await act(async () => { fireEvent.keyDown(screen.getByRole('radio', { name: from }), { key: 'ArrowDown' }) })
      expect(screen.getByRole('radio', { name: to })).toHaveFocus()
    }
    expect(onContinue).not.toHaveBeenCalled()
  })

  it('never drops typed steps on Não: it waits for a clear and says why', async () => {
    const onContinue = vi.fn()
    render(<Harness initial={items('Separar a roupa')} onContinue={onContinue} />)
    expect(screen.getByRole('radio', { name: /^Não/ })).toBeDisabled()
    expect(screen.getByText('Limpe a lista para seguir sem passos.')).toBeInTheDocument()
    await confirmClear()
    expect(state.items).toEqual([])
    await pick('Não')
    expect(onContinue).toHaveBeenCalledTimes(1)
  })

  it('adds a typed step without the plus button on Continue and Back, appends it after a loaded template, and drops it on Não', async () => {
    const onContinue = vi.fn()
    state.templates = [template('t1', 'Treino', 'Alongar')]
    render(<Harness onContinue={onContinue} />)
    await act(async () => { fireEvent.change(screen.getByRole('textbox', { name: 'Adicionar item' }), { target: { value: 'Separar a roupa' } }) })
    await pick('Não')
    expect(onContinue).toHaveBeenCalledTimes(1)
    expect(state.items).toEqual([])

    await act(async () => { fireEvent.change(screen.getByRole('textbox', { name: 'Adicionar item' }), { target: { value: 'Beber água' } }) })
    await pick('Usar modelo')
    await pick(/^Treino/)
    expect(state.items).toEqual(items('Alongar', 'Beber água'))

    await act(async () => { fireEvent.change(screen.getByRole('textbox', { name: 'Adicionar item' }), { target: { value: 'Correr' } }) })
    await press('Continuar')
    expect(onContinue).toHaveBeenCalledTimes(2)
    expect(state.items).toEqual(items('Alongar', 'Beber água', 'Correr'))
    expect(screen.queryByRole('dialog')).not.toBeInTheDocument()
  })

  it('adds, edits, duplicates and removes steps in the free path, then continues with them', async () => {
    const onContinue = vi.fn()
    render(<Harness onContinue={onContinue} />)
    await act(async () => { fireEvent.change(screen.getByRole('textbox', { name: 'Adicionar item' }), { target: { value: 'Separar a roupa' } }) })
    await press('Adicionar')
    expect(state.items).toEqual(items('Separar a roupa'))
    await act(async () => { fireEvent.change(screen.getByRole('textbox', { name: 'Item 1' }), { target: { value: 'Separar a mochila' } }) })
    expect(state.items).toEqual(items('Separar a mochila'))
    await press('Duplicar item')
    expect(state.items).toEqual(items('Separar a mochila', 'Separar a mochila'))
    await act(async () => { fireEvent.click(screen.getAllByRole('button', { name: 'Remover item' })[1]!) })
    expect(state.items).toEqual(items('Separar a mochila'))
    await press('Continuar')
    expect(onContinue).toHaveBeenCalledTimes(1)
  })

  it('stops at 50 steps and keeps the duplicate guard', () => {
    render(<Harness initial={Array.from({ length: MAX_CHECKLIST_ITEMS }, (_, index) => ({ text: `Passo ${index + 1}`, isChecked: false }))} />)
    expect(screen.getByText(copy('pt-BR')('habits.form.checklistItemLimit'))).toBeInTheDocument()
    expect(screen.getByRole('button', { name: 'Adicionar' })).toBeDisabled()
    expect(screen.getAllByRole('button', { name: 'Duplicar item' }).every((button) => (button as HTMLButtonElement).disabled)).toBe(true)
  })

  it('keeps the steps the AI read in the proposed state', () => {
    const { container } = render(<Harness initial={items('Separar a roupa', 'Lavar a louça')} proposedItemCount={1} />)
    expect(container.querySelectorAll('[data-proposed]')).toHaveLength(1)
  })
})

describe('the action row and the add row of the checklist step', () => {
  it.each(['pt-BR', 'en'] as const)('passes the save action as the secondary action and keeps it out of the free path in %s', async (locale) => {
    state.locale = locale
    const t = copy(locale)
    const { container } = render(<Harness initial={items('Separar a roupa', 'Lavar a louça')} />)
    expect(state.view?.secondary?.label).toBe(t('habits.form.saveAsTemplate'))
    const save = screen.getByRole('button', { name: t('habits.form.saveAsTemplate') })
    expect(screen.getByRole('button', { name: t('common.add') }).closest('[data-checklist-add-row]')).not.toContainElement(save)
  })

  it('has no secondary action while the list is empty', () => {
    render(<Harness />)
    expect(state.view?.secondary).toBeUndefined()
  })

  it('puts the clear action in the list header, never in the add row', async () => {
    const { container } = render(<Harness initial={items('Separar a roupa', 'Lavar a louça')} />)
    const add = screen.getByRole('button', { name: 'Adicionar' })
    const clear = screen.getByRole('button', { name: 'Limpar checklist' })
    const row = container.querySelector('[data-checklist-add-row]')!
    const header = container.querySelector('[data-checklist-header]')!
    expect(row).toContainElement(add)
    expect(row).toContainElement(screen.getByRole('textbox', { name: 'Adicionar item' }))
    expect(row).not.toContainElement(clear)
    expect(header).toContainElement(clear)
    expect(header).toHaveTextContent('2 itens')
    expect(header.compareDocumentPosition(screen.getByRole('textbox', { name: 'Item 1' })) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy()
    await press('Limpar checklist')
    expect(state.items).toEqual(items('Separar a roupa', 'Lavar a louça'))
    expect(screen.getByRole('dialog')).toHaveTextContent('Isso apaga todos os 2 itens.')
    await act(async () => { fireEvent.click(within(screen.getByRole('dialog')).getByRole('button', { name: 'Cancelar' })) })
    await act(async () => { await new Promise((resolve) => setTimeout(resolve, 400)) })
    expect(state.items).toEqual(items('Separar a roupa', 'Lavar a louça'))
    await confirmClear()
    expect(state.items).toEqual([])
    expect(container.querySelector('[data-checklist-header]')).toBeNull()
    expect(screen.queryByRole('button', { name: 'Limpar checklist' })).not.toBeInTheDocument()
  })

  it('keeps the clear action out of a list with no steps', () => {
    const { container } = render(<Harness />)
    expect(container.querySelector('[data-checklist-header]')).toBeNull()
    expect(screen.queryByRole('button', { name: 'Limpar checklist' })).not.toBeInTheDocument()
  })
})

describe('the template question inside the checklist step', () => {
  it('lists the saved templates with their item count and loads one back into the checklist question', async () => {
    state.templates = [template('t1', 'Treino', 'Alongar', 'Correr'), template('t2', 'Manhã', 'Beber água')]
    render(<Harness />)
    await pick('Usar modelo')
    expect(heading()).toHaveTextContent('Qual modelo você quer usar?')
    expect(heading()).toHaveAccessibleDescription('Uma lista de passos guardada para reusar.')
    expect(screen.getByRole('radio', { name: /^Treino/ })).toHaveTextContent('2')
    expect(screen.getByRole('radio', { name: /^Manhã/ })).toHaveTextContent('1')
    await pick(/^Treino/)
    expect(state.items).toEqual(items('Alongar', 'Correr'))
    expect(heading()).toHaveTextContent('Tem passos dentro disso?')
  })

  it('loads no template while the arrow keys move between the templates', async () => {
    state.templates = [template('t1', 'Treino', 'Alongar'), template('t2', 'Manhã', 'Beber água')]
    render(<Harness />)
    await pick('Usar modelo')
    await act(async () => { fireEvent.keyDown(screen.getByRole('radio', { name: /^Treino/ }), { key: 'ArrowDown' }) })
    expect(screen.getByRole('radio', { name: /^Manhã/ })).toHaveFocus()
    expect(state.items).toEqual([])
  })

  it('goes back to the checklist question with no change', async () => {
    state.templates = [template('t1', 'Treino', 'Alongar')]
    render(<Harness initial={items('Separar a roupa')} />)
    await pick('Usar modelo')
    await press('Voltar')
    expect(heading()).toHaveTextContent('Tem passos dentro disso?')
    expect(state.items).toEqual(items('Separar a roupa'))
  })

  it('says there is no template and offers the item editor', async () => {
    render(<Harness />)
    await pick('Usar modelo')
    expect(heading()).toHaveAccessibleDescription('Sem modelos ainda. Escreva os passos.')
    expect(screen.getAllByRole('radio')).toHaveLength(1)
    await pick('Escrever passos')
    expect(heading()).toHaveTextContent('Tem passos dentro disso?')
  })

  it('says the templates did not load, offers a retry and keeps the item editor, never the line of no template', async () => {
    state.templatesError = true
    render(<Harness />)
    await pick('Usar modelo')
    expect(heading()).toHaveAccessibleDescription('Uma lista de passos guardada para reusar.')
    expect(screen.getByText('Não foi possível carregar seus modelos. Tente de novo.')).toBeInTheDocument()
    await press(ptBR.common.retry)
    expect(state.refetchTemplates).toHaveBeenCalledTimes(1)
    await press('Escrever passos')
    expect(heading()).toHaveTextContent('Tem passos dentro disso?')
  })

  it('shows a skeleton while the templates load', async () => {
    state.loading = true
    render(<Harness />)
    await pick('Usar modelo')
    expect(screen.getByRole('progressbar', { name: copy('pt-BR')('common.loading') })).toBeInTheDocument()
  })

  it('deletes a template and shows its error text when the delete fails', async () => {
    state.templates = [template('t1', 'Treino', 'Alongar')]
    render(<Harness />)
    await pick('Usar modelo')
    await press('Apagar: Treino')
    expect(state.remove).toHaveBeenCalledWith('t1', expect.anything())
    expect(screen.queryByRole('alert')).not.toBeInTheDocument()
    await act(async () => { state.remove.mock.calls[0]![1].onError() })
    expect(screen.getByRole('alert')).toHaveTextContent('Não foi possível apagar o modelo. Tente de novo.')
  })

  it('keeps every template reachable when there are more than four', async () => {
    state.templates = ['A', 'B', 'C', 'D', 'E'].map((name, index) => template(`t${index}`, name, 'Passo'))
    render(<Harness />)
    await pick('Usar modelo')
    expect(within(screen.getByRole('radiogroup', { name: 'Qual modelo você quer usar?' })).getAllByRole('radio')).toHaveLength(4)
    await press('E, 1 item')
    expect(state.items).toEqual(items('Passo'))
  })
})

describe('the save question inside the checklist step', () => {
  it('offers the save only once there are steps', () => {
    render(<Harness />)
    expect(screen.queryByRole('button', { name: 'Salvar modelo' })).not.toBeInTheDocument()
  })

  it('asks for a name, shows the hint on an empty save and keeps the list as a template', async () => {
    render(<Harness initial={items('Alongar', 'Correr')} />)
    await press('Salvar modelo')
    expect(heading()).toHaveTextContent('Qual o nome do modelo?')
    await press('Salvar')
    expect(state.create).not.toHaveBeenCalled()
    expect(screen.getByText('Escreva um nome para o modelo.')).toBeInTheDocument()
    await act(async () => { fireEvent.change(screen.getByRole('textbox', { name: 'Qual o nome do modelo?' }), { target: { value: ' Treino ' } }) })
    let finish!: () => void
    state.create.mockImplementation(() => new Promise<void>((resolve) => { finish = resolve }))
    const save = screen.getByRole('button', { name: 'Salvar' })
    await act(async () => { fireEvent.click(save); fireEvent.click(save) })
    expect(state.create).toHaveBeenCalledExactlyOnceWith({ name: 'Treino', items: ['Alongar', 'Correr'] })
    await act(async () => { finish() })
    expect(heading()).toHaveTextContent('Tem passos dentro disso?')
  })

  it('stays on the question with the error text when the save fails', async () => {
    render(<Harness initial={items('Alongar')} />)
    await press('Salvar modelo')
    await act(async () => { fireEvent.change(screen.getByRole('textbox', { name: 'Qual o nome do modelo?' }), { target: { value: 'Treino' } }) })
    state.create.mockRejectedValue(new Error('offline'))
    await press('Salvar')
    expect(screen.getByRole('alert')).toHaveTextContent('Não foi possível salvar o modelo. Tente de novo.')
    expect(heading()).toHaveTextContent('Qual o nome do modelo?')
  })
})

const BARE_NOUNS = ['tags', 'tag', 'metas', 'modelos', 'checklist', 'templates', 'goals']

function visibleLabels(container: HTMLElement): string[] {
  const headings = screen.getAllByRole('heading').map((element) => element.textContent)
  const labels = [...container.querySelectorAll('label, legend, fieldset')].map((element) => element.getAttribute('aria-label') ?? element.textContent)
  const controls = screen.getAllByRole('button').map((element) => element.textContent)
  return [...headings, ...labels, ...controls].map((text) => text.trim().toLocaleLowerCase())
}

describe('the bar: no bare system noun', () => {
  it.each(['pt-BR', 'en'] as const)('never titles or labels a question with a bare noun in %s', async (locale) => {
    state.locale = locale
    state.templates = [template('t1', 'Treino', 'Alongar')]
    const t = copy(locale)
    const { container } = render(<Harness initial={items('Alongar')} />)
    const seen = [...visibleLabels(container)]
    await pick(t('habits.flow.checklist.useTemplate'))
    seen.push(...visibleLabels(container))
    await press('Voltar')
    await press(t('habits.form.saveAsTemplate'))
    seen.push(...visibleLabels(container))
    expect(seen.filter((text) => BARE_NOUNS.includes(text))).toEqual([])
  })
})

describe('motion of the list inside the step', () => {
  it('lets a removed step leave on the list exit timing, faster under reduced motion, while the others stay', async () => {
    for (const [reduced, exit] of [[false, 160], [true, 70]] as const) {
      stubMedia(reduced)
      const view = render(<Harness initial={items('Alongar', 'Correr')} />)
      expect(view.container.querySelectorAll('[data-list-motion]')).toHaveLength(2)
      vi.useFakeTimers()
      await act(async () => { fireEvent.click(screen.getAllByRole('button', { name: 'Remover item' })[0]!) })
      expect(state.items).toEqual(items('Correr'))
      expect(view.container.querySelectorAll('[data-list-motion][inert]')).toHaveLength(1)
      await act(async () => { vi.advanceTimersByTime(71) })
      expect(view.container.querySelectorAll('[data-list-motion]')).toHaveLength(reduced ? 1 : 2)
      await act(async () => { vi.advanceTimersByTime(exit - 70) })
      expect(view.container.querySelectorAll('[data-list-motion]')).toHaveLength(1)
      vi.useRealTimers()
      view.unmount()
    }
  })

  it('lets a deleted template leave on the list exit timing, faster and with no travel under reduced motion', async () => {
    for (const [reduced, exit] of [[false, 160], [true, 70]] as const) {
      stubMedia(reduced)
      state.templates = [template('t1', 'Treino', 'Alongar'), template('t2', 'Manhã', 'Beber água')]
      const view = render(<Harness />)
      await pick('Usar modelo')
      vi.useFakeTimers()
      state.templates = [template('t2', 'Manhã', 'Beber água')]
      view.rerender(<Harness />)
      const leaving = view.container.querySelector('[data-template-row] [aria-label="Apagar: Treino"]')!.closest('[data-list-motion]')!
      expect(leaving).toHaveAttribute('inert')
      await act(async () => { vi.advanceTimersByTime(71) })
      expect(view.container.querySelector('[aria-label="Apagar: Treino"]') === null).toBe(reduced)
      await act(async () => { vi.advanceTimersByTime(exit - 70) })
      expect(view.container.querySelector('[aria-label="Apagar: Treino"]')).toBeNull()
      vi.useRealTimers()
      view.unmount()
    }
  })
})
