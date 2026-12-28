import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest'
import { render } from '@testing-library/react'
import { readFileSync } from 'node:fs'
import { resolve } from 'node:path'
import postcss from 'postcss'
import tailwind from '@tailwindcss/postcss'
import type { Locator, Page } from '@playwright/test'
import { contrastOnSurface } from '@orbit/shared/__tests__/contrast'
import { SelectionTray } from '@/components/habits/selection-tray'
import { SelectTop } from '@/components/today/today-top'
import { PillButton, PillLink } from '@/components/ui/pill-button'
import { resolveWebThemeVariables } from '@/lib/theme-dom'
import { loadAppFonts } from '@/__tests__/support/app-fonts'
import { closeChrome, registerChromeLaunchHook, type Browser, type BrowserLaunch } from '@/__tests__/support/chromium'

vi.mock('next-intl', async (importOriginal) => ({
  ...await importOriginal<typeof import('next-intl')>(),
  useTranslations: () => (key: string) => key,
  useLocale: () => 'en',
}))

const noop = () => {}

function feedbackControls(allSelected: boolean, unavailable = false, completionReadOnly = false) {
  return <>
    <SelectTop count={unavailable ? 0 : 2} allSelected={allSelected} onClose={noop} onSelectAll={noop} onDeselectAll={noop} />
    <SelectionTray onBulkMove={() => {}} selectedCount={unavailable ? 0 : 2} completionReadOnly={completionReadOnly}
      onBulkLog={noop} onBulkSkip={noop} onBulkDelete={noop} />
    <PillButton variant="ghost" disabled={unavailable}>Ghost</PillButton>
    <PillButton variant="ghost" quiet disabled={unavailable}>Quiet</PillButton>
    <PillButton variant="ghost" loading>Saving</PillButton>
    <PillLink href="/upgrade" variant="ghost">Ghost link</PillLink>
  </>
}

function measureControl(element: Element) {
  const style = getComputedStyle(element)
  const box = element as HTMLElement
  const scale = style.transform === 'none' ? 1 : new DOMMatrixReadOnly(style.transform).a
  return { fill: style.backgroundColor, opacity: Number.parseFloat(style.opacity), scale: Math.round(scale * 100) / 100, width: box.offsetWidth, height: box.offsetHeight }
}

async function expectFeedback(control: Locator, expected: { opacity?: number; scale?: number }, label: string) {
  await expect.poll(() => control.evaluate(measureControl).then(({ opacity, scale }) => ({ opacity, scale })), { message: label })
    .toEqual({ opacity: expected.opacity ?? 1, scale: expected.scale ?? 1 })
}

async function holdControl(page: Page, control: Locator, hasTouch: boolean) {
  await page.evaluate(() => {
    delete document.documentElement.dataset.pointerType
    delete document.documentElement.dataset.pointerReleaseType
  })
  if (!hasTouch) {
    await control.hover()
    await page.mouse.down()
    expect(await page.locator('html').getAttribute('data-pointer-type')).toBe('mouse')
    return async (afterLift?: () => Promise<void>) => {
      await page.mouse.move(1, 1)
      await page.mouse.up()
      await afterLift?.()
    }
  }
  await control.scrollIntoViewIfNeeded()
  const bounds = await control.boundingBox()
  expect(bounds, 'touch target bounds').not.toBeNull()
  const session = await page.context().newCDPSession(page)
  const x = bounds!.x + bounds!.width / 2
  const y = bounds!.y + bounds!.height / 2
  await session.send('Emulation.setEmitTouchEventsForMouse', { enabled: true, configuration: 'mobile' })
  let dispatchFailure: unknown
  const recordFailure = (error: unknown) => { dispatchFailure ??= error }
  void session.send('Input.dispatchMouseEvent', {
    type: 'mousePressed', x, y, button: 'left', buttons: 1, clickCount: 1,
  }).catch(recordFailure)
  await expect.poll(() => page.locator('html').getAttribute('data-pointer-type')).toBe('touch')
  expect(dispatchFailure, 'press dispatch failure').toBeUndefined()
  return async (afterLift?: () => Promise<void>) => {
    void session.send('Input.dispatchMouseEvent', {
      type: 'mouseReleased', x, y, button: 'left', buttons: 0, clickCount: 1,
    }).catch(recordFailure)
    await expect.poll(() => page.locator('html').getAttribute('data-pointer-release-type')).toBe('touch')
    expect(dispatchFailure, 'release dispatch failure').toBeUndefined()
    await afterLift?.()
    await session.send('Emulation.setEmitTouchEventsForMouse', { enabled: false })
    await page.mouse.move(1, 1)
    await session.detach()
  }
}

const PRESSED_OPACITY = 0.6

function dimmed(color: string, opacity: number) {
  const [red, green, blue] = color.match(/[\d.]+/g)!.map(Number)
  return `rgba(${red}, ${green}, ${blue}, ${opacity})`
}

describe('neutral press feedback in Chromium', () => {
  let browserLaunch: BrowserLaunch | undefined
  let browser: Browser
  let stylesheet: string

  registerChromeLaunchHook(beforeAll, async (launch) => { browserLaunch = launch; browser = await launch })
  beforeAll(async () => {
    const source = resolve(process.cwd(), 'app/globals.css')
    stylesheet = (await postcss([tailwind()]).process(readFileSync(source, 'utf8'), { from: source })).css
  })
  afterAll(async () => { await closeChrome(browserLaunch) }, 30_000)

  async function mountControls(page: Page, mode: 'dark' | 'light', allSelected: boolean, unavailable = false, completionReadOnly = false) {
    const { container, unmount } = render(feedbackControls(allSelected, unavailable, completionReadOnly))
    const tray = container.querySelector<HTMLElement>('[data-testid="bulk-action-bar"]')!
    tray.style.opacity = '1'
    tray.style.transform = 'none'
    const markup = container.innerHTML
    unmount()
    const variables = resolveWebThemeVariables('orange', mode)
    const declarations = Object.entries(variables).map(([key, value]) => `${key}:${value};`).join('')
    await page.setContent(`<!doctype html><style>${stylesheet}:root{${declarations}} body{padding:32px}</style>${markup}`)
    await page.evaluate(() => {
      document.addEventListener('pointerdown', (event) => {
        document.documentElement.dataset.pointerType = event.pointerType
      }, true)
      document.addEventListener('pointerup', (event) => {
        document.documentElement.dataset.pointerReleaseType = event.pointerType
      }, true)
      document.addEventListener('click', (event) => {
        if (event.target instanceof Element && event.target.closest('a')) event.preventDefault()
      })
    })
    await loadAppFonts(page)
  }

  for (const mode of ['dark', 'light'] as const) {
    for (const hasTouch of [false, true]) {
      it.each([false, true])(`paints rest, press and release in ${mode}, touch: ${hasTouch}, allSelected: %s with reduced motion`, async (allSelected) => {
        const page = await browser.newPage({ reducedMotion: 'reduce', hasTouch, viewport: { width: 412, height: 1200 } })
        try {
          await mountControls(page, mode, allSelected)
          for (const label of [allSelected ? 'common.deselectAll' : 'common.selectAll', 'habits.bulkBar.log', 'habits.bulkBar.skip', 'habits.bulkBar.delete', 'common.cancel', 'Ghost', 'Quiet', 'Ghost link']) {
            const control = page.getByRole(label === 'Ghost link' ? 'link' : 'button', { name: label, exact: true })
            const iconButton = label === 'common.cancel'
            const pressed = iconButton ? { scale: 0.86 } : { opacity: PRESSED_OPACITY }
            const rest = await control.evaluate(measureControl)
            const restingColor = await control.evaluate((element) => getComputedStyle(element).color)
            expect(rest.fill, `${label} rest`).toBe('rgba(0, 0, 0, 0)')
            expect(rest.width, `${label} width`).toBeGreaterThanOrEqual(44)
            expect(rest.height, `${label} height`).toBeGreaterThanOrEqual(44)
            const release = await holdControl(page, control, hasTouch)
            await expectFeedback(control, pressed, `${label} press`)
            const during = await control.evaluate(measureControl)
            // WHY: a mouse that presses a round icon control still matches :hover, so the control shows the hover fill of its circle, and a finger leaves none. https://developer.mozilla.org/en-US/docs/Web/CSS/@media/hover
            const hoverFill = await control.evaluate((element) => {
              const probe = document.createElement('span')
              probe.style.backgroundColor = 'var(--bg-hover)'
              element.append(probe)
              const color = getComputedStyle(probe).backgroundColor
              probe.remove()
              return color
            })
            expect({ width: during.width, height: during.height, fill: during.fill }, `${label} pressed geometry`).toEqual({ width: rest.width, height: rest.height, fill: iconButton && !hasTouch ? hoverFill : rest.fill })
            if (label === 'common.selectAll' || label === 'common.deselectAll') {
              const foreground = await control.evaluate((element) => getComputedStyle(element).color)
              const variables = resolveWebThemeVariables('orange', mode)
              expect(contrastOnSurface(dimmed(foreground, PRESSED_OPACITY), [variables['--bg']!]), `${label} pressed contrast`).toBeGreaterThanOrEqual(3)
            }
            await release(() => expectFeedback(control, {}, `${label} release`))
            expect(await control.evaluate(measureControl), `${label} restored`).toEqual(rest)
            expect(await control.evaluate((element) => getComputedStyle(element).color), `${label} restored text`).toBe(restingColor)
          }
        } finally { await page.close() }
      })
    }

    it.each([false, true])(`paints keyboard press and release in ${mode} (allSelected: %s)`, async (allSelected) => {
      const page = await browser.newPage({ reducedMotion: 'reduce' })
      try {
        await mountControls(page, mode, allSelected)
        const label = allSelected ? 'common.deselectAll' : 'common.selectAll'
        const control = page.getByRole('button', { name: label, exact: true })
        await control.focus()
        const rest = await control.evaluate(measureControl)
        const restingColor = await control.evaluate((element) => getComputedStyle(element).color)
        await page.keyboard.down('Space')
        await expectFeedback(control, { opacity: PRESSED_OPACITY }, `${label} keyboard press`)
        expect(await control.evaluate((element) => ({ width: (element as HTMLElement).offsetWidth, height: (element as HTMLElement).offsetHeight })), 'keyboard press geometry').toEqual({ width: rest.width, height: rest.height })
        await page.keyboard.up('Space')
        await expectFeedback(control, {}, `${label} keyboard release`)
        expect(await control.evaluate((element) => getComputedStyle(element).color)).toBe(restingColor)
      } finally { await page.close() }
    })

    it.each([false, true])(`keeps disabled and loading controls at rest in ${mode} (allSelected: %s)`, async (allSelected) => {
      const page = await browser.newPage({ reducedMotion: 'reduce', hasTouch: true })
      try {
        await mountControls(page, mode, allSelected, true)
        for (const label of ['habits.bulkBar.log', 'habits.bulkBar.skip', 'habits.bulkBar.delete', 'Ghost', 'Quiet', 'Saving']) {
          const control = page.getByRole('button', { name: label, exact: true })
          const rest = await control.evaluate(measureControl)
          expect(await control.isDisabled(), label).toBe(true)
          const release = await holdControl(page, control, true)
          expect(await control.evaluate(measureControl), `${label} disabled press`).toEqual(rest)
          await release(async () => {
            expect(await control.evaluate(measureControl), `${label} disabled release`).toEqual(rest)
          })
        }
      } finally { await page.close() }
    })

    it(`keeps read-only completion controls at rest while delete remains enabled in ${mode}`, async () => {
      const page = await browser.newPage({ reducedMotion: 'reduce', hasTouch: true })
      try {
        await mountControls(page, mode, false, false, true)
        for (const label of ['habits.bulkBar.log', 'habits.bulkBar.skip']) {
          const control = page.getByRole('button', { name: label, exact: true })
          expect(await control.getAttribute('aria-disabled')).toBe('true')
          const rest = await control.evaluate(measureControl)
          const release = await holdControl(page, control, true)
          expect(await control.evaluate(measureControl), `${label} read-only press`).toEqual(rest)
          await release(async () => {
            expect(await control.evaluate(measureControl), `${label} read-only release`).toEqual(rest)
          })
        }
        const remove = page.getByRole('button', { name: 'habits.bulkBar.delete', exact: true })
        expect(await remove.isDisabled()).toBe(false)
        const release = await holdControl(page, remove, true)
        await expectFeedback(remove, { opacity: PRESSED_OPACITY }, 'read-only delete press')
        await release(() => expectFeedback(remove, {}, 'read-only delete release'))
      } finally { await page.close() }
    })
  }
})
