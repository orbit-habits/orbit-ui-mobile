import React from 'react'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import { QueryClient, QueryClientProvider } from '@tanstack/react-query'

import { EditNameScreen } from '@/app/(tabs)/profile/_components/edit-name-screen'

interface TestNode {
  type: unknown
  props: {
    children?: unknown
    onPress?: (...args: unknown[]) => unknown
    accessibilityLabel?: string
    testID?: string
    value?: unknown
    onChangeText?: (...args: unknown[]) => unknown
    [key: string]: unknown
  }
}

interface TestTreeRoot extends TestNode {
  findAll(predicate: (node: TestNode) => boolean): TestNode[]
  findAllByProps(props: Record<string, unknown>): TestNode[]
}

interface TestInstance {
  root: TestTreeRoot
}

interface TestRendererApi {
  create(element: React.ReactNode): TestInstance
  act(callback: () => Promise<void> | void): Promise<void>
}

const TestRenderer: TestRendererApi = require('react-test-renderer')

vi.mock('react-i18next', () => ({
  useTranslation: () => ({
    t: (key: string) => key,
    i18n: { language: 'en' },
  }),
}))

const mockPatchProfile = vi.fn()
let mockProfileName = 'Alex'

vi.mock('@/hooks/use-profile', () => ({
  useProfile: () => ({
    profile: { name: mockProfileName },
    patchProfile: mockPatchProfile,
  }),
}))

const mockPerformQueuedApiMutation = vi.fn()

vi.mock('@/lib/queued-api-mutation', () => ({
  performQueuedApiMutation: (...args: unknown[]) =>
    mockPerformQueuedApiMutation(...args),
}))

vi.mock('@/components/ui/sheet', async () => await import('@/__tests__/support/sheet-double'))

function findByTestId(tree: TestInstance, testID: string): TestNode {
  if (testID === 'edit-name-input') {
    const field = tree.root.findAll((node) => node.props.accessibilityLabel === 'profile.editName.label' && typeof node.props.onChangeText === 'function')[0]
    if (!field) throw new Error('No name field')
    return field
  }
  const error = tree.root.findAll((node) => typeof node.type === 'string' && typeof node.props.children === 'string' && ['profile.editName.required', 'profile.editName.tooLong', 'profile.editName.errorGeneric'].includes(String(node.props.children)))[0]
  if (!error) throw new Error('No error line')
  return error
}

function flattenText(node: unknown): string {
  if (node == null) return ''
  if (typeof node === 'string' || typeof node === 'number') return String(node)
  if (Array.isArray(node)) return node.map(flattenText).join('')
  if (typeof node === 'object' && 'props' in node) {
    return flattenText((node as { props: { children?: unknown } }).props.children)
  }
  return ''
}

function findButtonByText(tree: TestInstance, text: string): TestNode {
  const node = tree.root.findAll(
    (candidate) =>
      (candidate.props.accessibilityLabel ?? flattenText(candidate.props.children)) === text &&
      typeof candidate.props.onPress === 'function',
  )[0]
  if (!node) throw new Error(`No button named "${text}"`)
  return node
}

async function renderSheet(onClose = vi.fn()) {
  const queryClient = new QueryClient({
    defaultOptions: { mutations: { retry: false } },
  })
  let tree!: TestInstance
  await TestRenderer.act(() => {
    tree = TestRenderer.create(
      <QueryClientProvider client={queryClient}>
        <EditNameScreen open onClose={onClose} />
      </QueryClientProvider>,
    )
  })
  return { tree, onClose }
}

async function typeAndSave(tree: TestInstance, value: string) {
  await TestRenderer.act(() => {
    findByTestId(tree, 'edit-name-input').props.onChangeText?.(value)
  })
  await TestRenderer.act(() => {
    findButtonByText(tree, 'common.save').props.onPress?.()
  })
}

describe('EditNameScreen', () => {
  beforeEach(() => {
    mockPatchProfile.mockReset()
    mockPerformQueuedApiMutation.mockReset()
    mockProfileName = 'Alex'
  })

  it('seeds the field with the current profile name', async () => {
    const { tree } = await renderSheet()

    expect(findByTestId(tree, 'edit-name-input').props.value).toBe('Alex')
  })

  it('offers Cancel and Save as the two ways of the page, in that order of importance: Save first', async () => {
    const { tree } = await renderSheet()
    const names = tree.root.findAll((node) => typeof node.type === 'string' && node.props.accessibilityRole === 'button' && typeof node.props.onPress === 'function').map((node) => flattenText(node.props.children))
    expect(names.filter((name) => name === 'common.save' || name === 'common.cancel').slice(0, 2)).toEqual(['common.save', 'common.cancel'])
  })

  it('cancels without saving the draft', async () => {
    const { tree, onClose } = await renderSheet()
    await TestRenderer.act(() => {
      findByTestId(tree, 'edit-name-input').props.onChangeText?.('Draft')
      findButtonByText(tree, 'common.cancel').props.onPress?.()
    })
    expect(onClose).toHaveBeenCalledOnce()
    expect(mockPerformQueuedApiMutation).not.toHaveBeenCalled()
  })

  it('shows the required error and skips the mutation for a whitespace-only name', async () => {
    const { tree } = await renderSheet()

    await typeAndSave(tree, '   ')

    expect(findByTestId(tree, 'edit-name-error').props.children).toBe(
      'profile.editName.required',
    )
    expect(mockPerformQueuedApiMutation).not.toHaveBeenCalled()
  })

  it.each(['a'.repeat(51), 'a'.repeat(49) + '😀'])('shows the tooLong error and skips the mutation for %s', async (name) => {
    const { tree } = await renderSheet()

    await typeAndSave(tree, name)

    expect(findByTestId(tree, 'edit-name-error').props.children).toBe(
      'profile.editName.tooLong',
    )
    expect(mockPerformQueuedApiMutation).not.toHaveBeenCalled()
  })

  it.each(['Ana Clara', 'a'.repeat(48) + '😀'])('queues the trimmed name, patches optimistically, and closes on success: %s', async (name) => {
    mockPerformQueuedApiMutation.mockResolvedValue(undefined)
    const { tree, onClose } = await renderSheet()

    await typeAndSave(tree, `  ${name}  `)

    expect(mockPerformQueuedApiMutation).toHaveBeenCalledWith(
      expect.objectContaining({
        type: 'setName',
        scope: 'profile',
        method: 'PUT',
        payload: { name },
        dedupeKey: 'profile-name',
      }),
    )
    expect(mockPatchProfile).toHaveBeenCalledWith({ name })
    expect(onClose).toHaveBeenCalled()
  })

  it('restores the previous name and shows an error when the mutation fails', async () => {
    mockPerformQueuedApiMutation.mockRejectedValue(new Error('boom'))
    const { tree, onClose } = await renderSheet()

    await typeAndSave(tree, 'Ana Clara')

    expect(mockPatchProfile).toHaveBeenCalledWith({ name: 'Ana Clara' })
    expect(mockPatchProfile).toHaveBeenCalledWith({ name: 'Alex' })
    expect(findByTestId(tree, 'edit-name-error')).toBeDefined()
    expect(onClose).not.toHaveBeenCalled()
  })
})
