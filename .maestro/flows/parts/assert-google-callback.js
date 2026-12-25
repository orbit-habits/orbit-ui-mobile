// Reads the Google callback failure that this phone sent to the local Sentry (`factory/fake-sentry.mjs`) since the flow began.
// The local API has a filler Google client, so Google refuses the code of the page and the exchange fails with `exchange_failed`.
// A `state_mismatch` means that Orbit refused a callback that it started itself, before the code reached the API.
const reasonOf = ({ tags }) => Array.isArray(tags) ? (tags.find(([key]) => key === 'reason') || [])[1] : (tags || {}).reason
const read = () => json(http.get(`${SENTRY}/events?since=${output.googleSince}`).body)
  .filter(({ message, logentry }) => [message, message && message.message, logentry && logentry.message].includes('auth_callback_failed'))
  .map(reasonOf)
// Maestro has no sleep, so this waits and reads again.
const until = Date.now() + 30000
let reasons = read()
while (reasons.length === 0 && Date.now() < until) {
  const pause = Date.now() + 1000
  while (Date.now() < pause) { /* waiting */ }
  reasons = read()
}
if (reasons.length === 0) throw new Error('The phone sent no Google callback result to the local Sentry')
if (reasons.some((reason) => reason !== 'exchange_failed')) {
  throw new Error(`Orbit refused the Google callback of the page that it opened (${reasons.join(', ')}), so the code never reached the API`)
}
