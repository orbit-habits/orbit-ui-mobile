function post(path, body, token) {
  const headers = { 'Content-Type': 'application/json' }
  if (token) headers.Authorization = `Bearer ${token}`
  const response = http.post(`${API}/api/${path}`, { headers, body: JSON.stringify(body) })
  if (response.status >= 300) throw new Error(`Could not call ${path}: ${response.status}`)
  return json(response.body || '{}')
}

post('auth/send-code', { email: EMAIL, language: 'en' })
const { token } = post('auth/verify-code', { email: EMAIL, code: CODE, language: 'en' })
post('checklist-templates', {
  name: 'Before the hike',
  items: ['Fill bottle', 'Pack snacks', 'Find keys', 'Check weather'],
}, token)
