import { existsSync, readFileSync, statSync } from "node:fs"
import { join } from "node:path"

import { main, parseArguments } from "../drive.mjs"
import { pullfrogStart, reviewerSecretStore } from "../lib/reviewer-move.mjs"
import { root, same } from "./_harness.mjs"

const N = "lib/reviewer-move.mjs"
const SLUGS = ["thomasluizon/orbit-ui-mobile", "thomasluizon/orbit-api", "thomasluizon/orbit-landing-page"]
const slugOf = (args) => args[args.indexOf("--repo") + 1]

/** A fake gh: `secrets` maps a repository to the token of its secret, and `fail` names the (repository, token) pairs that answer exit 1. */
const fakeGh = (secrets, fail = []) => {
  const calls = []
  const runGh = async (args, input) => {
    calls.push({ args, input })
    if (fail.some(([slug, token]) => slug === slugOf(args) && token === input)) return { status: 1, stdout: "", stderr: `denied for ${input}` }
    secrets[slugOf(args)] = input
    return { status: 0, stdout: "", stderr: "" }
  }
  return { calls, runGh }
}

export const cases = async () => {
  await casesStore()
  casesStart()
  await casesSwap()
  await casesCommand()
}

const casesStart = () => {
  const at = Date.parse("2026-12-03T21:50:00Z")
  const request = { kind: "request", author: "thomasluizon", createdAt: "2026-12-03T21:50:41Z" }
  const start = { kind: null, author: "pullfrog[bot]", createdAt: "2026-12-03T21:50:47Z" }
  same(`${N}: no request after the move is not requested and not started`, pullfrogStart([{ comments: [] }], at), { requested: false, started: false })
  same(`${N}: a request after the move with no Pullfrog comment is requested and not started`, pullfrogStart([{ comments: [request] }], at), { requested: true, started: false })
  same(`${N}: a Pullfrog comment after the request is a start, whether the login is pullfrog or pullfrog[bot]`, [pullfrogStart([{ comments: [request, start] }], at).started, pullfrogStart([{ comments: [request, { ...start, author: "pullfrog" }] }], at).started], [true, true])
  same(`${N}: a request before the move counts for nothing`, pullfrogStart([{ comments: [request, start] }], at + 60_000), { requested: false, started: false })
  same(`${N}: a Pullfrog comment before the request is no start`, pullfrogStart([{ comments: [{ ...start, createdAt: "2026-12-03T21:40:00Z" }, request] }], at).started, false)
  same(`${N}: a Pullfrog comment on another pull request is no start`, pullfrogStart([{ comments: [request] }, { comments: [start] }], at).started, false)
}

const casesStore = async () => {
  const dir = join(root, "reviewer-store")
  const store = reviewerSecretStore({ dir, slugs: SLUGS, runGh: async () => ({ status: 0 }) })
  same(`${N}: a store with no file has no holder and no token`, [store.holder(), store.has("main")], [null, false])
  store.save("main", "token-main")
  same(`${N}: a saved token is a file of mode 0600 in a directory of mode 0700`, [statSync(join(dir, "reviewer-tokens", "main")).mode & 0o777, statSync(join(dir, "reviewer-tokens")).mode & 0o777, store.has("main")], [0o600, 0o700, true])
  same(`${N}: the saved token file holds the token`, readFileSync(join(dir, "reviewer-tokens", "main"), "utf8"), "token-main\n")
  same(`${N}: a row name with a path part is refused`, [store.has("../main"), (() => { try { store.save("../x", "t"); return "saved" } catch { return "refused" } })()], [false, "refused"])
  store.setHolder("main")
  store.clearHolder()
  same(`${N}: clearing the holder removes its file`, [store.holder(), existsSync(join(dir, "reviewer-holder"))], [null, false])
}

const casesSwap = async () => {
  const secrets = {}
  const gh = fakeGh(secrets)
  const store = reviewerSecretStore({ dir: join(root, "reviewer-swap"), slugs: SLUGS, runGh: gh.runGh })
  store.save("old", "token-old")
  store.save("new", "token-new")
  const first = await store.swap("old")
  same(`${N}: a swap sets the secret of each repository from stdin and records the holder`, [first, gh.calls.map((call) => call.args), gh.calls.every((call) => call.input === "token-old"), store.holder()], [{ ok: true }, SLUGS.map((slug) => ["secret", "set", "CLAUDE_CODE_OAUTH_TOKEN", "--repo", slug]), true, "old"])

  const missing = await store.swap("absent")
  same(`${N}: a swap to a row with no saved token gives ok false and a reason, and makes no call`, [missing.ok, missing.reason, gh.calls.length, store.holder()], [false, "no saved Pullfrog token for the row absent", 3, "old"])

  const gh2 = fakeGh(secrets, [[SLUGS[1], "token-new"]])
  const rolling = reviewerSecretStore({ dir: join(root, "reviewer-swap"), slugs: SLUGS, runGh: gh2.runGh })
  const failed = await rolling.swap("new")
  same(`${N}: a swap where repository 2 fails after repository 1 passes puts repository 1 back on the old token and keeps the holder`, [failed.ok, secrets[SLUGS[0]], secrets[SLUGS[1]], secrets[SLUGS[2]], rolling.holder()], [false, "token-old", "token-old", "token-old", "old"])
  same(`${N}: the result reason says that the rollback worked, makes no call for repository 3 and never holds a token`, [failed.reason, gh2.calls.map((call) => slugOf(call.args)), JSON.stringify(failed).includes("token-")], [`the secret did not change in ${SLUGS[1]}; the rollback to the row old worked`, [SLUGS[0], SLUGS[1], SLUGS[0]], false])

  const gh3 = fakeGh(secrets, [[SLUGS[1], "token-new"], [SLUGS[0], "token-old"]])
  const stuck = await reviewerSecretStore({ dir: join(root, "reviewer-swap"), slugs: SLUGS, runGh: gh3.runGh }).swap("new")
  same(`${N}: a rollback that fails says so and keeps the holder`, [stuck.ok, stuck.reason, store.holder()], [false, `the secret did not change in ${SLUGS[1]}; the rollback to the row old failed in ${SLUGS[0]}`, "old"])

  const none = fakeGh({}, [[SLUGS[1], "token-new"]])
  const fresh = reviewerSecretStore({ dir: join(root, "reviewer-fresh"), slugs: SLUGS, runGh: none.runGh })
  fresh.save("new", "token-new")
  const noOld = await fresh.swap("new")
  same(`${N}: a failed swap with no recorded holder says that the rollback is not possible`, [noOld.ok, noOld.reason, fresh.holder()], [false, `the secret did not change in ${SLUGS[1]}; the rollback of ${SLUGS[0]} is not possible: no holder is recorded`, null])

  const first_fails = fakeGh({}, [[SLUGS[0], "token-new"]])
  const early = reviewerSecretStore({ dir: join(root, "reviewer-fresh"), slugs: SLUGS, runGh: first_fails.runGh })
  same(`${N}: a swap that fails in the first repository has nothing to roll back`, [(await early.swap("new")).reason, first_fails.calls.length], [`the secret did not change in ${SLUGS[0]}`, 1])
}

const casesCommand = async () => {
  const TOKEN = `sk-ant-oat01-${"q".repeat(40)}`
  const run = async (argv, { input = `${TOKEN}\n`, dir, before } = {}) => {
    const stateDir = join(root, dir)
    const gh = fakeGh({})
    const lines = []
    before?.(reviewerSecretStore({ dir: stateDir, slugs: SLUGS, runGh: gh.runGh }))
    const code = await main(argv, { out: (line) => lines.push(line), err: (line) => lines.push(line), stdin: async () => input, runGh: gh.runGh, slugs: SLUGS, stateDir })
    return { code, lines, calls: gh.calls, store: reviewerSecretStore({ dir: stateDir, slugs: SLUGS, runGh: gh.runGh }) }
  }
  const saved = await run(["--reviewer-token", "--row", "contact"], { dir: "cmd-row", before: (store) => store.setHolder("old-max") })
  same("drive: --reviewer-token --row saves the token, makes 0 gh calls and leaves the holder", [saved.code, saved.calls.length, saved.store.has("contact"), saved.store.holder()], [0, 0, true, "old-max"])
  same("drive: --reviewer-token --row never prints the token", JSON.stringify(saved.lines).includes(TOKEN), false)
  const reversed = await run(["--row", "contact", "--reviewer-token"], { dir: "cmd-row-reversed" })
  same("drive: --row may come before --reviewer-token", [reversed.code, reversed.calls.length, reversed.store.has("contact")], [0, 0, true])
  const empty = await run(["--reviewer-token", "--row", "contact"], { dir: "cmd-row-empty", input: "\n" })
  same("drive: --reviewer-token --row with an empty stdin exits 2 and saves nothing", [empty.code, empty.store.has("contact")], [2, false])
  const plain = await run(["--reviewer-token"], { dir: "cmd-plain", before: (store) => store.setHolder("old-max") })
  same("drive: a plain --reviewer-token sets the secret in the three repositories and clears the holder", [plain.code, plain.calls.map((call) => slugOf(call.args)), plain.calls.every((call) => call.input === TOKEN), plain.store.holder()], [0, SLUGS, true, null])
  same("drive: a plain --reviewer-token prints each result and never the token", [plain.lines, JSON.stringify([plain.calls.map((call) => call.args), plain.lines]).includes(TOKEN)], [SLUGS.map((slug) => `${slug}: set`), false])
  for (const argv of [["--row", "contact"], ["--reviewer-token", "--row"], ["--reviewer-token", "--row", "../x"], ["--reviewer-token", "--row", "Contact"], ["--reviewer-token", "--row", "a", "--once"]]) {
    same(`drive: ${argv.join(" ")} is a usage error`, typeof parseArguments(argv).error, "string")
  }
  same("drive: --reviewer-token --row <name> parses as the reviewer-token mode with the row", [parseArguments(["--reviewer-token", "--row", "old-max"]).mode, parseArguments(["--reviewer-token", "--row", "old-max"]).row, parseArguments(["--reviewer-token"]).row], ["reviewer-token", "old-max", undefined])
}
