// A run with no load fixture keeps the normal layout and still checks the sheet.
if (typeof BUSY_ANDROID_FIXTURE !== 'undefined' && BUSY_ANDROID_FIXTURE) {
  const path = MODE === 'normal' ? 'normal-layout' : 'busy-layout'
  const response = http.post(`${BUSY_ANDROID_FIXTURE}/${path}`, { body: '{}' })
  if (response.status !== 204) {
    throw new Error(`Could not switch Android layout load (${path}): ${response.status} ${response.body}`)
  }
}
