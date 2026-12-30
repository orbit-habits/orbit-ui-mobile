// Seven timed habits put a one-line name before the two-line name, with one completed habit.
const headers = { 'Content-Type': 'application/json' }
const send = (method, path, body) => {
  const response = http[method](`${API}/api/${path}`, { headers, body: JSON.stringify(body) })
  if (response.status >= 300) throw new Error(`${path}: ${response.status} ${response.body}`)
  return response.body ? json(response.body) : null
}
send('post', 'auth/send-code', { email: EMAIL, language: 'pt-BR' })
const { token } = send('post', 'auth/verify-code', { email: EMAIL, code: CODE, language: 'pt-BR' })
headers.Authorization = `Bearer ${token}`
send('put', 'profile/timezone', { timeZone: Intl.DateTimeFormat().resolvedOptions().timeZone })
send('put', 'profile/language', { language: 'pt-BR' })
const names = ['Ler', 'Tomar a vitamina', 'Andar', 'Beber água', 'Limpar', 'Estudar', 'Meditar']
for (const [index, title] of names.entries()) {
  const dueTime = `${String(index + 7).padStart(2, '0')}:00`
  const { id } = send('post', 'habits', { title, emoji: '📖', dueTime, frequencyUnit: 'Day', frequencyQuantity: 1 })
  if (index === names.length - 1) send('post', `habits/${id}/log`, {})
}
