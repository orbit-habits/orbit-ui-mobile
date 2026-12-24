import { appStyleSource } from '@/__tests__/support/app-style-source'
import { afterAll, afterEach, beforeAll, expect, it, vi } from 'vitest'
import { cleanup, fireEvent, render, screen } from '@testing-library/react'
import { NextIntlClientProvider } from 'next-intl'
import postcss from 'postcss'
import tailwind from '@tailwindcss/postcss'
import { resolve } from 'node:path'
import en from '@orbit/shared/i18n/en.json'
import pt from '@orbit/shared/i18n/pt-BR.json'
import { PROMPT_CATEGORIES, PROMPT_TEMPLATES } from '@orbit/shared/chat/prompt-library'
import { PromptLibrary } from '@/components/chat/prompt-library'
import { resolveWebThemeVariables } from '@/lib/theme-dom'
import { loadAppFonts } from '@/__tests__/support/app-fonts'
import { closeChrome, registerChromeLaunchHook, type Browser, type BrowserLaunch } from '@/__tests__/support/chromium'

let browserLaunch: BrowserLaunch | undefined
let browser: Browser
let stylesheet: string
registerChromeLaunchHook(beforeAll, async launch => { browserLaunch = launch; browser = await launch })
beforeAll(async () => {
  const source = resolve(process.cwd(), 'app/globals.css')
  stylesheet = (await postcss([tailwind()]).process(appStyleSource(source), { from: source })).css
})
afterEach(() => { cleanup() })
afterAll(async () => { await closeChrome(browserLaunch) }, 30_000)

function libraryMarkup() {
  const snapshot = document.body.cloneNode(true) as HTMLElement
  const variables = Object.entries(resolveWebThemeVariables('orange', 'dark')).map(([key, value]) => `${key}:${value}`).join(';')
  return `<html class="dark" style="${variables}"><style>${stylesheet}</style><body>${snapshot.innerHTML}</body></html>`
}


const WIDTHS = [320, 1024]
const cases = WIDTHS.flatMap(width => (['en', 'pt-BR'] as const).map(locale => ({ width, locale })))

it.each(cases)('keeps every idea whole, the words wrapping and the rows plain in the sheet at $width in $locale', async ({ width, locale }) => {
  const messages = locale === 'en' ? en : pt
  render(<NextIntlClientProvider locale={locale} messages={messages}>
    <PromptLibrary onBack={() => {}} onSelect={() => {}} suggestions={[]} hasProAccess hasGoogleConnection />
  </NextIntlClientProvider>)
  expect(screen.queryByRole('searchbox')).toBeNull()
  expect(screen.getByRole('button', { name: messages.chat.templates.searchQuestion })).toBeInTheDocument()
  const page = await browser.newPage({ viewport: { width, height: 800 } })
  try {
    for (const category of PROMPT_CATEGORIES) {
      fireEvent.click(screen.getByRole('button', { name: messages.chat.templates.categories[category] }))
      await page.setContent(libraryMarkup())
      await loadAppFonts(page)
      const titles = page.locator('[data-slot="prompt-idea-title"]')
      expect(await titles.count()).toBe(PROMPT_TEMPLATES.filter(template => template.category === category).length)
      const words = await page.locator('[data-prompt-categories]').evaluate(element => {
        const bounds = element.getBoundingClientRect()
        const children = Array.from(element.children).map(child => child.getBoundingClientRect())
        return { wrap: getComputedStyle(element).flexWrap, overflow: element.scrollWidth - element.clientWidth,
          inside: children.every(child => child.left >= bounds.left - 0.5 && child.right <= bounds.right + 0.5),
          heights: children.map(child => child.height), count: children.length }
      })
      expect(words).toMatchObject({ wrap: 'wrap', inside: true, count: PROMPT_CATEGORIES.length })
      expect(words.overflow).toBeLessThanOrEqual(0)
      for (const height of words.heights) expect(Math.round(height)).toBeGreaterThanOrEqual(44)
      const results = await page.locator('[data-prompt-results]').evaluate(element => { const box = element.getBoundingClientRect(); return { left: box.left, right: box.right, scroll: getComputedStyle(element).overflowY } })
      expect(results.scroll).toBe('auto')
      const rows = await page.locator('[data-prompt-idea]').evaluateAll(elements => elements.map(element => {
        const box = element.getBoundingClientRect()
        const style = getComputedStyle(element)
        const icon = element.querySelector('[data-prompt-intent]')
        return { top: box.top, bottom: box.bottom, left: box.left, right: box.right, height: box.height,
          fill: style.backgroundColor, radius: style.borderRadius, border: style.borderTopWidth, icon: icon ? getComputedStyle(icon).display : 'none' }
      }))
      expect(rows).toHaveLength(await titles.count())
      for (const [index, row] of rows.entries()) {
        expect(row).toMatchObject({ fill: 'rgba(0, 0, 0, 0)', radius: '0px', border: '0px', icon: 'none' })
        expect(Math.round(row.height)).toBeGreaterThanOrEqual(44)
        expect(row.left).toBeGreaterThanOrEqual(results.left - 0.5)
        expect(row.right).toBeLessThanOrEqual(results.right + 0.5)
        if (index > 0) expect(row.top).toBeGreaterThanOrEqual(rows[index - 1]!.bottom)
      }
      expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(width)
    }
  } finally { await page.close() }
}, 60_000)

it('opens the search field only when the search tool is pressed', () => {
  render(<NextIntlClientProvider locale="en" messages={en}><PromptLibrary onBack={() => {}} onSelect={() => {}} suggestions={[]} hasProAccess hasGoogleConnection /></NextIntlClientProvider>)
  expect(screen.queryByRole('searchbox')).toBeNull()
  fireEvent.click(screen.getByRole('button', { name: en.chat.templates.searchQuestion }))
  expect(screen.getByRole('searchbox', { name: en.chat.templates.searchQuestion })).toHaveFocus()
  expect(screen.queryByRole('button', { name: en.chat.templates.searchQuestion })).toBeNull()
})
