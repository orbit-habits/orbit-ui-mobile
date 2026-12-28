// The computer of the same person talks to Orbit through the API while the phone holds the conversation open. API, EMAIL and CODE come from `factory/app.mjs`.
// SAY sends a message and waits until the answer ends. EXPECT lists the user messages of the newest conversation, joined by " | ". DELETE deletes the newest conversation.
const headers = { 'Content-Type': 'application/json' }
const call = (path, body) => http.post(`${API}/api/${path}`, { headers, body: JSON.stringify(body) })
// The API lets a few sign-ins through each minute (429), and it answers 409 when the other phone signs in at the same moment. Maestro has no sleep, so this waits and calls again.
const send = (path, body) => {
  const until = Date.now() + 90000
  let response = call(path, body)
  while ((response.status === 429 || response.status === 409) && Date.now() < until) {
    const pause = Date.now() + 5000
    while (Date.now() < pause) { /* waiting */ }
    response = call(path, body)
  }
  if (response.status >= 300) throw new Error(`Could not call ${path}: ${response.status} ${response.body}`)
  return response
}
send('auth/send-code', { email: EMAIL, language: 'en' })
const { token } = json(send('auth/verify-code', { email: EMAIL, code: CODE, language: 'en' }).body)
const auth = { Authorization: `Bearer ${token}` }
if (typeof SAY !== 'undefined') {
  const answer = http.post(`${API}/api/chat/stream`, {
    headers: auth,
    multipartForm: { message: SAY, history: '[]', clientContext: JSON.stringify({ locale: 'en', platform: 'web' }) },
  })
  if (answer.status >= 300 || !answer.body.includes('"type":"final"')) throw new Error(`The computer got no answer: ${answer.status} ${answer.body}`)
}
const newest = () => {
  const latest = http.get(`${API}/api/chat/conversations/latest?pageSize=40`, { headers: auth })
  return latest.status === 200 && latest.body ? json(latest.body) : null
}
const saidIn = (page) => page ? page.turns.filter((turn) => turn.role === 'user').map((turn) => turn.content).join(' | ') : ''
let page = newest()
// The phone records its turn when its answer ends, so the check reads again for a while.
const until = Date.now() + 60000
while (typeof EXPECT !== 'undefined' && saidIn(page) !== EXPECT && Date.now() < until) {
  const pause = Date.now() + 1000
  while (Date.now() < pause) { /* waiting */ }
  page = newest()
}
if (typeof EXPECT !== 'undefined' && saidIn(page) !== EXPECT) throw new Error(`The newest conversation holds "${saidIn(page)}", not "${EXPECT}"`)
if (typeof DELETE !== 'undefined') {
  const removed = http.delete(`${API}/api/chat/conversations/${page.conversationId}`, { headers: auth })
  if (removed.status >= 300) throw new Error(`Could not delete the conversation: ${removed.status} ${removed.body}`)
}
