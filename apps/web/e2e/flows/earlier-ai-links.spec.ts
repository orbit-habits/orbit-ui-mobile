import en from '@orbit/shared/i18n/en.json'
import { EARLIER_LINKS } from '@orbit/shared/chat'
import { expect, openConversation, test } from './support'

test.use({ viewport: { width: 360, height: 640 } })

test('a stored link with the previous name of the AI opens where an unknown link opens, and the conversation entry still opens Orbit', async ({ page }) => {
  expect((await page.request.put('/api/calendar/dismiss')).ok()).toBe(true)
  const conversation = page.getByRole('dialog', { name: 'Orbit', exact: true })

  await page.goto(EARLIER_LINKS.profilePage)
  await expect(page.getByRole('heading', { level: 1, name: en.notFoundPage.title })).toBeVisible()
  await expect(page).toHaveURL(new RegExp(`${EARLIER_LINKS.profilePage}$`))

  await page.goto(`/profile${EARLIER_LINKS.profileAnchor}`)
  await expect(page.getByRole('heading', { level: 1, name: en.nav.profile, exact: true })).toBeVisible()
  await expect(page).toHaveURL(new RegExp(`/profile${EARLIER_LINKS.profileAnchor}$`))

  await page.goto(`/?${EARLIER_LINKS.conversationParameter}=open`)
  await expect(page.getByRole('heading', { level: 1, name: en.nav.today, exact: true })).toBeVisible()
  await expect(conversation).toHaveCount(0)

  await page.goto('/?orbit=open')
  await expect(conversation).toBeVisible()
  await page.goto('/profile/ai')
  await expect(page.getByRole('heading', { level: 1, name: en.nav.ai, exact: true })).toBeVisible()
  await page.goto('/')
  await openConversation(page)
})
