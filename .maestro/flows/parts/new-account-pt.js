// Ticket 3232: resets the account to a person in Brazilian Portuguese who did not finish the first steps, with no habit, and outputs the dev-client link to reopen the app.
const headers = { 'Content-Type': 'application/json' }
const request = (method, path, body, token) => http[method](`${API}/api/${path}`, {
  headers: token ? { ...headers, Authorization: `Bearer ${token}` } : headers,
  body: JSON.stringify(body ?? {}),
})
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
send('post', 'auth/send-code', { email: EMAIL, language: 'pt-BR' })
const { token } = json(send('post', 'auth/verify-code', { email: EMAIL, code: CODE, language: 'pt-BR' }).body)
send('post', 'profile/reset', undefined, token)
send('put', 'profile/marketing-consent', { enabled: false }, token)
send('put', 'profile/timezone', { timeZone: Intl.DateTimeFormat().resolvedOptions().timeZone }, token)
send('put', 'profile/language', { language: 'pt-BR' }, token)
send('put', 'profile/mascot-motion', { enabled: true }, token)
output.link = `exp+orbit://expo-development-client/?url=${encodeURIComponent(`http://localhost:${Number(API.split(':').pop()) + 3100}`)}&disableOnboarding=1`
