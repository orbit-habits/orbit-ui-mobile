import en from '@orbit/shared/i18n/en.json'
import ptBR from '@orbit/shared/i18n/pt-BR.json'
import { formatAPIDate, formatLocaleDate, parseAPIDate } from '@orbit/shared/utils'
import { expect, test } from './support'

const WEEKDAYS = ['Sunday', 'Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday'] as const

const COPY = {
  en: {
    words: en,
    sheetTitle: 'Skip to when?',
    nextOccurrence: 'Next occurrence',
    pickDay: 'Pick a day',
    moved: (count: number, date: string) =>
      count === 1 ? `1 habit moved to ${date}.` : `${count} habits moved to ${date}.`,
    skipped: (count: number) =>
      count === 1 ? '1 habit skipped.' : `${count} habits skipped.`,
    endedBefore: 'This habit ends before the chosen day.',
  },
  'pt-BR': {
    words: ptBR,
    sheetTitle: 'Pular para quando?',
    nextOccurrence: 'Próxima ocorrência',
    pickDay: 'Escolher um dia',
    moved: (count: number, date: string) =>
      count === 1 ? `1 hábito foi para ${date}.` : `${count} hábitos foram para ${date}.`,
    skipped: (count: number) =>
      count === 1 ? '1 hábito pulado.' : `${count} hábitos pulados.`,
    endedBefore: 'Este hábito termina antes do dia escolhido.',
  },
} as const

function addCalendarDays(dateStr: string, days: number): string {
  const date = parseAPIDate(dateStr)
  date.setDate(date.getDate() + days)
  return formatAPIDate(date)
}

function nextMondayAtLeastTwoDaysAhead(todayStr: string): string {
  let offset = 2
  while (parseAPIDate(addCalendarDays(todayStr, offset)).getDay() !== 1) offset += 1
  return addCalendarDays(todayStr, offset)
}

function nextSameWeekdayAfter(afterDateStr: string, weekdayIndex: number): string {
  let offset = 1
  while (parseAPIDate(addCalendarDays(afterDateStr, offset)).getDay() !== weekdayIndex) offset += 1
  return addCalendarDays(afterDateStr, offset)
}

for (const language of ['en', 'pt-BR'] as const) {
  const copy = COPY[language]
  const { words } = copy

  test.describe(language, () => {
    test.use({ language, viewport: { width: 360, height: 640 } })

    test(`moves selected habits to a chosen day or next occurrence, keeps ended habits selected with their reason, and undoes in one press (${language})`, async ({ page, today }) => {
      test.setTimeout(200_000)
      expect((await page.request.put('/api/calendar/dismiss')).ok()).toBe(true)

      const todayStr = formatAPIDate(new Date())
      const tomorrowStr = addCalendarDays(todayStr, 1)
      const mondayStr = nextMondayAtLeastTwoDaysAhead(todayStr)
      const todayWeekdayIndex = parseAPIDate(todayStr).getDay()
      const todayWeekday = WEEKDAYS[todayWeekdayIndex]!
      const nextPatternDayStr = nextSameWeekdayAfter(mondayStr, todayWeekdayIndex)

      for (const data of [
        { title: 'Buy stamps', dueDate: todayStr },
        { title: 'Morning walk', frequencyUnit: 'Day', frequencyQuantity: 1, dueDate: todayStr },
        { title: 'Weekly swim', frequencyUnit: 'Day', frequencyQuantity: 1, days: [todayWeekday], dueDate: todayStr },
        { title: 'Short challenge', frequencyUnit: 'Day', frequencyQuantity: 1, dueDate: todayStr, endDate: tomorrowStr },
      ]) {
        const created = await page.request.post('/api/habits', { data })
        expect(created.ok()).toBe(true)
      }

      const dial = page.getByRole('list', { name: words.habits.sectionLabel, exact: true })
      await page.goto('/')
      await expect(dial.getByRole('button', { name: /^Buy stamps(,|$)/ })).toBeVisible()
      await today.selectAll()
      await expect(page.locator('[data-habit-row-control="selection"][aria-pressed="true"]')).toHaveCount(4)

      const skipButton = page.getByRole('button', { name: words.habits.bulkBar.skip, exact: true })
      await expect(skipButton).toBeEnabled()
      await skipButton.focus()
      await page.keyboard.press('Enter')

      const skipDialog = page.getByRole('dialog', { name: copy.sheetTitle })
      await expect(skipDialog).toBeVisible()
      await expect.poll(() => skipDialog.evaluate((el) => el.contains(document.activeElement))).toBe(true)

      for (const width of [320, 360, 375]) {
        await page.setViewportSize({ width, height: 640 })
        const fit = await skipDialog.evaluate((dialog) => {
          const rect = dialog.getBoundingClientRect()
          const controls = [...dialog.querySelectorAll<HTMLElement>('button, [data-slot="sheet-title-label"], h2')]
          const cut = controls.some((el) => {
            const box = el.getBoundingClientRect()
            return box.width > 0 && (box.left < rect.left - 1 || box.right > rect.right + 1 || el.scrollWidth > el.clientWidth + 1)
          })
          return {
            overflow: document.documentElement.scrollWidth > document.documentElement.clientWidth,
            dialogOverflow: dialog.scrollWidth > dialog.clientWidth + 1,
            cut,
          }
        })
        expect(fit, `width ${width}`).toEqual({ overflow: false, dialogOverflow: false, cut: false })
      }
      await page.setViewportSize({ width: 360, height: 640 })

      await page.keyboard.press('Escape')
      await expect(skipDialog).toHaveCount(0)
      await expect(skipButton).toBeFocused()
      await expect(page.locator('[data-habit-row-control="selection"][aria-pressed="true"]')).toHaveCount(4)

      await skipButton.click()
      await expect(skipDialog).toBeVisible()
      await skipDialog.getByRole('button', { name: copy.pickDay, exact: true }).click()

      const calendarDialog = page.getByRole('dialog', { name: words.common.selectDate })
      await expect(calendarDialog).toBeVisible()
      if (todayStr.slice(0, 7) === tomorrowStr.slice(0, 7)) {
        await expect(calendarDialog.locator(`button[data-day="${todayStr}"]`)).toBeDisabled()
      }
      await expect(calendarDialog.locator(`button[data-day="${tomorrowStr}"]`)).toBeEnabled()

      if (mondayStr.slice(0, 7) !== tomorrowStr.slice(0, 7)) {
        await calendarDialog.getByRole('button', { name: words.common.nextMonth, exact: true }).click()
      }
      await calendarDialog.locator(`button[data-day="${mondayStr}"]`).click()

      await expect(calendarDialog).toHaveCount(0)
      await expect(skipDialog).toHaveCount(0)

      const list = page.getByRole('group', { name: words.habits.sectionLabel, exact: true })
      await expect(list.getByText('Buy stamps', { exact: true })).toHaveCount(0)
      await expect(list.getByText('Morning walk', { exact: true })).toHaveCount(0)
      await expect(list.getByText('Weekly swim', { exact: true })).toHaveCount(0)
      await expect(list.getByText('Short challenge', { exact: true })).toBeVisible()
      await expect(page.locator('[data-habit-row-control="selection"][aria-pressed="true"]')).toHaveCount(1)

      const formattedMonday = formatLocaleDate(mondayStr, language, {
        weekday: 'long',
        day: 'numeric',
        month: 'long',
      })
      const expectedMoveToast = `${copy.moved(3, formattedMonday)}\n${copy.endedBefore}`
      await expect(page.locator('[data-toast-message]')).toHaveText(expectedMoveToast)

      const mondayHabits = (await (await page.request.get(`/api/habits?dateFrom=${mondayStr}&dateTo=${mondayStr}`)).json()) as {
        items: { title: string }[]
      }
      expect(mondayHabits.items.map((item) => item.title)).toEqual(
        expect.arrayContaining(['Buy stamps', 'Morning walk', 'Weekly swim']),
      )
      const patternDayHabits = (await (await page.request.get(`/api/habits?dateFrom=${nextPatternDayStr}&dateTo=${nextPatternDayStr}`)).json()) as {
        items: { title: string }[]
      }
      expect(patternDayHabits.items.map((item) => item.title)).toContain('Weekly swim')

      await page.getByRole('button', { name: words.undo.action, exact: true }).click()
      await expect(list.getByText('Buy stamps', { exact: true })).toBeVisible()
      await expect(list.getByText('Morning walk', { exact: true })).toBeVisible()
      await expect(list.getByText('Weekly swim', { exact: true })).toBeVisible()

      await page.getByRole('button', { name: words.common.selectAll, exact: true }).click()
      await skipButton.click()
      await expect(skipDialog).toBeVisible()
      await skipDialog.getByRole('button', { name: copy.nextOccurrence, exact: true }).click()
      await expect(skipDialog).toHaveCount(0)

      await expect(page.locator('[data-toast-message]')).toHaveText(copy.skipped(4))
      await page.getByRole('button', { name: words.undo.action, exact: true }).click()
      await expect(dial.getByRole('button', { name: /^Buy stamps(,|$)/ })).toBeVisible()
      await expect(dial.getByRole('button', { name: /^Weekly swim(,|$)/ })).toBeVisible()
    })

    test(`a selection on yesterday moves only the missed turn of yesterday and keeps today, and undo gives it back (${language})`, async ({ page, today }) => {
      test.setTimeout(200_000)
      expect((await page.request.put('/api/calendar/dismiss')).ok()).toBe(true)
      const todayStr = formatAPIDate(new Date())
      const yesterdayStr = addCalendarDays(todayStr, -1)
      const tomorrowStr = addCalendarDays(todayStr, 1)
      const chosenStr = addCalendarDays(todayStr, 3)
      for (const title of ['Morning walk', 'Read a page']) {
        expect((await page.request.post('/api/habits', { data: { title, frequencyUnit: 'Day', frequencyQuantity: 1, dueDate: yesterdayStr } })).ok()).toBe(true)
      }
      const titlesOn = async (day: string) =>
        ((await (await page.request.get(`/api/habits?dateFrom=${day}&dateTo=${day}`)).json()) as { items: { title: string }[] }).items.map((item) => item.title)

      const list = page.getByRole('group', { name: words.habits.sectionLabel, exact: true })
      const dial = page.getByRole('list', { name: words.habits.sectionLabel, exact: true })
      const walk = dial.getByRole('button', { name: /^Morning walk(,|$)/ })
      await page.goto('/')
      await expect(walk).toBeVisible()
      await page.getByRole('button', { name: words.dates.previousDay, exact: true }).click()
      await expect(walk).toBeVisible()
      await page.getByRole('button', { name: words.habits.listOptions, exact: true }).click()
      await page.getByRole('menuitem', { name: words.common.select, exact: true }).click()
      await list.getByRole('group', { name: 'Morning walk', exact: true }).locator('[data-habit-row-control="selection"]').click()
      await expect(page.locator('[data-habit-row-control="selection"][aria-pressed="true"]')).toHaveCount(1)

      await page.getByRole('button', { name: words.habits.bulkBar.skip, exact: true }).click()
      const skipDialog = page.getByRole('dialog', { name: copy.sheetTitle })
      await expect(skipDialog).toBeVisible()
      await skipDialog.getByRole('button', { name: copy.pickDay, exact: true }).click()
      const calendarDialog = page.getByRole('dialog', { name: words.common.selectDate })
      await expect(calendarDialog).toBeVisible()
      if (chosenStr.slice(0, 7) !== tomorrowStr.slice(0, 7)) await calendarDialog.getByRole('button', { name: words.common.nextMonth, exact: true }).click()
      await calendarDialog.locator(`button[data-day="${chosenStr}"]`).click()
      await expect(skipDialog).toHaveCount(0)

      const formatted = formatLocaleDate(chosenStr, language, { weekday: 'long', day: 'numeric', month: 'long' })
      await expect(page.locator('[data-toast-message]')).toHaveText(copy.moved(1, formatted))
      await expect(list.getByRole('group', { name: 'Morning walk', exact: true })).toHaveCount(0)
      await expect(list.getByRole('group', { name: 'Read a page', exact: true })).toBeVisible()
      for (const day of [todayStr, tomorrowStr, chosenStr]) expect(await titlesOn(day), day).toEqual(expect.arrayContaining(['Morning walk', 'Read a page']))

      await page.getByRole('button', { name: words.undo.action, exact: true }).click()
      await expect(list.getByRole('group', { name: 'Morning walk', exact: true })).toBeVisible()

      await page.goto('/')
      await expect(walk).toBeVisible()
      await expect(dial.getByRole('button', { name: /^Read a page(,|$)/ })).toBeVisible()
    })
  })
}
