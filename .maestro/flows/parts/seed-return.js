// Gives the signed-out test account a last check of 5 days ago, 3 late tasks and one daily habit. API, EMAIL and CODE come from `factory/app.mjs`.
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
const last = json(send('habits', { title: 'Buy a mat', dueDate: dayAt(-5) }, token).body).id
send(`habits/${last}/log`, { date: dayAt(-5) }, token)
for (const title of ['Pay the internet bill', 'Answer the school', 'Buy pet food']) send('habits', { title, dueDate: dayAt(-3) }, token)
send('habits', { title: 'Drink water', frequencyUnit: 'Day', frequencyQuantity: 1 }, token)
