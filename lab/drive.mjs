// Runs the groups of the plan one after another, the versions side by side in time, then explains each step over 50 ms.
import { spawnSync } from 'node:child_process'
import { appendFileSync, existsSync, mkdirSync, readFileSync } from 'node:fs'
import { cpus, loadavg } from 'node:os'
const plan = JSON.parse(readFileSync('lab/plan.json', 'utf8')), small = process.env.SIZE === 'small', began = Date.now()
mkdirSync('lab/out', { recursive: true })
const minutes = () => (Date.now() - began) / 6e4
const say = (text) => { console.log(text); appendFileSync('lab/out/run.txt', text + '\n') }
const one = (version, who, group, extra = [], limit = 5) => {
  const r = spawnSync(process.execPath, ['../perf-web2.mjs', '--group', group, '--who', who, '--tag', version, '--runs', String(plan.runs), ...(small ? ['--small'] : []), ...extra], { cwd: 'lab/out', encoding: 'utf8', timeout: limit * 6e4, env: { ...process.env, VERSION: version, WEB: `http://localhost:${plan[version].port}` } })
  return (r.stdout ?? '') + (r.status === 0 ? '' : `  EXIT ${r.status ?? r.signal} ${(r.stderr ?? '').slice(-600)}\n`)
}
say(`${cpus()[0].model}, ${cpus().length} cores, ${process.env.SIZE}`)
const groupOf = new Map()
for (const group of plan.groups) for (const who of group === 'fresh' ? ['fresh'] : plan.who) for (const version of plan.versions) {
  if (minutes() > plan.minutes) { say(`NOT RUN, no time left: ${group} ${who} ${version}`); continue }
  const had = existsSync('lab/out/perf-web2.jsonl') ? readFileSync('lab/out/perf-web2.jsonl', 'utf8').length : 0
  say(`\n== ${group} ${who} ${version}, minute ${minutes().toFixed(1)}, load ${loadavg()[0].toFixed(1)}`)
  say(one(version, who, group, plan.only ? ['--only', plan.only] : []))
  if (existsSync('lab/out/perf-web2.jsonl')) for (const line of readFileSync('lab/out/perf-web2.jsonl', 'utf8').slice(had).split('\n').filter(Boolean)) groupOf.set(JSON.parse(line).name, group)
}
const rows = existsSync('lab/out/perf-web2.jsonl') ? readFileSync('lab/out/perf-web2.jsonl', 'utf8').split('\n').filter(Boolean).map((l) => JSON.parse(l)) : []
const slow = rows.filter((r) => r.tag === plan.versions.at(-1) && r.task > 50).sort((a, b) => b.task - a.task), seen = new Set()
for (const { name, who } of slow) {
  if (seen.has(name)) continue
  if (minutes() > plan.minutes + plan.whyMinutes) { say('NOT EXPLAINED, no time left: ' + name); continue }
  seen.add(name)
  const text = one(plan.versions.at(-1), who, groupOf.get(name), ['--why', '--only', name, '--runs', '1'], 2)
  const styles = one(plan.versions.at(-1), who, groupOf.get(name), ['--css', '--only', name, '--runs', '1'], 2)
  appendFileSync('lab/out/why.txt', `\n#### ${name} ${who}\n${text}\n~~~~ styles\n${styles}`)
}
say(`done in ${minutes().toFixed(1)} minutes`)
if (!rows.length) process.exit(1)
