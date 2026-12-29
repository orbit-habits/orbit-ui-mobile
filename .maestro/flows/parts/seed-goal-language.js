// Ticket 3154: puts the test account in LANGUAGE, gives it the goal GOAL of 100 km through the API, and puts its id in output.goalId and the dev-client link in output.link. API, EMAIL and CODE come from `factory/app.mjs`.
const headers = { 'Content-Type': 'application/json' }
const request = (method, path, body, token) => http[method](`${API}/api/${path}`, {
  headers: token ? { ...headers, Authorization: `Bearer ${token}` } : headers,
  body: JSON.stringify(body ?? {}),
})
// The API lets a few sign-ins through each minute (429), and it answers 409 when the other phone signs in at the same moment. Maestro has no sleep, so this waits and calls again.
const send = (method, path, body, token) => {
  const until = Date.now() + 90000
  let response = request(method, path, body, token)
  while ((response.status === 429 || response.status === 409) && Date.now() < until) {
    const pause = Date.now() + 5000
    while (Date.now() < pause) { /* waiting */ }
    response = request(method, path, body, token)
  }
  if (response.status >= 300) throw new Error(`Could not ${method} ${path}: ${response.status} ${response.body}`)
  return response
}
send('post', 'auth/send-code', { email: EMAIL, language: LANGUAGE })
const { token } = json(send('post', 'auth/verify-code', { email: EMAIL, code: CODE, language: LANGUAGE }).body)
send('put', 'profile/language', { language: LANGUAGE }, token)
output.goalId = json(send('post', 'goals', { title: GOAL, targetValue: 100, unit: 'km' }, token).body).id
output.link = `exp+orbit://expo-development-client/?url=${encodeURIComponent(`http://localhost:${Number(API.split(':').pop()) + 3100}`)}&disableOnboarding=1`
