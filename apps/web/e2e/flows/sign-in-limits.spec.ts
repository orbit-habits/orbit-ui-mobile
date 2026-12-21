import { expect, test } from './support'

test.use({ person: 'signed-out' })

const signInLimit = 10

test('a test account signs in more than ten times in a minute and no sign-in gets a 429', async ({ playwright, baseURL }, { parallelIndex }) => {
  const email = `web${parallelIndex}@orbit.test`
  for (let attempt = 1; attempt <= signInLimit + 3; attempt++) {
    const request = await playwright.request.newContext({ baseURL })
    const sent = await request.post('/api/auth/send-code', { data: { email, language: 'en' } })
    expect(sent.status(), `send-code ${attempt}`).toBe(200)
    const verified = await request.post('/api/auth/verify-code', { data: { email, code: '424242', language: 'en' } })
    expect(verified.status(), `verify-code ${attempt}`).toBe(200)
    await request.dispose()
  }
})

test('an address that is not a test account still gets a 429 on the 11th send-code in a minute', async ({ request }, { parallelIndex }) => {
  const email = `someone-${parallelIndex}-${Date.now()}@example.com`
  const statuses: number[] = []
  for (let attempt = 1; attempt <= signInLimit + 1; attempt++) {
    statuses.push((await request.post('/api/auth/send-code', { data: { email, language: 'en' } })).status())
  }
  expect(statuses.slice(0, signInLimit)).not.toContain(429)
  expect(statuses[signInLimit]).toBe(429)
})
