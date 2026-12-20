const response = http.get(`${VERSION_GATE_FIXTURE}/ios-store-url`)
if (response.status !== 200) {
  throw new Error(`Could not read the simulator's store handoff: ${response.status} ${response.body}`)
}

const urls = JSON.parse(response.body)
const expected = `https://apps.apple.com/app/id${IOS_APP_STORE_ID}`
if (urls.length !== 1 || urls[0] !== expected) {
  throw new Error(`Expected Orbit to open ${expected} once. Opened ${JSON.stringify(urls)}.`)
}
