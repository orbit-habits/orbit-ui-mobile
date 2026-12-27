import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest'
import { fireEvent, render, screen } from '@testing-library/react'
import { NextIntlClientProvider } from 'next-intl'
import { readFileSync } from 'node:fs'
import { resolve } from 'node:path'
import postcss from 'postcss'
import tailwind from '@tailwindcss/postcss'
import en from '@orbit/shared/i18n/en.json'
import ptBR from '@orbit/shared/i18n/pt-BR.json'
import { makeHabitScheduleItem } from '@orbit/shared/test-support/habit-detail-fixtures'
import { normalizeHabitQueryData } from '@orbit/shared/utils'
import { contrastOnSurface } from '@orbit/shared/__tests__/contrast'
import { ShellWide } from '@/components/shell/shell-wide'
import { CommandPalette } from '@/components/command/command-palette'
import { useShellStore } from '@/stores/shell-store'
import { resolveWebThemeVariables } from '@/lib/theme-dom'
import { waitForLazyContent } from '@/__tests__/support/lazy-content'
import { closeChrome, registerChromeLaunchHook, type Browser, type BrowserLaunch } from '@/__tests__/support/chromium'

vi.mock('next/navigation', () => ({ useRouter: () => ({ push: vi.fn(), back: vi.fn() }) }))
vi.mock('@/hooks/use-is-desktop', () => ({ useIsWideDesktop: () => true }))
vi.mock('@/hooks/use-profile', () => ({ useProfile: () => ({ profile: { timeZone: 'UTC' } }) }))
vi.mock('@/hooks/use-habit-queries', () => ({ useSearchHabits: () => ({
  data: normalizeHabitQueryData([makeHabitScheduleItem()]),
  isPending: false, isFetching: false, isSuccess: true, isError: false, refetch: vi.fn(),
}) }))
vi.mock('@/hooks/use-habits', () => ({ useLogHabit: () => ({ mutate: vi.fn(), isPending: false }), useSkipHabit: () => ({ mutate: vi.fn(), isPending: false }) }))

vi.mock('@/hooks/use-habit-logging', () => {

return { useLogHabit: () => ({ mutate: vi.fn(), isPending: false }),
  useSkipHabit: () => ({ mutate: vi.fn(), isPending: false }) }
})
vi.mock('@/components/habits/create-habit-modal', () => ({ CreateHabitModal: () => null }))

const cases = [1100, 1352, 1440].flatMap((width) => (['en', 'pt-BR'] as const).flatMap((locale) =>
  ['Ctrl K', '⌘K'].flatMap((hint) => (['dark', 'light'] as const).map((theme) => ({ width, locale, hint, theme }))),
))

describe('sidebar and palette keycap geometry in Chromium', () => {
  let browserLaunch: BrowserLaunch | undefined
  let browser: Browser
  let stylesheet: string
  registerChromeLaunchHook(beforeAll, async (launch) => { browserLaunch = launch; browser = await launch })
  beforeAll(async () => {
    const source = resolve('app/globals.css')
    stylesheet = (await postcss([tailwind()]).process(readFileSync(source, 'utf8'), { from: source })).css
  })
  afterAll(async () => { await closeChrome(browserLaunch) }, 30_000)

  it.each(cases)('names the hint on the search tool and shares the keycap paint of the palette footer at $width in $locale with $hint in $theme', async ({ width, locale, hint, theme }) => {
    const messages = locale === 'en' ? en : ptBR
    useShellStore.setState({ paletteOpen: false })
    const { container } = render(<NextIntlClientProvider locale={locale} messages={messages}>
      <ShellWide items={[]} activeId="hoje" navLabel={messages.nav.mainNavigation} conversationEntryRow={{ label: messages.chat.title, onOpen: vi.fn() }}
        paletteLabel={messages.nav.search} paletteHint={hint}
        onPalette={() => useShellStore.getState().setPaletteOpen(true)} />
      <CommandPalette navItems={[]} onCreateHabit={vi.fn()} />
    </NextIntlClientProvider>)
    const sidebar = container.querySelector('[data-shell-sidebar]')!
    const control = sidebar.querySelector('[data-shell-search]')!
    expect(control).toHaveAccessibleName(`${messages.nav.search}, ${hint}`)
    fireEvent.click(control)
    await waitForLazyContent()
    const palette = await screen.findByRole('dialog', { name: messages.command.title })
    expect([...palette.querySelectorAll('kbd')].map((key) => key.textContent)).toEqual(['↑↓', '↵', 'esc'])
    const page = await browser.newPage({ viewport: { width, height: 900 } })
    try {
      await page.setContent(`<html class="${theme}"><style>${stylesheet}</style>${sidebar.outerHTML}${palette.outerHTML}</html>`)
      await page.evaluate((variables) => {
        for (const [property, value] of Object.entries(variables)) document.documentElement.style.setProperty(property, value)
      }, resolveWebThemeVariables('orange', theme))
      await page.evaluate(() => document.fonts.ready)
      const measured = await page.evaluate(() => {
        const button = document.querySelector('[data-shell-sidebar] [data-shell-search]')!
        const field = button.getBoundingClientRect()
        const icon = button.querySelector('svg')!.getBoundingClientRect()
        const paint = (element: Element) => {
          const style = getComputedStyle(element)
          const layers: string[] = []
          for (let ancestor: Element | null = element; ancestor; ancestor = ancestor.parentElement) layers.unshift(getComputedStyle(ancestor).backgroundColor)
          return { height: element.getBoundingClientRect().height, padding: style.padding, radius: style.borderRadius,
            background: style.backgroundColor, shadow: style.boxShadow, font: style.fontFamily, size: style.fontSize, color: style.color, layers }
        }
        return {
          field: { width: field.width, height: field.height },
          iconCentre: { inline: Math.abs(icon.left + icon.width / 2 - field.left - field.width / 2), block: Math.abs(icon.top + icon.height / 2 - field.top - field.height / 2) },
          sidebarKeycaps: button.querySelectorAll('kbd').length,
          footer: [...document.querySelectorAll('[role="dialog"] kbd')].map(paint),
          markedCount: document.querySelectorAll('kbd[data-keycap]').length,
        }
      })
      expect.soft(measured.field).toEqual({ width: 44, height: 44 })
      expect.soft(measured.iconCentre.inline).toBeLessThanOrEqual(0.5)
      expect.soft(measured.iconCentre.block).toBeLessThanOrEqual(0.5)
      expect.soft(measured.sidebarKeycaps).toBe(0)
      expect.soft(measured.footer).toHaveLength(3)
      for (const keycap of measured.footer) {
        expect.soft(keycap.font).toMatch(/mono/i)
        expect.soft(keycap).toEqual(measured.footer[0])
        expect.soft(contrastOnSurface(keycap.color, keycap.layers), `${theme} keycap`).toBeGreaterThanOrEqual(4.5)
      }
      expect.soft(measured.markedCount).toBe(3)
    } finally { await page.close() }
  })
})
