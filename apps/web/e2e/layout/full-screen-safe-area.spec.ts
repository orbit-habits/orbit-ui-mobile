import { getShellConversationEntry } from './shell-conversation-entry'
import { settleAnimations } from './settle-animations'
import { expect, type Locator } from '@playwright/test'
import { API } from '@orbit/shared/api'
import messages from '@orbit/shared/i18n/en.json'
import { createMockRecap, createMockRetrospectiveMetrics } from '@orbit/shared/__tests__/factories'
import { makeHabitDetail } from '@orbit/shared/test-support/habit-detail-fixtures'
import { habitDetailSchema, habitMetricsSchema } from '@orbit/shared/types/habit'
import { recapResponseSchema } from '@orbit/shared/types/gamification'
import { buildRecapRequestUrl } from '@orbit/shared/utils'
import { test } from './upgrade-fixtures'
import { seedGuidedDeviceFlags } from './layout-test'
import { LAYOUT_ORIGIN } from '../support/env'

test.use({ appLocale: 'en' })

for (const width of [320, 412, 600, 844]) {
  const height = width === 844 ? 390 : 915
  const left = width === 844 ? 44 : 0
  const right = left
  for (const top of width === 844 ? [0] : [0, 24, 48]) {
    const bottom = width === 844 ? 21 : top === 0 ? 0 : 34
    test.describe(`full-screen safe area at ${width}px with top ${top}px`, () => {
      test.use({ viewport: { width, height } })
      test.beforeEach(async ({ page }) => {
        const session = await page.context().newCDPSession(page)
        await session.send('Emulation.setSafeAreaInsetsOverride', { insets: { top, bottom, left, right } })
      })

      async function expectSafeTop(header: Locator) {
        await expect(header).toBeVisible()
        const box = await header.boundingBox()
        expect(box).not.toBeNull()
        expect(box!.y).toBeGreaterThanOrEqual(top)
        expect(box!.x).toBeGreaterThanOrEqual(left)
        expect(box!.x + box!.width).toBeLessThanOrEqual(width - right)
      }

      async function expectCentredBelowInset(control: Locator) {
        await expectSafeTop(control)
        const line = await control.locator('xpath=ancestor::header[1]').boundingBox()
        const box = (await control.boundingBox())!
        expect(line!.y).toBeGreaterThanOrEqual(top)
        expect(Math.abs(box.y + box.height / 2 - (line!.y + line!.height / 2))).toBeLessThanOrEqual(1)
      }

      for (const entry of ['Hoje', 'habit detail'] as const) {
        test(`the conversation from ${entry} reserves one top inset and its bottom composer inset`, async ({ page, context }) => {
          if (entry === 'habit detail') {
            const habit = habitDetailSchema.parse(makeHabitDetail())
            const metrics = habitMetricsSchema.parse({ currentStreak: 1, longestStreak: 1, weeklyCompletionRate: 100, monthlyCompletionRate: 100, totalCompletions: 1, lastCompletedDate: null })
            await context.route(`${LAYOUT_ORIGIN}${API.habits.get(habit.id)}`, (route) => route.fulfill({ json: habit }))
            await context.route(`${LAYOUT_ORIGIN}${API.habits.logs(habit.id)}`, (route) => route.fulfill({ json: [] }))
            await context.route(`${LAYOUT_ORIGIN}${API.habits.metrics(habit.id)}`, (route) => route.fulfill({ json: metrics }))
            await page.goto(`/habits/${habit.id}`)
            await page.getByRole('button', { name: messages.habits.actions.more, exact: true }).click()
            await page.getByRole('menu').getByRole('menuitem', { name: messages.habits.detail.askAstra, exact: true }).click()
          } else {
            await page.goto('/')
            await getShellConversationEntry(page, width, messages).click()
          }
          const conversation = page.locator('[data-shell-conversation="overlay"]')
          await expect(conversation).toBeVisible()
          await page.evaluate(() => document.fonts.ready)
          await conversation.evaluate(settleAnimations)
          const header = conversation.locator('header')
          await expectSafeTop(header)
          const headerBox = await header.boundingBox()
          expect(headerBox!.y).toBe(top)
          await expectSafeTop(conversation.getByRole('button', { name: messages.common.closeConversation }))
          const composer = await conversation.locator('[data-composer-root]').boundingBox()
          expect(composer).not.toBeNull()
          expect(height - composer!.y - composer!.height).toBeGreaterThanOrEqual(bottom)
        })
      }

      test('the onboarding popup keeps its header and actions inside the safe viewport', async ({ page, context }) => {
        await context.clearCookies()
        await context.addCookies([{ name: 'i18n_locale', value: 'en', url: LAYOUT_ORIGIN }])
        await seedGuidedDeviceFlags(page)
        await page.goto('/onboarding')
        const popup = page.locator('[data-onboarding-popup]')
        await expect(popup).toBeVisible()
        await expectSafeTop(popup.getByRole('heading', { level: 1 }).first())
        const geometry = await popup.evaluate((element) => {
          const screen = element.getBoundingClientRect()
          const buttons = Array.from(element.querySelectorAll<HTMLElement>('button, a')).map((control) => control.getBoundingClientRect()).filter((box) => box.width > 0 && box.height > 0)
          return { screenTop: screen.top, screenBottom: screen.bottom, lowest: Math.max(...buttons.map((box) => box.bottom)) }
        })
        expect(geometry.screenTop).toBe(0)
        expect(geometry.screenBottom).toBe(height)
        expect(geometry.lowest).toBeLessThanOrEqual(height - bottom)
      })

      test('the Wrapped player keeps the header below the inset', async ({ page, context }) => {
        await context.route(`${LAYOUT_ORIGIN}${buildRecapRequestUrl('week')}`, (route) => route.fulfill({ json: recapResponseSchema.parse(createMockRecap()) }))
        await page.goto('/wrapped')
        const back = page.getByRole('button', { name: messages.common.backToProfile, exact: true })
        await expectCentredBelowInset(back)
        await page.getByRole('button', { name: messages.wrapped.start, exact: true }).click()
        await expectSafeTop(page.getByRole('dialog', { name: messages.wrapped.title }).locator('header'))
        const header = await page.getByRole('dialog', { name: messages.wrapped.title }).locator('header').boundingBox()
        expect(header!.y).toBe(top)
        await expectSafeTop(page.getByRole('button', { name: messages.wrapped.close }))
        const pager = (await page.getByRole('dialog', { name: messages.wrapped.title }).locator('[data-screen="moment"]').boundingBox())!
        expect(pager.y + pager.height).toBeLessThanOrEqual(height - bottom)
        await page.getByRole('button', { name: messages.wrapped.close, exact: true }).click()
        await page.evaluate(() => window.scrollTo(0, 0))
        await expectCentredBelowInset(back)
      })

      for (const state of ['loading', 'failed', 'empty'] as const) {
        test(`the Wrapped ${state} cover protects Back before Start and after closing the player`, async ({ page, context }) => {
          const readyRecap = recapResponseSchema.parse(createMockRecap())
          const emptyRecap = recapResponseSchema.parse(createMockRecap({
            metrics: createMockRetrospectiveMetrics({ totalCompletions: 0, activeDays: 0 }), goalCompletions: 0,
          }))
          let releaseLoading!: () => void
          const loading = new Promise<void>((resolve) => { releaseLoading = resolve })
          await context.route(`${LAYOUT_ORIGIN}${buildRecapRequestUrl('week')}`, (route) => route.fulfill({ json: readyRecap }))
          await context.route(`${LAYOUT_ORIGIN}${buildRecapRequestUrl('month')}`, async (route) => {
            if (state === 'loading') await loading
            await route.fulfill(state === 'failed' ? { status: 500, json: { message: 'Recap unavailable' } }
              : { json: state === 'empty' ? emptyRecap : readyRecap })
          })
          const coverTimeout = state === 'failed' ? 25000 : undefined
          if (state === 'failed') test.setTimeout(90000)
          try {
            await page.goto('/wrapped?period=month')
            const back = page.getByRole('button', { name: messages.common.backToProfile, exact: true })
            const cover = state === 'loading' ? page.locator('[data-page-skeleton="sun"]')
              : state === 'failed' ? page.getByRole('button', { name: messages.wrapped.retry, exact: true })
                : page.getByRole('heading', { name: messages.pro.wrapped.none.replace('|', ' ') })
            await expect(cover.first()).toBeVisible({ timeout: coverTimeout })
            await expectCentredBelowInset(back)
            await page.goto('/wrapped?period=week')
            await page.getByRole('button', { name: messages.wrapped.start, exact: true }).click()
            expect((await page.getByRole('dialog', { name: messages.wrapped.title }).locator('header').boundingBox())!.y).toBe(top)
            await page.getByRole('button', { name: messages.wrapped.close, exact: true }).click()
            await page.evaluate(() => window.scrollTo(0, 0))
            await expectCentredBelowInset(back)
            await page.goto('/wrapped?period=month')
            await expect(cover.first()).toBeVisible({ timeout: coverTimeout })
            await expectCentredBelowInset(back)
          } finally {
            releaseLoading()
          }
        })
      }

      test('the command palette starts at the larger of its base offset and the inset', async ({ page }) => {
        await page.goto('/')
        await page.keyboard.press('Control+k')
        const palette = page.getByRole('dialog', { name: messages.command.title })
        await expectSafeTop(palette)
        const box = await palette.boundingBox()
        const baseOffset = width >= 640 ? 96 : 16
        expect(box!.y).toBe(Math.max(baseOffset, top))
        expect(box!.y + box!.height).toBeLessThanOrEqual(height - bottom)
        const maximum = await palette.evaluate((element) => Number.parseFloat(getComputedStyle(element).maxHeight))
        expect(maximum).toBe(height - Math.max(baseOffset, top) - Math.max(16, bottom))
      })
    })
  }
}
