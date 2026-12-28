// Gives the signed-out test account the daily habit TITLE and the goal GOAL of 100 km through the API, and puts their ids in output.habitId and output.goalId. API, EMAIL and CODE come from `factory/app.mjs`.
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
const now = new Date()
const dueDate = [now.getFullYear(), now.getMonth() + 1, now.getDate()].map((part) => String(part).padStart(2, '0')).join('-')
output.habitId = json(send('habits', { title: TITLE, frequencyUnit: 'Day', frequencyQuantity: 1, dueDate }, token).body).id
output.goalId = json(send('goals', { title: GOAL, targetValue: 100, unit: 'km' }, token).body).id
