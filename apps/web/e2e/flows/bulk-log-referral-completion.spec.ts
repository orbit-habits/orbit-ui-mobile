import { execFileSync } from 'node:child_process'
import { randomUUID } from 'node:crypto'
import type { APIRequestContext } from '@playwright/test'
import en from '@orbit/shared/i18n/en.json'
import ptBR from '@orbit/shared/i18n/pt-BR.json'
import { expect, test } from './support'

const DAY_MS = 86_400_000
const slot = process.env.ORBIT_SLOT ?? String(Number(new URL(process.env.FLOW_BASE_URL ?? 'http://localhost:3100').port) - 3100)
const database = `orbit_factory_${Number(slot)}`
const psql = (statement: string) =>
  // eslint-disable-next-line sonarjs/no-os-command-from-path -- docker is the only way into the database of the flow
  execFileSync('docker', ['exec', 'orbit-factory-postgres', 'psql', '-U', 'postgres', '-d', database, '-v', 'ON_ERROR_STOP=1', '-tAc', statement], { encoding: 'utf8' })
const quote = (value: string) => `'${value.replaceAll("'", "''")}'`
const dayIn = (timeZone: string, daysAgo: number) =>
  new Intl.DateTimeFormat('en-CA', { timeZone }).format(new Date(Date.now() - daysAgo * DAY_MS))

type ReferralDashboard = {
  code: string
  stats: {
    successfulReferrals: number
    pendingReferrals: number
  }
}

async function signInReferrer(request: APIRequestContext, email: string, language: 'en' | 'pt-BR') {
  for (let waits = 0; ; waits += 1) {
    const sent = await request.post('/api/auth/send-code', { data: { email, language } })
    if (sent.status() !== 429 || waits === 3) {
      expect(sent.ok()).toBe(true)
      break
    }
    const seconds = Number(sent.headers()['retry-after'])
    await new Promise((resolve) => setTimeout(resolve, (Number.isFinite(seconds) && seconds > 0 ? Math.min(seconds, 60) : 5) * 1000 + 250))
  }
  const verified = await request.post('/api/auth/verify-code', { data: { email, code: '424242', language } })
  expect(verified.ok()).toBe(true)
  const { userId } = (await (await request.get('/api/auth/session')).json()) as { userId: string }
  const dashboard = (await (await request.get('/api/referrals/dashboard')).json()) as ReferralDashboard
  return { referrerId: userId, code: dashboard.code }
}

type ReferredAccount = { createdAtUtc: string; trialEndsAt: string }

function readReferredAccount(referredId: string): ReferredAccount {
  const [createdAtUtc = '', trialEndsAt = ''] = psql(`SELECT "CreatedAtUtc", COALESCE("TrialEndsAt"::text, '') FROM "Users" WHERE "Id" = ${quote(referredId)};`).trim().split('|')
  return { createdAtUtc, trialEndsAt }
}

function seedPendingReferral(referrerId: string, referredId: string) {
  psql(`
    DELETE FROM "Referrals" WHERE "ReferredUserId" = ${quote(referredId)} OR "ReferrerId" = ${quote(referrerId)};
    UPDATE "Users"
      SET "CreatedAtUtc" = now() - interval '3 days',
          "ReferredByUserId" = ${quote(referrerId)},
          "TrialEndsAt" = NULL,
          "BonusProExpiresAtUtc" = NULL
      WHERE "Id" = ${quote(referredId)};
    INSERT INTO "Referrals" ("Id", "ReferrerId", "ReferredUserId", "Status", "CreatedAtUtc", "ReferrerReward", "ReferredReward")
      VALUES (${quote(randomUUID())}, ${quote(referrerId)}, ${quote(referredId)}, 0, now() - interval '3 days', 0, 0);
  `)
}

function clearReferralState(referrerId: string, referredId: string, account: ReferredAccount) {
  psql(`
    DELETE FROM "Referrals" WHERE "ReferredUserId" = ${quote(referredId)} OR "ReferrerId" = ${quote(referrerId)};
    UPDATE "Users"
      SET "ReferredByUserId" = NULL,
          "BonusProExpiresAtUtc" = NULL
      WHERE "Id" IN (${quote(referredId)}, ${quote(referrerId)});
    UPDATE "Users"
      SET "CreatedAtUtc" = ${quote(account.createdAtUtc)}::timestamptz,
          "TrialEndsAt" = ${account.trialEndsAt ? `${quote(account.trialEndsAt)}::timestamptz` : 'NULL'}
      WHERE "Id" = ${quote(referredId)};
  `)
}

for (const [language, text] of [['en', en], ['pt-BR', ptBR]] as const) {
  test.describe(language, () => {
    test.use({ person: 'free', language, viewport: { width: 360, height: 640 } })

    test('bulk logging habits on the third qualifying day completes a pending referral', async ({ page, today, playwright, baseURL }, { parallelIndex }) => {
      test.setTimeout(120_000)
      const referrerRequest = await playwright.request.newContext({ baseURL })
      const { referrerId, code } = await signInReferrer(referrerRequest, `web${parallelIndex}-pro@orbit.test`, language)
      const { userId: referredId } = (await (await page.request.get('/api/auth/session')).json()) as { userId: string }

      const guestContext = await page.context().browser()!.newContext({ baseURL, locale: language, viewport: { width: 360, height: 640 } })
      try {
        const guestPage = await guestContext.newPage()
        const pagesSeen: string[] = []
        guestPage.on('framenavigated', (frame) => { if (frame === guestPage.mainFrame()) pagesSeen.push(new URL(frame.url()).pathname) })
        await guestPage.goto(`/r/${code}`)
        await expect(guestPage).toHaveURL((url) => url.pathname === '/onboarding' && url.searchParams.get('ref') === code)
        await expect(guestPage.getByRole('heading', { level: 1, name: text.referral.loginTitle, exact: true })).toBeVisible()
        expect(pagesSeen).not.toContain('/login')
      } finally {
        await guestContext.close()
      }

      const account = readReferredAccount(referredId)
      try {
        seedPendingReferral(referrerId, referredId)
        expect((await page.request.put('/api/calendar/dismiss')).ok()).toBe(true)

        const timeZone = Intl.DateTimeFormat().resolvedOptions().timeZone
        const twoDaysAgo = dayIn(timeZone, 2)
        const yesterday = dayIn(timeZone, 1)
        const labels = text.onboarding.flow.what.starterLabels

        const firstCreated = await page.request.post('/api/habits', {
          data: { title: labels.water, frequencyUnit: 'Day', frequencyQuantity: 1, dueDate: twoDaysAgo },
        })
        expect(firstCreated.ok()).toBe(true)
        const { id: firstHabitId } = (await firstCreated.json()) as { id: string }

        const secondCreated = await page.request.post('/api/habits', {
          data: { title: labels.read, frequencyUnit: 'Day', frequencyQuantity: 1, dueDate: twoDaysAgo },
        })
        expect(secondCreated.ok()).toBe(true)

        for (const earlierDate of [twoDaysAgo, yesterday]) {
          const loggedEarlier = await page.request.post(`/api/habits/${firstHabitId}/log`, { data: { date: earlierDate } })
          expect(loggedEarlier.ok()).toBe(true)
        }

        const beforeThirdDay = (await (await referrerRequest.get('/api/referrals/dashboard')).json()) as ReferralDashboard
        expect(beforeThirdDay.stats.successfulReferrals).toBe(0)
        expect(beforeThirdDay.stats.pendingReferrals).toBe(1)

        await page.goto('/profile')
        const plan = page.getByTestId('profile-usage').getByRole('link')
        await expect(plan).toHaveAccessibleName(new RegExp(`${text.profile.allowance.seePro}$`))

        await page.getByRole('navigation', { name: text.nav.mainNavigation, exact: true }).getByRole('link', { name: text.nav.today, exact: true }).click()
        await expect(today.log(text.onboarding.flow.what.starterLabels.read)).toBeVisible()
        await today.selectAll()

        // WHY: the web sends a change to its API route, https://github.com/orbit-habits/orbit-tickets/issues/3167
        const bulkLogged = page.waitForResponse((response) => {
          const request = response.request()
          return request.method() === 'POST' && new URL(request.url()).pathname === '/api/habits/bulk/log' && (request.postData() ?? '').includes(firstHabitId)
        })
        await page.getByRole('button', { name: text.habits.bulkBar.log, exact: true }).click()
        expect((await bulkLogged).ok()).toBe(true)

        await page.goto('/profile')
        await expect(plan).toHaveAccessibleName(new RegExp(`${text.profile.allowance.manageSubscription}$`))

        const afterThirdDay = (await (await referrerRequest.get('/api/referrals/dashboard')).json()) as ReferralDashboard
        expect(afterThirdDay.stats.successfulReferrals).toBe(1)
        expect(afterThirdDay.stats.pendingReferrals).toBe(0)
      } finally {
        clearReferralState(referrerId, referredId, account)
        await referrerRequest.dispose()
      }
    })
  })
}
