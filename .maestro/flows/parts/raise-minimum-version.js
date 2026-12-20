const response = http.post(`${VERSION_GATE_FIXTURE}/minimum-version`, { body: '{}' })
if (response.status !== 204) {
  throw new Error(`Could not raise the minimum version: ${response.status} ${response.body}`)
}
