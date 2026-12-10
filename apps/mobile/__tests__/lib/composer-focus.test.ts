import { createElement, Fragment } from 'react'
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

it('reports focus only while a registered composer input holds it', async () => {
  const { composerInputHasFocus } = await import('@/lib/composer-focus')
  const renderer = require('react-test-renderer') as typeof import('react-test-renderer')
  const { TextInput: Field } = await import('react-native')
  const composer: { current: TextInput | null } = { current: null }
  const card: { current: TextInput | null } = { current: null }
  const unregister = registerComposerInput(composer)
  let tree!: import('react-test-renderer').ReactTestRenderer
  await renderer.act(() => {
    tree = renderer.create(createElement(Fragment, null, createElement(Field, { ref: (node: TextInput | null) => { composer.current = node } }), createElement(Field, { ref: (node: TextInput | null) => { card.current = node } })))
  })
  expect(composerInputHasFocus()).toBe(false)
  const unregisterDetached = registerComposerInput({ current: null })
  expect(composerInputHasFocus()).toBe(false)
  unregisterDetached()
  await renderer.act(() => { card.current!.focus() })
  expect(composerInputHasFocus()).toBe(false)
  await renderer.act(() => { composer.current!.focus() })
  expect(composerInputHasFocus()).toBe(true)
  unregister()
  expect(composerInputHasFocus()).toBe(false)
  await renderer.act(() => tree.unmount())
})
