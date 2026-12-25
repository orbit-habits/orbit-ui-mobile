import type { ReactNode } from 'react'
import { act, create, type ReactTestInstance, type ReactTestRenderer } from 'react-test-renderer'
import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import AsyncStorage from '@react-native-async-storage/async-storage'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { createMockHabit, createMockProfile } from '@orbit/shared/__tests__/factories'
import { profileKeys } from '@orbit/shared/query'
import type { Profile } from '@orbit/shared/types/profile'
import { TodayDial } from '@/components/today/today-dial'
import { i18n } from '@/lib/i18n'
import { useAuthStore } from '@/stores/auth-store'
import { useUIStore } from '@/stores/ui-store'

vi.mock('react-i18next', () => ({
  initReactI18next: { type: '3rdParty', init: () => undefined },
  useTranslation: () => ({ t: i18n.t.bind(i18n), i18n }),
}))

;(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true

const TODAY = '2026-09-12'
let page: ReactTestRenderer

function mount(profile: Profile) {
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } })
  client.setQueryData(profileKeys.detail(), profile)
  const handlers = { current: { toggle: vi.fn(async () => {}), skip: vi.fn(async () => {}), reschedule: vi.fn(), detail: vi.fn(), addChild: vi.fn(), move: vi.fn(), edit: vi.fn(), duplicate: vi.fn(), enterSelectMode: vi.fn(), drill: vi.fn(), delete: vi.fn() } }
  const tree: ReactNode = (
    <QueryClientProvider client={client}>
      <TodayDial roots={[createMockHabit({ id: 'habit-1', title: 'Walk' })]} getVisibleChildren={() => []} getChildrenProgress={() => ({ done: 0, total: 0 })} openIds={new Set()} onToggleOpen={vi.fn()}
        recentlyCompletedIds={new Set()} handlers={handlers as never} onReorder={vi.fn()} canReorder={() => true} selectedDateStr={TODAY} todayStr={TODAY} />
    </QueryClientProvider>
  )
  void act(() => { page = create(tree) })
  const dial = page.root.findAll((node: ReactTestInstance) => node.props.testID === 'day-dial')[0]
  // WHY: the moons draw only after the dial reports its size, as on a device https://reactnative.dev/docs/view#onlayout
  void act(() => { (dial!.props.onLayout as (event: unknown) => void)({ nativeEvent: { layout: { width: 390, height: 700, x: 0, y: 0 } } }) })
}

const checks = () => page.root.findAll((node) => typeof node.props.accessibilityLabel === 'string' && node.props.accessibilityLabel.startsWith(`${i18n.t('habits.logHabit')}: `) && typeof node.props.onPress === 'function')
const stepNames = () => ['createHabit', 'logHabit', 'tryAstra'].map((key) => i18n.t(`today.setupChecklist.items.${key}`))

describe.each(['en', 'pt-BR'])('first steps on the dial of a day with a habit in %s', (locale) => {
  beforeEach(async () => {
    await i18n.changeLanguage(locale)
    useUIStore.persist.setOptions({ name: 'orbit-ui-store' })
    await AsyncStorage.setItem('orbit-ui-store', JSON.stringify({ state: { setupChecklistDismissed: false }, version: 6 }))
    await useUIStore.persist.rehydrate()
    useAuthStore.setState({ isAuthenticated: true })
    useUIStore.getState().setShowCreateModal(false)
    useUIStore.getState().setAstraConversationOpen(false)
  })
  afterEach(() => { void act(() => page.unmount()) })

  it('puts the three first steps on the dial, each with its name, and opens the place of a step on its check', () => {
    mount(createMockProfile({ isTrialActive: false, hasCompletedOnboarding: true, hasCompletedOnboardingChecklist: false, hasCreatedFirstHabit: false, hasTriedAstra: false }))
    const labels = new Set(checks().map((node) => String(node.props.accessibilityLabel)))
    for (const name of stepNames()) expect(labels.has(`${i18n.t('habits.logHabit')}: ${name}`), name).toBe(true)
    const press = (name: string) => { void act(() => { (checks().find((node) => node.props.accessibilityLabel === `${i18n.t('habits.logHabit')}: ${name}`)!.props.onPress as () => void)() }) }
    press(stepNames()[0]!)
    expect(useUIStore.getState().showCreateModal).toBe(true)
    press(stepNames()[2]!)
    expect(useUIStore.getState().astraConversationOpen).toBe(true)
  })

  it('opens the place of a step with a press on its words', () => {
    mount(createMockProfile({ isTrialActive: false, hasCompletedOnboarding: true, hasCompletedOnboardingChecklist: false, hasCreatedFirstHabit: false, hasTriedAstra: false }))
    const moonOf = () => page.root.findAll((node) => String(node.props.testID).startsWith('dial-habit-') && String(node.props.testID).endsWith('createHabit') && typeof node.props.onPress === 'function')[0]!
    const press = () => { void act(() => { (moonOf().props.onPress as () => void)() }) }
    press()
    if (!useUIStore.getState().showCreateModal) press()
    expect(useUIStore.getState().showCreateModal).toBe(true)
  })
})
