// Ticket 3195: reads the habits of the account from the API. With STEP "before" it keeps the ids that exist, so the check after the save reads only the new habit:
// a monthly habit on day 30 named "pagar conta" or "pay the bill", with no number in the name. API, EMAIL and CODE come from `factory/app.mjs`.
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
const response = http.get(`${API}/api/habits?pageSize=200`, { headers: { Authorization: `Bearer ${token}` } })
if (response.status >= 300) throw new Error(`Could not read the habits: ${response.status} ${response.body}`)
const items = json(response.body).items
if (STEP === 'before') {
  output.knownHabits = items.map((item) => item.id).join(',')
} else {
  const known = (output.knownHabits || '').split(',')
  const fresh = items.filter((item) => !known.includes(item.id))
  if (fresh.length !== 1) throw new Error(`Expected one new habit, found ${fresh.length}: ${fresh.map((item) => item.title).join(' | ')}`)
  const habit = fresh[0]
  // The simulator keyboard can type a stray letter before the first word.
  if (!/^\S?(pagar conta|pay the bill)$/i.test(habit.title)) throw new Error(`The name is "${habit.title}"`)
  if (habit.frequencyUnit !== 'Month') throw new Error(`The habit repeats each ${habit.frequencyUnit}, not each month`)
  if ((habit.monthDays || []).join(',') !== '30') throw new Error(`The habit repeats on the days ${(habit.monthDays || []).join(',')}, not on day 30`)
}
