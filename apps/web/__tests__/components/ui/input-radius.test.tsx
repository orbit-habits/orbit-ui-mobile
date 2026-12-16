import { render } from '@testing-library/react'
import { afterAll, beforeAll, describe, expect, it } from 'vitest'
import { Input } from '@/components/ui/input'
import { closeChrome, registerChromeLaunchHook, type Browser, type BrowserLaunch } from '@/__tests__/support/chromium'
import { compileAppStylesheet } from '@/__tests__/support/flow-layout'

function field(radius?: 12 | 16) {
  const view = render(<Input label="Item" value="" onChange={() => {}} radius={radius} />)
  const perimeter = view.container.querySelector<HTMLElement>('[data-focus-perimeter]')!
  const control = view.container.querySelector<HTMLInputElement>('input')!
  return { perimeter, control }
}

describe('the field radius of Input', () => {
  it('draws the default field at radius 12 and minimum height 54', () => {
    const { perimeter, control } = field()
    expect(perimeter).toHaveClass('rounded-[12px]')
    expect(perimeter.style.minHeight).toBe('54px')
    expect(control.style.minHeight).toBe('54px')
  })

  it('draws the 16 field at radius 16 and minimum height 56, on the perimeter and on the control', () => {
    const { perimeter, control } = field(16)
    expect(perimeter).toHaveClass('rounded-[16px]')
    expect(perimeter).not.toHaveClass('rounded-[12px]')
    expect(perimeter.style.minHeight).toBe('56px')
    expect(control.style.minHeight).toBe('56px')
  })

})

describe('the minimum height of Input in Chromium', () => {
  let browserLaunch: BrowserLaunch | undefined
  let browser: Browser
  let stylesheet: string
  registerChromeLaunchHook(beforeAll, async (launch) => { browserLaunch = launch; browser = await launch })
  beforeAll(async () => { stylesheet = await compileAppStylesheet() }, 30_000)
  afterAll(async () => { await closeChrome(browserLaunch) }, 30_000)

  it('rests a field with a minimum height of 44 at 44, on the perimeter and on the control', async () => {
    const { container } = render(<Input label="Email" hideLabel value="" onChange={() => {}} minimumHeight={44} />)
    const page = await browser.newPage({ viewport: { width: 360, height: 640 } })
    try {
      await page.setContent(`<style>${stylesheet}</style><body style="margin:0">${container.innerHTML}</body>`)
      const heights = await page.evaluate(() => ['[data-focus-perimeter]', 'input'].map((selector) => document.querySelector(selector)!.getBoundingClientRect().height))
      expect(heights).toEqual([44, 44])
    } finally { await page.close() }
  }, 60_000)
})
