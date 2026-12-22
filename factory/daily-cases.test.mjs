import assert from "node:assert/strict"
import { spawnSync } from "node:child_process"
import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, symlinkSync, writeFileSync } from "node:fs"
import { tmpdir } from "node:os"
import { dirname, join } from "node:path"
import { after, before, test } from "node:test"
import { fileURLToPath } from "node:url"
import { context, psql, TEST_CODE } from "./app.mjs"

// The factory turns the failed AI turns of production into a pull request once a day (orbit-habits/orbit-tickets#3023), here
// on the real API and database of a slot. web1 is the account that the setting names, web0 is the admin, and web2 is no admin.
// The origin of the pull request is a local bare repository with the commit of this checkout as `main`, and GitHub is the
// only stand-in: it records the pull request that the step asks for.
const here = dirname(fileURLToPath(import.meta.url))
const ui = join(here, "..")
const { ports, api: apiCheckout } = context()
const origin = `http://localhost:${ports.api}`
const NAMED = "web1@orbit.test"
const ADMIN = "web0@orbit.test"
const OTHER = "web2@orbit.test"
const REFUSED = "Rename a habit that is gone"
const DAY = 86_400_000

const missing = !existsSync(join(apiCheckout, "src", "Orbit.Api")) ? "the API checkout is not next to this one"
  : spawnSync("dotnet", ["--version"]).error || spawnSync("docker", ["--version"]).error ? "dotnet or docker is not installed, so the API cannot start" : false

const scratch = mkdtempSync(join(tmpdir(), "daily-cases-"))
const root = join(scratch, "factory")
process.env.ORBIT_FACTORY_ROOT = root
for (const [name, value] of [["NAME", "Orbit factory test"], ["EMAIL", "factory@orbit.test"]]) {
  process.env[`GIT_AUTHOR_${name}`] = value
  process.env[`GIT_COMMITTER_${name}`] = value
}
const { BRANCH, CASES_FILE, dailyCases } = await import("./daily-cases.mjs")

const must = (program, args, options = {}) => {
  const run = spawnSync(program, args, { encoding: "utf8", ...options })
  assert.equal(run.status, 0, `${program} ${args.join(" ")}\n${run.stdout}${run.stderr}`)
  return run.stdout.trim()
}
const factory = (...args) => must("node", [join(here, "app.mjs"), ...args])

const stopped = async () => {
  for (let attempt = 0; attempt < 60 && await fetch(`${origin}/health`).then(() => true, () => false); attempt++)
    await new Promise((resolve) => setTimeout(resolve, 500))
}

const call = async (method, path, token, body) => {
  const response = await fetch(`${origin}/api/${path}`, {
    method,
    headers: { ...(body && !(body instanceof FormData) ? { "content-type": "application/json" } : {}), ...(token ? { authorization: `Bearer ${token}` } : {}) },
    body: body instanceof FormData ? body : body && JSON.stringify(body),
  })
  const text = await response.text()
  return { status: response.status, text, json: () => JSON.parse(text) }
}

const signIn = async (email) => {
  assert.equal((await call("POST", "auth/send-code", null, { email, language: "en" })).status, 200)
  const verified = await call("POST", "auth/verify-code", null, { email, code: TEST_CODE, language: "en" })
  assert.equal(verified.status, 200, verified.text)
  return verified.json()
}

const idOf = (email) => psql(`SELECT "Id" FROM "Users" WHERE "Email" = '${email}'`, ports.database)

/** One origin of the ui repository: `main` is the commit of this checkout, and the objects are the ones of this checkout. */
function repository() {
  const folder = mkdtempSync(join(scratch, "repo-"))
  const bare = join(folder, "origin.git")
  must("git", ["init", "-q", "--bare", bare])
  writeFileSync(join(bare, "objects", "info", "alternates"), `${join(must("git", ["rev-parse", "--path-format=absolute", "--git-common-dir"], { cwd: ui }), "objects")}\n`)
  must("git", ["update-ref", "refs/heads/main", must("git", ["rev-parse", "HEAD"], { cwd: ui })], { cwd: bare })
  const source = join(folder, "source")
  must("git", ["clone", "-q", "--shared", "--no-checkout", bare, source])
  return { bare, source }
}

const show = (bare, ref) => spawnSync("git", ["show", `${ref}:${CASES_FILE}`], { cwd: bare, encoding: "utf8" })
const caseCount = (text) => text.match(/failedTurn: /g)?.length ?? 0
const logLines = () => (existsSync(join(root, "logs", "factory.log")) ? readFileSync(join(root, "logs", "factory.log"), "utf8").trim().split("\n").filter(Boolean) : [])
const prepare = async (folder) => symlinkSync(join(ui, "node_modules"), join(folder, "node_modules"))

/** GitHub: the pull request that the step opens, and the open pull request of the branch when it lists one. */
function github() {
  const created = []
  return {
    created,
    gh: async (args) => {
      if (args[0] === "pr" && args[1] === "list") return JSON.stringify(created.map((url) => ({ url })))
      if (args[0] === "pr" && args[1] === "create") {
        created.push(`https://github.com/orbit-habits/orbit-ui-mobile/pull/${created.length + 1}`)
        return created.at(-1)
      }
      throw new Error(`unexpected gh ${args.join(" ")}`)
    },
  }
}

let admin
let other
before(async () => {
  if (missing) return
  factory("up", "web")
  for (const email of [NAMED, ADMIN, OTHER]) await signIn(email)
  psql(`UPDATE "Users" SET "IsAdmin" = (("Email") = '${ADMIN}') WHERE "Email" IN ('${NAMED}', '${ADMIN}', '${OTHER}')`, ports.database)
  factory("stop", "api")
  await stopped()
  must("node", [join(here, "app.mjs"), "up", "web"], { env: { ...process.env, FailedTurnCapture__AccountIds: idOf(NAMED) } })
  admin = await signIn(ADMIN)
  other = await signIn(OTHER)
})

after(async () => {
  rmSync(scratch, { recursive: true, force: true })
  if (missing) return
  factory("stop", "api")
  await stopped()
  factory("up", "web")
})

test("the daily step opens one pull request with one new case for one failed turn, and a second run on the same record adds nothing", { skip: missing }, async () => {
  const { bare, source } = repository()
  const { created, gh } = github()
  const main = show(bare, "main").stdout
  const run = (now) => dailyCases({ now, origin, source, prepare, gh, readParameter: () => admin.refreshToken })
  const start = Date.now()

  // The reset of the account removes the records that an earlier run left in this database.
  const named = (await signIn(NAMED)).token
  assert.equal((await call("POST", "profile/reset", named)).status, 200)
  for (const path of ["onboarding", "tour", "import-prompt/dismiss"]) await call("PUT", `profile/${path}`, named)
  assert.equal((await call("POST", "habits", named, { title: "Walk", frequencyUnit: "Day", frequencyQuantity: 1 })).status, 201)

  const quiet = await run(start)
  assert.match(quiet, /0 case\(s\) added\. No pull request\./)
  assert.deepEqual(created, [], "a day with no failed turn opens no pull request")
  assert.notEqual(show(bare, BRANCH).status, 0, "a day with no failed turn pushes no branch")
  const saved = JSON.parse(readFileSync(join(root, "state", "admin-session.json"), "utf8")).refreshToken
  assert.ok(saved && saved !== admin.refreshToken, "the factory keeps the refresh token that replaced the given one")

  const form = new FormData()
  form.set("message", REFUSED)
  const turn = await call("POST", "chat/stream", named, form)
  assert.match(turn.text, /I could not prepare that change yet/)

  assert.equal(await run(start + DAY / 2), null, "the step runs once a day")
  const opened = await run(start + DAY)
  assert.match(opened, /1 failed turn\(s\) read, 1 case\(s\) added\. Opened https:\/\/github\.com\/orbit-habits\/orbit-ui-mobile\/pull\/1\./)
  assert.equal(created.length, 1)
  const branch = show(bare, BRANCH)
  assert.equal(branch.status, 0, branch.stderr)
  assert.equal(caseCount(branch.stdout), caseCount(main) + 1, "the branch holds one new case")
  assert.ok(branch.stdout.includes(JSON.stringify(REFUSED)), "the message of the failed turn is the phrasing of the case")
  assert.ok(branch.stdout.trimEnd().endsWith(`pt-BR: []`), "the case comes at the end of the file")
  assert.match(branch.stdout, /^failedTurnsAfter: "/m, "the file holds the time of the record that it took")
  const head = must("git", ["rev-parse", BRANCH], { cwd: bare })
  assert.equal(must("git", ["rev-parse", `${BRANCH}^`], { cwd: bare }), must("git", ["rev-parse", "main"], { cwd: bare }), "the branch is one commit on main")

  const again = await run(start + 2 * DAY)
  assert.match(again, /1 case\(s\) added\. https:\/\/github\.com\/orbit-habits\/orbit-ui-mobile\/pull\/1 already holds them\./)
  assert.equal(created.length, 1, "the open pull request already holds the record")
  assert.equal(must("git", ["rev-parse", BRANCH], { cwd: bare }), head)

  must("git", ["update-ref", "refs/heads/main", head], { cwd: bare })
  const merged = await run(start + 3 * DAY)
  assert.match(merged, /0 case\(s\) added\. No pull request\./, "a record that main took is never taken again")
  assert.equal(created.length, 1)
  assert.equal(must("git", ["rev-parse", BRANCH], { cwd: bare }), head)

  const log = logLines()
  assert.deepEqual(log.map((line) => line.replace(/^\S+ \S+ /, "")), [quiet, opened, again, merged], "each run writes one line")
  const tokens = [admin.refreshToken, admin.token, JSON.parse(readFileSync(join(root, "state", "admin-session.json"), "utf8")).refreshToken]
  assert.ok(tokens.every((token) => !log.join("\n").includes(token)), "no token reaches the log")
  assert.ok(!existsSync(join(root, "runs", "failed-turn-cases")), "the step removes its checkout")
})

test("a run with no access, or with an API that fails, writes one line to the log and throws nothing", { skip: missing }, async () => {
  const cases = [
    { name: "no access", options: { root: join(scratch, "none"), readParameter: () => null }, line: /failed turn cases stopped: no admin access: give the refresh token of an admin/ },
    { name: "a refused token", options: { root: join(scratch, "refused"), readParameter: () => "not-a-refresh-token" }, line: /failed turn cases stopped: no admin access/ },
    { name: "an API that is down", options: { root: join(scratch, "down"), origin: "http://localhost:9", readParameter: () => other.refreshToken }, line: /failed turn cases stopped: the admin session refresh did not reach the API/ },
    { name: "an account that is no admin", options: { root: join(scratch, "forbidden"), readParameter: () => other.refreshToken }, line: /failed turn cases stopped: failed-turns\.mjs stopped: Error: The failed turn read answered HTTP 403\./ },
  ]
  for (const { name, options, line } of cases) {
    const { bare, source } = repository()
    const { created, gh } = github()
    mkdirSync(options.root, { recursive: true })
    const before = logLines().length
    const outcome = await dailyCases({ origin, source, prepare, gh, ...options })
    assert.match(outcome, line, name)
    assert.equal(logLines().length, before + 1, `${name} writes one line`)
    assert.match(logLines().at(-1), line, name)
    assert.deepEqual(created, [], `${name} opens no pull request`)
    assert.notEqual(show(bare, BRANCH).status, 0, `${name} pushes no branch`)
    assert.ok(!existsSync(join(options.root, "runs", "failed-turn-cases")), `${name} leaves no checkout`)
  }
})
