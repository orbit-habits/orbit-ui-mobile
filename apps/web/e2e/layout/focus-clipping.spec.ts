import { getShellConversationEntry } from './shell-conversation-entry'
import { openRowMenu, showTodayRows } from './today-rows'
import { openTodayListOptions } from './hydration-guard'
import { expect, type Locator, type Page } from '@playwright/test'
import { test } from './layout-test'
import { API } from '@orbit/shared/api'
import messages from '@orbit/shared/i18n/en.json'
import { makeHabitScheduleItem } from '@orbit/shared/test-support/habit-detail-fixtures'
import { createPaginatedSchema, habitScheduleItemSchema } from '@orbit/shared/types/habit'
import { profileSchema } from '@orbit/shared/types/profile'
import { chatStreamEventSchema } from '@orbit/shared/types/chat'
import { profileFixture } from '../../test-support/hermetic/mock-api/fixtures/profile'
import { emptyHabitsPageFixture } from '../../test-support/hermetic/mock-api/fixtures/collections'
import { LAYOUT_ORIGIN } from '../support/env'
import { setLayoutProfileSession, setLayoutFixtureSession } from './profile-session'
import { expectOneFieldIndicator, inspectFocusedControlRings as inspectFocusedRing, readOutlineVisibility } from './focus-indicators'

async function expectCompleteTabIndicator(page: Page, control: Locator, surface: string, enterWith: 'Tab' | 'Shift+Tab' = 'Tab') {
  await control.focus()
  await page.keyboard.press(enterWith === 'Tab' ? 'Shift+Tab' : 'Tab')
  await page.keyboard.press(enterWith)
  await expectCompleteFocusedIndicator(page, control, surface)
}

async function expectCompleteFocusedIndicator(page: Page, control: Locator, surface: string) {
  await expect(control, surface).toBeFocused()
  const ring = await inspectFocusedRing(page)
  expect(ring?.focusVisible, surface).toBe(true)
  expect(ring?.indicators, surface).toHaveLength(1)
  expect(await readOutlineVisibility(control), surface).toMatchObject({ visible: true, clippedBy: [] })
}

async function expectCompleteTodayIndicators(page: Page, controls: Locator, surface: string) {
  const count = await controls.count()
  let radioCount = 0
  for (let index = 0; index < count; index += 1) {
    const control = controls.nth(index)
    if (await control.getAttribute('role') === 'radio') radioCount += 1
    else await expectCompleteTabIndicator(page, control, `${surface} ${index}`)
  }
  const radios = page.getByRole('radiogroup', { name: messages.habits.viewsLabel }).getByRole('radio')
  await expect(radios).toHaveCount(radioCount)
  expect(radioCount).toBe(3)
  const selectedIndex = await radios.evaluateAll((elements) => elements.findIndex((element) => element.getAttribute('aria-checked') === 'true'))
  expect(selectedIndex).toBeGreaterThanOrEqual(0)
  const selected = radios.nth(selectedIndex)
  await expectCompleteTabIndicator(page, selected, `${surface} radio ${selectedIndex}`)
  for (let offset = 1; offset < radioCount; offset += 1) {
    const index = (selectedIndex + offset) % radioCount
    await page.keyboard.press('ArrowRight')
    await expect(radios.nth(index)).toHaveAttribute('aria-checked', 'true')
    await expectCompleteFocusedIndicator(page, radios.nth(index), `${surface} radio ${index}`)
  }
  await page.keyboard.press('ArrowRight')
  await expect(selected).toBeFocused()
  await expect(selected).toHaveAttribute('aria-checked', 'true')
}

async function refreshTodayHabits(page: Page) {
  const trigger = page.getByRole('button', { name: messages.habits.listOptions })
  const menu = page.getByRole('menu', { name: messages.habits.listOptions })
  await openTodayListOptions(page, messages.habits.listOptions)
  await menu.getByRole('menuitem', { name: messages.habits.refresh }).click()
  await expect(trigger).toHaveAttribute('aria-expanded', 'false')
  await expect(menu).toHaveCount(0)
  await expect(page.locator('main[data-shell-scroller] [data-habit-title]')).toHaveCount(14)
}

async function waitForSettledChips(chips: Locator) {
  let previousLabels: string[] = []
  let stableSamples = 0
  await expect.poll(async () => {
    const labels = await chips.allTextContents()
    const unchanged = labels.length === previousLabels.length
      && labels.every((label, index) => label === previousLabels[index])
    stableSamples = unchanged && labels.length >= 3 && labels.every((label) => label.trim())
      ? stableSamples + 1 : 0
    previousLabels = labels
    return stableSamples
  }, { message: 'suggestion count and labels settle before keyboard navigation', intervals: [100, 200, 400] }).toBeGreaterThanOrEqual(2)
  return previousLabels.length
}

for (const width of [412, 1352] as const) {
  for (const mode of ['dark', 'light'] as const) {
    test.describe(`complete focus at ${width}px in ${mode}`, () => {
      test.use({ viewport: { width, height: 915 } })

      test.beforeEach(async ({ context }) => {
        const profile = profileSchema.parse({ ...profileFixture, themePreference: mode, language: 'en' })
        await setLayoutProfileSession(context, profile)
        await setLayoutFixtureSession(context, [{ path: API.profile.get, body: profile }])
        const items = Array.from({ length: 12 }, (_, index) => makeHabitScheduleItem({
          id: `focus-habit-${index}`, title: `Habit ${index}`, position: index, isGeneral: true,
          children: [], hasSubHabits: false,
        }))
        const parent = items[0]!
        const child = makeHabitScheduleItem().children[0]!
        parent.children = [0, 1].map((index) => ({ ...child, id: `focus-child-${index}`, title: `Child ${index}`, isGeneral: true, isCompleted: false, children: [] }))
        parent.hasSubHabits = true
        const habits = createPaginatedSchema(habitScheduleItemSchema).parse({ ...emptyHabitsPageFixture, items, totalCount: items.length })
        await setLayoutFixtureSession(context, [{ path: API.habits.list, body: habits }])
        await context.route(`${LAYOUT_ORIGIN}${API.habits.count}`, (route) => route.fulfill({ json: { count: items.length } }))
      })

      test('Hoje exposes complete rings at every control including sortable wrappers', async ({ page }) => {
        await page.goto('/')
        await showTodayRows(page, 'viewGeneral')
        await expect(page.locator('html')).toHaveClass(new RegExp(mode))
        await refreshTodayHabits(page)
        const main = page.locator('main[data-shell-scroller]')
        await expect(main.locator('[data-habit-title]')).toHaveCount(14)
        const handles = main.locator(`[aria-roledescription="${messages.dragAndDrop.roleDescription}"]`)
        await expect(handles).toHaveCount(14)
        const controls = main.locator('button:visible:not(:disabled), a[href]:visible, [tabindex="0"]:visible')
        const count = await controls.count()
        expect(count).toBeGreaterThan(24)
        await expectCompleteTodayIndicators(page, controls, 'Hoje control')
        await openRowMenu(main.locator('[data-habit-title]').first())
        await page.getByRole('menuitem', { name: messages.common.select, exact: true }).click()
        await expect(main.locator('[data-habit-row-control="selection"]').first()).toBeVisible()
        const selectionControls = main.locator('button:visible:not(:disabled), [tabindex="0"]:visible')
        await expectCompleteTodayIndicators(page, selectionControls, 'Hoje selection control')
      })

      test('Astra entry and conversation expose complete chip and control rings', async ({ page }) => {
        await page.goto('/')
        await showTodayRows(page, 'viewGeneral')
        await expect(page.locator('html')).toHaveClass(new RegExp(mode))
        await refreshTodayHabits(page)
        const pinned = page.locator('[data-shell-pinned-slot] [data-composer-root]')
        await expect(pinned).toHaveCount(0)
        const astra = getShellConversationEntry(page, width, messages)
        await expectCompleteTabIndicator(page, astra, 'Astra entry')
        await astra.click()
        const conversation = page.locator('[data-shell-conversation]')
        await expect(conversation).toBeVisible()
        const field = conversation.locator('[data-composer-input]')
        await expectOneFieldIndicator(page, field, '[data-composer-input-row]', 'conversation field')
        const composer = conversation.locator('[data-composer-root]')
        const conversationChips = composer.getByRole('group', { name: messages.shell.composer.suggestionsLabel }).getByRole('button')
        const initialChipCount = await waitForSettledChips(conversationChips)
        for (let index = 0; index < initialChipCount; index += 1) {
          await expectCompleteTabIndicator(page, conversationChips.nth(index), `initial conversation composer chip ${index}`)
        }
        const controls = composer.locator('button:visible:not(:disabled)')
        for (let index = 0; index < await controls.count(); index += 1) {
          await expectCompleteTabIndicator(page, controls.nth(index), `initial conversation composer control ${index}`)
        }
        const final = chatStreamEventSchema.parse({ type: 'final', response: { aiMessage: 'Ready', actions: [] } })
        await page.route(`${LAYOUT_ORIGIN}${API.chat.stream}`, (route) => route.fulfill({ contentType: 'text/event-stream', body: `data: ${JSON.stringify(final)}\n\n` }))
        await field.fill('Review my habits')
        await conversation.getByRole('button', { name: messages.shell.composer.send, exact: true }).click()
        await expect(composer).toHaveAttribute('data-state', 'idle')
        await expect(conversationChips).toHaveCount(0)
        for (let index = 0; index < await controls.count(); index += 1) {
          await expectCompleteTabIndicator(page, controls.nth(index), `conversation composer control ${index}`)
        }
      })
    })
  }
}
