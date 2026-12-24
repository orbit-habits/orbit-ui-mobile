import { readFileSync } from 'node:fs'
import { appStyleSource } from '@/__tests__/support/app-style-source'
import { resolve } from 'node:path'
import postcss from 'postcss'
import tailwind from '@tailwindcss/postcss'
import { render, cleanup, fireEvent } from '@testing-library/react'
import { afterAll, afterEach, beforeAll, expect, it, vi } from 'vitest'
import { NextIntlClientProvider } from 'next-intl'
import en from '@orbit/shared/i18n/en.json'
import pt from '@orbit/shared/i18n/pt-BR.json'
import { makeChoiceLayoutBlock, makePickListLayoutBlock } from '@orbit/shared/test-support/choice-layout-fixtures'
import { ChoiceBlock } from '@/components/chat/choice-block'
import { PickListBlock } from '@/components/chat/pick-list-block'
import { resolveWebThemeVariables } from '@/lib/theme-dom'
import { CheckRow } from '@/components/ui/check-row'
import { loadAppFonts } from '@/__tests__/support/app-fonts'
import { closeChrome, registerChromeLaunchHook, type Browser, type BrowserLaunch } from '@/__tests__/support/chromium'

let browserLaunch: BrowserLaunch | undefined
let browser: Browser
let stylesheet: string
registerChromeLaunchHook(beforeAll, async launch => { browserLaunch = launch; browser = await launch })
beforeAll(async () => {
  const source = resolve('app/globals.css')
  stylesheet = (await postcss([tailwind()]).process(appStyleSource(source), { from: source })).css
})
afterEach(cleanup)
afterAll(async () => { await closeChrome(browserLaunch) }, 30_000)

it.each([320, 412, 1352].flatMap(width => (['en', 'pt-BR'] as const).flatMap(locale => [false, true].flatMap(multiSelect => [1, 2].map(scale => ({ width, locale, multiSelect, scale }))))))('fits one line per option and aligns the action at $width in $locale, multi $multiSelect scale $scale', async ({ width, locale, multiSelect, scale }) => {
  const { container } = render(<NextIntlClientProvider locale={locale} messages={locale === 'en' ? en : pt}>
    <div style={{ padding: 16, maxWidth: 740 }}><ChoiceBlock block={makeChoiceLayoutBlock(locale, multiSelect)} /><PickListBlock block={makePickListLayoutBlock(locale)} /></div>
  </NextIntlClientProvider>)
  const page = await browser.newPage({ viewport: { width, height: 915 } })
  try {
    await page.setContent(`<style>${stylesheet}</style><div class="dark" style="${Object.entries(resolveWebThemeVariables('orange', 'dark')).map(([key, value]) => `${key}:${value}`).join(';')}">${container.innerHTML}</div>`)
    await loadAppFonts(page)
    if (scale > 1) await page.evaluate(() => { document.documentElement.style.fontSize = '32px' })
    const measured = await page.locator('[data-answer-block="choice"] [role="radio"], [data-answer-block="choice"] [role="checkbox"]').evaluateAll(rows => rows.map(row => {
      const style = getComputedStyle(row)
      const range = document.createRange(); range.selectNodeContents(row)
      const box = row.getBoundingClientRect()
      const group = row.closest('fieldset')!.getBoundingClientRect()
      const fragments = [...range.getClientRects()]
      return { text: row.textContent, height: box.height, ellipsis: style.textOverflow, clipped: row.scrollWidth > row.clientWidth + 1 || row.scrollHeight > row.clientHeight + 1,
        outside: fragments.some(fragment => fragment.left < box.left - 1 || fragment.right > box.right + 1 || fragment.top < box.top - 1 || fragment.bottom > box.bottom + 1),
        left: box.left - group.left, right: group.right - box.right }
    }))
    expect(measured).toHaveLength(2)
    for (const option of measured) {
      expect(option.height, option.text).toBeGreaterThanOrEqual(44)
      expect(option.ellipsis).not.toBe('ellipsis')
      expect(option.clipped).toBe(false)
      expect(option.outside).toBe(false)
      expect(option.left).toBeGreaterThanOrEqual(0)
      expect(option.right).toBeGreaterThanOrEqual(0)
    }
    expect(new Set(measured.map(option => Math.round(option.left)))).toHaveProperty('size', 1)
    const rows = await page.locator('[data-answer-block="pickList"] [data-pick-row]').evaluateAll(elements => elements.map(element => {
      const box = element.getBoundingClientRect()
      const detail = element.querySelector<HTMLElement>('small')!
      const name = element.querySelector<HTMLElement>('b')!
      const check = element.querySelector<HTMLElement>('.k-check i')!.getBoundingClientRect()
      return { height: box.height, detailLines: detail.getBoundingClientRect().height / parseFloat(getComputedStyle(detail).lineHeight), nameClipped: name.scrollHeight > name.clientHeight + 1 || name.scrollWidth > name.clientWidth + 1,
        detailClipped: detail.scrollHeight > detail.clientHeight + 1, checkCenter: check.top + check.height / 2 - box.top - box.height / 2, checkRight: box.right - check.right, nameRight: name.getBoundingClientRect().right - box.right }
    }))
    expect(rows).toHaveLength(2)
    for (const row of rows) {
      expect(row.height).toBeGreaterThanOrEqual(44)
      expect(row.detailLines).toBeCloseTo(Math.round(row.detailLines), 2)
      expect(row.nameClipped).toBe(false)
      expect(row.detailClipped).toBe(false)
      expect(Math.abs(row.checkCenter)).toBeLessThanOrEqual(1)
      expect(row.nameRight).toBeLessThanOrEqual(1)
    }
    const actions = await page.locator('[data-action-row] button').evaluateAll(buttons => buttons.map(button => {
      const box = button.getBoundingClientRect()
      const column = button.closest('[data-answer-block]')!.querySelector('[data-pick-row]')!.getBoundingClientRect()
      return { height: box.height, left: box.left - column.left, right: column.right - box.right }
    }))
    expect(actions.length).toBeGreaterThan(0)
    for (const action of actions) { expect(action.height).toBeGreaterThanOrEqual(44); expect(action.left).toBeGreaterThanOrEqual(-1); expect(action.right).toBeGreaterThanOrEqual(-1) }
  } finally { await page.close() }
})

it('keeps selected option foreground and completed habit foreground separate', async () => {
  const context = { isOnline: true, isSending: false, atMessageLimit: false, allowance: 5, send: vi.fn() }
  const { container } = render(<NextIntlClientProvider locale="en" messages={en}><PickListBlock block={makePickListLayoutBlock('en')} interaction={context} /><CheckRow label="Completed habit" checked onChange={vi.fn()} /></NextIntlClientProvider>)
  const page = await browser.newPage()
  try {
    await page.setContent(`<style>${stylesheet}</style><div class="dark" style="${Object.entries(resolveWebThemeVariables('orange', 'dark')).map(([key, value]) => `${key}:${value}`).join(';')}">${container.innerHTML}</div>`)
    const colors = await page.getByRole('checkbox').evaluateAll(rows => rows.map(row => getComputedStyle(row.closest('[data-slot="list-row-body"]')?.querySelector('[data-slot="check-row-label"] [data-fit], [data-personal-text]') ?? row.querySelector('b') ?? row).color))
    const tokens = await page.locator('.dark').evaluate(element => { const probe = document.createElement('span'); element.append(probe); probe.style.color = 'var(--fg-3)'; const resting = getComputedStyle(probe).color; probe.style.color = 'var(--fg-3)'; const completed = getComputedStyle(probe).color; probe.remove(); return { resting, completed } })
    const foreground = await page.locator('.dark').evaluate(element => { const probe = document.createElement('span'); probe.style.color = 'var(--fg-1)'; element.append(probe); const color = getComputedStyle(probe).color; probe.remove(); return color })
    expect(colors).toEqual([foreground, foreground, tokens.completed])
    fireEvent.click(container.querySelector('[role="checkbox"]')!)
    await page.setContent(`<style>${stylesheet}</style><div class="dark" style="${Object.entries(resolveWebThemeVariables('orange', 'dark')).map(([key, value]) => `${key}:${value}`).join(';')}">${container.innerHTML}</div>`)
    const selected = await page.getByRole('checkbox').first().evaluate(row => getComputedStyle(row.closest('[data-slot="list-row-body"]')?.querySelector('[data-slot="check-row-label"] [data-fit], [data-personal-text]') ?? row.querySelector('b') ?? row).color)
    expect(selected).toBe(foreground)
  } finally { await page.close() }
})
