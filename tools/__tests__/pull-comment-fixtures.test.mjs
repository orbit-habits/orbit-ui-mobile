/**
 * Holds every pull request comment of a test fixture to the real read. `pullComments` runs the fixture comment through
 * `normalizePullComments`, the filter that `normalizePull` uses, so a fixture cannot hold a comment that production never reads.
 * `pull-comment-fixtures.mjs` runs this module, because the runner skips a `.test.mjs` file.
 */

import { readdirSync, readFileSync } from "node:fs"
import { join } from "node:path"

import { REPO_ROOT, pullComments, pullCommentsInSeam, same } from "./_harness.mjs"

const PLACE = "pull-comment-fixtures"
const throwsWith = (comments) => {
  try {
    pullComments(comments, PLACE)
    return null
  } catch (error) {
    return error.message
  }
}
const marked = (kind, text = "x") => `<!-- orbit-drive:${kind} -->\n${text}`

/** A line that writes a pull request comment list by hand, beside a key that only a pull request fixture has. */
const PULL_KEY = /\b(headSha|headRef|projectOwner|ticketRepository)\b|reviews:/
const HAND_WRITTEN = /comments: \[\{ ?kind:/
/** A kind that the driver writes only on a pull request, or the head of a Deleted test guard comment. A line that writes such a comment by hand is a pull request fixture, also inside a helper. */
const PULL_ONLY = /kind: "(gate-review|lock-review|request|record|ticket|measured|wait-unreadable|remaining-split)"|\bguardHead: /

export const cases = () => {
  // Red: the gate review of drive.mjs as it stood. Its body has no marker line, so the real read drops it.
  const unmarked = { kind: "gate-review", author: "owner", body: JSON.stringify({ head: "a", verdict: "pass", summary: "s" }) }
  const dropped = throwsWith([unmarked])
  same(`${PLACE}: a comment with a kind and no marker line throws and names the place, the index and the entry`, [dropped?.startsWith(`${PLACE}: pull request comment 0 (`), dropped?.includes("is dropped by the real read"), dropped?.includes('"kind":"gate-review"')], [true, true, true])
  same(`${PLACE}: the comment of a stranger with a plain body throws`, throwsWith([{ kind: null, author: "someone", body: "looks fine" }])?.includes("is dropped by the real read"), true)
  same(`${PLACE}: the index of the entry that fails is the index in the list`, throwsWith([{ kind: "request", author: "o", body: marked("request") }, unmarked])?.includes("pull request comment 1 ("), true)

  // Green: each shape that the real read keeps.
  same(`${PLACE}: a marked body with the matching kind passes`, throwsWith([{ kind: "request", author: "owner", body: marked("request", "@pullfrog review") }, { kind: "gate-review", author: "owner", body: marked("gate-review", "{}") }]), null)
  same(`${PLACE}: a body with @pullfrog review and kind null passes`, throwsWith([{ kind: null, author: "owner", body: "@pullfrog review the new commits" }]), null)
  same(`${PLACE}: a comment of the pullfrog login passes with kind null`, throwsWith([{ kind: null, author: "pullfrog", body: "Reviewing" }]), null)
  same(`${PLACE}: a comment of the pullfrog[bot] login passes with kind null`, throwsWith([{ kind: null, author: "pullfrog[bot]", body: "Reviewing" }]), null)
  same(`${PLACE}: a kind of undefined counts as null`, throwsWith([{ author: "pullfrog", body: "Reviewing" }]), null)
  const guard = { kind: null, author: "github-actions", body: `<!-- deleted-test-guard:${"a".repeat(40)} -->\nitems` }
  same(`${PLACE}: a Deleted test guard comment with the guard head of its marker passes`, throwsWith([{ ...guard, guardHead: "a".repeat(40) }]), null)
  same(`${PLACE}: a guard head that the marker does not give throws, and so does a missing one`, [{ ...guard, guardHead: "b".repeat(40) }, guard].map((entry) => throwsWith([entry])?.includes("has the guard head")), [true, true])
  const list = [{ kind: "request", author: "owner", body: marked("request") }]
  same(`${PLACE}: pullComments returns the same list`, pullComments(list, PLACE) === list, true)

  // Kind and body.
  const mismatch = throwsWith([{ kind: "record", author: "owner", body: marked("request") }])
  same(`${PLACE}: a marker that says request with a kind that says record throws and names both`, [mismatch?.includes('has the kind "record"'), mismatch?.includes('gives "request"')], [true, true])
  same(`${PLACE}: a kind with no marker on a pullfrog comment throws`, throwsWith([{ kind: "request", author: "pullfrog", body: "Reviewing" }])?.includes('gives null'), true)
  same(`${PLACE}: a comment with no body throws`, throwsWith([{ kind: "request", createdAt: "2026-11-27T10:00:00Z" }])?.includes("has no string body"), true)
  same(`${PLACE}: a comment whose body is not a string throws`, throwsWith([{ kind: null, author: "pullfrog", body: 7 }])?.includes("has no string body"), true)

  // Seam: the driver catches every error of a repository read, so a throw alone never fails a scene. The seam records an assertion first.
  const reported = []
  const report = (name, ok) => reported.push([name, ok])
  let seamThrew = null
  try { pullCommentsInSeam([unmarked], `${PLACE} seam`, report) } catch (error) { seamThrew = error.message }
  same(`${PLACE}: a dropped comment at a seam records one failed assertion that names the place and the entry, and still throws`, [reported.length, reported[0]?.[1], reported[0]?.[0].startsWith(`${PLACE} seam: pull request comment 0 (`), seamThrew === reported[0]?.[0]], [1, false, true, true])
  const kept = [{ kind: "request", author: "owner", body: marked("request") }]
  reported.length = 0
  same(`${PLACE}: a readable comment at a seam records nothing and returns the list`, [pullCommentsInSeam(kept, PLACE, report) === kept, reported.length], [true, 0])

  // Static: no fixture writes a pull request comment list by hand and skips pullComments.
  const directory = join(REPO_ROOT, "tools", "__tests__")
  const hits = readdirSync(directory)
    .filter((file) => file.endsWith(".mjs") && file !== "pull-comment-fixtures.test.mjs")
    .flatMap((file) => readFileSync(join(directory, file), "utf8").split("\n").flatMap((line, index) => (((HAND_WRITTEN.test(line) && PULL_KEY.test(line)) || (PULL_ONLY.test(line) && /\bbody\b/.test(line))) && !line.includes("pullComments(") ? [`tools/__tests__/${file}:${index + 1}`] : [])))
  same(`${PLACE}: no fixture of tools/__tests__ writes a pull request comment or comment list by hand without pullComments`, hits, [])
}
