import { controlContrast } from '@orbit/shared/__tests__/contrast'
import { appStyleSource } from '@/__tests__/support/app-style-source'
import { resolveWebThemeVariables } from '@/lib/theme-dom'
import { afterAll, afterEach, beforeAll, expect, it, vi } from 'vitest'
import { cleanup, render } from '@testing-library/react'
import { NextIntlClientProvider } from 'next-intl'
import { readFileSync } from 'node:fs'
import { resolve } from 'node:path'
import postcss from 'postcss'
import tailwind from '@tailwindcss/postcss'
import pt from '@orbit/shared/i18n/pt-BR.json'
import en from '@orbit/shared/i18n/en.json'
import { makeChoiceLayoutBlock, makePickListLayoutBlock } from '@orbit/shared/test-support/choice-layout-fixtures'
import { chatResponseSchema } from '@orbit/shared/types/chat'
import { makeHeldHabitMessage } from '@orbit/shared/test-support/chat-fixtures'
import { MessageBubble } from '@/components/chat/message-bubble'
import { loadAppFonts } from '@/__tests__/support/app-fonts'
import { closeChrome, registerChromeLaunchHook, type Browser, type BrowserLaunch } from '@/__tests__/support/chromium'

vi.mock('next/navigation', () => ({ useRouter: () => ({ push: vi.fn() }) }))
vi.mock('@/hooks/use-habits', () => ({ useBulkCreateHabits: () => ({ mutateAsync: vi.fn(), isPending: false }) }))

vi.mock('@/hooks/use-bulk-create-habits', () => {

return { useBulkCreateHabits: () => ({ mutateAsync: vi.fn(), isPending: false }) }
})
vi.mock('@/hooks/use-profile', () => ({ useProfile: () => ({ profile: {} }) }))
vi.mock('@/hooks/use-resolve-clarification', () => ({ useResolveClarification: () => ({ mutateAsync: vi.fn(), isPending: false }) }))
let browserLaunch: BrowserLaunch | undefined
let browser: Browser
let stylesheet: string
registerChromeLaunchHook(beforeAll, async launch => { browserLaunch = launch; browser = await launch })
beforeAll(async () => {
  const source = resolve(process.cwd(), 'app/globals.css')
  stylesheet = (await postcss([tailwind()]).process(appStyleSource(source), { from: source })).css
})
afterEach(cleanup)
afterAll(async () => { await closeChrome(browserLaunch) }, 30_000)

it.each([320, 412, 1352].flatMap(width => (['en', 'pt-BR'] as const).flatMap(locale => [1, 2].map(scale => ({ width, scale, locale })))))(
  'keeps both answer blocks and option lines and habit names at $width and text scale $scale in $locale', async ({ width, scale, locale }) => {
    const reply = chatResponseSchema.parse({ actions: [], parts: [{ type: 'block', kind: 'choice', block: makeChoiceLayoutBlock(locale, false) }, { type: 'block', kind: 'choice', block: makeChoiceLayoutBlock(locale, true) }, { type: 'block', kind: 'pickList', block: makePickListLayoutBlock(locale) }] })
    const { container } = render(<NextIntlClientProvider locale={locale} messages={locale === 'en' ? en : pt}><div style={{ padding: 16, maxWidth: 740 }}><MessageBubble message={makeHeldHabitMessage({ ...reply, pendingOperations: [], content: '' })} /></div></NextIntlClientProvider>)
    expect(container.querySelectorAll('[data-answer-block]')).toHaveLength(3)
    const page = await browser.newPage({ viewport: { width, height: 915 } })
    try {
      await page.setContent(`<style>${stylesheet}</style><div class="dark">${container.innerHTML}</div>`)
      await loadAppFonts(page)
      const measured = await page.evaluate(scale => {
        const textElements = [...document.querySelectorAll<HTMLElement>('[data-answer-block] *')].filter(element => [...element.childNodes].some(node => node.nodeType === Node.TEXT_NODE && node.textContent?.trim()))
        const textSizes = textElements.map(element => ({ element, size: parseFloat(getComputedStyle(element).fontSize), height: parseFloat(getComputedStyle(element).lineHeight) }))
        document.documentElement.style.fontSize = `${16 * scale}px`
        document.documentElement.style.setProperty('--fs-base', `${16 * scale}px`)
        for (const { element, size, height } of textSizes) {
          element.style.fontSize = `${size * scale}px`
          element.style.lineHeight = `${height * scale}px`
        }
        const rows = [...document.querySelectorAll<HTMLElement>('[role="radio"], [role="checkbox"]')]
        return { width: document.documentElement.clientWidth, scroll: document.documentElement.scrollWidth,
          wide: [...document.querySelectorAll<HTMLElement>('body *')].filter(element => element.scrollWidth > document.documentElement.clientWidth + 1 || element.getBoundingClientRect().right > document.documentElement.clientWidth + 1).map(element => `${element.tagName}.${element.className} ${element.scrollWidth}/${Math.round(element.getBoundingClientRect().right)} ${element.textContent.slice(0, 20)}`).slice(-6),
          rows: rows.map(row => {
            const rect = row.getBoundingClientRect()
            const texts = [...row.querySelectorAll<HTMLElement>('*'), row].filter(element => !element.closest('[aria-hidden="true"]') && [...element.childNodes].some(node => node.nodeType === Node.TEXT_NODE && node.textContent?.trim()))
            const ranges = texts.flatMap(element => [...element.childNodes].filter(node => node.nodeType === Node.TEXT_NODE && node.textContent?.trim()).flatMap(node => {
              const range = document.createRange(); range.selectNodeContents(node)
              return [...range.getClientRects()].map(box => ({ left: box.left, right: box.right, top: box.top, bottom: box.bottom }))
            }))
            const control = row.querySelector<HTMLElement>('.k-check i')?.getBoundingClientRect()
            return { controlCenter: control ? control.top + control.height / 2 : null, rowCenter: rect.top + rect.height / 2, left: rect.left, right: rect.right, top: rect.top, bottom: rect.bottom, height: rect.height, ranges,
              choice: row.closest('[data-answer-block]')?.getAttribute('data-answer-block') === 'choice',
              leading: texts.map(element => parseFloat(getComputedStyle(element).lineHeight) / parseFloat(getComputedStyle(element).fontSize)) }
          }) }
      }, scale)
      expect(measured.scroll, measured.wide.join(' | ')).toBeLessThanOrEqual(measured.width)
      expect(measured.rows).toHaveLength(6)
      for (const row of measured.rows) {
        expect(row.height).toBeGreaterThanOrEqual(44)
        if (row.controlCenter !== null) expect(Math.abs(row.controlCenter - row.rowCenter)).toBeLessThanOrEqual(1)
        expect(row.ranges.length).toBeGreaterThan(0)
        expect(Math.min(...row.leading)).toBeGreaterThanOrEqual(row.choice ? 1.09 : 1.3)
        for (const text of row.ranges) {
          expect(text.left).toBeGreaterThanOrEqual(row.left - 1)
          expect(text.right).toBeLessThanOrEqual(row.right + 1)
          expect(text.top).toBeGreaterThanOrEqual(row.top - 1)
          expect(text.bottom).toBeLessThanOrEqual(row.bottom + 1)
        }
      }
    } finally { await page.close() }
  },
)

it.each(['light', 'dark'] as const)('keeps proposed label and detail contrast on %s hover', async mode => {
  const reply = chatResponseSchema.parse({ actions: [], parts: [{ type: 'block', kind: 'pickList', block: makePickListLayoutBlock('pt-BR') }] })
  const { container } = render(<NextIntlClientProvider locale="pt-BR" messages={pt}><MessageBubble message={makeHeldHabitMessage({ ...reply, pendingOperations: [], content: '' })} /></NextIntlClientProvider>)
  const page = await browser.newPage({ viewport: { width: 412, height: 915 } })
  try {
    const tokens = resolveWebThemeVariables('orange', mode)
    const variables = Object.entries(tokens).map(([key, value]) => `${key}:${value}`).join(';')
    await page.setContent(`<html class="${mode}" style="${variables}"><style>${stylesheet}</style><body>${container.innerHTML}</body></html>`)
    const row = page.locator('[data-answer-block="pickList"] [data-pick-row]').first()
    await row.hover()
    const measured = await row.evaluate(element => ({
      resting: getComputedStyle(element).backgroundColor,
      colors: [...element.querySelectorAll<HTMLElement>('b, small')].filter(text => text.getBoundingClientRect().height > 0).map(text => getComputedStyle(text).color),
    }))
    expect(measured.colors).toHaveLength(2)
    for (const color of measured.colors) expect(controlContrast(color, measured.resting === 'rgba(0, 0, 0, 0)' ? tokens['--bg']! : measured.resting, [tokens['--bg']!]).graphic).toBeGreaterThanOrEqual(4.5)
  } finally { await page.close() }
})
