import { loadAppFonts } from '@/__tests__/support/app-fonts'
import { afterAll, beforeAll, describe, it, expect } from 'vitest'
import { render, screen } from '@testing-library/react'
import { readFileSync } from 'node:fs'
import { resolve } from 'node:path'
import postcss from 'postcss'
import tailwind from '@tailwindcss/postcss'
import en from '@orbit/shared/i18n/en.json'
import ptBR from '@orbit/shared/i18n/pt-BR.json'
import { closeChrome, registerChromeLaunchHook, type Browser, type BrowserLaunch } from '@/__tests__/support/chromium'
import { CalendarStats, type CalendarStat } from '@/components/calendar/calendar-stats'

const stats = [
  { key: 'bestStreak', value: 5, label: 'Best streak' },
  { key: 'totalLogs', value: 12, label: 'Logs' },
  { key: 'missed', value: 3, label: 'Missed' },
] as const

describe('CalendarStats', () => {
  it('renders the three figures of the period with their names', () => {
    render(<CalendarStats stats={stats} />)
    for (const [value, label] of [['5', 'Best streak'], ['12', 'Logs'], ['3', 'Missed']] as const) {
      expect(screen.getByText(label)).toBeInTheDocument()
      expect(screen.getByText(value)).toBeInTheDocument()
    }
    expect(screen.getByTestId('calendar-stats')).not.toHaveAttribute('aria-hidden')
  })

  it('hides the figures from a screen reader while they load', () => {
    render(<CalendarStats stats={stats} loading />)
    expect(screen.getByTestId('calendar-stats')).toHaveAttribute('aria-hidden', 'true')
  })

  it('uses the drawn Calendar captions in both locales', () => {
    expect([en.calendar.bestStreak, en.calendar.totalLogs, en.calendar.missedCount])
      .toEqual(["Month's best", 'Logged', 'Not logged'])
    expect([ptBR.calendar.bestStreak, ptBR.calendar.totalLogs, ptBR.calendar.missedCount])
      .toEqual(['Recorde do mês', 'Registros', 'Sem registro'])
  })

  describe('in Chromium', () => {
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
      stylesheet = compiled.css
    })
    afterAll(async () => { await closeChrome(browserLaunch) }, 30_000)

    it.each([320, 360, 384, 412].flatMap((width) => [1, 2].map((fontScale) => ({ width, fontScale }))))('keeps the loading figures as tall as the loaded ones at $width with text scale $fontScale in both locales', async ({ width, fontScale }) => {
      for (const catalog of [en, ptBR]) {
        const figures: readonly [CalendarStat, CalendarStat, CalendarStat] = [
          { key: 'bestStreak', value: 123, label: catalog.calendar.bestStreak },
          { key: 'totalLogs', value: 999, label: catalog.calendar.totalLogs },
          { key: 'missed', value: 31, label: catalog.calendar.missedCount },
        ]
        const { container, unmount } = render(
          <div style={{ width }}>
            <CalendarStats stats={figures} />
            <CalendarStats loading stats={figures} />
          </div>,
        )
        const page = await browser.newPage({ viewport: { width, height: 1400 } })
        try {
          await page.setContent(`<style>${stylesheet}</style>${container.innerHTML}`)
          await loadAppFonts(page)
          await page.evaluate((scale) => {
            const elements = Array.from(document.querySelectorAll<HTMLElement>('div, span'))
            const sizes = elements.map((element) => ({ element, size: parseFloat(getComputedStyle(element).fontSize), line: parseFloat(getComputedStyle(element).lineHeight) }))
            for (const { element, size, line } of sizes) { element.style.fontSize = `${size * scale}px`; if (Number.isFinite(line)) element.style.lineHeight = `${line * scale}px` }
          }, fontScale)
          const heights = await page.locator('[data-testid="calendar-stats"]').evaluateAll((rows) => rows.map((row) => Array.from(row.children, (figure) => figure.getBoundingClientRect().height)))
          expect(heights).toHaveLength(2)
          expect(heights[0]).toEqual(heights[1])
        } finally { await page.close(); unmount() }
      }
    })
  })
})
