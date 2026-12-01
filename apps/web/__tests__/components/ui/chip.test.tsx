import { readFileSync } from 'node:fs'
import { resolve } from 'node:path'
import postcss from 'postcss'
import tailwind from '@tailwindcss/postcss'
import { afterAll, afterEach, beforeAll, describe, expect, it, vi } from 'vitest'
import { cleanup, fireEvent, render, screen } from '@testing-library/react'
import { Chip } from '@/components/ui/chip'
import { resolveWebThemeVariables } from '@/lib/theme-dom'
import { closeChrome, registerChromeLaunchHook, type Browser, type BrowserLaunch } from '@/__tests__/support/chromium'

describe('Chip (web)', () => {
  let browserLaunch: BrowserLaunch | undefined
  let browser: Browser
  let stylesheet: string

  registerChromeLaunchHook(beforeAll, async (launch) => {
    browserLaunch = launch
    browser = await launch
  })

  beforeAll(async () => {
    const source = resolve(process.cwd(), 'app/globals.css')
    const compiled = await postcss([tailwind()]).process(readFileSync(source, 'utf8'), { from: source })
    const variables = Object.entries(resolveWebThemeVariables('orange', 'dark')).map(([name, value]) => `${name}: ${value};`).join(' ')
    stylesheet = `${compiled.css}\n:root { ${variables} }`
  })

  afterEach(cleanup)
  afterAll(async () => { await closeChrome(browserLaunch) }, 30_000)

  it('renders a disabled chip as a disabled button with the disabled look and its accessible name', async () => {
    const onClick = vi.fn()
    const view = render(
      <>
        <Chip onClick={onClick} ariaLabel="When, Tomorrow">Tomorrow</Chip>
        <Chip disabled onClick={onClick} ariaLabel="When, Today, Locked">Today</Chip>
      </>,
    )
    const disabledChip = screen.getByRole('button', { name: 'When, Today, Locked' })
    expect(disabledChip).toBeDisabled()
    fireEvent.click(disabledChip)
    expect(onClick).not.toHaveBeenCalled()

    const page = await browser.newPage({ viewport: { width: 320, height: 200 } })
    try {
      await page.setContent(`<!DOCTYPE html><html class="dark"><style>${stylesheet}</style><body>${view.container.innerHTML}</body></html>`)
      const enabledOpacity = await page.getByRole('button', { name: 'When, Tomorrow' }).evaluate((element) => getComputedStyle(element).opacity)
      const disabledOpacity = await page.getByRole('button', { name: 'When, Today, Locked' }).evaluate((element) => getComputedStyle(element).opacity)
      expect(enabledOpacity).toBe('1')
      expect(disabledOpacity).toBe('0.5')
    } finally {
      await page.close()
    }
  })

  it('keeps a whole chip label on one line with no ellipsis and grows the chip to hold its label', async () => {
    const view = render(
      <div style={{ display: 'flex', flexDirection: 'column', width: 80 }}>
        <Chip onClick={vi.fn()} ariaLabel="Default chip">One-time task</Chip>
        <Chip whole onClick={vi.fn()} ariaLabel="Whole chip">One-time task</Chip>
      </div>,
    )
    const page = await browser.newPage({ viewport: { width: 320, height: 200 } })
    try {
      await page.setContent(`<!DOCTYPE html><html class="dark"><style>${stylesheet}</style><body>${view.container.innerHTML}</body></html>`)
      const measured = await page.evaluate(() => {
        function read(name: string) {
          const button = document.querySelector<HTMLElement>(`button[aria-label="${name}"]`)!
          const range = document.createRange()
          range.selectNodeContents(button)
          const computed = getComputedStyle(button)
          return {
            clientWidth: button.clientWidth,
            scrollWidth: button.scrollWidth,
            lines: new Set([...range.getClientRects()].filter((rect) => rect.width > 0).map((rect) => Math.round(rect.top))).size,
            textOverflow: computed.textOverflow,
            whiteSpace: computed.whiteSpace,
          }
        }
        return { base: read('Default chip'), whole: read('Whole chip') }
      })
      expect(measured.base.clientWidth).toBe(80)
      expect(measured.whole.clientWidth).toBeGreaterThan(80)
      expect(measured.whole.scrollWidth).toBeLessThanOrEqual(measured.whole.clientWidth)
      expect(measured.whole.lines).toBe(1)
      expect(measured.whole.textOverflow).toBe('clip')
      expect(measured.whole.whiteSpace).toBe('nowrap')
    } finally {
      await page.close()
    }
  })
})
