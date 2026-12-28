import { expect, test as base, type APIRequestContext, type BrowserContext, type Locator, type Page } from '@playwright/test'
import en from '@orbit/shared/i18n/en.json'
import ptBR from '@orbit/shared/i18n/pt-BR.json'

type Person = 'free' | 'pro' | 'new' | 'signed-out'
type Language = 'en' | 'pt-BR'

const SIGN_IN_WAITS = 3

// WHY: the API lets one address make 30 auth calls a minute, so a busy run waits for the time that Retry-After names. https://developer.mozilla.org/en-US/docs/Web/HTTP/Reference/Headers/Retry-After
async function send(request: APIRequestContext, method: 'post' | 'put', path: string, data?: object) {
  for (let waits = 0; ; waits += 1) {
    const response = await request[method](`/api/${path}`, { data })
    if (response.status() !== 429 || waits === SIGN_IN_WAITS) {
      expect(response.ok(), `${method} ${path}: ${response.status()}`).toBe(true)
      return response
    }
    const seconds = Number(response.headers()['retry-after'])
    await new Promise((resolve) => setTimeout(resolve, (Number.isFinite(seconds) && seconds > 0 ? Math.min(seconds, 60) : 5) * 1000 + 250))
  }
}

type Cookies = Awaited<ReturnType<BrowserContext['cookies']>>

const workerSessions = new Map<string, Cookies>()

// WHY: The API takes 30 sign-in calls a minute from one address, so a sign-in for each test ends in 429, https://github.com/orbit-habits/orbit-api/blob/main/src/Orbit.Infrastructure/Services/DistributedRateLimitService.cs
async function signIn(context: BrowserContext, email: string, language: Language) {
  const kept = workerSessions.get(email)
  if (kept) return context.addCookies(kept)
  await send(context.request, 'post', 'auth/send-code', { email, language })
  await send(context.request, 'post', 'auth/verify-code', { email, code: '424242', language })
  workerSessions.set(email, await context.cookies())
}

export const WORDS = { en, 'pt-BR': ptBR }

/**
 * What a person does on Today, by the names that a person perceives. The day is a dial: the habit in front shows its check, then Skip, Reschedule and More.
 * When the last habit is done, a moment screen replaces the dial, and a celebration with a Close button covers it for a while.
 */
export function todayOf(page: Page, language: Language) {
  const words = WORDS[language]
  const checkNamed = (action: string, title: string) => page.getByRole('button', { name: new RegExp(`^(?:[^:]+, )?${escaped(action)}: ${escaped(title)}$`) })
  return {
    words,
    log: (title: string) => checkNamed(words.habits.logHabit, title),
    unlog: (title: string) => checkNamed(words.habits.actions.unlog, title),
    doneMoment: () => page.getByRole('heading', { level: 2, name: words.today.done.title.replace('|', ' ') }),
    async closeCelebrations(last = words.pro.party.day.replace('|', ' ')) {
      const close = page.getByRole('button', { name: words.celebration.close, exact: true })
      const final = page.getByRole('heading', { name: last, exact: true })
      const end = Date.now() + 30_000
      let finalSeen = false
      while (Date.now() < end) {
        finalSeen ||= await final.isVisible()
        if (await close.first().isVisible()) await close.first().click({ timeout: 3000 }).catch(() => null)
        else if (finalSeen) break
        await page.waitForTimeout(250)
      }
      // WHY: a level that the log reaches can open the invitation prompt after the last celebration. https://playwright.dev/docs/api/class-locator#locator-wait-for
      const later = page.getByRole('button', { name: words.referral.prompt.later, exact: true })
      if (await later.waitFor({ timeout: 2500 }).then(() => true, () => false)) {
        // WHY: the referral handler of expectAppNavigation can press the same button first, and the click then waits for a button that is gone: https://playwright.dev/docs/api/class-page#page-add-locator-handler
        await later.click({ timeout: 3000 }).catch(() => null)
        await expect(later).toHaveCount(0)
      }
      await expect(close).toHaveCount(0)
    },
    async seeDay() {
      await this.closeCelebrations()
      await page.getByRole('button', { name: words.today.return.seeDay, exact: true }).click()
    },
    async selectAll() {
      await page.getByRole('button', { name: words.habits.listOptions, exact: true }).click()
      await page.getByRole('menuitem', { name: words.common.select, exact: true }).click()
      await page.getByRole('button', { name: words.common.selectAll, exact: true }).click()
    },
    async bringToFront(title: string) {
      const escaped = title.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')
      await page.getByRole('list', { name: words.habits.sectionLabel, exact: true }).getByRole('button', { name: new RegExp(`^${escaped}(,|$)`) }).dispatchEvent('click')
      await expect(page.getByRole('status').filter({ hasText: words.today.dial.inFront.replace('{name}', title) })).toBeAttached()
    },
    async openOptions() {
      await page.getByRole('button', { name: words.habits.actions.more, exact: true }).click()
    },
  }
}

/**
 * `page` opens as one person with no data. Choose the person and the language of a file with `test.use`.
 * `new` is a person who did not finish the first steps. Each parallel worker has its own accounts.
 * The account reset keeps the preferences of the person, so the fixture puts back each one that a flow can change.
 */
export const test = base.extend<{ person: Person; language: Language; today: ReturnType<typeof todayOf> }>({
  today: async ({ page, language }, provide) => provide(todayOf(page, language)),
  person: ['free', { option: true }],
  language: ['en', { option: true }],
  locale: async ({ language }, provide) => provide(language),
  page: [async ({ page, person, language }, provide, { parallelIndex }) => {
    if (person !== 'signed-out') {
      const email = `web${parallelIndex}${person === 'pro' ? '-pro' : ''}@orbit.test`
      await signIn(page.context(), email, language)
      await send(page.request, 'post', 'profile/reset')
      await send(page.request, 'put', 'profile/language', { language })
      await send(page.request, 'put', 'profile/mascot-motion', { enabled: true })
      await send(page.request, 'put', 'profile/timezone', { timeZone: Intl.DateTimeFormat().resolvedOptions().timeZone })
      if (person !== 'new') {
        for (const step of ['onboarding', 'tour', 'import-prompt/dismiss']) await send(page.request, 'put', `profile/${step}`)
        await send(page.request, 'put', 'profile/marketing-consent', { enabled: false })
      }
      const { userId } = (await (await page.request.get('/api/auth/session')).json()) as { userId: string }
      await page.addInitScript((id) => {
        localStorage.setItem(`orbit_trial_expired_seen:${id}`, '1')
        localStorage.setItem(`orbit_tour_sections:v1:${id}`, JSON.stringify({ habits: true, goals: true, chat: true, calendar: true, profile: true }))
      }, userId)
    }
    await provide(page)
  }, { scope: 'test', timeout: 240_000 }],
})

const escaped = (text: string) => text.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')

/**
 * Answers what the create flow still asks, as a person does: accepts a proposal with Continue, picks "no reminder",
 * "no time" or "every day" when it is asked, and stops at the button that saves.
 */
export async function finishCreate(page: Page, words: typeof en, submitName: string) {
  const submit = page.getByRole('button', { name: submitName, exact: true })
  const noReminder = page.getByRole('checkbox', { name: words.habits.flow.reminder.no, exact: true })
  const next = page.getByRole('button', { name: words.habits.flow.continue, exact: true })
  const noTime = page.getByRole('radio', { name: new RegExp(`^${escaped(words.habits.flow.time.none)}`) })
  const everyDay = page.getByRole('radio', { name: new RegExp(`^${escaped(words.habits.flow.when.everyDay)}`) })
  for (let turn = 0; turn < 8; turn += 1) {
    await expect(submit.or(noReminder).or(next).or(noTime).or(everyDay).first()).toBeVisible({ timeout: 30_000 })
    if (await submit.isVisible()) return
    if (await noReminder.isVisible()) {
      if (await noReminder.isChecked()) await next.click()
      else await noReminder.click()
    } else if (await next.isVisible()) await next.click()
    else if (await noTime.isVisible()) await noTime.click()
    else await everyDay.click()
  }
  await expect(submit).toBeVisible()
}

/** Each word of the sentence stands whole inside the window and inside the box of the sentence, where a person sees it without a scroll. It measures the letters, because a word has a tap area larger than its line. */
export async function expectWholeSentenceSeen(page: Page, sentenceBox: Locator) {
  const window = page.viewportSize()!
  const { box, words } = await sentenceBox.evaluate((mid) => ({
    box: mid.getBoundingClientRect().toJSON() as DOMRect,
    words: [...mid.querySelectorAll('[data-sentence-word]')].map((word) => {
      const letters = document.createRange()
      letters.selectNodeContents(word)
      const rect = letters.getBoundingClientRect()
      return { name: word.getAttribute('aria-label')!, top: rect.top, bottom: rect.bottom }
    }),
  }))
  expect(words.length).toBeGreaterThan(0)
  for (const word of words) {
    expect(word.top, `${word.name}: top edge`).toBeGreaterThanOrEqual(Math.max(0, box.top) - 1)
    expect(word.bottom, `${word.name}: bottom edge`).toBeLessThanOrEqual(Math.min(window.height, box.bottom) + 1)
  }
}

/** Opens the conversation with the conversation entry that a person sees on the page, and gives the conversation. */
export async function openConversation(page: Page) {
  await page.getByRole('button', { name: en.shell.conversationEntry.open, exact: true }).filter({ visible: true }).first().click()
  const conversation = page.getByRole('dialog', { name: 'Orbit', exact: true })
  await expect(conversation).toBeVisible()
  return conversation
}

export { expect }
