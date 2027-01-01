// Reads the label check of the development build (`apps/mobile/lib/label-watch.tsx`) from the local Sentry. SENTRY comes from `factory/app.mjs`.
// Each launch of the app has its own id, so only the reports of the launch that this flow drove count.
// The last report leaves the phone a moment after the last page. Maestro has no sleep.
const pause = Date.now() + 5000
while (Date.now() < pause) { /* waiting */ }
const os = maestro.platform === 'ios' ? 'iOS' : 'Android'
const events = json(http.get(`${SENTRY}/events?since=${output.labelsSince}`).body)
  .filter(({ contexts, extra }) => contexts && contexts.os && contexts.os.name === os && extra && extra.launch)
const textOf = ({ message, logentry }) => (typeof message === 'string' ? message : message && (message.formatted || message.message)) || (logentry && (logentry.formatted || logentry.message)) || ''
const ready = events.filter((event) => textOf(event) === 'label-check.ready')
if (ready.length === 0) throw new Error('The label check did not run on this phone')
const launch = ready[ready.length - 1].extra.launch
const faults = events.filter((event) => textOf(event) === 'label-check.fault' && event.extra.launch === launch).map(({ extra }) => extra.fault)
  .filter((fault) => typeof ALLOW_WRAP === 'undefined' || !fault.startsWith(`the label "${ALLOW_WRAP}" takes 2 lines at `))
if (faults.length > 0) throw new Error(`Labels that wrap or end in an ellipsis: ${JSON.stringify(faults)}`)
console.log(`The label check saw no fault in launch ${launch}`)
