// Gives the signed-out test account one daily habit to avoid, Doces, that starts today, and sets the language of the account to LANGUAGE. API, EMAIL and CODE come from `factory/app.mjs`.
const headers = { 'Content-Type': 'application/json' }
const call = (method, path, body, token) => http.request(`${API}/api/${path}`, {
  method,
  headers: token ? { ...headers, Authorization: `Bearer ${token}` } : headers,
  body: body === undefined ? undefined : JSON.stringify(body),
})
// The API lets a few sign-ins through each minute (429), and it answers 409 when the other phone signs in at the same moment. Maestro has no sleep, so this waits and calls again.
const send = (method, path, body, token) => {
  const until = Date.now() + 90000
  let response = call(method, path, body, token)
  while ((response.status === 429 || response.status === 409) && Date.now() < until) {
    const pause = Date.now() + 5000
    while (Date.now() < pause) { /* waiting */ }
    response = call(method, path, body, token)
  }
  if (response.status >= 300) throw new Error(`Could not call ${path}: ${response.status} ${response.body}`)
  return response
}
send('POST', 'auth/send-code', { email: EMAIL, language: LANGUAGE })
const { token } = json(send('POST', 'auth/verify-code', { email: EMAIL, code: CODE, language: LANGUAGE }).body)
send('PUT', 'profile/timezone', { timeZone: Intl.DateTimeFormat().resolvedOptions().timeZone }, token)
send('PUT', 'profile/language', { language: LANGUAGE }, token)
const two = (n) => String(n).padStart(2, '0')
const now = new Date()
send('POST', 'habits', { title: 'Doces', isBadHabit: true, frequencyUnit: 'Day', frequencyQuantity: 1, dueDate: `${now.getFullYear()}-${two(now.getMonth() + 1)}-${two(now.getDate())}` }, token)
