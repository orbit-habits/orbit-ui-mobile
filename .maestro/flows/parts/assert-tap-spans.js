// Reads what this phone sent to the local Sentry (`factory/fake-sentry.mjs`) since the flow began. SENTRY comes from `factory/app.mjs`.
const since = output.tapsSince
const os = maestro.platform === 'ios' ? 'iOS' : 'Android'
const read = () => json(http.get(`${SENTRY}/transactions?since=${since}`).body)
  .filter(({ transaction, contexts }) => transaction === 'ui.tap.response' && contexts.os && contexts.os.name === os)
// Maestro has no sleep, so this waits and reads again.
const until = Date.now() + 30000
let spans = read()
while (spans.length === 0 && Date.now() < until) {
  const pause = Date.now() + 1000
  while (Date.now() < pause) { /* waiting */ }
  spans = read()
}
const facts = spans.map(({ start_timestamp, timestamp, contexts, breadcrumbs }) => ({
  ms: contexts.trace.data['tap.duration_ms'], first: contexts.trace.data['tap.first'], slow: contexts.trace.data['tap.slow'], start: start_timestamp * 1000, end: timestamp * 1000, breadcrumbs: (breadcrumbs || []).length,
}))
const fail = (reason) => { throw new Error(`${reason}: ${JSON.stringify(facts)}`) }
if (facts.filter(({ first }) => first).length !== 1) fail('Expected one span for the first tap of the app start')
if (facts.some(({ first, slow, ms }) => slow !== (ms > 200) || (!first && !slow))) fail('Expected a later span only for a tap above 200 ms')
// The clock of an emulator can differ from the clock of the Mac by some seconds.
if (facts.some(({ start, end }) => start < since - 60000 || end > Date.now() + 60000)) fail('Expected the date of each tap')
if (facts.some(({ breadcrumbs }) => breadcrumbs > 0) || JSON.stringify(spans).includes('Habit 1')) fail('Expected no text of the person')
console.log(JSON.stringify(facts))
