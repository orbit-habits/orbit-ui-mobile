import assert from "node:assert/strict"
import { spawnSync } from "node:child_process"
import { existsSync } from "node:fs"
import { request } from "node:http"
import { dirname, join } from "node:path"
import { after, test } from "node:test"
import { fileURLToPath } from "node:url"
import { apiEnvironment, background, context, forgetSignIns, psql, stop, TEST_ACCOUNTS, until } from "./app.mjs"

// Ticket 3078: an `up` that stops at the time limit of the API leaves the API starting in the background. The next `up` finds it
// healthy, and it must still set the version floor and the flags, or the development app cannot sign in.
const here = dirname(fileURLToPath(import.meta.url))
const ui = join(here, "..")
const target = context()
const { ports } = target
const apiOrigin = `http://localhost:${ports.api}`
const DEVELOPMENT_APP = "1.1.4"
const FLAG = "ai_block_first"

const missing = !existsSync(join(target.api, "src", "Orbit.Api"))
  ? "the API checkout is not next to this one"
  : spawnSync("dotnet", ["--version"]).error || spawnSync("docker", ["--version"]).error
    ? "dotnet or docker is not installed, so the API cannot start"
    : false

const app = (...args) => spawnSync("node", [join(here, "app.mjs"), ...args], { cwd: ui, encoding: "utf8" })
const floor = () => psql(`SELECT "Value" FROM "AppConfigs" WHERE "Key" = 'MinSupportedVersion'`, ports.database)
const flagOn = () => psql(`SELECT "Enabled" FROM "AppFeatureFlags" WHERE "Key" = '${FLAG}'`, ports.database) === "t"

/** One call on its own connection, because `up` replaces the API process and a kept connection to the old one is reset. */
const call = (path, { method = "GET", headers = {}, body } = {}) =>
  new Promise((done, fail) => {
    const sent = request(`${apiOrigin}${path}`, { method, headers, agent: false, timeout: 60_000 }, (response) => {
      let text = ""
      response.setEncoding("utf8").on("data", (chunk) => { text += chunk }).once("end", () => done({ status: response.statusCode, body: text }))
    })
    sent.once("timeout", () => sent.destroy(new Error(`${method} ${path} timed out`))).once("error", fail).end(body)
  })

/** The development app asks for a sign-in code. */
function sendCodeFromDevelopmentApp() {
  forgetSignIns(ports)
  return call("/api/auth/send-code", {
    method: "POST",
    headers: { "content-type": "application/json", "x-app-version": DEVELOPMENT_APP },
    body: JSON.stringify({ email: TEST_ACCOUNTS.android.email, language: "en" }),
  })
}

/** The state that a timed-out `up` leaves: the API of the migration started in the background, with api.pid, and no UPDATE ran. */
async function apiLeftByTimedOutUp() {
  stop(target, "api")
  psql(`UPDATE "AppConfigs" SET "Value" = '1.3.11' WHERE "Key" = 'MinSupportedVersion'`, ports.database)
  psql(`UPDATE "AppFeatureFlags" SET "Enabled" = false WHERE "Key" = '${FLAG}'`, ports.database)
  const log = background(target, "api", "dotnet", ["run", "--no-build", "--no-launch-profile", "--project", "src/Orbit.Api"], {
    cwd: target.api,
    env: { ...process.env, ...apiEnvironment(ports) },
  })
  await until("The API", async () => (await call("/health").catch(() => null))?.status === 200, 300, log)
}

after(() => {
  if (missing) return
  // Leaves a working API for the next flow, also when the test failed.
  psql(`UPDATE "AppConfigs" SET "Value" = '0.0.0' WHERE "Key" = 'MinSupportedVersion'`, ports.database)
  stop(target, "api")
  app("up", "web")
})

test("up sets the version floor and the flags on an API that an earlier up left starting", { skip: missing, timeout: 900_000 }, async () => {
  const first = app("up", "web")
  assert.equal(first.status, 0, first.stdout + first.stderr)
  await apiLeftByTimedOutUp()
  // The phone opens before the second `up`, so the API already holds the floor of the migration in its cache.
  const blocked = await sendCodeFromDevelopmentApp()
  assert.equal(blocked.status, 426, `the API of the migration must stop app ${DEVELOPMENT_APP}: ${blocked.status} ${blocked.body}`)

  const second = app("up", "web")
  assert.equal(second.status, 0, second.stdout + second.stderr)

  assert.equal(floor(), "0.0.0")
  assert.equal(flagOn(), true, `${FLAG} must be on after up`)
  const signIn = await sendCodeFromDevelopmentApp()
  assert.equal(signIn.status, 200, `app ${DEVELOPMENT_APP} must get a sign-in code after up: ${signIn.status} ${signIn.body}`)
})

// Ticket 2226: the API retired the flag of the old AI path. A database of the old API holds the row and its account targets,
// and the migration of the new API deletes both when `up` starts it.
const RETIRED_FLAG = "ai_change_plan"
const retiredRows = () => [
  psql(`SELECT count(*) FROM "AppFeatureFlags" WHERE "Key" = '${RETIRED_FLAG}'`, ports.database),
  psql(`SELECT count(*) FROM "AppFeatureFlagAccounts" WHERE "FlagKey" = '${RETIRED_FLAG}'`, ports.database),
]

test("up deletes the row and the account targets of the retired ai_change_plan flag", { skip: missing, timeout: 900_000 }, () => {
  const first = app("up", "web")
  assert.equal(first.status, 0, first.stdout + first.stderr)
  stop(target, "api")
  psql(`INSERT INTO "AppFeatureFlags" ("Key", "Enabled", "PlanRequirement", "Description", "UpdatedAtUtc") VALUES ('${RETIRED_FLAG}', true, NULL, 'On for every account', now()) ON CONFLICT ("Key") DO NOTHING`, ports.database)
  psql(`INSERT INTO "AppFeatureFlagAccounts" ("FlagKey", "UserId", "CreatedAtUtc") SELECT '${RETIRED_FLAG}', "Id", now() FROM "Users" ON CONFLICT DO NOTHING`, ports.database)
  psql(`DELETE FROM "__EFMigrationsHistory" WHERE "MigrationId" LIKE '%_RemoveAiChangePlanFlag'`, ports.database)
  assert.equal(retiredRows()[0], "1", "the database of the old API holds the flag row")
  assert.notEqual(retiredRows()[1], "0", "the database of the old API holds account targets of the flag")

  const up = app("up", "web")
  assert.equal(up.status, 0, up.stdout + up.stderr)
  assert.deepEqual(retiredRows(), ["0", "0"], `up must leave no row of ${RETIRED_FLAG}`)
})
