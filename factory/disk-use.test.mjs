import assert from "node:assert/strict"
import { existsSync, mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs"
import { tmpdir } from "node:os"
import { dirname, join } from "node:path"
import { test } from "node:test"
import { dropDeviceLogs, removeAvd, simulatorsOf, whileGone } from "./app.mjs"
import { freeGb, hasRoom } from "./run.mjs"

// Ticket 3296: the phones of the places held 168 GB and their device logs 19 GB, because no step deleted them.
const folder = (t) => {
  const path = mkdtempSync(join(tmpdir(), "disk-use-"))
  t.after(() => rmSync(path, { recursive: true, force: true }))
  return path
}
const put = (path) => {
  mkdirSync(dirname(path), { recursive: true })
  writeFileSync(path, "x")
}

test("the end of a job deletes the Android phone of its place and no other phone", (t) => {
  const avds = folder(t)
  for (const name of ["Orbit_Factory_1", "Orbit_Factory_10", "Orbit_Store_API_35"]) {
    put(join(avds, `${name}.avd`, "userdata.img"))
    put(join(avds, `${name}.ini`))
  }
  removeAvd("Orbit_Factory_1", avds)
  const left = (name) => [existsSync(join(avds, `${name}.avd`)), existsSync(join(avds, `${name}.ini`))]
  assert.deepEqual(left("Orbit_Factory_1"), [false, false])
  assert.deepEqual(left("Orbit_Factory_10"), [true, true])
  assert.throws(() => removeAvd("Orbit_Store_API_35", avds), /not a phone of the factory/)
  assert.deepEqual(left("Orbit_Store_API_35"), [true, true])
})

test("the end of a job deletes the iPhone and the tablet of its place and no other simulator", () => {
  const named = (name) => ({ name, udid: name })
  const listed = { devices: {
    "iOS-27-0": ["Orbit Factory 1", "Orbit Factory 1 Tablet", "Orbit Factory 10", "iPhone 18 Pro Max"].map(named),
    "iOS-26-0": ["Orbit Factory 1", "Orbit Factory 2 Tablet"].map(named),
  } }
  assert.deepEqual(simulatorsOf(listed, "Orbit Factory 1").map(({ udid }) => udid), ["Orbit Factory 1", "Orbit Factory 1 Tablet", "Orbit Factory 1"])
  assert.deepEqual(simulatorsOf(listed, "iPhone 18 Pro Max"), [])
})

test("a flow that passes loses its device log and keeps its other files", (t) => {
  const output = folder(t)
  const log = join(output, "2026-01-01", "device-simulator.log")
  const picture = join(output, "2026-01-01", "step.png")
  for (const file of [log, picture]) put(file)
  dropDeviceLogs(output)
  assert.deepEqual([existsSync(log), existsSync(picture)], [false, true])
  assert.doesNotThrow(() => dropDeviceLogs(join(output, "missing")))
})

test("no new work starts below the free space of the config, and the factory says so one time", () => {
  assert.ok(freeGb(tmpdir()) > 0)
  const said = []
  const room = hasRoom((line) => said.push(line))
  assert.deepEqual([80, 59, 58, 61, 90].map((free) => room(free, 60)), [true, false, false, true, true])
  assert.deepEqual(said, ["the disk has 59 GB free, less than 60: no new work starts", "the disk has 61 GB free: work starts again"])
})

test("an emulator that crashes at its start starts again, and any other error stops at once", async () => {
  const starts = (outcomes) => {
    let count = 0
    const start = async () => {
      const outcome = outcomes[count]
      count += 1
      if (outcome) throw new Error(outcome)
      return count
    }
    return { start, count: () => count }
  }
  const crashed = starts(["crash", "crash", null])
  assert.equal(await whileGone(crashed.start, async () => true), 3)
  const always = starts(["crash", "crash", "crash", null])
  await assert.rejects(whileGone(always.start, async () => true), /crash/)
  assert.equal(always.count(), 3)
  const other = starts(["no space", null])
  await assert.rejects(whileGone(other.start, async () => false), /no space/)
  assert.equal(other.count(), 1)
})
