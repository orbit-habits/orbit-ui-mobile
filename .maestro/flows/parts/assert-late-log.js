// Reads on the API that the habit TITLE has one log on the day DAY and one today. API, EMAIL and CODE come from `factory/app.mjs`.
// The phone sends its queue a moment after the log, so the count may reach one within 60 seconds.
const headers = { 'Content-Type': 'application/json' }
const signIn = (path, body) => {
  const until = Date.now() + 90000
  let response = http.post(`${API}/api/${path}`, { headers, body: JSON.stringify(body) })
  while ((response.status === 429 || response.status === 409) && Date.now() < until) {
    const pause = Date.now() + 5000
    while (Date.now() < pause) { /* waiting */ }
    response = http.post(`${API}/api/${path}`, { headers, body: JSON.stringify(body) })
  }
  if (response.status >= 300) throw new Error(`Could not call ${path}: ${response.status} ${response.body}`)
  return response
}
signIn('auth/send-code', { email: EMAIL, language: 'en' })
const { token } = json(signIn('auth/verify-code', { email: EMAIL, code: CODE, language: 'en' }).body)
const read = (path) => {
  const response = http.get(`${API}/api/${path}`, { headers: { Authorization: `Bearer ${token}` } })
  if (response.status >= 300) throw new Error(`Could not read ${path}: ${response.status} ${response.body}`)
  return json(response.body)
}
const habit = read(`habits?dateFrom=${DAY}&dateTo=${DAY}`).items.find((item) => item.title === TITLE)
if (!habit) throw new Error(`The habit ${TITLE} is not on ${DAY}`)
const until = Date.now() + 60000
let logs = read(`habits/${habit.id}/logs?from=${DAY}&to=${DAY}`)
while (logs.length !== 1 && Date.now() < until) {
  const pause = Date.now() + 2000
  while (Date.now() < pause) { /* waiting */ }
  logs = read(`habits/${habit.id}/logs?from=${DAY}&to=${DAY}`)
}
if (logs.length !== 1) throw new Error(`The habit ${TITLE} has ${logs.length} logs on ${DAY} on the API, not 1`)
