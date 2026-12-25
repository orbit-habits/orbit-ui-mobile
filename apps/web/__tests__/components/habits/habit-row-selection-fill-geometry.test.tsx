import { afterAll, beforeAll, describe, expect, it } from 'vitest'
import { render } from '@testing-library/react'
import { NextIntlClientProvider } from 'next-intl'
import ptBR from '@orbit/shared/i18n/pt-BR.json'
import { createMockHabit } from '@orbit/shared/__tests__/factories'
import { HabitRow } from '@/components/habits/habit-row'
import { resolveWebThemeVariables } from '@/lib/theme-dom'
import { compileHabitRowStylesheet, rowLight } from '@/__tests__/support/habit-row-standard-geometry'
import { closeChrome, registerChromeLaunchHook, type Browser, type BrowserLaunch } from '@/__tests__/support/chromium'

const longText = 'Uma descrição longa que nunca cabe inteira na linha e termina em reticências antes da borda da tela'

describe('the paint of a habit row in Chromium', () => {
  let browserLaunch: BrowserLaunch | undefined
  let browser: Browser
  let stylesheet: string
  registerChromeLaunchHook(beforeAll, async (launch) => { browserLaunch = launch; browser = await launch })
  beforeAll(async () => { stylesheet = await compileHabitRowStylesheet() })
  afterAll(async () => { await closeChrome(browserLaunch) }, 30_000)

  async function open(content: React.ReactNode, width = 390) {
    const mounted = render(<NextIntlClientProvider locale="pt-BR" messages={ptBR} timeZone="UTC">{content}</NextIntlClientProvider>)
    const markup = mounted.container.innerHTML
    mounted.unmount()
    const page = await browser.newPage({ viewport: { width, height: 600 }, reducedMotion: 'reduce' })
    const tokens = Object.entries(resolveWebThemeVariables('orange', 'dark')).map(([key, value]) => `${key}:${value}`).join(';')
    await page.setContent(`<!doctype html><style>${stylesheet}:root{${tokens}}body{margin:0;padding:24px}</style>${markup}`)
    return page
  }

  it.each([{ depth: 0 }, { depth: 1 }])('fills the whole row of a selection on hover and leaves 12 before the first sign, depth=$depth', async ({ depth }) => {
    const page = await open(<HabitRow habit={createMockHabit({ title: 'Read', emoji: '📚' })} depth={depth} selectMode structuralColumn actions={{ onToggleSelection: () => {} }} />)
    try {
      const row = page.getByTestId('habit-row')
      const name = (await row.locator('[data-personal-text]').boundingBox())!
      await page.mouse.move(name.x + 4, name.y + name.height / 2)
      await expect.poll(async () => (await rowLight(row)).opacity).toBe('1')
      const box = (await row.boundingBox())!
      const mark = (await row.locator('[data-habit-row-control="selection"] [data-slot="checkbox-box"]').boundingBox())!
      expect((await rowLight(row)).width).toBeCloseTo(box.width, 0)
      expect(mark.x - box.x).toBeGreaterThanOrEqual(12)
      expect(box.height).toBeGreaterThanOrEqual(50)
    } finally { await page.close() }
  })

  it('draws the line through each part of the name of a done habit, and through no part of an open one or of a slip', async () => {
    const page = await open(<>
      <HabitRow habit={createMockHabit({ title: 'Read ten pages', isLoggedInRange: true })} state="done" />
      <HabitRow habit={createMockHabit({ title: 'Read ten pages', isLoggedInRange: true })} state="done" selectMode selected />
      <HabitRow habit={createMockHabit({ title: 'Read ten pages' })} />
      <HabitRow habit={createMockHabit({ title: 'Read ten pages', isBadHabit: true, isLoggedInRange: true })} state="bad" />
    </>)
    try {
      const lines = await page.locator('[data-personal-text]').evaluateAll((names) => names.map((name) =>
        [name, ...name.querySelectorAll('span')].every((part) => getComputedStyle(part).textDecorationLine === 'line-through')))
      expect(lines).toEqual([true, true, false, false])
    } finally { await page.close() }
  })

  it.each([360, 390, 1336])('keeps the facts and a long description on one line that stays in the row at %s', async (width) => {
    const page = await open(<HabitRow habit={createMockHabit({ title: 'Read', description: longText, dueTime: '08:00' })} meta={['08:00']} actions={{ onLog: () => {}, onEdit: () => {} }} />, width)
    try {
      const strip = (await page.locator('[data-habit-row-meta]').boundingBox())!
      const fact = (await page.locator('[data-habit-row-meta-token]').first().boundingBox())!
      const description = (await page.locator('[data-habit-row-description]').boundingBox())!
      const check = (await page.getByTestId('habit-status-toggle').boundingBox())!
      expect(Math.abs((fact.y + fact.height / 2) - (description.y + description.height / 2))).toBeLessThan(2)
      expect(strip.height).toBeLessThan(24)
      expect(description.width).toBeGreaterThanOrEqual(64)
      expect(description.x + description.width).toBeLessThanOrEqual(check.x)
    } finally { await page.close() }
  })

  it('draws the tick of the habit in front at 24', async () => {
    const page = await open(<div className="k-moon k-on"><button type="button" className="k-check"><i><svg width={16} height={16} /></i></button></div>)
    try {
      expect(await page.locator('svg').evaluate((sign) => [getComputedStyle(sign).width, getComputedStyle(sign).height])).toEqual(['24px', '24px'])
    } finally { await page.close() }
  })
})
