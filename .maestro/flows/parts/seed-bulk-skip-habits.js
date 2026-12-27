// Seeds a task, a daily habit, a weekly habit and a habit that ends tomorrow, and outputs the next Monday at least two days ahead.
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

send('auth/send-code', { email: EMAIL, language: 'en' })
const { token } = json(send('auth/verify-code', { email: EMAIL, code: CODE, language: 'en' }).body)

const timeZone = Intl.DateTimeFormat().resolvedOptions().timeZone
const zone = http.put(`${API}/api/profile/timezone`, {
  headers: { ...headers, Authorization: `Bearer ${token}` },
  body: JSON.stringify({ timeZone }),
})
if (zone.status >= 300) throw new Error(`Could not set the time zone: ${zone.status} ${zone.body}`)

const two = (n) => String(n).padStart(2, '0')
const ymd = (d) => `${d.getFullYear()}-${two(d.getMonth() + 1)}-${two(d.getDate())}`
const MONTHS = ['January', 'February', 'March', 'April', 'May', 'June', 'July', 'August', 'September', 'October', 'November', 'December']
const WEEKDAYS = ['Sunday', 'Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday']

const now = new Date()
const today = new Date(now.getFullYear(), now.getMonth(), now.getDate(), 12)
const tomorrow = new Date(today.getTime() + 86400000)
let ahead = 2
while (new Date(today.getTime() + ahead * 86400000).getDay() !== 1) ahead += 1
const monday = new Date(today.getTime() + ahead * 86400000)

const todayStr = ymd(today)
const tomorrowStr = ymd(tomorrow)
const todayWeekday = WEEKDAYS[today.getDay()]

send('habits', { title: 'Buy stamps', dueDate: todayStr }, token)
send('habits', { title: 'Morning walk', frequencyUnit: 'Day', frequencyQuantity: 1, dueDate: todayStr }, token)
send('habits', { title: 'Weekly swim', frequencyUnit: 'Day', frequencyQuantity: 1, days: [todayWeekday], dueDate: todayStr }, token)
send('habits', { title: 'Short challenge', frequencyUnit: 'Day', frequencyQuantity: 1, dueDate: todayStr, endDate: tomorrowStr }, token)

output.mondayLabel = `${MONTHS[monday.getMonth()]} ${monday.getDate()}, ${monday.getFullYear()}`
output.needsNextMonth = monday.getMonth() !== tomorrow.getMonth() ? 'true' : 'false'
