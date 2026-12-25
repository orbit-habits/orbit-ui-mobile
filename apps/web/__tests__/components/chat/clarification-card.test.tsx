import { describe, it, expect, vi, beforeEach } from 'vitest'
import { render, screen, fireEvent, waitFor, within } from '@testing-library/react'
import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import React from 'react'

vi.mock('next-intl', () => ({
  useLocale: () => 'en',
  useTranslations: () => {
    const t = (key: string, params?: Record<string, unknown>) => {
      if (params) return `${key}(${JSON.stringify(params)})`
      return key
    }
    return t
  },
}))

vi.mock('@/hooks/use-time-format', () => ({
  useTimeFormat: () => ({ displayTime: (value: string) => value }),
}))

const mutateAsync = vi.fn()
const isPendingRef = { current: false }

vi.mock('@/hooks/use-resolve-clarification', () => ({
  useResolveClarification: () => ({
    mutateAsync,
    get isPending() {
      return isPendingRef.current
    },
  }),
}))

import { ClarificationCard } from '@/components/chat/clarification-card'
import { makeHeldHabitMessage } from '@orbit/shared/test-support/chat-fixtures'
import type { ClarificationRequest } from '@orbit/shared/types/chat'
import { enableTestFlags } from '@orbit/shared/test-support/flag-state'

function createWrapper() {
  const queryClient = new QueryClient({ defaultOptions: { queries: { retry: false } } })
  return function Wrapper({ children }: { children: React.ReactNode }) {
    return React.createElement(QueryClientProvider, { client: queryClient }, children)
  }
}

const baseClarification: ClarificationRequest = {
  question: 'habits.clarification.questionFallback',
  operationId: '00000000-0000-0000-0000-000000000001',
  missingArgumentKey: 'frequency_unit',
  quickActions: [
    { label: 'habits.clarification.quickAction.daily', value: '{"frequency_unit":"Day","frequency_quantity":1}', description: null },
    { label: 'habits.clarification.quickAction.weekly', value: '{"frequency_unit":"Week","frequency_quantity":1}', description: null },
    { label: 'habits.clarification.quickAction.threePerWeek', value: '{"frequency_unit":"Week","frequency_quantity":3,"is_flexible":true}', description: null },
    { label: 'habits.clarification.quickAction.oneTime', value: '{"frequency_unit":null}', description: null },
  ],
}

describe('ClarificationCard quick options', () => {
  beforeEach(() => {
    mutateAsync.mockReset()
    isPendingRef.current = false
  })

  it('answers with words in one radio group and sends the value of the answer', async () => {
    enableTestFlags('orbit_guided_flows')
    mutateAsync.mockResolvedValueOnce({ ok: true, data: { operation: { status: 'Succeeded' } } })
    render(<ClarificationCard clarificationRequest={baseClarification} />, { wrapper: createWrapper() })
    const options = within(screen.getByRole('radiogroup')).getAllByRole('radio')
    expect(options.map((option) => option.textContent)).toEqual(baseClarification.quickActions.map((action) => action.label))
    fireEvent.click(options[1]!)
    await waitFor(() => expect(mutateAsync).toHaveBeenCalledWith({ operationId: baseClarification.operationId, value: baseClarification.quickActions[1]!.value }))
  })

  it('sends no answer while the arrow keys move between the answers', () => {
    render(<ClarificationCard clarificationRequest={baseClarification} />, { wrapper: createWrapper() })
    const [first, second] = screen.getAllByRole('radio')
    first!.focus()
    fireEvent.keyDown(first!, { key: 'ArrowDown' })
    expect(second).toHaveFocus()
    expect(mutateAsync).not.toHaveBeenCalled()
  })

  it('keeps the button row for more than four answers and with the flag off', () => {
    enableTestFlags('orbit_guided_flows')
    const five = { ...baseClarification, quickActions: [...baseClarification.quickActions, { label: 'habits.clarification.quickAction.daily', value: 'extra', description: null }] }
    const view = render(<ClarificationCard clarificationRequest={five} />, { wrapper: createWrapper() })
    expect(within(screen.getByRole('radiogroup')).getAllByRole('radio')).toHaveLength(five.quickActions.length)
    view.unmount()
  })

  it('keeps the button row when one answer holds more than four words', () => {
    enableTestFlags('orbit_guided_flows')
    const long = { ...baseClarification, quickActions: [baseClarification.quickActions[0]!, { label: 'Three times every single week', value: 'long', description: null }] }
    render(<ClarificationCard clarificationRequest={long} />, { wrapper: createWrapper() })
    expect(screen.getByRole('radio', { name: 'Three times every single week' })).toBeInTheDocument()
  })
})

describe('ClarificationCard', () => {
  beforeEach(() => {
    mutateAsync.mockReset()
    isPendingRef.current = false
  })

  it('renders the question and four quick-action buttons', () => {
    render(<ClarificationCard clarificationRequest={baseClarification} />, { wrapper: createWrapper() })

    expect(screen.getByText('habits.clarification.questionFallback')).toBeInTheDocument()
    expect(screen.getByText('habits.clarification.quickAction.daily')).toBeInTheDocument()
    expect(screen.getByText('habits.clarification.quickAction.weekly')).toBeInTheDocument()
    expect(screen.getByText('habits.clarification.quickAction.threePerWeek')).toBeInTheDocument()
    expect(screen.getByText('habits.clarification.quickAction.oneTime')).toBeInTheDocument()
  })

  it('submits the chosen value to the mutation when a button is tapped', async () => {
    mutateAsync.mockResolvedValueOnce({ ok: true, data: { operation: { status: 'Succeeded' } } })

    render(<ClarificationCard clarificationRequest={baseClarification} />, { wrapper: createWrapper() })

    fireEvent.click(screen.getByText('habits.clarification.quickAction.daily'))

    await waitFor(() => {
      expect(mutateAsync).toHaveBeenCalledWith({
        operationId: '00000000-0000-0000-0000-000000000001',
        value: '{"frequency_unit":"Day","frequency_quantity":1}',
      })
    })
  })

  it('shows success state after a successful resolve', async () => {
    mutateAsync.mockResolvedValueOnce({ ok: true, data: { operation: { status: 'Succeeded' } } })

    render(
      <ClarificationCard clarificationRequest={baseClarification} entityName="meditation" />,
      { wrapper: createWrapper() },
    )

    fireEvent.click(screen.getByText('habits.clarification.quickAction.daily'))

    await waitFor(() => {
      expect(screen.getByText(/successCreated/)).toBeInTheDocument()
    })
  })

  it('replaces the question with an editable pending preview', async () => {
    const pendingOperation = makeHeldHabitMessage().pendingOperations![0]!
    const onPreview = vi.fn()
    mutateAsync.mockResolvedValueOnce({ ok: true, data: { operation: { status: 'PendingConfirmation' }, pendingOperation } })
    const first = render(<ClarificationCard clarificationRequest={baseClarification} onPreview={onPreview} onPendingOperationConfirmExecute={vi.fn()} onPendingOperationPrepareStepUp={vi.fn()} onPendingOperationVerifyStepUp={vi.fn()} onPendingOperationRevise={vi.fn()} />, { wrapper: createWrapper() })
    const announcement = document.querySelector('span[role="status"]')
    fireEvent.click(screen.getByText('habits.clarification.quickAction.daily'))
    await waitFor(() => expect(screen.getByRole('button', { name: 'Beber água' })).toBeInTheDocument())
    expect(screen.getByRole('button', { name: 'chat.operation.approve' })).toBeInTheDocument()
    expect(screen.getByRole('button', { name: 'chat.operation.edit' })).toBeInTheDocument()
    expect(screen.getByRole('button', { name: 'chat.operation.reject' })).toBeInTheDocument()
    expect(announcement).toHaveTextContent('chat.operation.pendingTitle')
    expect(screen.getByRole('heading', { name: 'chat.pendingOp.capability.habits-write' })).toHaveFocus()
    expect(screen.queryByText('habits.clarification.errorGeneric')).not.toBeInTheDocument()
    expect(onPreview).toHaveBeenCalledWith(pendingOperation)
    first.unmount()
    render(<ClarificationCard clarificationRequest={baseClarification} pendingOperation={pendingOperation} onPendingOperationConfirmExecute={vi.fn()} onPendingOperationPrepareStepUp={vi.fn()} onPendingOperationVerifyStepUp={vi.fn()} onPendingOperationRevise={vi.fn()} />, { wrapper: createWrapper() })
    expect(screen.getByRole('button', { name: 'chat.operation.approve' })).toBeInTheDocument()
  })

  it('shows expired error when the resolve returns 404', async () => {
    mutateAsync.mockResolvedValueOnce({ ok: false, error: 'expired', status: 404 })

    render(<ClarificationCard clarificationRequest={baseClarification} />, { wrapper: createWrapper() })

    fireEvent.click(screen.getByText('habits.clarification.quickAction.oneTime'))

    await waitFor(() => {
      expect(screen.getByText('habits.clarification.errorExpired')).toBeInTheDocument()
    })
  })

  it('shows generic error when the resolve fails for other reasons', async () => {
    mutateAsync.mockResolvedValueOnce({ ok: false, error: 'server error', status: 500 })

    render(<ClarificationCard clarificationRequest={baseClarification} />, { wrapper: createWrapper() })

    fireEvent.click(screen.getByText('habits.clarification.quickAction.weekly'))

    await waitFor(() => {
      expect(screen.getByText('habits.clarification.errorGeneric')).toBeInTheDocument()
    })
  })

  it('shows already-resolved error when the resolve returns 409', async () => {
    mutateAsync.mockResolvedValueOnce({ ok: false, error: 'already resolved', status: 409 })

    render(<ClarificationCard clarificationRequest={baseClarification} />, { wrapper: createWrapper() })

    fireEvent.click(screen.getByText('habits.clarification.quickAction.daily'))

    await waitFor(() => {
      expect(screen.getByText('habits.clarification.errorAlreadyResolved')).toBeInTheDocument()
    })
  })

  it('shows expired error when the resolve returns 410 Gone', async () => {
    mutateAsync.mockResolvedValueOnce({ ok: false, error: 'gone', status: 410 })

    render(<ClarificationCard clarificationRequest={baseClarification} />, { wrapper: createWrapper() })

    fireEvent.click(screen.getByText('habits.clarification.quickAction.daily'))

    await waitFor(() => {
      expect(screen.getByText('habits.clarification.errorExpired')).toBeInTheDocument()
    })
  })

  it('shows generic error when HTTP succeeds but operation.status is not Succeeded', async () => {
    mutateAsync.mockResolvedValueOnce({
      ok: true,
      data: { operation: { status: 'Denied', policyReason: 'missing_scope' } },
    })

    render(<ClarificationCard clarificationRequest={baseClarification} />, { wrapper: createWrapper() })

    fireEvent.click(screen.getByText('habits.clarification.quickAction.daily'))

    await waitFor(() => {
      expect(screen.getByText('habits.clarification.errorGeneric')).toBeInTheDocument()
    })
    expect(screen.queryByText(/successCreated/)).not.toBeInTheDocument()
  })
})
