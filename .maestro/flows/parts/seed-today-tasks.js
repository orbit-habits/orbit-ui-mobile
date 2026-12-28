// Gives the signed-out test account 7 loose one-time tasks due today and the group "Money" with two levels inside. API, EMAIL and CODE come from `factory/app.mjs`.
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

const now = new Date()
const dueDate = [now.getFullYear(), now.getMonth() + 1, now.getDate()].map((part) => String(part).padStart(2, '0')).join('-')
const titles = [
  'Pay electricity bill',
  'Transfer rent money',
  'Check bank statement',
  'Buy paint for house',
  'Measure bedroom wall',
  'Call plumber',
  'Call the dentist',
]
for (let i = 0; i < titles.length; i += 1) {
  send('habits', { title: titles[i], dueDate }, token)
}
const money = json(send('habits', { title: 'Money', emoji: '💰', dueDate }, token).body).id
const card = json(send(`habits/${money}/sub-habits`, { title: 'Card', dueDate }, token).body).id
send(`habits/${card}/sub-habits`, { title: 'Check the card bill', dueDate }, token)
