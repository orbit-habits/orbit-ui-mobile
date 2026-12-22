if (BUSY_ANDROID_FIXTURE) {
  const path = typeof STOP !== 'undefined' ? 'normal-layout' : typeof FROZEN !== 'undefined' ? 'frozen-layout' : 'busy-layout'
  const response = http.post(`${BUSY_ANDROID_FIXTURE}/${path}`, { body: '{}' })
  if (response.status !== 204) {
    throw new Error(`Could not switch Android layout load (${path}): ${response.status} ${response.body}`)
  }
}
