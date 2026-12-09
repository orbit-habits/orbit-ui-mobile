import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import type { BrowserContext, Locator, Route } from '@playwright/test'
import { NAVIGATION_HOLD_MS, openThroughHeldNavigation } from '../../e2e/layout/held-navigation'

type Hold = (route: Route) => Promise<void>

function browser() {
  const steps: string[] = []
  let hold: Hold | undefined
  const context = {
    route: async (_matches: unknown, handler: Hold) => { steps.push('hold'); hold = handler },
    unroute: async () => { steps.push('release') },
  } as unknown as BrowserContext
  const link = {
    page: () => ({ waitForLoadState: async (state: string) => { steps.push(state) } }),
    click: async () => { steps.push('pointer click') },
    dispatchEvent: async (type: string) => { steps.push(`dispatched ${type}`) },
  } as unknown as Locator
  return { context, link, steps, hold: () => hold! }
}

function request(headers: Record<string, string>) {
  const fallback = vi.fn(async () => {})
  return { route: { request: () => ({ headers: () => headers }), fallback } as unknown as Route, fallback }
}

describe('a navigation held behind its loading boundary', () => {
  beforeEach(() => vi.useFakeTimers())
  afterEach(() => vi.useRealTimers())

  it('settles the mount prefetches, then clicks with no pointer or focus event that starts an intent prefetch', async () => {
    const { context, link, steps } = browser()
    await openThroughHeldNavigation(context, link, async () => { steps.push('arrive') })
    expect(steps).toEqual(['networkidle', 'hold', 'dispatched click', 'arrive', 'release'])
  })

  it('holds the navigation fetch and passes a prefetch and a document request at once', async () => {
    const { context, link, hold } = browser()
    const prefetch = request({ rsc: '1', 'next-router-prefetch': '1' })
    const document = request({})
    const navigation = request({ rsc: '1' })
    await openThroughHeldNavigation(context, link, async () => {
      void hold()(prefetch.route)
      void hold()(document.route)
      void hold()(navigation.route)
      await vi.advanceTimersByTimeAsync(NAVIGATION_HOLD_MS - 1)
      expect(prefetch.fallback).toHaveBeenCalledOnce()
      expect(document.fallback).toHaveBeenCalledOnce()
      expect(navigation.fallback).not.toHaveBeenCalled()
      await vi.advanceTimersByTimeAsync(1)
      expect(navigation.fallback).toHaveBeenCalledOnce()
    })
  })

  it('releases the hold when the arrival check fails', async () => {
    const { context, link, steps } = browser()
    await expect(openThroughHeldNavigation(context, link, async () => { throw new Error('no boundary') })).rejects.toThrow('no boundary')
    expect(steps.at(-1)).toBe('release')
  })
})
