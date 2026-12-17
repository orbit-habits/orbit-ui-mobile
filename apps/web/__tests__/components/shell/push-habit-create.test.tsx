import { StrictMode } from 'react'
import { cleanup, render } from '@testing-library/react'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import { HABIT_CREATE_OVERLAY_ID, buildHabitCreateHref } from '@orbit/shared/utils'
import { PushHabitCreate } from '@/components/shell/push-habit-create'
import { useUIStore } from '@/stores/ui-store'

const navigation = vi.hoisted(() => ({ push: vi.fn(), pathname: '/', searchParams: new URLSearchParams() }))
vi.mock('next/navigation', () => ({
  useRouter: () => ({ push: navigation.push }),
  usePathname: () => navigation.pathname,
  useSearchParams: () => navigation.searchParams,
}))

const requestCreate = () => useUIStore.getState().setShowCreateModal(true)
const mount = () => render(<StrictMode><PushHabitCreate /></StrictMode>)

beforeEach(() => {
  cleanup()
  vi.clearAllMocks()
  navigation.pathname = '/'
  navigation.searchParams = new URLSearchParams({ date: '2026-09-05' })
  useUIStore.setState(useUIStore.getInitialState())
})

describe('Create navigation owned by the app layout', () => {
  it.each([false, true])('pushes once inside the request, with the selected date and conversation origin %s, and never raises the flag', (conversation) => {
    mount()
    useUIStore.setState({ astraConversationOpen: conversation })
    const raised = vi.fn()
    const unsubscribe = useUIStore.subscribe((state) => { if (state.showCreateModal) raised() })
    requestCreate()
    expect(navigation.push).toHaveBeenCalledExactlyOnceWith(buildHabitCreateHref({ from: '/?date=2026-09-05', date: '2026-09-05', conversation }))
    expect(raised).not.toHaveBeenCalled()
    expect(useUIStore.getState().astraConversationOpen).toBe(false)
    expect(useUIStore.getState().openOverlayIds).toContain(HABIT_CREATE_OVERLAY_ID)
    unsubscribe()
  })

  it('pushes on a request made before it mounts', () => {
    requestCreate()
    mount()
    expect(navigation.push).toHaveBeenCalledExactlyOnceWith(buildHabitCreateHref({ from: '/?date=2026-09-05', date: '2026-09-05' }))
    expect(useUIStore.getState().showCreateModal).toBe(false)
  })

  it('leaves an entry off Hoje without a date', () => {
    navigation.pathname = '/calendar'
    navigation.searchParams = new URLSearchParams()
    mount()
    requestCreate()
    expect(navigation.push).toHaveBeenCalledExactlyOnceWith('/habits/new?from=%2Fcalendar')
  })
})
