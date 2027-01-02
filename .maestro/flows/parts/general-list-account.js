const base = `${API}/api`
const jsonHeaders = { 'Content-Type': 'application/json' }

function check(response, path) {
  if (response.status >= 300) throw new Error(`${path}: HTTP ${response.status}`)
  return response
}

if (STEP === 'prepare') {
  check(http.post(`${base}/auth/send-code`, {
    headers: jsonHeaders,
    body: JSON.stringify({ email: EMAIL, language: 'en' }),
  }), 'Send test sign-in code')
  output.generalListToken = json(check(http.post(`${base}/auth/verify-code`, {
    headers: jsonHeaders,
    body: JSON.stringify({ email: EMAIL, code: CODE, language: 'en' }),
  }), 'Sign in on the second device').body).token
}

const headers = { ...jsonHeaders, Authorization: `Bearer ${output.generalListToken}` }
const profile = json(check(http.get(`${base}/profile`, { headers }), 'Read account preferences').body)

function hideGeneralList() {
  check(http.put(`${base}/profile/show-general-on-today`, {
    headers,
    body: JSON.stringify({ enabled: false }),
  }), 'Hide the General list on the second device')
}

if (STEP === 'prepare') {
  if (profile.showGeneralOnToday === true) hideGeneralList()
  check(http.post(`${base}/habits`, {
    headers,
    body: JSON.stringify({ title: 'Call dentist', isGeneral: true }),
  }), 'Create the General task')
} else {
  if (profile.showGeneralOnToday !== true) throw new Error('The phone choice did not reach the account')
  hideGeneralList()
}
