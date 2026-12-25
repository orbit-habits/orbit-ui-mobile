import assert from "node:assert/strict"
import { spawnSync } from "node:child_process"
import { existsSync, mkdtempSync, rmSync, writeFileSync } from "node:fs"
import { homedir, tmpdir } from "node:os"
import { dirname, join } from "node:path"
import { after, before, test } from "node:test"
import { fileURLToPath } from "node:url"
import { context } from "./app.mjs"

/**
 * Ticket 3103: `app.mjs flow android|ios` runs many flows on the same test accounts. A flow that puts an account in Brazilian Portuguese,
 * as `parts/reset-calendar-prompt-pt.js` does, must not leave the next flow in Portuguese: each flow starts in English.
 */
const here = dirname(fileURLToPath(import.meta.url))
const ui = join(here, "..")
const parts = join(ui, ".maestro", "flows", "parts")
const folder = mkdtempSync(join(tmpdir(), "orbit-3103-"))
const sdk = process.env.ANDROID_HOME ?? join(homedir(), "Library", "Android", "sdk")
// The suites of CI run on Linux with no API checkout, no Maestro and no phone, so this test runs only where `app.mjs` can start the phones.
const missing = !existsSync(join(context().api, "src", "Orbit.Api")) ? "the API checkout is not next to this one"
  : spawnSync("dotnet", ["--version"]).error ? "dotnet is not installed, so the API cannot start"
    : spawnSync("maestro", ["--version"]).error ? "Maestro is not installed, so no phone flow can run" : false
const skips = {
  android: missing || (!existsSync(join(sdk, "platform-tools", "adb")) && "the Android SDK is not installed"),
  ios: missing || ((process.platform !== "darwin" || !existsSync("/Applications/Xcode.app")) && "Xcode is not installed"),
}
const PLATFORMS = Object.keys(skips).filter((platform) => !skips[platform])
const app = (...args) => spawnSync(process.execPath, [join(here, "app.mjs"), ...args], { cwd: ui, encoding: "utf8", env: process.env, maxBuffer: 1 << 26 })

const write = () => {
  writeFileSync(join(folder, "leaves-portuguese.yaml"), `appId: org.useorbit.app
---
- runScript:
    file: ${join(parts, "reset-calendar-prompt-pt.js")}
`)
  writeFileSync(join(folder, "language-of-account.js"), `const headers = { 'Content-Type': 'application/json' }
http.post(\`\${API}/api/auth/send-code\`, { headers, body: JSON.stringify({ email: EMAIL }) })
const { token } = json(http.post(\`\${API}/api/auth/verify-code\`, { headers, body: JSON.stringify({ email: EMAIL, code: CODE }) }).body)
const profile = json(http.get(\`\${API}/api/profile\`, { headers: { Authorization: \`Bearer \${token}\` } }).body)
if (profile.language !== 'en') throw new Error(\`The flow starts with the account in \${profile.language}, not en\`)
`)
  writeFileSync(join(folder, "opens-in-english.yaml"), `appId: org.useorbit.app
---
- runScript:
    file: language-of-account.js
- runFlow: ${join(parts, "sign-in.yaml")}
- extendedWaitUntil:
    visible: "Today"
    timeout: 30000
- assertNotVisible: "Hoje"
`)
}

before(() => {
  if (PLATFORMS.length === 0) return
  write()
  const up = app("up", ...PLATFORMS)
  assert.equal(up.status, 0, `the app does not start:\n${up.stdout}\n${up.stderr}`)
}, { timeout: 2_400_000 })

after(() => rmSync(folder, { recursive: true, force: true }))


for (const platform of Object.keys(skips)) {
  test(`on ${platform}, a flow opens in English after a flow that left the account in Portuguese`, { skip: skips[platform], timeout: 3_600_000 }, () => {
    const run = app("flow", platform, join(folder, "leaves-portuguese.yaml"), join(folder, "opens-in-english.yaml"))
    assert.equal(run.status, 0, `${run.stdout}\n${run.stderr}`)
    assert.match(run.stdout, new RegExp(`pass ${platform} .*opens-in-english\\.yaml`))
  })
}
