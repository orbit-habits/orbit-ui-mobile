const events = json(http.get(`${SENTRY}/first-session?since=${FLOW_START}`).body)
  .filter(e => e.platform === maestro.platform)
  .sort((a, b) => a.sequence - b.sequence)
const steps = events.map(e => e.stage).join(',')
if (steps !== 'first_open,screen_visible,provider_selected,challenge_result,auth_success,save_result') {
  throw new Error('Unexpected first session steps: ' + steps)
}
if (events[2].provider !== 'magic_code' || events[3].result !== 'success' || events[5].result !== 'existing_account') {
  throw new Error('Expected email sign-in with an existing plan')
}
if (!events.every((e, i) => e.version === 2 && e.build && e.elapsed_bucket && ['en', 'pt-BR'].includes(e.locale)
    && e.sequence === i + 1 && e.distinct_id === events[0].distinct_id && e.$process_person_profile === false)) {
  throw new Error('Missing anonymous first session context')
}
