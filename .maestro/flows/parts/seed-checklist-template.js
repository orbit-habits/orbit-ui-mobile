function post(path, body, token) {
  const headers = { 'Content-Type': 'application/json' }
  if (token) headers.Authorization = `Bearer ${token}`
  const response = http.post(`${API}/api/${path}`, { headers, body: JSON.stringify(body) })
  if (response.status >= 300) throw new Error(`Could not call ${path}: ${response.status}`)
  return json(response.body || '{}')
}

const template = {
  name: 'Before the hike',
  items: ['Fill bottle', 'Pack snacks', 'Find keys', 'Check weather'],
}

if (typeof VERIFY_RESTORE !== 'undefined' && VERIFY_RESTORE === 'true') {
  const headers = { Authorization: `Bearer ${output.templateToken}` }
  const response = http.get(`${API}/api/checklist-templates`, { headers })
  if (response.status !== 200) throw new Error(`Could not read the templates: ${response.status}`)
  const templates = json(response.body)
  if (templates.some(({ id }) => id === output.deletedTemplateId)) throw new Error('The original template was not deleted')
  const restored = templates.filter(({ name }) => name === template.name)
  if (restored.length !== 1 || JSON.stringify(restored[0].items) !== JSON.stringify(template.items)) {
    throw new Error('Undo did not restore one template with the original name and ordered steps')
  }
} else {
  post('auth/send-code', { email: EMAIL, language: 'en' })
  const { token } = post('auth/verify-code', { email: EMAIL, code: CODE, language: 'en' })
  output.deletedTemplateId = post('checklist-templates', template, token).id
  output.templateToken = token
}
