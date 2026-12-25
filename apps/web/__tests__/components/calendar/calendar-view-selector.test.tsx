import { useState } from 'react'
import { render, screen, waitFor } from '@testing-library/react'
import { NextIntlClientProvider } from 'next-intl'
import { afterEach, beforeEach, expect, it, vi } from 'vitest'
import en from '@orbit/shared/i18n/en.json'
import type { CalendarView } from '@orbit/shared/utils/calendar-navigation'
import { CalendarViewSelector } from '@/app/(app)/calendar/_components/calendar-view-selector'

const drawn = vi.fn()

function Page() {
  const [view, setView] = useState<CalendarView>('month')
  drawn(view)
  return <><CalendarViewSelector view={view} onChange={setView} /><p data-testid="page">{view}</p></>
}

const word = (name: string) => screen.getByRole('radio', { name })

beforeEach(() => { drawn.mockClear() })
afterEach(() => { vi.unstubAllGlobals() })

it('marks the pressed view at once, draws the page after it, and takes a next press while the page still draws', async () => {
  render(<NextIntlClientProvider locale="en" messages={en}><Page /></NextIntlClientProvider>)
  vi.stubGlobal('IS_REACT_ACT_ENVIRONMENT', false)
  const states: string[] = []
  const observer = new MutationObserver(() => { states.push(`${document.querySelector('[role="radio"][aria-checked="true"]')?.textContent} over ${screen.getByTestId('page').textContent}`) })
  observer.observe(document.body, { subtree: true, childList: true, characterData: true, attributes: true, attributeFilter: ['aria-checked'] })
  word(en.calendar.view.agenda).click()
  await waitFor(() => expect(screen.getByTestId('page')).toHaveTextContent('agenda'))
  expect(states[0]).toBe(`${en.calendar.view.agenda} over month`)

  word(en.calendar.view.week).click()
  await Promise.resolve()
  word(en.calendar.view.agenda).click()
  await waitFor(() => expect(word(en.calendar.view.agenda)).toBeChecked())
  await waitFor(() => expect(screen.getByTestId('page')).toHaveTextContent('agenda'))
  observer.disconnect()
})
