import React from 'react'
import { afterEach, expect, it, vi } from 'vitest'
import type { ReactTestRenderer } from 'react-test-renderer'
import en from '@orbit/shared/i18n/en.json'
import { testI18n } from '@/__tests__/support/i18n'
import { renderedText } from '@/__tests__/support/react-test-renderer'
import { ReadBlockError } from '@/components/chat/read-block-error'

const renderer = require('react-test-renderer') as typeof import('react-test-renderer')

vi.mock('react-i18next', async (original) => ({
  ...await original<typeof import('react-i18next')>(),
  useTranslation: () => ({ t: testI18n.t.bind(testI18n), i18n: testI18n }),
}))

let tree: ReactTestRenderer
afterEach(async () => { await renderer.act(() => { tree.unmount() }) })
const hosts = () => tree.root.findAll((node) => typeof node.type === 'string')
const words = () => hosts().filter((node) => String(node.type) === 'Text').map((node) => renderedText(node.props.children)).join(' ')

it('gives the failure of a card a retry that reads it again', async () => {
  const refetch = vi.fn()
  await renderer.act(() => { tree = renderer.create(<ReadBlockError query={{ isError: true, refetch }} state="partiallyFailed" />) })
  expect(words()).toContain(en.chat.liveBlock.error)
  const retry = hosts().find((node) => typeof node.props.onPress === 'function' && node.props.accessibilityLabel === en.common.retry)!
  await renderer.act(() => { (retry.props.onPress as () => void)() })
  expect(refetch).toHaveBeenCalledOnce()
})

it.each([['a card that loaded', false, 'resting'], ['a stale frame, which says it itself', true, 'stale']] as const)('adds no message to %s', async (_name, isError, state) => {
  await renderer.act(() => { tree = renderer.create(<ReadBlockError query={{ isError, refetch: vi.fn() }} state={state} />) })
  expect(words()).toBe('')
})
