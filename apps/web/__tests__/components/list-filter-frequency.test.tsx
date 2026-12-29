import { cleanup, render, screen, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { NextIntlClientProvider } from 'next-intl'
import { afterEach, expect, it } from 'vitest'
import { createHabitViewSearchField } from '@orbit/shared/hooks'
import en from '@orbit/shared/i18n/en.json'
import ptBR from '@orbit/shared/i18n/pt-BR.json'
import { createStore } from 'zustand'
import { ListFilter } from '@/components/today/today-top'
import { useUIStore } from '@/stores/ui-store'

afterEach(() => {
  cleanup()
  useUIStore.getState().setFilters({ frequencyUnit: undefined })
})

it.each([
  ['en', en, 'Clear filter: Weekly'],
  ['pt-BR', ptBR, 'Limpar filtro: Semanal'],
] as const)('clears the frequency in one press and focuses the %s filter', async (locale, messages, label) => {
  const field = createHabitViewSearchField('all', createStore)
  useUIStore.getState().setFilters({ frequencyUnit: 'Week' })
  render(<NextIntlClientProvider locale={locale} messages={messages}><ListFilter field={field} /></NextIntlClientProvider>)
  const chip = screen.getByRole('button', { name: label })
  expect(within(chip).getByText(messages.habits.filter.weekly)).toBeVisible()
  await userEvent.click(chip)
  expect(useUIStore.getState().activeFilters.frequencyUnit).toBeUndefined()
  expect(chip).not.toBeInTheDocument()
  expect(screen.getByRole('textbox')).toHaveFocus()
})
