import React from 'react'
import { AppState, type AppStateStatus } from 'react-native'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { useCurrentDate } from '@/app/(tabs)/use-today-date'

const TestRenderer = require('react-test-renderer')

vi.mock('expo-router', () => ({ useRouter: () => ({}), useLocalSearchParams: () => ({}) }))
vi.mock('@/hooks/use-profile', () => ({ useProfile: () => ({ profile: undefined }) }))

const originalTimeZone = process.env.TZ
const listeners = new Set<(status: AppStateStatus) => void>()
const returnToApp = () => TestRenderer.act(() => { listeners.forEach((listener) => listener('active')) })

describe('mobile return to the app', () => {
  beforeEach(() => {
    process.env.TZ = 'America/Sao_Paulo'
    vi.useFakeTimers()
    vi.setSystemTime(new Date('2026-04-07T09:00:00Z'))
    listeners.clear()
    vi.spyOn(AppState, 'addEventListener').mockImplementation((_event, listener) => {
      listeners.add(listener)
      return { remove: () => { listeners.delete(listener) } }
    })
  })

  afterEach(() => {
    vi.restoreAllMocks()
    vi.useRealTimers()
    if (originalTimeZone === undefined) delete process.env.TZ
    else process.env.TZ = originalTimeZone
  })

  it.each([['the account time zone', 'America/Sao_Paulo'], ['the device time zone', undefined]])(
    'renders no consumer on three returns of the same day, and one after midnight, in %s',
    (_name, timeZone) => {
      const rendered: string[] = []
      function Consumer() {
        rendered.push(useCurrentDate(timeZone))
        return null
      }
      let tree: ReturnType<typeof TestRenderer.create>
      TestRenderer.act(() => { tree = TestRenderer.create(<Consumer />) })
      rendered.length = 0

      for (let back = 0; back < 3; back += 1) {
        vi.setSystemTime(new Date(Date.now() + 1_000))
        returnToApp()
      }
      expect(rendered).toEqual([])

      vi.setSystemTime(new Date('2026-04-08T09:00:00Z'))
      returnToApp()
      expect(rendered).toEqual(['2026-04-08'])
      TestRenderer.act(() => tree.unmount())
      expect(listeners.size).toBe(0)
    },
  )

  it('calculates the day again when the time zone changes, and moves at its midnight', () => {
    let current = ''
    function Consumer({ timeZone }: Readonly<{ timeZone: string }>) {
      current = useCurrentDate(timeZone)
      return null
    }
    let tree: ReturnType<typeof TestRenderer.create>
    TestRenderer.act(() => { tree = TestRenderer.create(<Consumer timeZone="America/Sao_Paulo" />) })
    expect(current).toBe('2026-04-07')

    TestRenderer.act(() => tree.update(<Consumer timeZone="Pacific/Kiritimati" />))
    expect(current).toBe('2026-04-07')

    TestRenderer.act(() => { vi.advanceTimersByTime(60 * 60 * 1_000 + 1_000) })
    expect(current).toBe('2026-04-08')
    TestRenderer.act(() => tree.unmount())
  })
})
