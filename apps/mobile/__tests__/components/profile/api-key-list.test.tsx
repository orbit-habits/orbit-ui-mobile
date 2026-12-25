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

it('says that a key has no scopes and no expiry date', async () => {
  let tree!: ReturnType<typeof create>
  await act(async () => {
    tree = create(<QueryClientProvider client={new QueryClient()}><ApiKeyList apiKeys={[createMockApiKey({ id: 'key-a', scopes: [], expiresAtUtc: null })]} isLoading={false} loadError={null} onRevoke={vi.fn()} onRetry={vi.fn()} /></QueryClientProvider>)
    await Promise.resolve()
  })
  const words = texts(tree).join(' ')
  expect(words).toContain('orbitMcp.noScopes')
  expect(words).toContain('orbitMcp.noExpiry')
})

it('draws each line of the note of a key, so that the expiry date is never cut', async () => {
  let tree!: ReturnType<typeof create>
  await act(async () => {
    tree = create(<QueryClientProvider client={new QueryClient()}><ApiKeyList apiKeys={[createMockApiKey({ id: 'key-a', keyPrefix: 'orb_laptop' })]} isLoading={false} loadError={null} onRevoke={vi.fn()} onRetry={vi.fn()} /></QueryClientProvider>)
    await Promise.resolve()
  })
  const note = tree.root.findAllByType(Text).find((node) => typeof node.props.onTextLayout === 'function' && String(node.props.children).startsWith('orb_laptop'))!
  const words = String(note.props.children).split(' ')
  const lines = [words.slice(0, 2), words.slice(2, 4), words.slice(4)].map((part, index) => ({ text: part.join(' ') + (index < 2 ? ' ' : '') }))
  await act(() => { (note.props.onTextLayout as (event: unknown) => void)({ nativeEvent: { lines } }) })
  expect(texts(tree).map((text) => text.trim())).toEqual(expect.arrayContaining(lines.map((line) => line.text.trim())))
})

it('presses the trash of a key to revoke that key', async () => {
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
