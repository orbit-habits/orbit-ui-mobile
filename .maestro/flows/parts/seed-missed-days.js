// Gives the signed-out test account two daily habits, Walk and Read, that started 3 days ago and were missed since, and a log of Read yesterday. With SCENE `skipped-day` it gives a daily habit Walk that started 4 days ago, with a log 4, 3 and 1 days ago and a streak goal of 7 days, and the flow skips the day 2 days ago. API, EMAIL and CODE come from `factory/app.mjs`.
const headers = { 'Content-Type': 'application/json' }
const call = (path, body, token) => http.post(`${API}/api/${path}`, {
  headers: token ? { ...headers, Authorization: `Bearer ${token}` } : headers,
  body: JSON.stringify(body),
})
// The API lets a few sign-ins through each minute (429), and it answers 409 when the other phone signs in at the same moment. Maestro has no sleep, so this waits and calls again.
const send = (path, body, token) => {
  const until = Date.now() + 90000
  let response = call(path, body, token)
  while ((response.status === 429 || response.status === 409) && Date.now() < until) {
    const pause = Date.now() + 5000
    while (Date.now() < pause) { /* waiting */ }
    response = call(path, body, token)
  }
  if (response.status >= 300) throw new Error(`Could not call ${path}: ${response.status} ${response.body}`)
  return response
}
send('auth/send-code', { email: EMAIL, language: 'en' })
const { token } = json(send('auth/verify-code', { email: EMAIL, code: CODE, language: 'en' }).body)
const zone = http.put(`${API}/api/profile/timezone`, {
  headers: { ...headers, Authorization: `Bearer ${token}` },
  body: JSON.stringify({ timeZone: Intl.DateTimeFormat().resolvedOptions().timeZone }),
})
if (zone.status >= 300) throw new Error(`Could not set the time zone: ${zone.status} ${zone.body}`)
const two = (n) => String(n).padStart(2, '0')
const dayOf = (offset) => {
  const date = new Date()
  date.setDate(date.getDate() + offset)
  return `${date.getFullYear()}-${two(date.getMonth() + 1)}-${two(date.getDate())}`
}
if (typeof SCENE !== 'undefined' && SCENE === 'skipped-day') {
  const walk = json(send('habits', { title: 'Walk', frequencyUnit: 'Day', frequencyQuantity: 1, dueDate: dayOf(-4) }, token).body)
  for (const offset of [-4, -3, -1]) send(`habits/${walk.id}/log`, { date: dayOf(offset) }, token)
  send('goals', { title: 'Walk a week', targetValue: 7, unit: 'days', type: 'Streak', habitIds: [walk.id] }, token)
} else {
  send('habits', { title: 'Walk', frequencyUnit: 'Day', frequencyQuantity: 1, dueDate: dayOf(-3) }, token)
  const read = json(send('habits', { title: 'Read', frequencyUnit: 'Day', frequencyQuantity: 1, dueDate: dayOf(-3) }, token).body)
  send(`habits/${read.id}/log`, { date: dayOf(-1) }, token)
}
output.missedDay = dayOf(-2)
