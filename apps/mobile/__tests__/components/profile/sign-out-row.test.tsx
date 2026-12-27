import { fetchMock, installAuthSessionHarness, replaceMock } from '@/__tests__/support/auth-session-harness'
import React from 'react'
import NetInfo from '@react-native-community/netinfo'
import { act, create, type ReactTestInstance, type ReactTestRenderer } from 'react-test-renderer'
import { afterEach, describe, expect, it, vi } from 'vitest'
import type { QueuedMutation } from '@orbit/shared/types/sync'
import { testI18n } from '@/__tests__/support/i18n'
import { SignOutRow } from '@/components/profile/sign-out-row'
import * as offlineQueue from '@/lib/offline-queue'
import { SIGN_OUT_SEND_WAIT_MS } from '@/lib/offline-sign-out'
import { useAuthStore } from '@/stores/auth-store'

vi.unmock('@/components/ui/sheet')
vi.mock('react-i18next', async () => {
  const { testI18n: i18n } = await import('@/__tests__/support/i18n')
  return { initReactI18next: { type: '3rdParty', init: () => {} }, useTranslation: () => ({ t: i18n.t.bind(i18n), i18n }) }
})
vi.mock('expo', async (importOriginal) => ({ ...(await importOriginal<typeof import('expo')>()), isRunningInExpoGo: () => false }))

installAuthSessionHarness()

const user = { userId: 'user-1', email: 'user@example.com', name: 'User' }
const QUESTION = 'Sign out without sending?'
const ONE_CHANGE = '1 change is only on this device. If you sign out now, you lose it.'

let tree: ReactTestRenderer | null = null
afterEach(async () => {
  if (tree) await act(() => tree!.unmount())
  tree = null
  await testI18n.changeLanguage('en')
})

function checkWaits(id = 'log-1'): QueuedMutation {
  return {
    id, timestamp: Date.now(), type: 'logHabit', scope: 'habits', endpoint: '/api/habits/habit-1/log', method: 'POST',
    payload: { date: '2026-09-12' }, retries: 0, maxRetries: 3, entityType: 'habit', status: 'pending',
    dedupeKey: `log:habit-1:2026-09-12:${id}`, targetEntityId: 'habit-1', clientEntityId: null, dependsOn: [], lastError: null,
  }
}

function offline() {
  vi.spyOn(NetInfo, 'fetch').mockResolvedValue({ isConnected: false } as Awaited<ReturnType<typeof NetInfo.fetch>>)
}

type RenderedNode = string | { children: RenderedNode[] | null } | RenderedNode[] | null

function text(): string {
  const words: string[] = []
  const walk = (node: RenderedNode) => {
    if (typeof node === 'string') words.push(node)
    else if (Array.isArray(node)) node.forEach(walk)
    else node?.children?.forEach(walk)
  }
  walk(tree!.toJSON() as RenderedNode)
  return words.join('\n')
}

function button(label: string): ReactTestInstance {
  const found = tree!.root.findAll((node) => typeof node.type === 'string' && node.props.accessibilityRole === 'button'
    && node.findAll((inner) => inner.props.children === label).length > 0)
  const last = found.at(-1)
  if (!last) throw new Error(`No button ${label} in:\n${text()}`)
  return last
}

async function press(label: string) {
  await act(async () => { await (button(label).props.onPress as () => void | Promise<void>)() })
  await act(async () => { await vi.dynamicImportSettled() })
}

async function renderSignedIn() {
  await useAuthStore.getState().login('access-token', null, user)
  await act(async () => {
    tree = create(<SignOutRow />)
    await Promise.resolve()
  })
}

describe('Sign out row (#3164)', () => {
  it('signs out with one press when no change waits', async () => {
    await renderSignedIn()

    await press('Sign out')

    expect(text()).not.toContain(QUESTION)
    expect(useAuthStore.getState().isAuthenticated).toBe(false)
    expect(replaceMock).toHaveBeenCalledWith('/login')
  })

  it('asks before a sign-out deletes a change that is only on this device, and staying keeps it', async () => {
    await renderSignedIn()
    offlineQueue.enqueue(checkWaits())
    offline()

    await press('Sign out')

    expect(text()).toContain(QUESTION)
    expect(text()).toContain(ONE_CHANGE)
    expect(useAuthStore.getState().isAuthenticated).toBe(true)

    await press('Stay here')

    expect(text()).not.toContain(QUESTION)
    expect(useAuthStore.getState().isAuthenticated).toBe(true)
    expect(offlineQueue.count()).toBe(1)
    expect(replaceMock).not.toHaveBeenCalled()
  })

  it('signs out and deletes the change when the person confirms', async () => {
    await renderSignedIn()
    offlineQueue.enqueue(checkWaits())
    offline()

    await press('Sign out')
    await press('Sign out')

    expect(useAuthStore.getState().isAuthenticated).toBe(false)
    expect(replaceMock).toHaveBeenCalledWith('/login')
    await useAuthStore.getState().login('access-token', null, user)
    expect(offlineQueue.count()).toBe(0)
  })

  it('sends the changes first with a connection, and signs out with no question when all are sent', async () => {
    await renderSignedIn()
    offlineQueue.enqueue(checkWaits())
    const sent: string[] = []
    const answer = fetchMock.getMockImplementation()!
    fetchMock.mockImplementation((input: string | URL | Request, init?: RequestInit) => {
      const url = typeof input === 'string' || input instanceof URL ? String(input) : input.url
      if (url.endsWith('/api/habits/habit-1/log')) {
        sent.push(url)
        return Promise.resolve(Response.json({ logId: 'server-log-1', isFirstCompletionToday: true, currentStreak: 1 }))
      }
      return answer(input, init)
    })

    await press('Sign out')

    expect(sent).toHaveLength(1)
    expect(text()).not.toContain(QUESTION)
    expect(useAuthStore.getState().isAuthenticated).toBe(false)
    expect(replaceMock).toHaveBeenCalledWith('/login')
  })

  it('shows the busy row while it sends, and asks with the number left when the send has not ended after 5 seconds', async () => {
    await renderSignedIn()
    offlineQueue.enqueue(checkWaits('log-1'))
    offlineQueue.enqueue({ ...checkWaits('log-2'), endpoint: '/api/habits/habit-2/log', targetEntityId: 'habit-2', dedupeKey: 'log:habit-2' })
    const answer = fetchMock.getMockImplementation()!
    fetchMock.mockImplementation((input: string | URL | Request, init?: RequestInit) => {
      const url = typeof input === 'string' || input instanceof URL ? String(input) : input.url
      if (url.includes('/log')) return new Promise<Response>(() => {})
      return answer(input, init)
    })
    vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout'] })

    await act(async () => {
      void (button('Sign out').props.onPress as () => Promise<void>)()
      await Promise.resolve()
    })

    expect(button('Sign out').props.accessibilityState).toMatchObject({ busy: true, disabled: true })
    expect(text()).not.toContain(QUESTION)

    await act(async () => { await vi.advanceTimersByTimeAsync(SIGN_OUT_SEND_WAIT_MS) })

    expect(text()).toContain(QUESTION)
    expect(text()).toContain('2 changes are only on this device. If you sign out now, you lose them.')
    expect(useAuthStore.getState().isAuthenticated).toBe(true)
  })

  it('names the changes in Brazilian Portuguese', async () => {
    await testI18n.changeLanguage('pt-BR')
    expect(testI18n.t('profile.signOutUnsent.title')).toBe('Sair sem enviar?')
    expect(testI18n.t('profile.signOutUnsent.message', { count: 1 })).toBe('1 alteração ainda está só neste aparelho. Se você sair agora, ela se perde.')
    expect(testI18n.t('profile.signOutUnsent.message', { count: 3 })).toBe('3 alterações ainda estão só neste aparelho. Se você sair agora, elas se perdem.')
    expect([testI18n.t('profile.signOutUnsent.stay'), testI18n.t('profile.signOutUnsent.confirm')]).toEqual(['Continuar aqui', 'Sair'])
  })
})
