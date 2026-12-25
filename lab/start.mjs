// Starts the services, the API and the web versions on the GitHub machine, and writes the invented accounts.
import { spawn, spawnSync } from 'node:child_process'
import { openSync, readFileSync } from 'node:fs'
import { join } from 'node:path'
import { apiEnvironment, psql, setFlags, slotOf, until, upServices } from '../factory/app.mjs'
const temp = process.env.RUNNER_TEMP, plan = JSON.parse(readFileSync('lab/plan.json', 'utf8'))
const ports = { ...slotOf(0), web: 3101 }, CODE = '424242', api = `http://localhost:${ports.api}`
const ok = (url) => fetch(url, { redirect: 'manual' }).then((r) => r.status < 500, () => false)
const start = (name, command, args, options) => { const out = openSync(join(temp, `lab-${name}.log`), 'w'); spawn(command, args, { ...options, detached: true, stdio: ['ignore', out, out] }).unref() }
const accounts = plan.versions.flatMap((v) => ['big', 'small', 'new'].map((who) => ({ v, who, email: `lab-${who}-${v}@orbit.test` })))
await upServices({ ports })
start('model', process.execPath, ['factory/fake-model.mjs', String(ports.model)])
start('api', 'dotnet', ['Orbit.Api.dll'], { cwd: join(temp, 'api'), env: { ...process.env, ...apiEnvironment(ports), Logging__LogLevel__Default: 'Warning', Logging__LogLevel__Microsoft: 'Warning', 'Logging__LogLevel__Microsoft.EntityFrameworkCore': 'Warning', 'Logging__LogLevel__Microsoft.EntityFrameworkCore.Database.Command': 'Warning', Cors__AllowedOrigins__0: 'http://localhost:3101', Cors__AllowedOrigins__1: 'http://localhost:3102', TEST_ACCOUNTS: accounts.map((a) => `${a.email}:${CODE}:pro`).join(',') } })
await until('The API', () => ok(api + '/health'), 180, join(temp, 'lab-api.log'))
setFlags(ports)
for (const v of plan.versions) {
  start('web-' + v, process.execPath, ['server.js'], { cwd: join(temp, 'web-' + v, 'apps/web'), env: { ...process.env, PORT: String(plan[v].port), HOSTNAME: '0.0.0.0', NODE_ENV: 'production', API_BASE: api, NEXT_PUBLIC_EVENT_API_BASE: api, NEXT_PUBLIC_SITE_URL: `http://localhost:${plan[v].port}` } })
  await until('The web app ' + v, () => ok(`http://localhost:${plan[v].port}/login`), 60, join(temp, `lab-web-${v}.log`))
}
const day = (shift) => new Date(Date.now() + shift * 864e5).toLocaleDateString('en-CA')
const TITLES = [['Beber água', '💧'], ['Tomar a vitamina', '💊', '08:00'], ['Arrumar a casa', '🏠'], ['Correr no parque', '👟', '18:00'], ['Ler dez páginas', '📖', '21:30'], ['Cuidar da planta', '🪴'], ['Dormir às 23h', '🌙', '23:00']]
for (const { who, email } of accounts) {
  psql('DELETE FROM "DistributedRateLimitBuckets"', ports.database)
  let token
  const call = async (method, path, body, tries = 0) => {
    const r = await fetch(`${api}/api/${path}`, { method, headers: { 'content-type': 'application/json', ...(token ? { authorization: `Bearer ${token}` } : {}) }, body: body && JSON.stringify(body) })
    const text = await r.text()
    if (r.status === 409 && tries < 6) { await new Promise((done) => setTimeout(done, 700)); return call(method, path, body, tries + 1) }
    if (!r.ok) throw new Error(`${method} ${path}: ${r.status} ${text.slice(0, 300)}`)
    return text ? JSON.parse(text) : null
  }
  await call('POST', 'auth/send-code', { email, language: 'pt-BR' })
  token = (await call('POST', 'auth/verify-code', { email, code: CODE, language: 'pt-BR' })).token
  await call('PUT', 'profile/language', { language: 'pt-BR' })
  await call('PUT', 'profile/timezone', { timeZone: 'America/Sao_Paulo' })
  if (who === 'new') continue
  for (const step of ['onboarding', 'tour', 'import-prompt/dismiss', 'calendar/dismiss']) await call('PUT', step === 'calendar/dismiss' ? step : 'profile/' + step).catch((e) => console.log(e.message))
  await call('PUT', 'profile/marketing-consent', { enabled: false })
  const ids = []
  for (const [title, emoji, dueTime] of TITLES) { const r = await call('POST', 'habits', { title, emoji, dueTime, frequencyUnit: 'Day', frequencyQuantity: 1, dueDate: day(-29) }); ids.push(r?.id ?? r) }
  for (const title of ['Guardar a roupa', 'Lavar a louça', 'Varrer a sala']) await call('POST', `habits/${ids[2]}/sub-habits`, { title })
  for (const title of ['Ideia para o fim de semana', 'Livro para comprar', 'Filme para ver']) await call('POST', 'habits', { title, isGeneral: true })
  for (const [k, id] of ids.slice(0, 5).entries()) for (let back = 6; back >= 1; back -= 1) if ((back + k) % 5) await call('POST', `habits/${id}/log`, { date: day(-back) }).catch((e) => console.log(e.message))
  await call('POST', 'goals', { title: 'Correr 100 km', targetValue: 100, currentValue: 38, unit: 'km', deadline: day(60) })
  await call('POST', 'goals', { title: 'Ler 12 livros', targetValue: 12, currentValue: 7, unit: 'livros' })
  const user = psql(`SELECT "Id" FROM "Users" WHERE "Email" = '${email}'`, ports.database)
  if (!user) throw new Error('no user row')
  const r = spawnSync('docker', ['exec', '-i', 'orbit-factory-postgres', 'psql', '-U', 'postgres', '-d', ports.database, '-v', 'ON_ERROR_STOP=1', '-v', `u=${user}`, '-v', `big=${who === 'big' ? 1 : 0}`, '-q'], { input: readFileSync('lab/seed.sql'), encoding: 'utf8' })
  if (r.status !== 0) throw new Error('seed: ' + r.stderr)
  psql('DELETE FROM "DistributedRateLimitBuckets"', ports.database)
  const page = await call('GET', `habits?dateFrom=${day(0)}&dateTo=${day(0)}&pageSize=200&page=1`)
  console.log(who, email, psql(`SELECT count(*) || ' habits, ' || count(*) FILTER (WHERE "ParentHabitId" IS NULL) || ' roots, ' || count(*) FILTER (WHERE "Schedule" = 3) || ' general' FROM "Habits" WHERE "UserId" = '${user}'`, ports.database), '| first page of today', page.items?.length, 'of', page.totalCount, '| titles', page.items?.slice(0, 2).map((h) => h.title).join(', '))
}
psql('ANALYZE', ports.database)
