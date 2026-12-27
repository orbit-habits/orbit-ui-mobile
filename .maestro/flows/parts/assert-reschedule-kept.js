// Reads the record of the habit that Reschedule moved: it keeps its daily repeat, it is skipped today, and it is due tomorrow and the day after.
// MOVED is "true" after the move and "false" after its undo. API, EMAIL and CODE come from `factory/app.mjs`, and output.habitId from seed-reschedule-habit.js.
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
const day = (offset) => {
  const now = new Date()
  const date = new Date(now.getFullYear(), now.getMonth(), now.getDate() + offset, 12)
  return `${date.getFullYear()}-${two(date.getMonth() + 1)}-${two(date.getDate())}`
}
const record = read(`habits/${output.habitId}`)
if (record.frequencyUnit !== 'Day' || record.frequencyQuantity !== 1) throw new Error(`The habit lost its repeat: ${record.frequencyUnit} ${record.frequencyQuantity}`)
const on = (date) => read(`habits?dateFrom=${date}&dateTo=${date}`).items.find((item) => item.id === output.habitId)
const todayItem = on(day(0))
const moved = MOVED === 'true'
if (moved && todayItem && !todayItem.isSkippedOnDate) throw new Error('The habit is still open today after the move')
if (!moved && (!todayItem || todayItem.isSkippedOnDate)) throw new Error('The undo did not bring the habit back to today')
for (const offset of [1, 2]) if (!on(day(offset))) throw new Error(`The habit is not due on ${day(offset)}`)
