import { TextInput, type HostInstance, type View } from 'react-native'
import { afterEach, expect, it, vi } from 'vitest'
import { focusMovedAwayFrom } from '@/lib/focus-moved-away'

const composer = { id: 'composer' } as unknown as HostInstance
const cardField = { id: 'card-field' } as unknown as HostInstance
const card = { contains: (node: unknown) => node === cardField } as unknown as View

const focus = (node: HostInstance | null) =>
  vi.spyOn(TextInput.State, 'currentlyFocusedInput').mockReturnValue(node as HostInstance)

afterEach(() => vi.restoreAllMocks())

it('reports no move when no text field has the focus', () => {
  focus(null)
  expect(focusMovedAwayFrom({ current: card })()).toBe(false)
})

it('reports no move when a text field inside the card has the focus', () => {
  focus(cardField)
  expect(focusMovedAwayFrom({ current: card })()).toBe(false)
})

it('reports a move when the composer outside the card has the focus', () => {
  focus(composer)
  expect(focusMovedAwayFrom({ current: card })()).toBe(true)
})

it('reports a move when the card root is gone and a text field has the focus', () => {
  focus(composer)
  expect(focusMovedAwayFrom({ current: null })()).toBe(true)
})
