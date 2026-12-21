import { expect, test as base, type APIRequestContext } from '@playwright/test'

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

/**
 * `page` opens as one person with no data. Choose the person and the language of a file with `test.use`.
 * `new` is a person who did not finish the first steps. Each parallel worker has its own accounts.
 */
export const test = base.extend<{ person: Person; language: Language }>({
  person: ['free', { option: true }],
  language: ['en', { option: true }],
  locale: async ({ language }, provide) => provide(language),
  page: [async ({ page, person, language }, provide, { parallelIndex }) => {
    if (person !== 'signed-out') {
      const email = `web${parallelIndex}${person === 'pro' ? '-pro' : ''}@orbit.test`
      await send(page.request, 'post', 'auth/send-code', { email, language })
      await send(page.request, 'post', 'auth/verify-code', { email, code: '424242', language })
      await send(page.request, 'post', 'profile/reset')
      await send(page.request, 'put', 'profile/language', { language })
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

export { expect }
