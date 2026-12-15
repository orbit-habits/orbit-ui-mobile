import { describe, expect, it, vi } from 'vitest'
import { QueryClient } from '@tanstack/react-query'
import { captureException } from '@sentry/react-native'
import { finalizeHabitMutation } from '@/lib/habit-mutation-helpers'

const widget = vi.hoisted(() => ({ syncWidgetData: vi.fn() }))
vi.mock('@/lib/orbit-widget', () => widget)

describe('habit mutation widget refresh', () => {
  it('reports a failed widget refresh and skips a signed-out one', async () => {
    const bridgeFailure = new Error('widget bridge failed')
    widget.syncWidgetData.mockRejectedValueOnce(bridgeFailure).mockRejectedValueOnce({ status: 401 })
    const queryClient = new QueryClient()

    finalizeHabitMutation(queryClient, { ok: true }, null)
    finalizeHabitMutation(queryClient, { ok: true }, null)

    await vi.waitFor(() => expect(captureException).toHaveBeenCalledExactlyOnceWith(bridgeFailure))
  })
})
