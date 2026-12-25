import assert from "node:assert/strict"
import { spawnSync } from "node:child_process"
import { dirname, join } from "node:path"
import test from "node:test"
import { fileURLToPath } from "node:url"

const mobile = join(dirname(fileURLToPath(import.meta.url)), "..", "apps", "mobile")
const WALK_DAYS = new Set([1, 3, 5])

/** A zone whose local date is Monday, Wednesday or Friday now, the days of the "Walk" starter, or UTC when no zone has one (a Saturday to Sunday night). */
const zoneOnWalkDay = (now = Date.now()) => {
  for (let hours = -12; hours <= 14; hours++) {
    if (WALK_DAYS.has(new Date(now + hours * 3_600_000).getUTCDay())) return hours === 0 ? "UTC" : `Etc/GMT${hours > 0 ? "-" : "+"}${Math.abs(hours)}`
  }
  return "UTC"
}

// Ticket 3095: the test.yml job "Mobile 1" went red on main on Friday 25 December 2026. The saved plan tests of a new signed-out start
// read the real clock, and on a day of their "Walk every Mon, Wed and Fri" habit the last screen rightly names Today. It runs them
// with the CI command in a zone where the local day is a walk day, and keeps the failure output in the message.
test("the mobile saved plan tests of a new start pass on a walk day", { timeout: 10 * 60 * 1000 }, () => {
  const zone = zoneOnWalkDay()
  const run = spawnSync(join("..", "..", "node_modules", ".bin", "vitest"), ["run", "__tests__/components/onboarding/guided-onboarding-flow.test.tsx", "-t", "a new signed-out Android start"], {
    cwd: mobile,
    encoding: "utf8",
    env: { ...process.env, CI: "true", TZ: zone, NO_COLOR: "1", VITE_CONFIG_NATIVE_IGNORE_WARNING: "true" },
  })
  assert.equal(run.status, 0, `TZ=${zone}\n${run.stdout}\n${run.stderr}`.slice(-4000))
  assert.match(run.stdout, /Tests\s+8 passed/, "the eight saved plan tests run")
})
