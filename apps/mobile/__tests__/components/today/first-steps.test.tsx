import type { ReactNode } from 'react'
import { Text } from 'react-native'
import { act, create, type ReactTestRenderer } from 'react-test-renderer'
import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import AsyncStorage from '@react-native-async-storage/async-storage'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { createMockProfile } from '@orbit/shared/__tests__/factories'
import { profileKeys } from '@orbit/shared/query'
import type { Profile } from '@orbit/shared/types/profile'
import { FirstSteps } from '@/components/today/first-steps'
import { i18n } from '@/lib/i18n'
import { useAuthStore } from '@/stores/auth-store'
import { useUIStore } from '@/stores/ui-store'

vi.mock('react-i18next', () => ({
  initReactI18next: { type: '3rdParty', init: () => undefined },
  useTranslation: () => ({ t: i18n.t.bind(i18n), i18n }),
}))

;(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true

let page: ReactTestRenderer
const onCreate = vi.fn()
const onLog = vi.fn()

function mount(profile: Partial<Profile>) {
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } })
  client.setQueryData(profileKeys.detail(), createMockProfile({ isTrialActive: false, hasCompletedOnboarding: true, hasCompletedOnboardingChecklist: false, hasCreatedFirstHabit: false, hasLoggedFirstHabit: false, hasTriedAstra: false, ...profile }))
  const tree: ReactNode = <QueryClientProvider client={client}><FirstSteps onCreate={onCreate} onLog={onLog} /></QueryClientProvider>
  void act(() => { page = create(tree) })
}
const texts = () => page.root.findAllByType(Text).map((node) => [node.props.children].flat().join(''))
const pressable = (label: string) => page.root.findAll((node) => node.props.accessibilityLabel === label && node.props.accessibilityRole === 'button' && typeof node.props.onPress === 'function')[0]
const press = (label: string) => { void act(() => { (pressable(label)!.props.onPress as () => void)() }) }

beforeEach(async () => {
  onCreate.mockClear()
  onLog.mockClear()
  useUIStore.persist.setOptions({ name: 'orbit-ui-store' })
  await AsyncStorage.setItem('orbit-ui-store', JSON.stringify({ state: { setupChecklistDismissed: false }, version: 6 }))
  await useUIStore.persist.rehydrate()
  useAuthStore.setState({ isAuthenticated: true })
  useUIStore.getState().setAstraConversationOpen(false)
})
afterEach(() => { void act(() => page.unmount()) })

describe('the first steps outside the wheel (mobile)', () => {
  it.each([
    ['en', {}, '0 of 3 done'],
    ['en', { hasCreatedFirstHabit: true }, '1 of 3 done'],
    ['en', { hasCreatedFirstHabit: true, hasLoggedFirstHabit: true, hasTriedAstra: true }, "You're all set."],
    ['pt-BR', {}, '0 de 3 concluídos'],
    ['pt-BR', { hasTriedAstra: true }, '1 de 3 concluído'],
    ['pt-BR', { hasCreatedFirstHabit: true, hasLoggedFirstHabit: true, hasTriedAstra: true }, 'Tudo pronto.'],
  ] as const)('shows the three steps in %s and how many are done: %j', async (locale, profile, status) => {
    await i18n.changeLanguage(locale)
    mount({ ...profile, language: locale })
    expect(texts()).toEqual([i18n.t('today.setupChecklist.title'), status, ...['createHabit', 'logHabit', 'tryAstra'].map((key) => i18n.t(`today.setupChecklist.items.${key}`))])
  })

  it.each([['a trial', { isTrialActive: true }], ['an account that finished them', { hasCompletedOnboardingChecklist: true }]])('shows none to %s', (_, profile) => {
    mount(profile)
    expect(texts()).toEqual([])
  })

  it('takes the person to each open step, and a done step has no button', async () => {
    await i18n.changeLanguage('en')
    mount({ hasCreatedFirstHabit: true })
    expect(pressable(i18n.t('today.setupChecklist.items.createHabit'))).toBeUndefined()
    press(i18n.t('today.setupChecklist.items.logHabit'))
    expect(onLog).toHaveBeenCalledTimes(1)
    press(i18n.t('today.setupChecklist.items.tryAstra'))
    expect(useUIStore.getState().astraConversationOpen).toBe(true)
    expect(onCreate).not.toHaveBeenCalled()
  })

  it('goes away when the person dismisses it', async () => {
    mount({})
    await act(async () => { (pressable(i18n.t('today.setupChecklist.dismiss'))!.props.onPress as () => void)(); await Promise.resolve() })
    expect(texts()).toEqual([])
  })
})
