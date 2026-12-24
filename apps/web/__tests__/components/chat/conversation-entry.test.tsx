import { afterEach, expect, it, vi } from 'vitest'
import { cleanup, fireEvent, render, screen } from '@testing-library/react'
import { Scene } from '@/components/scene/scene'
import { useUIStore } from '@/stores/ui-store'

vi.mock('next-intl', () => ({ useTranslations: () => (key: string) => key }))

afterEach(() => {
  cleanup()
  vi.restoreAllMocks()
  useUIStore.getState().setAstraConversationOpen(false)
})

it('opens the conversation from the press on Orbit, also where the browser cannot draw in 3D', async () => {
  vi.spyOn(HTMLElement.prototype, 'clientWidth', 'get').mockReturnValue(390)
  vi.spyOn(HTMLElement.prototype, 'clientHeight', 'get').mockReturnValue(844)
  vi.spyOn(Element.prototype, 'getBoundingClientRect').mockReturnValue(new DOMRect(26, 400, 300, 40))
  render(<main data-screen=""><h1 data-scene="title">Today</h1><Scene spec={{ act: 'perch', options: { target: 'title' } }} talk /></main>)

  fireEvent.click(await screen.findByRole('button', { name: 'shell.astraButton.open' }, { timeout: 4000 }))

  expect(useUIStore.getState().astraConversationOpen).toBe(true)
})
