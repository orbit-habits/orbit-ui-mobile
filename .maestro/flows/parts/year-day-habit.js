// Ticket 3221: reads the habits of the account from the API. With STEP "before" it keeps the ids that exist, so the check after the save reads only the new habit:
// a habit once a year, named "pagar IPVA" or "renew the car tax", that starts on the next 30 January. API, EMAIL and CODE come from `factory/app.mjs`.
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
  if (!/^\S?(pagar IPVA|renew the car tax)$/i.test(habit.title)) throw new Error(`The name is "${habit.title}"`)
  if (habit.frequencyUnit !== 'Year' || habit.frequencyQuantity !== 1) throw new Error(`The habit repeats every ${habit.frequencyQuantity} ${habit.frequencyUnit}, not every year`)
  const now = new Date()
  const today = `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, '0')}-${String(now.getDate()).padStart(2, '0')}`
  const thisYear = `${now.getFullYear()}-01-30`
  const next = thisYear >= today ? thisYear : `${now.getFullYear() + 1}-01-30`
  if (String(habit.dueDate).slice(0, 10) !== next) throw new Error(`The habit starts on ${habit.dueDate}, not on ${next}`)
}
