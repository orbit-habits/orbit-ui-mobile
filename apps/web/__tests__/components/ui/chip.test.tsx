import { readFileSync } from 'node:fs'
import { resolve } from 'node:path'
import postcss from 'postcss'
import tailwind from '@tailwindcss/postcss'
import { afterAll, afterEach, beforeAll, describe, expect, it, vi } from 'vitest'
import { cleanup, fireEvent, render, screen } from '@testing-library/react'
import { Chip } from '@/components/ui/chip'
import { Calendar } from '@/components/ui/icons'
import { resolveWebThemeVariables } from '@/lib/theme-dom'
import { closeChrome, registerChromeLaunchHook, type Browser, type BrowserLaunch } from '@/__tests__/support/chromium'

const weekdayCadence = 'every Monday, Tuesday, Wednesday, Thursday and Friday'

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

    const page = await browser.newPage({ viewport: { width: 320, height: 200 }, reducedMotion: 'no-preference' })
    try {
      await page.setContent(`<!DOCTYPE html><html class="dark"><style>${stylesheet}</style><body>${view.container.innerHTML}</body></html>`)
      const enabledOpacity = await page.getByRole('button', { name: 'When, Tomorrow' }).evaluate((element) => getComputedStyle(element).opacity)
      const disabledButton = page.getByRole('button', { name: 'When, Today, Locked' })
      const disabledOpacity = await disabledButton.evaluate((element) => getComputedStyle(element).opacity)
      expect(enabledOpacity).toBe('1')
      expect(disabledOpacity).toBe('0.5')

      const box = (await disabledButton.boundingBox())!
      await page.mouse.move(box.x + box.width / 2, box.y + box.height / 2)
      await page.mouse.down()
      await page.waitForTimeout(200)
      const pressedScale = await disabledButton.evaluate((element) => [getComputedStyle(element).scale, getComputedStyle(element, '::before').scale])
      await page.mouse.up()
      expect(pressedScale).toEqual(['none', 'none'])
    } finally {
      await page.close()
    }
  })

  it('renders a chip with no click as read-only text with no role, press style or focus stop', async () => {
    const view = render(
      <>
        <Chip onClick={vi.fn()}>Before</Chip>
        <Chip ariaLabel="Track, Weekly">Weekly</Chip>
        <Chip>Daily</Chip>
        <Chip onClick={vi.fn()}>After</Chip>
      </>,
    )
    expect(screen.getAllByRole('button').map((button) => button.textContent)).toEqual(['Before', 'After'])
    expect(screen.getByText('Weekly').parentElement).toHaveAttribute('aria-hidden', 'true')
    expect(screen.getByText('Daily')).not.toHaveAttribute('aria-hidden')
    expect(screen.getByText('Daily')).not.toHaveAttribute('role')

    const page = await browser.newPage({ viewport: { width: 320, height: 200 }, reducedMotion: 'no-preference' })
    try {
      await page.setContent(`<!DOCTYPE html><html class="dark"><style>${stylesheet}</style><body>${view.container.innerHTML}</body></html>`)
      const namedTree = await page.locator('span.chip').first().ariaSnapshot()
      expect(namedTree).toContain('Track, Weekly')
      expect(namedTree.split('Weekly')).toHaveLength(2)
      const nameBox = (await page.getByText('Track, Weekly').boundingBox())!
      expect(nameBox.width).toBeLessThanOrEqual(1)
      expect(nameBox.height).toBeLessThanOrEqual(1)
      for (const readOnly of [page.locator('span.chip').first(), page.locator('span.chip').last()]) {
        const read = () => readOnly.evaluate((element) => {
          const style = getComputedStyle(element)
          return { scale: style.scale, background: style.backgroundColor, cursor: style.cursor, hitLayer: getComputedStyle(element, '::before').display }
        })
        const resting = await read()
        expect(resting).toMatchObject({ scale: 'none', cursor: 'default', hitLayer: 'none' })
        const box = (await readOnly.boundingBox())!
        await page.mouse.move(box.x + box.width / 2, box.y + box.height / 2)
        await page.mouse.down()
        await page.waitForTimeout(200)
        const pressed = await read()
        await page.mouse.up()
        expect(pressed).toEqual(resting)
      }
      await page.setContent(`<!DOCTYPE html><html class="dark"><style>${stylesheet}</style><body>${view.container.innerHTML}</body></html>`)
      const stops: string[] = []
      for (let press = 0; press < 2; press += 1) {
        await page.keyboard.press('Tab')
        stops.push(await page.evaluate(() => document.activeElement?.textContent ?? ''))
      }
      expect(stops).toEqual(['Before', 'After'])
    } finally {
      await page.close()
    }
  })

  it('keeps a whole chip label on one line with no ellipsis and grows the chip to hold its label', async () => {
    const view = render(
      <>
        <div style={{ display: 'flex', flexDirection: 'column', width: 80 }}>
          <Chip onClick={vi.fn()} ariaLabel="Default chip">One-time task</Chip>
          <Chip whole onClick={vi.fn()} ariaLabel="Whole chip">One-time task</Chip>
        </div>
        <div style={{ display: 'flex', flexDirection: 'row', flexWrap: 'wrap', justifyContent: 'center', gap: 8, width: 256 }}>
          <Chip whole leading={<Calendar size={16} aria-hidden="true" />} onClick={vi.fn()} ariaLabel={`When, ${weekdayCadence}`}>{weekdayCadence}</Chip>
        </div>
      </>,
    )
    const page = await browser.newPage({ viewport: { width: 320, height: 300 } })
    try {
      await page.setContent(`<!DOCTYPE html><html class="dark"><style>${stylesheet}</style><body>${view.container.innerHTML}</body></html>`)
      const measured = await page.evaluate((weekdayName) => {
        function read(name: string) {
          const button = document.querySelector<HTMLElement>(`button[aria-label="${name}"]`)!
          const fit = button.querySelector<HTMLElement>('[data-fit=label]')!
          const textNode = [...fit.childNodes].find((node) => node.nodeType === Node.TEXT_NODE)!
          const range = document.createRange()
          range.selectNodeContents(textNode)
          const textRects = [...range.getClientRects()].filter((rect) => rect.width > 0)
          const computed = getComputedStyle(button)
          return {
            clientWidth: button.clientWidth,
            scrollWidth: button.scrollWidth,
            labelClipped: fit.scrollWidth > fit.clientWidth,
            labelFit: fit.dataset.fit,
            labelWeight: getComputedStyle(fit).fontWeight,
            labelWidth: Math.ceil(textRects.reduce((sum, rect) => sum + rect.width, 0)),
            lines: new Set(textRects.map((rect) => Math.round(rect.top))).size,
            textOverflow: computed.textOverflow,
            whiteSpace: computed.whiteSpace,
          }
        }
        return { base: read('Default chip'), whole: read('Whole chip'), wrapped: read(weekdayName) }
      }, `When, ${weekdayCadence}`)
      expect(measured.base.clientWidth).toBe(80)
      expect(measured.whole.clientWidth).toBeGreaterThan(80)
      expect(measured.whole.scrollWidth).toBeLessThanOrEqual(measured.whole.clientWidth)
      expect(measured.whole.lines).toBe(1)
      for (const read of [measured.base, measured.whole, measured.wrapped]) expect([read.labelFit, read.labelWeight]).toEqual(['label', '500'])
      for (const read of [measured.whole, measured.wrapped]) expect(read.labelClipped).toBe(false)
      expect(measured.whole.textOverflow).toBe('clip')
      expect(measured.whole.whiteSpace).toBe('nowrap')
      expect(measured.wrapped.labelWidth).toBeGreaterThan(256)
      expect(measured.wrapped.lines).toBe(1)
      expect(measured.wrapped.clientWidth).toBeGreaterThanOrEqual(measured.wrapped.labelWidth)
      expect(measured.wrapped.scrollWidth).toBeLessThanOrEqual(measured.wrapped.clientWidth)
    } finally {
      await page.close()
    }
  })
})
