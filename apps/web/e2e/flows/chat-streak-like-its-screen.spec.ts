import type { Locator, Page } from '@playwright/test'
import { openShellConversation } from '../layout/shell-conversation-entry'
import { expect, test, WORDS } from './support'

type Rgb = [number, number, number]

const ASKS = { en: { streak: 'Show my streak', achievements: 'Show my achievements' }, 'pt-BR': { streak: 'Mostre minha sequência', achievements: 'Mostre minhas conquistas' } } as const

function luminance([r, g, b]: Rgb) {
  const channel = (value: number) => { const c = value / 255; return c <= 0.03928 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4 }
  return 0.2126 * channel(r) + 0.7152 * channel(g) + 0.0722 * channel(b)
}

const contrast = (a: Rgb, b: Rgb) => { const [hi, lo] = [luminance(a), luminance(b)].sort((x, y) => y - x); return (hi! + 0.05) / (lo! + 0.05) }

function paperAndPaintOfEachDay(strip: Locator) {
  return strip.getByRole('img').evaluateAll((days) => {
    const rgb = (value: string) => (value.match(/[\d.]+/g) ?? []).slice(0, 4).map(Number)
    const paper = (node: Element | null): number[] => {
      for (let at = node; at; at = at.parentElement) {
        const fill = rgb(getComputedStyle(at).backgroundColor)
        if (fill.length === 3 || (fill.length === 4 && fill[3] === 1)) return fill.slice(0, 3)
      }
      return rgb(getComputedStyle(document.body).backgroundColor).slice(0, 3)
    }
    return days.map((day) => {
      const style = getComputedStyle(day)
      const fill = rgb(style.backgroundColor)
      const ring = style.boxShadow === 'none' ? null : rgb(style.boxShadow).slice(0, 3)
      const painted = fill.length === 3 || (fill.length === 4 && fill[3]! > 0) ? fill.slice(0, 3) : ring ?? fill.slice(0, 3)
      const box = day.getBoundingClientRect()
      return { painted, paper: paper(day.parentElement), radius: style.borderRadius, width: box.width, height: box.height }
    })
  })
}

const spread = ([r, g, b]: number[]) => Math.max(r!, g!, b!) - Math.min(r!, g!, b!)

async function ask(page: Page, width: number, words: (typeof WORDS)['en'], message: string) {
  const conversation = page.getByRole('dialog', { name: 'Orbit' })
  if (!(await conversation.isVisible())) await openShellConversation(page, width, words)
  await conversation.locator('[data-composer-input]').fill(message)
  await conversation.locator('[data-composer-input]').press('Enter')
  return conversation
}

for (const { language, theme, viewport } of [
  { language: 'pt-BR', theme: 'dark', viewport: { width: 390, height: 844 } },
  { language: 'en', theme: 'light', viewport: { width: 1280, height: 800 } },
] as const) {
  test.describe(`${language}, ${theme}, ${viewport.width} wide`, () => {
    test.use({ person: 'pro', language, viewport })

    test('the streak and the achievements in a chat have the drawing of their own screens', async ({ page }) => {
      test.setTimeout(240_000)
      const words = WORDS[language]
      expect((await page.request.put('/api/calendar/dismiss')).ok()).toBe(true)
      expect((await page.request.put('/api/profile/theme-preference', { data: { themePreference: theme } })).ok()).toBe(true)
      const created = await page.request.post('/api/habits', { data: { title: 'Read', frequencyUnit: 'Day', frequencyQuantity: 1 } })
      expect(created.ok(), await created.text()).toBe(true)
      const { id } = (await created.json()) as { id: string }
      expect((await page.request.post(`/api/habits/${id}/log`, { data: {} })).ok()).toBe(true)
      await page.goto('/')

      const conversation = await ask(page, viewport.width, words, ASKS[language].streak)
      const strip = conversation.getByRole('group', { name: words.chat.streakCard.days, exact: true })
      await expect(strip.getByRole('img')).toHaveCount(14, { timeout: 60_000 })
      const days = await paperAndPaintOfEachDay(strip)
      for (const [index, day] of days.entries()) {
        const side = index === days.length - 1 ? 18 : 14
        expect(day.radius, `day ${index + 1} is a circle`).toBe('50%')
        expect([day.width, day.height], `day ${index + 1} is ${side} wide`).toEqual([side, side])
        expect(contrast(day.painted as Rgb, day.paper as Rgb), `day ${index + 1} stands out of its paper`).toBeGreaterThanOrEqual(3)
      }

      const legend = conversation.getByRole('group', { name: words.progressScreen.streak.legend, exact: true })
      await expect(legend).toBeVisible()
      expect((await legend.boundingBox())!.height, 'the three keys stand in one line, or two when it is full').toBeLessThan(100)

      const earnedMark = conversation.getByRole('img', { name: words.progressScreen.achievements.earnedState.replace('{name}', words.gamification.achievements.first_orbit.name), exact: true })
      await expect(earnedMark).toBeVisible()
      expect(spread(await earnedMark.evaluate((mark) => (getComputedStyle(mark).backgroundColor.match(/[\d.]+/g) ?? []).map(Number))), 'the mark has the ink of its medal').toBeGreaterThan(40)

      const text = conversation.locator('[data-bubble-role="ai"] p').filter({ hasText: 'Here is your streak.' }).last()
      const more = conversation.getByRole('button', { name: words.chat.chart.more, exact: true })
      await expect(conversation.getByRole('feed')).toHaveAttribute('aria-busy', 'false', { timeout: 60_000 })
      // WHY: the saved answer takes the place of the streamed one, so a box read at that moment belongs to a node that is gone: https://playwright.dev/docs/test-assertions#expecttopass
      await expect(async () => {
        await more.scrollIntoViewIfNeeded({ timeout: 2_000 })
        const [textBox, iconBox] = [await text.boundingBox(), await more.locator('svg').boundingBox()]
        expect(textBox, 'the text of the answer is on the screen').not.toBeNull()
        expect(iconBox, 'the icon below the chart is on the screen').not.toBeNull()
        expect(Math.abs(iconBox!.x - textBox!.x), 'the icon below the chart starts on the edge of the text').toBeLessThanOrEqual(1)
      }).toPass({ timeout: 30_000 })

      await ask(page, viewport.width, words, ASKS[language].achievements)
      const block = conversation.locator('[data-conversation-block]').filter({ has: page.getByRole('heading', { name: words.progressScreen.sections.achievements, exact: true }) }).last()
      const medal = block.getByRole('group', { name: words.progressScreen.achievements.earnedState.replace('{name}', words.gamification.achievements.first_orbit.name), exact: true })
      await expect(medal).toBeVisible({ timeout: 60_000 })
      await expect(medal.locator('i')).toHaveCSS('border-radius', '50%')
      await expect(block.getByText(words.progressScreen.achievements.earnedLabel, { exact: true })).toHaveCount(0)
      const open = block.getByText(words.gamification.achievements.mission_control.name, { exact: true })
      const blockText = await block.locator('header h3').boundingBox()
      expect(Math.abs((await open.boundingBox())!.x - blockText!.x), 'a row that is not earned starts on the edge of the text').toBeLessThanOrEqual(1)
      expect(await open.evaluate((name) => {
        for (let at = name.parentElement; at && !at.hasAttribute('data-conversation-block'); at = at.parentElement) {
          const style = getComputedStyle(at)
          if (style.boxShadow !== 'none' || !/rgba\(\d+, \d+, \d+, 0\)|transparent/.test(style.backgroundColor)) return false
        }
        return true
      }), 'no box stands behind the row').toBe(true)

      if (language === 'en') {
        await ask(page, viewport.width, words, 'Rename Read to Reading')
        await conversation.getByRole('button', { name: words.chat.preview.approve, exact: true }).last().click()
        const done = conversation.locator('.cv-state[data-glyph="done"], [data-operation-outcome="done"]').last()
        await expect(done).toBeVisible({ timeout: 60_000 })
        expect(spread(await done.evaluate((mark) => (getComputedStyle(mark).color.match(/[\d.]+/g) ?? []).map(Number))), 'Done has no accent').toBeLessThan(12)
      }
    })
  })
}
