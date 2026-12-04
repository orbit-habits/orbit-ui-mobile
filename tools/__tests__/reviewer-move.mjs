import { existsSync, readFileSync, statSync } from "node:fs"
import { join } from "node:path"

import { pullfrogStart, reviewerSecretStore, reviewerTarget } from "../lib/reviewer-move.mjs"
import { root, same } from "./_harness.mjs"

const row = (name, extra = {}) => ({ name, runner: "claude", workers: 3, ...extra })
const pace = (stopped, free = 1, limitedUntil = stopped ? 1 : null) => ({ stopped, free, limitedUntil })

export const cases = async () => {
  await casesStore()
  const rows = [row("main"), row("a"), row("b"), row("gem", { runner: "gemini" })]
  const all = ["main", "a", "b", "gem"]
  const target = (paces, extra = {}) => reviewerTarget({ rows, paces, known: all, declared: "main", ...extra })
  same("lib/reviewer-move.mjs: a Reviewer row that is not stopped keeps the role", target({ main: pace(false), a: pace(false) }), null)
  same("lib/reviewer-move.mjs: a weekly pace stop of the Reviewer row (no usage limit) never moves the role", target({ main: pace(true, 1, null), a: pace(false, 3) }), null)
  same("lib/reviewer-move.mjs: no declared Reviewer row gives no move", target({ main: pace(true), a: pace(false) }, { declared: null }), null)
  same("lib/reviewer-move.mjs: the stopped Reviewer row gives the role to the claude row with the most free slots", target({ main: pace(true), a: pace(false, 1), b: pace(false, 2), gem: pace(false, 9) }), "b")
  same("lib/reviewer-move.mjs: a tie in free slots goes to the first row in table order", target({ main: pace(true), a: pace(false, 2), b: pace(false, 2) }), "a")
  same("lib/reviewer-move.mjs: a stopped row, a row with no login and a row with 0 workers never take the role", reviewerTarget({ rows: [row("main"), row("a"), row("b"), row("c", { workers: 0 })], paces: { main: pace(true), a: pace(true), b: pace(false), c: pace(false, 5) }, known: ["main", "a", "c"], declared: "main" }), null)
  same("lib/reviewer-move.mjs: a gemini row never takes the role", target({ main: pace(true), a: pace(true), b: pace(true), gem: pace(false, 3) }), null)

  const at = Date.parse("2026-12-03T21:50:00Z")
  const comment = (kind, author, createdAt) => ({ kind, author, createdAt })
  const request = comment("request", "owner", "2026-12-03T21:50:41Z")
  const start = comment(null, "pullfrog", "2026-12-03T21:50:47Z")
  same("lib/reviewer-move.mjs: a request after the move with no Pullfrog comment is requested and not started", pullfrogStart([{ comments: [request] }], at), { requested: true, started: false })
  same("lib/reviewer-move.mjs: a Pullfrog comment after the request is a start, whether the login is pullfrog or pullfrog[bot]", [pullfrogStart([{ comments: [request, start] }], at).started, pullfrogStart([{ comments: [request, { ...start, author: "pullfrog[bot]" }] }], at).started], [true, true])
  same("lib/reviewer-move.mjs: a request before the move and a Pullfrog comment before the request count for nothing", [pullfrogStart([{ comments: [request] }], at + 60_000), pullfrogStart([{ comments: [{ ...start, createdAt: "2026-12-03T21:40:00Z" }, request] }], at).started], [{ requested: false, started: false }, false])
  same("lib/reviewer-move.mjs: a Pullfrog comment on another pull request is no start", pullfrogStart([{ comments: [request] }, { comments: [start] }], at).started, false)
}

export const casesStore = async () => {
  const dir = join(root, "reviewer-store")
  const calls = []
  const runGh = async (args, input) => { calls.push({ args, input }); return { status: args.includes("thomasluizon/orbit-api") && failApi ? 1 : 0 } }
  let failApi = false
  const store = reviewerSecretStore({ dir, slugs: ["thomasluizon/orbit-ui-mobile", "thomasluizon/orbit-api"], runGh })
  same("lib/reviewer-move.mjs: a store with no file has no holder and no token", [store.holder(), store.has("main")], [null, false])
  store.save("main", "token-main")
  same("lib/reviewer-move.mjs: a saved token is a file of mode 0600 in a directory of mode 0700", [statSync(join(dir, "reviewer-tokens", "main")).mode & 0o777, statSync(join(dir, "reviewer-tokens")).mode & 0o777, store.has("main")], [0o600, 0o700, true])
  same("lib/reviewer-move.mjs: a row name with a path part is refused", [store.has("../main"), (() => { try { store.save("../x", "t"); return "saved" } catch { return "refused" } })()], [false, "refused"])
  const swapped = await store.swap("main")
  same("lib/reviewer-move.mjs: a swap sets the secret of each repository from stdin and records the holder", [swapped, calls.map((call) => call.args), calls.every((call) => call.input === "token-main"), store.holder()], [{ ok: true }, ["thomasluizon/orbit-ui-mobile", "thomasluizon/orbit-api"].map((slug) => ["secret", "set", "CLAUDE_CODE_OAUTH_TOKEN", "--repo", slug]), true, "main"])
  same("lib/reviewer-move.mjs: a swap of a row with no saved token changes nothing", [(await store.swap("other")).ok, calls.length], [false, 2])
  store.save("other", "token-other")
  failApi = true
  const failed = await store.swap("other")
  same("lib/reviewer-move.mjs: a swap that fails in one repository keeps the old holder and never prints the token", [failed.ok, store.holder(), JSON.stringify(failed).includes("token-other")], [false, "main", false])
  store.clearHolder()
  same("lib/reviewer-move.mjs: clearing the holder removes its file", [store.holder(), existsSync(join(dir, "reviewer-holder"))], [null, false])
  same("lib/reviewer-move.mjs: the saved token file holds the token", readFileSync(join(dir, "reviewer-tokens", "main"), "utf8"), "token-main\n")
}
