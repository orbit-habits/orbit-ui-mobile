import { expect } from '@playwright/test'
import { test } from './layout-test'
import { API } from '@orbit/shared/api'
import en from '@orbit/shared/i18n/en.json'
import ptBr from '@orbit/shared/i18n/pt-BR.json'
import { createMockNotification } from '@orbit/shared/__tests__/factories'
import { notificationsResponseSchema } from '@orbit/shared/types/notification'
import { profileSchema } from '@orbit/shared/types/profile'
import { profileFixture } from '../../test-support/hermetic/mock-api/fixtures/profile'
import { LAYOUT_ORIGIN } from '../support/env'
import { completeInstallOnboarding } from './install-onboarding'
import { setLayoutProfileSession, setLayoutFixtureSession } from './profile-session'

for (const locale of ['pt-BR', 'en'] as const) {
  for (const width of [412, 840, 1100, 1352]) {
    for (const populated of [true, false]) {
      test(`Avisos ${populated ? 'rows' : 'empty state'} share the content edge at ${width}px in ${locale}`, async ({ page, context }) => {
        const words = locale === 'en' ? en : ptBr
        await page.setViewportSize({ width, height: 915 })
        await completeInstallOnboarding(page)
        await context.addCookies([{ name: 'i18n_locale', value: locale, url: LAYOUT_ORIGIN }])
        const profile = profileSchema.parse({ ...profileFixture, language: locale })
        await setLayoutProfileSession(context, profile)
        await setLayoutFixtureSession(context, [{ path: API.profile.get, body: profile }])
        const items = populated ? [0, 1, 2].map((index) => createMockNotification({ id: `avisos-edge-${index}`, title: `Alert ${index}`, url: '/progress' })) : []
        await setLayoutFixtureSession(context, [{ path: API.notifications.list, body: notificationsResponseSchema.parse({ items, unreadCount: items.length }) }])
        await page.goto('/notifications')
        const title = page.getByRole('heading', { level: 1 })
        await expect(title).toBeVisible()
        const list = page.getByRole('list', { name: words.notifications.title })
        if (populated) {
          await expect(list.getByRole('listitem')).toHaveCount(3)
          await expect(list.getByRole('listitem').first()).toContainText(items[0]!.title)
        } else {
          await expect(page.getByText(words.notifications.empty, { exact: true })).toBeVisible()
        }
        await page.evaluate(() => document.fonts.ready)
        const edge = await title.evaluate((element) => {
          const scroller = element.closest<HTMLElement>('[data-shell-scroller]')!
          return { left: element.getBoundingClientRect().left, scrollerLeft: scroller.getBoundingClientRect().left, scrollerRight: scroller.getBoundingClientRect().left + scroller.clientWidth }
        })
        const blocks = populated
          ? [list.getByRole('listitem').first(), list.getByRole('listitem').last()]
          : [page.getByText(words.notifications.empty, { exact: true })]
        for (const block of blocks) {
          const bounds = await block.evaluate((element) => { const rectangle = element.getBoundingClientRect(); return { left: rectangle.left, right: rectangle.right } })
          expect(Math.abs(bounds.left - edge.left), 'the row and the large title start on one edge').toBeLessThanOrEqual(0.5)
          expect(edge.scrollerRight - bounds.right, 'the block ends inside the page with a margin').toBeGreaterThanOrEqual(16 - 0.5)
          expect(bounds.left - edge.scrollerLeft, 'the block starts inside the page with a margin').toBeGreaterThanOrEqual(16 - 0.5)
        }
      })
    }
  }
}
