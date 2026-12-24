import React from 'react'
import { expect, it, vi } from 'vitest'
import { Text } from 'react-native'
import { act, create } from 'react-test-renderer'
import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { createMockApiKey } from '@orbit/shared/__tests__/factories'
import { ApiKeyList } from '@/components/profile/api-key-list'

const texts = (tree: ReturnType<typeof create>) => tree.root.findAllByType(Text).map((node) => [node.props.children].flat().join(''))

it('shows the start of each key, then three dots, in its row so that two keys can be told apart', async () => {
  const keys = [createMockApiKey({ id: 'key-a', name: 'Laptop', keyPrefix: 'orb_laptop' }), createMockApiKey({ id: 'key-b', name: 'Phone', keyPrefix: 'orb_phone' })]
  let tree!: ReturnType<typeof create>
  await act(async () => {
    tree = create(<QueryClientProvider client={new QueryClient()}><ApiKeyList apiKeys={keys} isLoading={false} loadError={null} onRevoke={vi.fn()} onRetry={vi.fn()} /></QueryClientProvider>)
    await Promise.resolve()
  })
  const rows = texts(tree)
  expect(rows.some((text) => text.startsWith('orb_laptop… '))).toBe(true)
  expect(rows.some((text) => text.startsWith('orb_phone… '))).toBe(true)
})

it('presses a key row to revoke that key', async () => {
  const onRevoke = vi.fn()
  let tree!: ReturnType<typeof create>
  await act(async () => {
    tree = create(<QueryClientProvider client={new QueryClient()}><ApiKeyList apiKeys={[createMockApiKey({ id: 'key-a', name: 'Laptop', keyPrefix: 'orb_laptop' })]} isLoading={false} loadError={null} onRevoke={onRevoke} onRetry={vi.fn()} /></QueryClientProvider>)
    await Promise.resolve()
  })
  const row = tree.root.findAll((node) => typeof node.props.accessibilityLabel === 'string' && node.props.accessibilityLabel.startsWith('profile.apiKeys.revokeNamed') && typeof node.props.onPress === 'function')[0]!
  await act(() => { (row.props.onPress as () => void)() })
  expect(onRevoke).toHaveBeenCalledWith('key-a')
})
