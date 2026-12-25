// perf-web2.mjs --group today|all|sheets|time|goals|chat|profile [--who big|small] [--rate 4] [--small] [--runs 5] [--only a,b] [--tag before]
// One row for each interaction: the median of the runs. task = longest main thread task in ms of thread time (the load of the Mac does not count).
import { appendFileSync } from 'node:fs'
import { open, WEB } from './perf-web2-lib.mjs'
import { nameOf } from './names.mjs'
const arg = (k, d) => { const i = process.argv.indexOf('--' + k); return i > 0 ? process.argv[i + 1] : d }
const who = arg('who', 'big'), rate = Number(arg('rate', 4)), small = process.argv.includes('--small'), runs = Number(arg('runs', 5)), only = arg('only', '').split(',').filter(Boolean), tag = arg('tag', 'now'), group = arg('group', 'today')
const env = await open({ who, rate, small }); const { page, cdp } = env
for (const e of ["uncaughtException", "unhandledRejection"]) process.on(e, async (x) => { console.log("STOPPED", x.message.split("\n")[0]); await page.screenshot({ path: `pw3-stop-${group}-${who}.png` }).catch(() => null); await env.close().catch(() => null); process.exit(1) })
page.setDefaultTimeout(8000); page.setDefaultNavigationTimeout(45000)
let mark = null
const wait = (ms) => page.waitForTimeout(ms)
const b = (name, role = 'button') => page.getByRole(role, { name }).locator('visible=true').first()
const tap = (name, role) => b(name, role).click({ timeout: 8000, force: true })
const key = (k) => page.keyboard.press(k)
const go = async (path, ms = 3000) => { await page.goto(WEB + path, { waitUntil: 'domcontentloaded' }); await wait(ms) }
const wheel = async (n, dy, x = small ? 200 : 700, y = 500) => { await page.mouse.move(x, y); for (let i = 0; i < n; i += 1) { await page.mouse.wheel(0, dy); await wait(16) } await wait(300) }
const type = async (loc, text, ms = 80) => { await loc.click({ force: true }); for (const ch of text) { await page.keyboard.type(ch); await wait(ms) } await wait(500) }
const hover = async (selector, n = 8) => { const pts = await page.evaluate(([s, n]) => [...document.querySelectorAll(s)].map((e) => e.getBoundingClientRect()).filter((r) => r.width > 20 && r.top > 120 && r.bottom < innerHeight - 40).slice(0, n).map((r) => [r.left + Math.min(r.width / 2, 200), r.top + r.height / 2]), [selector, n]); if (!pts.length) throw new Error('nothing to hover: ' + selector); for (const [x, y] of pts) { await page.mouse.move(x, y); await wait(60) } }
const view = async (name) => { await tap(name, 'radio'); if (name !== 'Hoje') await page.locator('[data-habit-row-body]').first().waitFor({ timeout: 30000 }).catch(() => null); await wait(1500) }
const find = () => page.getByRole('textbox', { name: 'Buscar hábitos' }).first()
const clear = async () => { await find().fill(''); await wait(900) }
const findMark = async () => { mark = await page.evaluate(() => [...document.querySelectorAll('.k-moon:not([inert]):not(.k-step):not(.k-child)')].find((e) => e.querySelector(':scope > button[aria-pressed=false]'))?.dataset.habitId ?? [...document.querySelectorAll('.k-moon:not([inert]):not(.k-step):not(.k-child)')].find((e) => e.querySelector(':scope > button') && e.querySelector(':scope > button').getAttribute('aria-pressed') !== 'true').dataset.habitId) }
const check = async (undo) => { const c = page.locator(`[data-habit-id="${mark}"] > button`).first(); if ((await c.getAttribute('aria-pressed') === 'true') !== undo) throw new Error('the check is not in the expected state'); await c.click({ force: true }); await wait(1000) }
/** Not measured: brings the marked habit to the wanted state and into the drawn part of the wheel, by the API and a fresh page when the wheel has moved it away. */
const settle = async (done) => { const c = page.locator(`[data-habit-id="${mark}"] > button`).first(); if (await c.count() && (await c.getAttribute("aria-pressed") === "true") !== done) { await c.click({ force: true }); await wait(1000) } if ((await dayNow()).split(",").includes(mark) !== done) await env.context.request.post(`${WEB}/api/habits/${mark}/log`, { data: { date: new Date().toLocaleDateString("en-CA") } }); if (!(await c.count()) || (await c.getAttribute("aria-pressed") === "true") !== done) { await go("/", 2500); if (!(await c.count())) { if (done) throw new Error("the done habit is not drawn"); await findMark() } } }
const rowCheck = async (undo) => { await page.locator(`[data-row-key="${mark}"] button[aria-label^="${undo ? 'Feito, Marcar' : 'Não feito, Registrar'}"]`).first().click({ force: true }); await wait(1000) }
/** Not measured: a level or a streak that the log brought covers the page. */
const leaveMoment = async () => { const away = page.getByRole('button', { name: /^(Agora não|Continuar)$/ }).locator('visible=true').first(); if (await away.count()) { await away.click({ force: true }); await wait(900) } }
const dayNow = async () => { const d = new Date().toLocaleDateString('en-CA'); const j = await (await env.context.request.get(`${WEB}/api/habits?dateFrom=${d}&dateTo=${d}&pageSize=200&page=1`)).json(); return j.items.filter((h) => h.isCompleted || h.isLoggedInRange).map((h) => h.id).sort().join() }
const openToday = async () => { const d = new Date().toLocaleDateString('en-CA'); const j = await (await env.context.request.get(`${WEB}/api/habits?dateFrom=${d}&dateTo=${d}&pageSize=200&page=1`)).json(); return new Set(j.items.filter((h) => !h.isCompleted && !h.isLoggedInRange && !h.isBadHabit).map((h) => h.id)) }
const pick20 = async () => { const open = await openToday(); await tap('Opções da lista'); await wait(300); await page.getByRole('menuitem', { name: 'Selecionar' }).click(); await wait(700); const rows = await page.evaluate(() => [...document.querySelectorAll('[data-row-key]')].map((e) => e.dataset.rowKey)); let n = 0; for (const id of rows) { if (n === 20) break; if (!open.has(id)) continue; const row = page.locator(`[data-row-key="${id}"] [data-habit-row-body]`).first(); if (await row.count()) { await row.scrollIntoViewIfNeeded().catch(() => null); await row.click({ force: true }); n += 1; await wait(60) } } console.log('  picked', n) }
/** Takes back each log that the bulk log made, one habit at a time, then picks the 20 habits again. */
const restoreDay = async () => { const before = new Set(dayBefore.split(',')); const d = new Date().toLocaleDateString('en-CA'); for (const id of (await dayNow()).split(',').filter((id) => id && !before.has(id))) await env.context.request.post(`${WEB}/api/habits/${id}/log`, { data: { date: d } }); await go('/', 2500); await pick20() }
/** [name, act, undo (not measured), setup (once, not measured)] */
const list = (v) => [
  [`${v} hover`, () => hover('[data-habit-row-body]'), null, () => view(v)],
  [`${v} scroll`, () => wheel(40, 400), () => wheel(6, -20000)],
  [`${v} type vit`, () => type(find(), 'vit'), clear],
]
const GROUPS = {
  today: ['/', [
    ['today hover', () => hover('.k-moon:not([inert]) button')],
    ['today wheel turn', () => wheel(20, 90, small ? 200 : 800, 420), () => wheel(24, -90, small ? 200 : 800, 420)],
    ['today press next', async () => { await page.locator('.k-moon:not([inert]):not(.k-on) [data-dial-open]').first().click({ force: true }); await wait(500) }],
    ['today log', () => check(false), () => settle(false), findMark],
    ['today unlog', () => check(true), async () => { await check(false); await leaveMoment() }, async () => { await settle(false); await findMark(); await check(false); await leaveMoment() }],
    ['today restore', async () => {}, null, () => settle(false)],
    ['today type vit', () => type(find(), 'vit'), clear],
    ['day next', async () => { await tap('Próximo dia'); await wait(900) }, async () => { await tap('Dia anterior'); await wait(1200) }],
    ['view all', async () => { await tap('Todos', 'radio'); await wait(900) }, () => view('Hoje')],
    ['view general', async () => { await tap('Geral', 'radio'); await wait(900) }, () => view('Hoje')],
    ['list options', async () => { await tap('Opções da lista'); await wait(450); await key('Escape'); await wait(400) }],
  ]],
  all: ['/', [...list('Todos'),
    ['habit open', async () => { await page.locator('[data-habit-row-body]').first().click({ force: true }); await wait(900) }, async () => { await page.goBack(); await wait(1500) }],
    ['log row', () => rowCheck(false), async () => { await leaveMoment(); await rowCheck(true) }, async () => { mark = await page.evaluate(() => [...document.querySelectorAll('[data-row-key]')].find((e) => e.querySelector('button[aria-label^="Não feito, Registrar"]'))?.dataset.rowKey) }],
  ]],
  select: ['/', [
    ['select enter', async () => { await tap('Opções da lista'); await wait(300); await page.getByRole('menuitem', { name: 'Selecionar' }).click(); await wait(700) }, async () => { await tap('Cancelar'); await wait(700) }, () => view('Todos')],
    ['select one row', async () => { await page.locator('[data-habit-row-body]').nth(2).click({ force: true }); await wait(400) }, null, async () => { await tap('Opções da lista'); await wait(300); await page.getByRole('menuitem', { name: 'Selecionar' }).click(); await wait(700) }],
    ['select 20 rows', async () => { for (let i = 0; i < 20; i += 1) { await page.locator('[data-habit-row-body]').nth(i % 9).click({ force: true, noWaitAfter: true }) } await wait(300) }],
    ['select all', async () => { await tap('Selecionar tudo'); await wait(700) }, async () => { await tap('Desmarcar tudo'); await wait(700) }],
    ['bulk delete ask', async () => { await tap('Apagar selecionados'); await wait(700) }, async () => { await key('Escape'); await wait(700) }, async () => { await page.locator('[data-habit-row-body]').nth(1).click({ force: true }); await wait(400) }],
    ['bulk move pick', async () => { await tap('Mover selecionados'); await wait(1100) }, async () => { await key('Escape'); await wait(700) }],
  ]],
  general: ['/', list('Geral')],
  bulk: ['/', [
    ['bulk log 20', async () => { await tap('Registrar selecionados'); await wait(1500) }, restoreDay, pick20],
  ]],
  edit: ['/', [
    ['edit open', async () => { await page.getByRole('menuitem', { name: 'Editar' }).first().click(); await wait(1100) }, async () => { await go('/', 2500); await tap('Mais ações'); await wait(500) }, async () => { await tap('Mais ações'); await wait(500) }],
  ]],
  fresh: ['/', [
    ['first run open', async () => { await page.reload({ waitUntil: 'domcontentloaded' }); await wait(2500) }],
    ['first run next', async () => { await tap(/^Continuar/); await wait(1200) }, async () => { await go('/', 2500) }],
  ]],
  sheets: ['/', [
    ['reschedule', async () => { await tap('Reagendar'); await wait(900); await key('Escape'); await wait(600) }],
    ['row menu', async () => { await tap('Mais ações'); await wait(500); await key('Escape'); await wait(400) }],
    ['palette', async () => { await key('Control+k'); await wait(600); await key('Escape'); await wait(450) }],
    ['palette type vit', async () => { await type(page.getByRole('combobox').first(), 'vit') }, async () => { await page.getByRole('combobox').first().fill(''); await wait(700) }, async () => { await key('Control+k'); await wait(700) }],
    ['create open', async () => { await tap('Criar hábito'); await wait(900) }, async () => { await tap('Fechar'); await wait(1300) }, async () => { await key('Escape'); await wait(600) }],
    ['notifications open', async () => { await tap(/^Avisos/); await wait(1000) }, async () => { await page.goBack(); await wait(1300) }],
  ]],
  time: ['/calendar', [
    ['month change', async () => { await tap('Mês anterior'); await wait(900) }, async () => { await tap('Próximo mês'); await wait(900) }],
    ['day open', async () => { await page.getByRole('button', { name: new RegExp(', ' + new Date(Date.now() - 864e5).toLocaleDateString('pt-BR', { day: 'numeric', month: 'long' })) }).first().click({ force: true }); await wait(900) }, async () => { await go('/calendar', 2200) }],
    ['week view', async () => { await tap('Semana', 'radio'); await wait(900) }, async () => { await tap('Mês', 'radio'); await wait(900) }],
    ['agenda view', async () => { await tap('Agenda', 'radio'); await wait(1200) }, async () => { await tap('Mês', 'radio'); await wait(900) }],
    ['agenda scroll', () => wheel(40, 400), () => wheel(6, -20000), async () => { await tap('Agenda', 'radio'); await wait(1500) }],
  ]],
  goals: ['/progress/goals', [
    ['goals hover', () => hover('main button[aria-label*="Posição"], main li button')],
    ['goals scroll', () => wheel(40, 400), () => wheel(6, -20000)],
    ['goals tab', async () => { await tap('Todas', 'radio'); await wait(700) }, async () => { await tap('Ativas', 'radio'); await wait(700) }],
    ['goal open', async () => { await tap(/Posição 1/); await wait(1000) }, async () => { await page.goBack(); await wait(1300) }],
    ['goal create', async () => { await tap('Criar meta'); await wait(900); await key('Escape'); await wait(700) }],
  ]],
  chat: ['/', [
    ['chat open', async () => { await tap('Falar com o Orbit'); await wait(1000) }, async () => { await key('Escape'); await wait(700) }],
    ['chat type', async () => { await type(page.locator('textarea').last(), 'como foi meu dia') }, async () => { await page.locator('textarea').last().fill(''); await wait(300) }, async () => { await tap('Falar com o Orbit'); await wait(1500) }],
    ['chat scroll', () => wheel(30, -300), () => wheel(6, 20000)],
    ['chat answer', async () => { await page.locator('textarea').last().fill('oi'); await key('Enter'); await wait(3500) }],
  ]],
  profile: ['/profile', [
    ['profile hover', () => hover('main a[href]')],
    ...['account', 'notifications', 'preferences', 'ai'].map((p) => [`profile ${p}`, async () => { await page.locator(`main a[href="/profile/${p}"]`).first().click({ force: true }); await wait(900) }, async () => { await page.goBack(); await wait(1100) }]),
    ['profile scroll', () => wheel(15, 300), () => wheel(4, -5000)],
    ['plans hover', () => hover('main button', 4), null, () => go('/upgrade')],
    ['theme', async () => { await tap(/Modo (claro|escuro)/); await wait(900) }],
  ]],
  tabs: ['/', [['Calendário', 'calendar'], ['Progresso', 'progress'], ['Perfil', 'profile'], ['Hoje', 'today']].map(([label, name]) => [`tab ${name}`, async () => { await tap(label, 'link'); await wait(1200) }, async () => { if (name === 'today') await tap('Perfil', 'link'); else await tap('Hoje', 'link'); await wait(1500) }, name === 'today' ? async () => { await tap('Perfil', 'link'); await wait(1500) } : null])],
}
const why = process.argv.includes('--why'), css = process.argv.includes('--css')
/** Names what makes the browser compute the styles again: how many elements, for which change, and which selectors take the time. */
function explainStyles(events, main) {
  const mine = events.filter((e) => main.has(e.pid + ':' + e.tid)), top = mine.filter((e) => e.name === 'RunTask').sort((a, b) => (b.tdur ?? b.dur) - (a.tdur ?? a.dur))[0]; if (!top) return
  const inside = mine.filter((e) => e.ts >= top.ts - 2e4 && e.ts <= top.ts + top.dur)
  console.log('  styles', inside.filter((e) => e.name === 'UpdateLayoutTree' && e.dur > 1500).map((e) => `${Math.round(e.dur / 1000)} ms of ${e.args?.elementCount ?? '?'} elements`).join(', '))
  const count = (list) => Object.entries(list.reduce((o, k) => { o[k] = (o[k] ?? 0) + 1; return o }, {})).sort((a, b) => b[1] - a[1]).slice(0, 14).map(([k, n]) => `${n}x ${k}`).join(' | ')
  const word = (d) => String(d.nodeName ?? '').replace(/__variable\S+ ?/g, '').slice(0, 60) + ' ' + [ 'reason', 'extraData', 'changedClass', 'changedId', 'changedAttribute', 'changedPseudo', 'selectorPart', 'invalidatedSelectorId'].map((k) => d[k]).filter((v) => v !== undefined && v !== '').join(' ').slice(0, 170)
  for (const name of ['ScheduleStyleInvalidationTracking', 'StyleInvalidatorInvalidationTracking', 'StyleRecalcInvalidationTracking']) console.log('  ' + name.replace('InvalidationTracking', ''), count(inside.filter((e) => e.name === name).map((e) => word(e.args?.data ?? {}))))
  const tracked = inside.filter((e) => e.name.endsWith('InvalidationTracking'))
  console.log('  root  ', count(tracked.filter((e) => /^(HTML|#document|BODY)/.test(e.args?.data?.nodeName ?? '')).map((e) => e.name.slice(0, 12) + ' ' + word(e.args.data) + ' ' + (e.args.data.stackTrace ?? []).slice(0, 2).map((f) => f.functionName + '@' + f.url.split('/').at(-1).slice(0, 24) + ':' + f.lineNumber).join('<'))))
  console.log('  reason', count(tracked.map((e) => e.name.slice(0, 12) + ' ' + (e.args?.data?.reason ?? e.args?.data?.changedPseudo ?? e.args?.data?.changedAttribute ?? ''))))
  const rules = {}; for (const e of inside.filter((x) => x.name === 'SelectorStats')) for (const r of e.args?.selector_stats?.selector_timings ?? []) { const k = r.selector.slice(0, 150); rules[k] ??= [0, 0]; rules[k][0] += r['elapsed (us)'] / 1000; rules[k][1] += r.match_attempts }
  console.log('  rules ', Object.entries(rules).sort((a, b) => b[1][0] - a[1][0]).slice(0, 16).map(([k, [ms, n]]) => `${ms.toFixed(1)} ms ${n}x ${k}`).join(' | '))
}
/** Names what fills the longest task: the kinds of browser work, the functions by own time, and the app functions by total time. */
function explain(events, main, profile) {
  const mine = events.filter((e) => e.ph === 'X' && main.has(e.pid + ':' + e.tid))
  const top = mine.filter((e) => e.name === 'RunTask').sort((a, b) => (b.tdur ?? b.dur) - (a.tdur ?? a.dur))[0]; if (!top) return
  const inside = mine.filter((e) => e !== top && e.ts >= top.ts && e.ts + e.dur <= top.ts + top.dur)
  const kinds = {}; for (const e of inside) if (['UpdateLayoutTree', 'Layout', 'PrePaint', 'Paint', 'FunctionCall', 'EventDispatch', 'FireAnimationFrame', 'TimerFire', 'RunMicrotasks', 'MinorGC', 'MajorGC', 'ParseHTML', 'EvaluateScript', 'v8.compile', 'Layerize', 'Commit', 'HitTest', 'IntersectionObserverController::computeIntersections'].includes(e.name)) kinds[e.name] = (kinds[e.name] ?? 0) + e.dur / 1000
  console.log('  longest', Math.round((top.tdur ?? top.dur) / 1000), 'ms:', Object.entries(kinds).sort((a, b) => b[1] - a[1]).slice(0, 9).map(([k, v]) => k + ' ' + Math.round(v)).join(', '))
  const byId = new Map(profile.nodes.map((n) => [n.id, n])); for (const n of profile.nodes) for (const c of n.children ?? []) byId.get(c).parent = n
  let t = profile.startTime; const self = {}, total = {}
  profile.samples.forEach((id, i) => {
    t += profile.timeDeltas[i]; if (t < top.ts || t > top.ts + top.dur) return
    const dt = (profile.timeDeltas[i + 1] ?? 0) / 1000; const name = (n) => (n.label ??= nameOf(n.callFrame))
    let n = byId.get(id); self[name(n)] = (self[name(n)] ?? 0) + dt; const seen = new Set()
    for (; n; n = n.parent) { const k = name(n); if (!seen.has(k)) { seen.add(k); total[k] = (total[k] ?? 0) + dt } }
  })
  const show = (o, n) => Object.entries(o).sort((a, b) => b[1] - a[1]).slice(0, n).map(([k, v]) => k + ' ' + v.toFixed(1)).join(' | ')
  console.log('  own  ', show(self, 14)); console.log('  total', show(total, 45))
}
const mid = (l) => [...l].sort((a, b) => a - b)[Math.floor(l.length / 2)] ?? NaN
async function measure(act) {
  const events = []; const onData = ({ value }) => { for (const e of value) if (why || css || e.name === 'thread_name' || e.name === 'RunTask' && e.dur > 2000) events.push(e) }
  cdp.on('Tracing.dataCollected', onData)
  await page.evaluate(() => { const s = (window.__s = { d: [], last: 0, run: true, inp: 0, c: window.__commits, w: 0 }); const tick = (t) => { if (!s.run) return; if (s.last) s.d.push(t - s.last); s.last = t; requestAnimationFrame(tick) }; requestAnimationFrame(tick); s.o = new PerformanceObserver((l) => { for (const e of l.getEntries()) if (e.interactionId) s.inp = Math.max(s.inp, e.duration) }); s.o.observe({ type: 'event', durationThreshold: 16 }) })
  if (why) { await cdp.send('Profiler.enable'); await cdp.send('Profiler.setSamplingInterval', { interval: 200 }); await cdp.send('Profiler.start'); await wait(700) }
  await cdp.send('Tracing.start', { transferMode: 'ReportEvents', categories: 'disabled-by-default-devtools.timeline' + (css ? ',disabled-by-default-devtools.timeline.invalidationTracking,disabled-by-default-blink.debug' : '') })
  let failed; try { await act() } catch (e) { failed = e }
  const done = new Promise((r) => cdp.once('Tracing.tracingComplete', r)); await cdp.send('Tracing.end'); await done; cdp.off('Tracing.dataCollected', onData)
  const profile = why ? (await cdp.send('Profiler.stop')).profile : null
  if (failed) throw failed
  const f = await page.evaluate(() => { const s = window.__s; if (!s) return { frames: 0, slow: 0, worst: 0, inp: 0, commits: window.__commits }; s.run = false; s.o.disconnect(); return { frames: s.d.length, slow: 100 * s.d.filter((x) => x > 34).length / Math.max(1, s.d.length), worst: Math.max(0, ...s.d), inp: s.inp, commits: window.__commits - s.c } })
  const main = new Set(events.filter((e) => e.name === 'thread_name' && e.args?.name === 'CrRendererMain').map((e) => e.pid + ':' + e.tid))
  if (why && !failed) explain(events, main, profile)
  if (css && !failed) explainStyles(events, main)
  const tasks = events.filter((e) => e.name === 'RunTask' && main.has(e.pid + ':' + e.tid)).map((e) => (e.tdur ?? e.dur) / 1000)
  return { task: Math.max(0, ...tasks), long: tasks.filter((x) => x > 50).length, sum: tasks.reduce((a, c) => a + c, 0), ...f, nodes: await page.evaluate(() => document.querySelectorAll('*').length) }
}
const [path, steps] = GROUPS[group]
/** The test Postgres opens a new connection in over 15 s on a loaded Mac: open them before the page asks, never inside a measured step. */
const warm = async () => { for (let i = 0; i < 6; i += 1) { const t = Date.now(); const ok = await Promise.all(["/api/profile", "/api/notifications", "/api/habits/count", "/api/profile", "/api/config", "/api/gamification/profile"].map((p) => env.context.request.get(WEB + p, { timeout: 25000 }).then((r) => r.ok(), () => false))); if (ok.every(Boolean) && Date.now() - t < 2500) return } console.log("  the test API stays slow") }
await warm()
const dayBefore = await dayNow()
await go(path, 3500)
if (path === '/' && !(await b('Hoje', 'radio').isChecked().catch(() => true))) await view('Hoje')
for (const [name, act, undo, setup] of steps) {
  const wanted = !only.length || only.some((o) => name.includes(o))
  if (setup && (wanted || !name.includes(only[0] ?? ''))) await setup().catch((e) => console.log('  setup', name, e.message.split('\n')[0]))
  if (!wanted) continue
  const got = []
  try { for (let i = 0; i < runs; i += 1) { const m = await measure(act); if (!m.commits && !/hover|scroll|restore|wheel/.test(name)) throw new Error("the step rendered nothing, so it did not act"); got.push(m); if (undo) await undo() } } catch (e) { await page.screenshot({ path: `pw3-fail-${who}-${name.replaceAll(' ', '-')}.png` }).catch(() => null); console.log('  FAILED', name, 'run', got.length, e.message.split('\n')[0]); console.log('  mark', mark, await page.evaluate(() => [...document.querySelectorAll('.k-moon')].map((e) => `${e.dataset.habitId}${e.inert ? ' inert' : ''} ${e.querySelector('[data-habit-row-control=check]')?.getAttribute('aria-pressed')}`).join(' | ')).catch(() => '')) }
  if (!got.length) continue
  const r = { tag, who, rate, small, name, runs: got.length, ...Object.fromEntries(['task', 'long', 'sum', 'slow', 'worst', 'inp', 'commits', 'nodes'].map((k) => [k, Math.round(mid(got.map((g) => g[k])))])) }
  if (!why && !css) appendFileSync('perf-web2.jsonl', JSON.stringify(r) + '\n')
  console.log(name.padEnd(20), who.padEnd(5), 'task', String(r.task).padStart(5), 'long', r.long, 'sum', String(r.sum).padStart(5), 'slow%', String(r.slow).padStart(3), 'worst', String(r.worst).padStart(5), 'inp', String(r.inp).padStart(5), 'commits', String(r.commits).padStart(3), 'nodes', r.nodes, 'n', r.runs)
}
if (await dayNow() !== dayBefore) console.log('  THE DAY CHANGED: before', dayBefore, 'after', await dayNow())
await env.close()
