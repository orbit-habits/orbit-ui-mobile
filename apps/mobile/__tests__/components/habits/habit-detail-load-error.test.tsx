import React from 'react'
import { describe, expect, it, vi } from 'vitest'
import { createApiClientError } from '@orbit/shared/utils'
import { testI18n } from '@/__tests__/support/i18n'
import { HabitDetailLoadError } from '@/components/habits/habit-detail-load-error'
import { press, renderNavigation } from '../ui/navigation-render'

const mocks = vi.hoisted(() => ({ replace: vi.fn() }))
vi.mock('react-i18next', async (importOriginal) => ({
  ...(await importOriginal<typeof import('react-i18next')>()),
  useTranslation: () => ({ t: testI18n.getFixedT('en'), i18n: { language: 'en' } }),
}))
vi.mock('expo-router', async (importOriginal) => ({
  ...(await importOriginal<typeof import('expo-router')>()),
  useRouter: () => ({ replace: mocks.replace, push: vi.fn(), back: vi.fn() }),
}))

const failure = (status: number) => Object.assign(new Error('Request failed'), { status })
const show = (error: unknown, onRetry = vi.fn()) => renderNavigation(<HabitDetailLoadError top={null} error={error} retryLabel="Try again" onRetry={onRetry} />)
const texts = (tree: ReturnType<typeof renderNavigation>) => tree.hosts().flatMap((node) => (typeof node.props.children === 'string' ? [node.props.children] : []))
const buttons = (tree: ReturnType<typeof renderNavigation>) => tree.hosts().filter((node) => node.props.accessibilityRole === 'button')

describe('Android habit detail load error', () => {
  it('says the same for the empty id (all zeros) that the API refuses with a 400', () => {
    const tree = show(createApiClientError(400, { type: 'ValidationFailure', status: 400, errorDetails: { HabitId: [{ code: 'NotEmptyValidator', message: 'Enter Habit Id.' }] } }, 'x'))
    expect(texts(tree).join(' ')).toContain('It was deleted, or the link is old.')
    expect(texts(tree)).not.toContain('Try again')
    tree.unmount()
  })

  it('says that a habit the API does not know any more does not exist, with one way to Today and no retry', () => {
    const tree = show(failure(404))
    expect(texts(tree).join(' ')).toContain('It was deleted, or the link is old.')
    expect(texts(tree)).not.toContain('Try again')
    expect(buttons(tree)).toHaveLength(1)
    expect(texts(tree)).toContain('See today')
    press(buttons(tree)[0]!)
    expect(mocks.replace).toHaveBeenCalledWith('/(tabs)')
    tree.unmount()
  })

  it('shows the words of the failure and the retry for a server failure', () => {
    const onRetry = vi.fn()
    const tree = show(failure(500), onRetry)
    expect(texts(tree)).toContain('We could not load this habit.')
    expect(texts(tree)).toContain('Try again')
    expect(buttons(tree)).toHaveLength(1)
    press(buttons(tree)[0]!)
    expect(onRetry).toHaveBeenCalledOnce()
    expect(texts(tree).join(' ')).not.toContain('See today')
    tree.unmount()
  })

  it('says that the read needs a connection when the read failed for want of a network', () => {
    const tree = show(new TypeError('Network request failed'))
    expect(texts(tree)).not.toContain('We could not load this habit.')
    expect(texts(tree)).toContain('Try again')
    tree.unmount()
  })
})
