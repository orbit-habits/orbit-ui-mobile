// Reads on the API how many logs the habit TITLE has today, and fails unless it is LOGS. API, EMAIL and CODE come from `factory/app.mjs`.
// The phone sends its queue a moment after the connection returns, so the count may reach LOGS within 60 seconds.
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
const two = (n) => String(n).padStart(2, '0')
const now = new Date()
const today = `${now.getFullYear()}-${two(now.getMonth() + 1)}-${two(now.getDate())}`
const habit = read(`habits?dateFrom=${today}&dateTo=${today}`).items.find((item) => item.title === TITLE)
if (!habit) throw new Error(`The habit ${TITLE} is not due today`)
const until = Date.now() + 60000
let logs = read(`habits/${habit.id}/logs?from=${today}&to=${today}`)
while (logs.length !== Number(LOGS) && Date.now() < until) {
  const pause = Date.now() + 2000
  while (Date.now() < pause) { /* waiting */ }
  logs = read(`habits/${habit.id}/logs?from=${today}&to=${today}`)
}
if (logs.length !== Number(LOGS)) throw new Error(`The habit ${TITLE} has ${logs.length} logs today on the API, not ${LOGS}`)
