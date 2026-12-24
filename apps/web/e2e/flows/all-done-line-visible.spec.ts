import en from '@orbit/shared/i18n/en.json'
import ptBR from '@orbit/shared/i18n/pt-BR.json'
import { expect, test } from './support'

test.use({ viewport: { width: 360, height: 640 } })

const TITLES = ['Read ten pages', 'Drink water', 'Take a walk', 'Meditate', 'Stretch']

for (const [language, words] of [['en', en], ['pt-BR', ptBR]] as const) {
  test.describe(language, () => {
    test.use({ language })

    test(`the Orbit button does not cover the line that says the day is done (${language})`, async ({ page, today }) => {
      expect((await page.request.put('/api/calendar/dismiss')).ok()).toBe(true)
      const ids: string[] = []
      for (const title of TITLES) {
        const created = await page.request.post('/api/habits', { data: { title, frequencyUnit: 'Day', frequencyQuantity: 1 } })
        expect(created.ok()).toBe(true)
        ids.push(((await created.json()) as { id: string }).id)
      }
      for (const id of ids.slice(0, -1)) expect((await page.request.post(`/api/habits/${id}/log`, { data: {} })).ok()).toBe(true)
      await page.goto('/')
      await today.log(TITLES.at(-1)!).click()
      await today.closeCelebrations()

      const hint = page.getByText(words.habits.allDoneHint)
      await expect(hint).toBeVisible()
      const create = page.getByRole('button', { name: words.nav.createHabit })
      await page.waitForTimeout(500)

      const astra = page.getByRole('button', { name: words.shell.astraButton.open })
      const overlap = async () => {
        const line = (await hint.boundingBox())!
        const crossed = []
        for (const button of [astra, create]) {
          const box = (await button.boundingBox())!
          const apart = box.x >= line.x + line.width || line.x >= box.x + box.width || box.y >= line.y + line.height || line.y >= box.y + box.height
          if (!apart) crossed.push(await button.getAttribute('aria-label'))
        }
        return crossed
      }
      const scroller = page.locator('[data-shell-scroller]')
      const scrolls = (await scroller.count()) > 0
      const covered = () => hint.evaluate((element) => {
        const range = document.createRange()
        range.selectNodeContents(element)
        return [...range.getClientRects()].some((rect) => {
          for (const x of [rect.left + 1, rect.left + rect.width / 2, rect.right - 1]) {
            for (const y of [rect.top + 1, rect.top + rect.height / 2, rect.bottom - 1]) {
              const top = document.elementFromPoint(x, y)
              if (top && top !== element && !element.contains(top)) return true
            }
          }
          return false
        })
      })
      const wholeLineShows = async () => {
        const line = (await hint.boundingBox())!
        const area = (await (scrolls ? scroller : page.locator('main')).boundingBox())!
        return line.y >= area.y && line.y + line.height <= area.y + area.height && !(await covered())
      }

      let wholeAt: number | undefined
      const end = !scrolls ? 0 : await scroller.evaluate((element) => element.scrollHeight - element.clientHeight)
      for (let top = 0; top <= end + 24; top += 24) {
        if (scrolls) await scroller.evaluate((element, value) => { element.scrollTop = value }, Math.min(top, end))
        await page.waitForTimeout(50)
        expect(await overlap(), `a round button sits on the line at scroll ${top}`).toEqual([])
        if (wholeAt === undefined && (await wholeLineShows())) wholeAt = Math.min(top, end)
      }
      expect(wholeAt, 'the whole line shows at some scroll position').toBeDefined()

      if (scrolls) await scroller.evaluate((element, value) => { element.scrollTop = value }, wholeAt!)
      await page.screenshot({ path: `test-results/all-done-${language}.png` })
      expect(await wholeLineShows(), 'the whole line shows').toBe(true)
    })
  })
}
