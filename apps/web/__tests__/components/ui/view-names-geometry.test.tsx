import { afterAll, beforeAll, expect, it } from 'vitest'
import { readFileSync } from 'node:fs'
import { resolve } from 'node:path'
import postcss from 'postcss'
import tailwind from '@tailwindcss/postcss'
import en from '@orbit/shared/i18n/en.json'
import ptBR from '@orbit/shared/i18n/pt-BR.json'
import { loadAppFonts } from '@/__tests__/support/app-fonts'
import { closeChrome, registerChromeLaunchHook, type Browser, type BrowserLaunch } from '@/__tests__/support/chromium'

let browserLaunch: BrowserLaunch | undefined
let browser: Browser
let stylesheet: string

registerChromeLaunchHook(beforeAll, async (launch) => { browserLaunch = launch; browser = await launch })
beforeAll(async () => {
  const source = resolve(process.cwd(), 'app/globals.css')
  stylesheet = (await postcss([tailwind()]).process(readFileSync(source, 'utf8'), { from: source })).css
})
afterAll(async () => { await closeChrome(browserLaunch) }, 30_000)

const namesOf = ({ calendar, habits }: typeof en) => [
  { size: '', names: [habits.viewToday, habits.viewAll, habits.viewGeneral] },
  { size: 'k-less', names: [calendar.view.month, calendar.view.week, calendar.view.range, calendar.view.agenda] },
]

it.each([['en', en], ['pt-BR', ptBR]] as const)('gives each short view name a press area of 44 by 44 on the smallest screen in %s', async (_, messages) => {
  const page = await browser.newPage({ viewport: { width: 360, height: 640 } })
  try {
    const rows = namesOf(messages as typeof en).map(({ size, names }) => `<div class="k-views ${size}" style="margin:20px 22px">${names.map((name) => `<button type="button" role="radio">${name}</button>`).join('')}</div>`).join('')
    await page.setContent(`<style>${stylesheet}</style>${rows}`)
    await loadAppFonts(page)
    const areas = await page.locator('.k-views button').evaluateAll((buttons) => buttons.map((button) => {
      const { left, right, top, bottom } = button.getBoundingClientRect()
      const middle = (top + bottom) / 2
      let width = 0
      for (let x = left - 22; x <= right + 22; x += 0.5) if (document.elementFromPoint(x, middle) === button) width += 0.5
      return { name: button.textContent, width, height: bottom - top }
    }))
    expect(areas).toHaveLength(7)
    for (const area of areas) {
      expect(area.width, area.name).toBeGreaterThanOrEqual(43.5)
      expect(area.height, area.name).toBeGreaterThanOrEqual(44)
    }
  } finally { await page.close() }
})
