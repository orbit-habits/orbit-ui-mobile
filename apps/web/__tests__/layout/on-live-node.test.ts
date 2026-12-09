import { expect, it } from 'vitest'
import type { Locator } from '@playwright/test'
import { onLiveNode } from '@/e2e/layout/on-live-node'

function replacedOnce() {
  let current = { isConnected: true, shadow: 'none' }
  let replacements = 1
  const target = {
    elementHandle: async () => {
      const node = current
      return { evaluate: async (read: (element: typeof node) => unknown) => read(node) }
    },
  } as unknown as Locator
  const readShadow = async () => {
    if (replacements-- > 0) {
      const stale = current
      current = { isConnected: true, shadow: 'none' }
      Object.assign(stale, { isConnected: false, shadow: '' })
      return stale.shadow
    }
    return current.shadow
  }
  return { target, readShadow }
}

it('reads the new node when the page replaces the element during a read', async () => {
  const { target, readShadow } = replacedOnce()
  expect(await onLiveNode(target, readShadow)).toBe('none')
})

it('runs the whole measurement again when one of its own checks read the replaced node', async () => {
  const { target, readShadow } = replacedOnce()
  const shadows: string[] = []
  await onLiveNode(target, async () => {
    shadows.push(await readShadow())
    expect(shadows.at(-1)).not.toBe('')
  })
  expect(shadows).toEqual(['', 'none'])
})
