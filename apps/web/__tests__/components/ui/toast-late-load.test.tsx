import { act, cleanup, render, screen } from '@testing-library/react'
import { afterEach, beforeEach, expect, it, vi } from 'vitest'
import { AppToastHost } from '@/components/ui/app-toast-host'
import { loadToast } from '@/lib/load-toast'
import { useAppToastStore } from '@/stores/app-toast-store'

vi.mock('next-intl', () => ({ useTranslations: () => (key: string) => key }))
vi.mock('@/lib/load-toast', async (importOriginal) => {
  const original = await importOriginal<typeof import('@/lib/load-toast')>()
  return { loadToast: vi.fn(original.loadToast) }
})

const keepErrorQuiet = (event: ErrorEvent) => { event.preventDefault() }

beforeEach(() => {
  window.addEventListener('error', keepErrorQuiet)
  useAppToastStore.setState({ currentToast: null, queue: [] })
})

afterEach(() => {
  cleanup()
  window.removeEventListener('error', keepErrorQuiet)
})

async function openWithLostToast() {
  vi.mocked(loadToast).mockRejectedValueOnce(new Error('Loading chunk failed'))
  render(<AppToastHost />)
  act(() => { useAppToastStore.getState().showQueued('Habit deleted', 'Undo', vi.fn()) })
  await act(async () => { await vi.dynamicImportSettled() })
  expect(screen.queryByRole('button', { name: 'Undo' })).toBeNull()
}

it('shows the message that waits when the connection returns', async () => {
  await openWithLostToast()
  act(() => { window.dispatchEvent(new Event('online')) })
  expect(await screen.findByRole('button', { name: 'Undo' })).toBeInTheDocument()
})

it('shows the message that waits when the next message comes', async () => {
  await openWithLostToast()
  act(() => { useAppToastStore.getState().showError('Second message') })
  expect(await screen.findByRole('button', { name: 'Undo' })).toBeInTheDocument()
})
