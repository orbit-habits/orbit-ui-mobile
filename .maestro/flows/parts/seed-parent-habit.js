// Gives the signed-out test account the habit PARENT with the sub-habit CHILD, and the habit PLAIN with none, all due today. With INNER set, CHILD holds the sub-habit INNER, and PARENT also holds OTHER. API, EMAIL and CODE come from `factory/app.mjs`.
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
const language = typeof LANGUAGE === 'undefined' ? 'pt-BR' : LANGUAGE
send('auth/send-code', { email: EMAIL, language })
const { token } = json(send('auth/verify-code', { email: EMAIL, code: CODE, language }).body)
if (typeof LANGUAGE !== 'undefined') {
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
}
// The account has no time zone before the app signs in, so the API takes UTC, which is already tomorrow on a late evening in Brazil.
const now = new Date()
const dueDate = [now.getFullYear(), now.getMonth() + 1, now.getDate()].map((part) => String(part).padStart(2, '0')).join('-')
const daily = { frequencyUnit: 'Day', frequencyQuantity: 1, dueDate }
const parent = json(send('habits', { title: PARENT, ...daily }, token).body)
const child = json(send(`habits/${parent.id}/sub-habits`, { title: CHILD, dueDate }, token).body)
if (typeof INNER !== 'undefined') {
  send(`habits/${child.id}/sub-habits`, { title: INNER, dueDate }, token)
  send(`habits/${parent.id}/sub-habits`, { title: OTHER, dueDate }, token)
}
if (typeof PLAIN !== 'undefined') send('habits', { title: PLAIN, ...daily }, token)
