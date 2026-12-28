// Gives the signed-out test account its tasks. SEED is `today` (7 loose tasks due today, and the group "Money" with two levels inside)
// or `return` (a last check 5 days ago, 3 late tasks and one daily habit). API, EMAIL and CODE come from `factory/app.mjs`.
const headers = { 'Content-Type': 'application/json' }
const call = (path, body, token) => http.post(`${API}/api/${path}`, {
  headers: token ? { ...headers, Authorization: `Bearer ${token}` } : headers,
  body: JSON.stringify(body),
})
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
const language = typeof LANGUAGE === 'undefined' ? 'en' : LANGUAGE
send('auth/send-code', { email: EMAIL, language })
const { token } = json(send('auth/verify-code', { email: EMAIL, code: CODE, language }).body)
const zone = http.put(`${API}/api/profile/timezone`, {
  headers: { ...headers, Authorization: `Bearer ${token}` },
  body: JSON.stringify({ timeZone: Intl.DateTimeFormat().resolvedOptions().timeZone }),
})
if (zone.status >= 300) throw new Error(`Could not set the time zone: ${zone.status} ${zone.body}`)
const savedLanguage = http.put(`${API}/api/profile/language`, {
  headers: { ...headers, Authorization: `Bearer ${token}` },
  body: JSON.stringify({ language }),
})
if (savedLanguage.status >= 300) throw new Error(`Could not set the language: ${savedLanguage.status} ${savedLanguage.body}`)

const dayAt = (offset) => {
  const day = new Date(Date.now() + offset * 86400000)
  return [day.getFullYear(), day.getMonth() + 1, day.getDate()].map((part) => String(part).padStart(2, '0')).join('-')
}
const add = (path, title, data) => json(send(path, { title, ...data }, token).body).id
const seeds = {
  today: () => {
    const due = { dueDate: dayAt(0) }
    for (const title of ['Pay electricity bill', 'Transfer rent money', 'Check bank statement', 'Buy paint for house', 'Measure bedroom wall', 'Call plumber', 'Call the dentist']) add('habits', title, due)
    const money = add('habits', 'Money', { ...due, emoji: '💰' })
    const card = add(`habits/${money}/sub-habits`, 'Card', due)
    add(`habits/${card}/sub-habits`, 'Check the card bill', due)
  },
  return: () => {
    const last = add('habits', 'Buy a mat', { dueDate: dayAt(-5) })
    send(`habits/${last}/log`, { date: dayAt(-5) }, token)
    for (const title of ['Pay the internet bill', 'Answer the school', 'Buy pet food']) add('habits', title, { dueDate: dayAt(-3) })
    add('habits', 'Drink water', { frequencyUnit: 'Day', frequencyQuantity: 1 })
  },
}
seeds[SEED]()
