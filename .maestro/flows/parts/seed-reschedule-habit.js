// Seeds the daily habit "Take the vitamin" at 08:00 and "Water the plants" at 09:00, both due today. API, EMAIL and CODE come from `factory/app.mjs`.
const headers = { 'Content-Type': 'application/json' }
const call = (path, body, token) => http.post(`${API}/api/${path}`, {
  headers: token ? { ...headers, Authorization: `Bearer ${token}` } : headers,
  body: JSON.stringify(body),
})
// The API lets a few sign-ins through each minute (429), and answers 409 when the other phone signs in at the same moment. Maestro has no sleep, so this waits and calls again.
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
const now = new Date()
const today = `${now.getFullYear()}-${two(now.getMonth() + 1)}-${two(now.getDate())}`
const vitamin = json(send('habits', { title: 'Take the vitamin', frequencyUnit: 'Day', frequencyQuantity: 1, dueDate: today, dueTime: '08:00' }, token).body)
send('habits', { title: 'Water the plants', frequencyUnit: 'Day', frequencyQuantity: 1, dueDate: today, dueTime: '09:00' }, token)
output.habitId = vitamin.id
