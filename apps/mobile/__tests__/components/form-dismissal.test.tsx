import React from 'react'
import { act, create, type ReactTestRenderer } from 'react-test-renderer'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { EditNameScreen } from '@/app/(tabs)/profile/_components/edit-name-screen'
import { Sheet } from '@/components/ui/sheet'
import { Input } from '@/components/ui/input'
import { PillButton } from '@/components/ui/pill-button'

vi.unmock('@/components/ui/sheet')
vi.mock('@lodev09/react-native-true-sheet', async () => import('@/__tests__/support/native-sheet-double'))
vi.mock('@/hooks/use-profile', () => ({ useProfile: () => ({ profile: { name: 'Alex' }, patchProfile: vi.fn() }) }))

let tree: ReactTestRenderer
afterEach(async () => { await act(() => tree.update(<></>)) })

function allByType<T extends React.ElementType>(type: T) {
  return tree.root.findAll(node => node.type === type) as unknown as { props: React.ComponentProps<T> }[]
}

async function openForm(dirty: boolean) {
  const onClose = vi.fn()
  await act(() => {
    tree = create(<QueryClientProvider client={new QueryClient()}><EditNameScreen open onClose={onClose} /></QueryClientProvider>)
  })
  if (dirty) await act(() => allByType(Input)[0]!.props.onChange('Alex edited'))
  return onClose
}

const paths = ['hardware back', 'back control', 'cancel'] as const
async function attempt(path: typeof paths[number]) {
  await act(() => {
    if (path === 'back control') {
      const controls = tree.root.findAll(node => typeof node.type === 'string' && node.props.accessibilityLabel === 'common.back')
      ;(controls[0]!.props.onPress as () => void)()
    } else if (path === 'cancel') (allByType(PillButton).find(node => node.props.children === 'common.cancel')!.props.onPress as () => void)()
    else (tree.root.findAll(node => String(node.type) === 'Modal')[0]!.props.onRequestClose as () => void)()
  })
}

describe('name form dismissal', () => {
  it.each(paths)('confirms unsaved input through %s', async path => {
    const onClose = await openForm(true)
    await attempt(path)
    expect(allByType(Sheet).map(node => node.props.title)).toContain('common.discardChangesTitle')
    expect(onClose).not.toHaveBeenCalled()
    await act(() => allByType(PillButton).find(node => node.props.children === 'common.keepEditing')!.props.onClick!())
    expect(allByType(Sheet).filter(node => node.props.title === 'common.discardChangesTitle')).toHaveLength(0)
    expect(allByType(Input).some(node => node.props.value === 'Alex edited')).toBe(true)
    await attempt(path)
    await act(() => allByType(PillButton).find(node => node.props.children === 'common.discardChangesAction')!.props.onClick!())
    expect(onClose).toHaveBeenCalledOnce()
  })

  it.each(paths)('closes clean input through %s', async path => {
    const onClose = await openForm(false)
    await attempt(path)
    expect(allByType(Sheet).map(node => node.props.title)).not.toContain('common.discardChangesTitle')
    expect(onClose).toHaveBeenCalledOnce()
  })
})
