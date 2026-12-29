// Gives the signed-out test account COUNT daily habits through the API. API, EMAIL and CODE come from `factory/app.mjs`. With OTHER_DAY set, each habit is due on tomorrow's weekday only, so today has none. With OTHER_DAY 2, it is due on tomorrow's weekday and on the one 2 days after it, as a habit on Tuesday and Thursday seen on a Monday. LANGUAGE sets the language of the account. THEME (dark or light) sets the theme of the account. DUE_TIME gives each habit this hour. TITLE and EMOJI give the first habit its name and its emoji. With LOGGED set, the first habit is logged today, so the account has a streak of one day and its first achievements.
// CHILD_TITLE adds a sub-habit to the habit at position CHILD_PARENT.
const headers = { 'Content-Type': 'application/json' }
const call = (path, body, token) => http.post(`${API}/api/${path}`, {
  headers: token ? { ...headers, Authorization: `Bearer ${token}` } : headers,
  body: JSON.stringify(body),
})
// The API lets a few sign-ins through each minute (429), and it answers 409 when the other phone signs in at the same moment and asks to redo the call. Maestro has no sleep, so this waits and calls again.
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
send('auth/send-code', { email: EMAIL, language: typeof LANGUAGE === 'undefined' ? 'en' : LANGUAGE })
const { token } = json(send('auth/verify-code', { email: EMAIL, code: CODE, language: typeof LANGUAGE === 'undefined' ? 'en' : LANGUAGE }).body)
// A new account has no time zone until its first request from the app, and the API gives a habit the day of the account. The phones run in the zone of this computer.
const zone = http.put(`${API}/api/profile/timezone`, {
  headers: { ...headers, Authorization: `Bearer ${token}` },
  body: JSON.stringify({ timeZone: Intl.DateTimeFormat().resolvedOptions().timeZone }),
})
if (zone.status >= 300) throw new Error(`Could not set the time zone: ${zone.status} ${zone.body}`)
if (typeof LANGUAGE !== 'undefined') {
  const language = http.put(`${API}/api/profile/language`, {
    headers: { ...headers, Authorization: `Bearer ${token}` },
    body: JSON.stringify({ language: LANGUAGE }),
  })
  if (language.status >= 300) throw new Error(`Could not set the language: ${language.status} ${language.body}`)
}
if (typeof THEME !== 'undefined') {
  const theme = http.put(`${API}/api/profile/theme-preference`, {
    headers: { ...headers, Authorization: `Bearer ${token}` },
    body: JSON.stringify({ themePreference: THEME }),
  })
  if (theme.status >= 300) throw new Error(`Could not set the theme: ${theme.status} ${theme.body}`)
}
const weekday = (ahead) => ['Sunday', 'Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday'][new Date(Date.now() + ahead * 86400000).getDay()]
const days = typeof OTHER_DAY === 'undefined' ? {} : { days: Number(OTHER_DAY) === 2 ? [weekday(1), weekday(3)] : [weekday(1)] }
const due = typeof DUE_TIME === 'undefined' ? {} : { dueTime: DUE_TIME }
for (let number = 1; number <= Number(COUNT); number += 1) {
  const own = number === 1 && typeof TITLE !== 'undefined' ? { title: TITLE, ...(typeof EMOJI === 'undefined' ? {} : { emoji: EMOJI }) } : { title: `Habit ${number}` }
  const habit = json(send('habits', { ...own, frequencyUnit: 'Day', frequencyQuantity: 1, ...days, ...due }, token).body)
  if (typeof CHILD_TITLE !== 'undefined' && number === Number(CHILD_PARENT)) {
    send(`habits/${habit.id}/sub-habits`, { title: CHILD_TITLE }, token)
  }
  if (number === 1 && typeof LOGGED !== 'undefined') send(`habits/${habit.id}/log`, {}, token)
}
