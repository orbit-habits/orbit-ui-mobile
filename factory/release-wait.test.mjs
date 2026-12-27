import assert from "node:assert/strict"
import { test } from "node:test"
import { floorOf, waitsForRelease } from "./run.mjs"

// Ticket 3136: #2124 had to wait until people had the build of #2123, but #2123 had no deploy-first label, so the factory
// started #2124 one hour after the merge while both stores still served 1.3.230.
const MERGED = "2026-12-27T01:50:57Z"
const flagRemoval = (body, labels = ["repo:ui"]) => ({
  number: 2124,
  body,
  blockedBy: { nodes: [{ number: 2123, closedAt: "2026-12-27T02:00:00Z", labels: { nodes: labels.map((name) => ({ name })) } }] },
})

/** The GitHub deployments of production, newest first: the web of one commit and the store versions with the time of their commit. */
function production({ web = "2026-12-27T00:48:46Z", stores = { "1.3.230": "2026-12-26T20:00:00Z" }, floor = "1.3.131" } = {}) {
  const asked = []
  const newest = Object.keys(stores).at(-1)
  return {
    asked,
    store: async () => newest,
    commitTime: async (repository, environment, task, version) => {
      asked.push(`${environment}/${task}`)
      return Date.parse(task === "deploy" ? web : stores[version])
    },
    firstVersion: async (repository, environment, task, since) =>
      Object.entries(stores).find(([, at]) => Date.parse(at) >= since)?.[0] ?? null,
    floor: async () => floor,
  }
}

const released = { "1.3.230": "2026-12-26T20:00:00Z", "1.3.231": "2026-12-28T01:00:00Z" }

test("a ticket whose text waits for the build of its blocker waits for the web and both stores, also with no label on the blocker", async () => {
  const ticket = flagRemoval("Remove the orbit_guided_flows flag.\n\nWait until people have the build of #2123 (orbit-ui-mobile #3988) in the stores.")
  const today = production()
  assert.equal(await waitsForRelease(ticket, today), true)
  const out = production({ web: "2026-12-28T01:00:00Z", stores: released })
  assert.equal(await waitsForRelease(ticket, out), false)
  assert.deepEqual(out.asked, ["production/deploy", "production/android-release", "production/ios-release"])
  assert.equal(await waitsForRelease(ticket, production({ web: MERGED, stores: { "1.3.230": "2026-12-26T20:00:00Z" } })), true)
})

test("a ticket that waits for the version floor starts only when production refuses every app without its blocker", async () => {
  const ticket = flagRemoval("Blocked by #2123\n\nStart only after MinSupportedVersion in production reaches the build of #2123.")
  const stores = { web: "2026-12-28T01:00:00Z", stores: released }
  assert.equal(await waitsForRelease(ticket, production(stores)), true)
  assert.equal(await waitsForRelease(ticket, production({ ...stores, floor: "1.3.230" })), true)
  assert.equal(await waitsForRelease(ticket, production({ ...stores, floor: "1.3.231" })), false)
  assert.equal(await waitsForRelease(ticket, production({ ...stores, floor: "1.4.0" })), false)
  assert.equal(await waitsForRelease(flagRemoval("", ["repo:ui", "deploy-first:production/min-version"]), production(stores)), true)
  assert.equal(await waitsForRelease(flagRemoval("Wait until the floor is raised past the build of #2123."), production(stores)), true)
})

test("a ticket waits only for the releases that its text names, and never when it raises the floor itself", async () => {
  const quiet = production()
  assert.equal(await waitsForRelease(flagRemoval("Blocked by #2123\n\nThe store screenshots show the new screen."), quiet), false)
  assert.equal(await waitsForRelease(flagRemoval("After #2123, raise MinSupportedVersion to the version that has it."), production({ web: "2026-12-28T01:00:00Z", stores: released })), false)
  assert.deepEqual(quiet.asked, [])
  const web = production({ web: "2026-12-28T01:00:00Z" })
  assert.equal(await waitsForRelease(flagRemoval("Wait until #2123 is released."), web), false)
  assert.deepEqual(web.asked, ["production/deploy"])
  assert.equal(await waitsForRelease(flagRemoval("Wait until #2123 is released.", ["repo:api"]), production()), true)
})

test("the floor is the version that the API names when it refuses an app that is too old", async () => {
  const answer = (status, body) => async (url, { headers }) => {
    assert.equal(headers["X-App-Version"], "0.0.0")
    return new Response(JSON.stringify(body), { status })
  }
  assert.equal(await floorOf("https://api.useorbit.org/health", answer(426, { upgradeRequired: true, minVersion: "1.3.131" })), "1.3.131")
  assert.equal(await floorOf("https://api.useorbit.org/health", answer(200, { status: "ok" })), "0.0.0")
  await assert.rejects(floorOf("https://api.useorbit.org/health", answer(503, {})), /503/)
})
