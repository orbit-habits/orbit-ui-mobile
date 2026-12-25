import { expect, it, vi } from 'vitest'
import { loadConversation, warmConversation } from '@/components/chat/conversation-load'

it('runs the code of the conversation in more than one task after a touch, and the press that follows takes the same load', async () => {
  const pauses = vi.spyOn(globalThis, 'setTimeout')
  const warm = warmConversation()
  expect(warmConversation()).toBe(warm)
  expect(loadConversation()).toBe(warm)
  expect(await warm).toHaveProperty('AstraConversation')
  expect(pauses.mock.calls.filter(([, delay]) => delay === undefined).length).toBeGreaterThanOrEqual(2)
  pauses.mockRestore()
}, 60_000)
