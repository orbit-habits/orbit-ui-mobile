import { afterAll, beforeAll, describe, expect, it } from 'vitest'
import type { Locator } from '@playwright/test'
import { readControlPaint } from '@/e2e/layout/control-paint'
import { expectInteractionFill } from '@/e2e/layout/label-interaction-fill'
import { expectHoverOnHitArea } from '@/e2e/layout/press-shape-helpers'
import { closeChrome, registerChromeLaunchHook, type Browser, type BrowserLaunch } from './chromium'

type Evaluate = (read: unknown, argument?: unknown) => Promise<unknown>

describe('shared fill helpers on a replaced node in Chromium', () => {
  let browserLaunch: BrowserLaunch | undefined
  let browser: Browser

  registerChromeLaunchHook(beforeAll, async (launch) => {
    browserLaunch = launch
    browser = await launch
  })

  afterAll(async () => { await closeChrome(browserLaunch) }, 30_000)

  async function renderButton(styles = '') {
    const page = await browser.newPage({ viewport: { width: 412, height: 915 } })
    await page.setContent(`<!doctype html><style>
      body { padding: 80px; }
      button { border: 0; border-radius: 8px; width: 160px; height: 48px; background: rgb(20, 30, 40); color: white; }
      ${styles}
    </style><button>Label</button>`)
    const replaceButton = () => page.evaluate(() => {
      const button = document.querySelector('button')!
      button.replaceWith(button.cloneNode(true))
    })
    return { page, control: page.locator('button'), replaceButton }
  }

  function replaceDuringHoverRead(control: Locator, replaceButton: () => Promise<void>) {
    const evaluate = control.evaluate.bind(control) as Evaluate
    const state = { replaced: false }
    control.evaluate = (async (read: Parameters<Locator['evaluate']>[0], argument?: unknown) => {
      const hovered = () => control.page().evaluate(() => document.querySelector('button')!.matches(':hover'))
      if (state.replaced || read !== readControlPaint || !await hovered()) return evaluate(read, argument)
      state.replaced = true
      const stale = (await control.elementHandle())!
      await replaceButton()
      return (stale.evaluate.bind(stale) as Evaluate)(read, argument)
    }) as Locator['evaluate']
    return state
  }

  it.each([
    ['expectHoverOnHitArea', (control: Locator) => expectHoverOnHitArea(control, 8), 'the painted hit area responds to hover'],
    ['expectInteractionFill', expectInteractionFill, 'hover paints the control fill'],
  ] as const)('%s does not count a read of a replaced node as a hover fill', async (_name, check, failure) => {
    const { page, control, replaceButton } = await renderButton()
    try {
      const state = replaceDuringHoverRead(control, replaceButton)
      await expect(check(control)).rejects.toThrow(failure)
      expect(state.replaced).toBe(true)
    } finally {
      await page.close()
    }
  }, 30_000)

  it('expectInteractionFill does not count a read of a replaced node as a press fill', async () => {
    const { page, control, replaceButton } = await renderButton(`
      button:hover { background: rgb(60, 70, 80); }
      button:active { background: rgb(20, 30, 40); }
    `)
    try {
      const elementHandle = control.elementHandle.bind(control)
      const pressShapeReads = 2
      const pressReadComparedWithRest = pressShapeReads + 1
      let pressReads = 0
      control.elementHandle = (async () => {
        const handle = (await elementHandle())!
        const evaluate = handle.evaluate.bind(handle) as Evaluate
        handle.evaluate = (async (read: unknown, argument?: unknown) => {
          if (read === readControlPaint && ++pressReads === pressReadComparedWithRest) await replaceButton()
          return evaluate(read, argument)
        }) as typeof handle.evaluate
        return handle
      }) as Locator['elementHandle']
      await expect(expectInteractionFill(control)).rejects.toThrow('the press reads come from a live node')
    } finally {
      await page.close()
    }
  }, 30_000)
})
