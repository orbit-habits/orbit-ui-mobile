import { pullfrogStart, reviewerTarget } from "../lib/reviewer-move.mjs"
import { same } from "./_harness.mjs"

const row = (name, extra = {}) => ({ name, runner: "claude", workers: 3, ...extra })
const pace = (stopped, free = 1) => ({ stopped, free })

export const cases = () => {
  const rows = [row("main"), row("a"), row("b"), row("gem", { runner: "gemini" })]
  const all = ["main", "a", "b", "gem"]
  const target = (paces, extra = {}) => reviewerTarget({ rows, paces, known: all, declared: "main", ...extra })
  same("lib/reviewer-move.mjs: a Reviewer row that is not stopped keeps the role", target({ main: pace(false), a: pace(false) }), null)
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
