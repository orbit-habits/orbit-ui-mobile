import { fireEvent, render, screen } from '@testing-library/react'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { createMockHabit } from '@orbit/shared/__tests__/factories'
import en from '@orbit/shared/i18n/en.json'
import ptBR from '@orbit/shared/i18n/pt-BR.json'
import { HabitRow } from '@/components/habits/habit-row'

const rowLocale = vi.hoisted((): { value: 'en' | 'pt-BR' | null } => ({ value: null }))
vi.mock('next-intl', () => ({ useTranslations: () => (key: string) => {
  if (!rowLocale.value) return key
  const messages = rowLocale.value === 'en' ? en : ptBR
  return key === 'habits.rowTypeTask' ? messages.habits.rowTypeTask : key === 'habits.form.typeTask' ? messages.habits.form.typeTask : key === 'habits.form.typeHabit' ? messages.habits.form.typeHabit : key
} }))
afterEach(() => { rowLocale.value = null; document.documentElement.style.removeProperty('font-size') })

const descriptions = [
  ['Read two pages before breakfast.', 'Read two pages before breakfast.'],
  ['Leia duas páginas antes do café.', 'Leia duas páginas antes do café.'],
  ['## Read\n- **two** pages\n> `daily`', 'Read two pages daily'],
  ['[Guide](https://example.invalid/guide) ![Pages](https://example.invalid/image.png)', 'Guide Pages'],
  ['https://example.invalid/guide <img src="https://example.invalid/image.png">', 'https://example.invalid/guide <img src="https://example.invalid/image.png">'],
  ['**unfinished [ 📚 ' + 'a'.repeat(300), '**unfinished [ 📚 ' + 'a'.repeat(300)],
]

describe('stored habit row descriptions', () => {
  it.each(descriptions)('ends the one line of facts with an inert preview: %s', (description, preview) => {
    const habit = createMockHabit({ title: 'Read ten minutes', description })
    const { container } = render(<HabitRow habit={habit} meta={['08:00']} />)
    const line = screen.getByText(preview, { exact: true })
    expect(line).toHaveAttribute('data-habit-row-description')
    const meta = line.parentElement!
    expect(meta).toHaveAttribute('data-habit-row-meta')
    expect(meta).toHaveClass('whitespace-nowrap', 'overflow-hidden')
    expect(meta.lastElementChild).toBe(line)
    expect(line).toHaveClass('truncate')
    expect(line.previousElementSibling).toHaveTextContent('08:00·')
    expect(meta.previousElementSibling).toHaveAttribute('data-personal-text')
    expect(container.querySelector('[data-habit-row-title-block]')!.children).toHaveLength(2)
    expect(meta.querySelector('[data-habit-row-type]')).toBeNull()
    expect(container.querySelector('[data-habit-row-body]')).toHaveAccessibleName(expect.stringContaining('habits.form.typeHabit'))
    expect(container.querySelectorAll('a,img,iframe')).toHaveLength(0)
    expect(line.querySelectorAll('*')).toHaveLength(0)
    expect(habit.description).toBe(description)
  })

  it.each([null, '', ' \n\t ', '![](https://example.invalid/image.png)', '> ', '# ', '` `'])('omits normalized-empty content and its gap: %s', (description) => {
    const { container } = render(<HabitRow habit={createMockHabit({ title: 'Read', description })} meta={['08:00']} />)
    expect(container.querySelector('[data-habit-row-description]')).toBeNull()
    const title = container.querySelector('[data-personal-text]')!
    expect(title.nextElementSibling).toHaveAttribute('data-habit-row-meta')
    expect(title.nextElementSibling!.querySelector('[data-habit-row-type]')).toBeNull()
    expect(title.parentElement!.children).toHaveLength(2)
  })

  it.each([false, true])('keeps detail, selection and completion independent while selected=%s', (selectMode) => {
    const onDetail = vi.fn(), onToggleSelection = vi.fn(), onLog = vi.fn()
    const description = 'Read two pages before breakfast.'
    const { container } = render(<HabitRow habit={createMockHabit({ title: 'Read', description })}
      selectMode={selectMode} selected={selectMode} actions={{ onDetail, onToggleSelection, onLog }} />)
    const body = container.querySelector<HTMLButtonElement>('[data-habit-row-body]')!
    expect(body).toHaveAccessibleDescription(description)
    expect(body).toHaveAccessibleName('Read, habits.form.typeHabit')
    expect(container.querySelectorAll('[data-habit-row-description]')).toHaveLength(1)
    expect(container.querySelector('[aria-hidden="true"] button, [aria-hidden="true"] [tabindex]')).toBeNull()
    fireEvent.click(body)
    expect(selectMode ? onToggleSelection : onDetail).toHaveBeenCalledOnce()
    expect(selectMode ? onDetail : onToggleSelection).not.toHaveBeenCalled()
    expect(onLog).not.toHaveBeenCalled()
    if (!selectMode) {
      fireEvent.click(screen.getByTestId('habit-status-toggle'))
      expect(onLog).toHaveBeenCalledOnce()
      expect(onDetail).toHaveBeenCalledOnce()
    }
  })

  it.each([
    [null, false, false, 'habits.rowTypeTask'],
    ['Day', false, false, 'habits.form.typeHabit'],
    ['Week', true, false, 'habits.form.typeHabit'],
    [null, false, true, 'habits.form.typeHabit'],
  ] as const)('keeps description and complete type for cadence %s, flexible=%s, general=%s', (frequencyUnit, isFlexible, isGeneral, expectedType) => {
    const habit = createMockHabit({ title: 'Read ten minutes', description: 'Read two pages.', frequencyUnit, isFlexible, isGeneral })
    const { container } = render(<HabitRow habit={habit} meta={['08:00']} />)
    expect(container.querySelector('[data-habit-row-type]')).toBeNull()
    const meta = container.querySelector('[data-habit-row-meta]')!
    expect(meta.lastElementChild).toHaveAttribute('data-habit-row-description')
    expect(meta.previousElementSibling).toHaveTextContent(habit.title)
    expect(container.querySelector('[data-habit-row-body]')).toHaveAccessibleName(`${habit.title}, ${expectedType} 08:00`)
  })

  it.each(([
    { locale: 'en', caption: 'Task' },
    { locale: 'pt-BR', caption: 'Tarefa' },
  ] as const).flatMap((copy) => [1, 2].map((textScale) => ({ ...copy, textScale }))))(
    'announces the short selection row caption once in $locale at $textScale text', ({ locale, caption, textScale }) => {
      rowLocale.value = locale
      document.documentElement.style.fontSize = `${16 * textScale}px`
      const habit = createMockHabit({ title: 'Read ten minutes', frequencyUnit: null, isFlexible: false, isGeneral: false })
      const { container } = render(<HabitRow habit={habit} depth={1} hasChildren structuralColumn selectMode />)
      expect(container.querySelector('[data-habit-row-type]')).toBeNull()
      expect(container.querySelector('[data-habit-row-body]')).toHaveAccessibleName(`${habit.title}, ${caption}`)
      expect(container.querySelector('[data-habit-row-control="selection"]')).toHaveAccessibleName(`${habit.title}, ${caption}`)
      expect(container.querySelector('[aria-hidden="true"] button, [aria-hidden="true"] [tabindex]')).toBeNull()
    },
  )
})
