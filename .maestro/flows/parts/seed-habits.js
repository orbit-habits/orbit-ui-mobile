// Gives the signed-out test account COUNT daily habits through the API. API, EMAIL and CODE come from `factory/app.mjs`.
const headers = { 'Content-Type': 'application/json' }
const send = (path, body, token) => {
  const response = http.post(`${API}/api/${path}`, {
    headers: token ? { ...headers, Authorization: `Bearer ${token}` } : headers,
    body: JSON.stringify(body),
  })
  if (response.status >= 300) throw new Error(`Could not call ${path}: ${response.status} ${response.body}`)
  return response
}
send('auth/send-code', { email: EMAIL, language: 'en' })
const { token } = json(send('auth/verify-code', { email: EMAIL, code: CODE, language: 'en' }).body)
for (let number = 1; number <= Number(COUNT); number += 1) {
  send('habits', { title: `Habit ${number}`, frequencyUnit: 'Day', frequencyQuantity: 1 }, token)
}
