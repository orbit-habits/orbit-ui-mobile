import type { TextInput } from 'react-native'
import { expect, it, vi } from 'vitest'
import { focusComposerInput, registerComposerInput } from '@/lib/composer-focus'

const field = () => ({ current: { focus: vi.fn() } as unknown as TextInput })

it('focuses the latest registered composer input and cleans up on unmount', () => {
  focusComposerInput()
  const shell = field()
  const conversation = field()
  const unregisterShell = registerComposerInput(shell)
  const unregisterConversation = registerComposerInput(conversation)
  focusComposerInput()
  expect(conversation.current.focus).toHaveBeenCalledTimes(1)
  expect(shell.current.focus).not.toHaveBeenCalled()
  unregisterConversation()
  focusComposerInput()
  expect(shell.current.focus).toHaveBeenCalledTimes(1)
  unregisterShell()
})
