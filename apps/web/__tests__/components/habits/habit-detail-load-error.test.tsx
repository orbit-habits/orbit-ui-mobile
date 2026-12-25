import { cleanup, fireEvent, render, screen } from '@testing-library/react'
import { NextIntlClientProvider } from 'next-intl'
import { afterEach, describe, expect, it, vi } from 'vitest'
import en from '@orbit/shared/i18n/en.json'
import { createApiClientError } from '@orbit/shared/utils'
import { HabitDetailLoadError } from '@/components/habits/habit-detail-load-error'

afterEach(cleanup)

const top = <button type="button">Back to Today</button>
const failure = (status: number) => Object.assign(new Error('Request failed'), { status })
const show = (error: unknown, onRetry = vi.fn()) => render(<NextIntlClientProvider locale="en" messages={en}><HabitDetailLoadError top={top} error={error} retryLabel="Try again" onRetry={onRetry} /></NextIntlClientProvider>)

describe('web habit detail load error', () => {
  it('says that a habit the API does not know any more does not exist, with one way to Today and no retry', () => {
    show(failure(404))
    expect(screen.getByText(/does not exist any more/i)).toBeInTheDocument()
    expect(screen.getByRole('link', { name: 'See today' })).toHaveAttribute('href', '/')
    expect(screen.queryByRole('button', { name: 'Try again' })).toBeNull()
    expect(screen.getByRole('button', { name: 'Back to Today' })).toBeInTheDocument()
  })

  it('says the same for the empty id (all zeros) that the API refuses with a 400', () => {
    show(createApiClientError(400, { type: 'ValidationFailure', status: 400, errorDetails: { HabitId: [{ code: 'NotEmptyValidator', message: 'Enter Habit Id.' }] } }, 'x'))
    expect(screen.getByText(/does not exist any more/i)).toBeInTheDocument()
    expect(screen.queryByRole('button', { name: 'Try again' })).toBeNull()
  })

  it('shows the words of the failure and the retry for a server failure', () => {
    const onRetry = vi.fn()
    show(failure(500), onRetry)
    expect(screen.getByText('We could not load this habit.')).toBeInTheDocument()
    fireEvent.click(screen.getByRole('button', { name: 'Try again' }))
    expect(onRetry).toHaveBeenCalledOnce()
    expect(screen.queryByRole('link', { name: 'See today' })).toBeNull()
  })

  it.each([[404, /does not exist any more/i], [500, /We could not load this habit/]] as const)('reads the failure of a %i to a screen reader when the page is replaced, without its buttons', (status, words) => {
    show(failure(status))
    const alert = screen.getByRole('alert')
    expect(alert).toHaveTextContent(words)
    expect(alert).toContainElement(screen.getByRole('heading', { level: 1 }))
    expect(alert.querySelector('button, a')).toBeNull()
  })

  it('says that the read needs a connection when the read failed for want of a network', () => {
    show(new TypeError('Failed to fetch'))
    expect(screen.getByText(en.offline.description)).toBeInTheDocument()
    expect(screen.queryByText('We could not load this habit.')).toBeNull()
    expect(screen.getByRole('button', { name: 'Try again' })).toBeInTheDocument()
  })
})
