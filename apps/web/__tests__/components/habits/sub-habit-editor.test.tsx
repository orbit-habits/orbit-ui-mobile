import { useState } from 'react'
import { fireEvent, render, screen } from '@testing-library/react'
import { NextIntlClientProvider } from 'next-intl'
import { describe, expect, it } from 'vitest'
import en from '@orbit/shared/i18n/en.json'
import { SubHabitEditor, type SubHabitEntry } from '@/components/habits/create-habit-modal/sub-habit-editor'

function Harness() {
  const [subHabits, setSubHabits] = useState<SubHabitEntry[]>([])
  return (
    <NextIntlClientProvider locale="en" messages={en}>
      <SubHabitEditor
        subHabits={subHabits}
        onAddSubHabit={() => setSubHabits((current) => [...current, { id: `sub-${current.length + 1}`, value: '' }])}
        onUpdateSubHabit={(id, value) => setSubHabits((current) => current.map((entry) => (entry.id === id ? { ...entry, value } : entry)))}
        onRemoveSubHabit={(id) => setSubHabits((current) => current.filter((entry) => entry.id !== id))}
      />
    </NextIntlClientProvider>
  )
}

describe('SubHabitEditor on web', () => {
  it('focuses the new row on Add sub-habit, ignores Enter on an empty row, and adds and focuses the next row on Enter with text', () => {
    render(<Harness />)

    fireEvent.click(screen.getByRole('button', { name: en.habits.form.addSubHabit }))
    const first = screen.getByRole('textbox', { name: 'Sub-habit 1' })
    expect(first).toHaveFocus()

    fireEvent.keyDown(first, { key: 'Enter' })
    expect(screen.getAllByRole('textbox')).toHaveLength(1)
    expect(first).toHaveFocus()

    fireEvent.change(first, { target: { value: 'Drink water' } })
    fireEvent.keyDown(first, { key: 'Enter' })
    const second = screen.getByRole('textbox', { name: 'Sub-habit 2' })
    expect(screen.getAllByRole('textbox')).toHaveLength(2)
    expect(second).toHaveFocus()
  })
})
