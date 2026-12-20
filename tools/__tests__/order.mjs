import { readFileSync } from "node:fs"
import { join } from "node:path"
import { MAX_CHANGED_FILES, MAX_CHANGED_LINES, TARGET_CHANGED_LINES } from "../lib/diff-size.mjs"
import { CLOSE_RULE, DONE_RULE, END_RULE, OPEN_BODY_RULE, ORDER_KINDS, PROOF_RULE, SIZE_LINE, SIZE_CAP_DECISION, isSizeCapQuestion, brokenPartHeadings, duplicateParts, highestTotal, needsOf, ownerParts, parseReplanAnswer, parseWaitAnswer, noteKind, noteSections, partOf, partProblem, renderBrief, renderOrder, renderResumeOrder, splitProblem, withTotal } from "../lib/order.mjs"
import { isPartProblem } from "../lib/github.mjs"
import { ghDenial } from "../lib/worker-gh-hook.mjs"
import { REPO_ROOT, T, same } from "./_harness.mjs"

const PLACE = { repoKey: "ui", repoPath: "/work/repo", worktree: "/work/tree", branch: "chore/ticket-9-part-2", base: "main" }
const TICKET = { number: 9, title: "A ticket title", body: "The ticket body.", repository: "owner/tickets" }
const owner = (body, createdAt) => ({ body, createdAt, kind: null })

const FIRST = ["build", "build part", "fix", "ci-fix", "body-fix", "merge-forward", "apply-comment", "apply-comment on main"]
const RESUMED = ["resumed fix", "resumed ci-fix", "resumed body-fix", "resumed merge-forward"]
const CODE = [...FIRST, ...RESUMED]
const COMMITS = FIRST.filter((name) => name !== "body-fix")
const OPENS = ["build", "build part", "apply-comment on main"]
const ON_PULL = ["fix", "ci-fix", "merge-forward", "apply-comment"]
const ON_PULL_AND_RESUMED = [...ON_PULL, "resumed fix", "resumed ci-fix", "resumed merge-forward"]
const READ_ONLY = ["find part", "find wait", "replan"]

/**
 * Each delivery sentence and each sentence that names the driver or a hook, with the orders where it is true.
 * Before you add a row or an order to a row, check the sentence against `tools/drive.mjs` and the worker hooks.
 */
const TRUE_IN = [
  [CODE, [
    "Commit every file change and end your run.",
    "The driver pushes any new commit, opens a pull request for a pushed branch that has none, watches CI, and sends a `ci-fix` order on a red check.",
    "A label change starts no `PR Metadata` run: change the label first, then change the body with `gh pr edit --body-file`.",
    "Never run `git push` or `gh pr create`.",
    "Never wait for, poll or watch a check, and never run a local test suite again after your last commit.",
    "Never end with `NEEDS_DECISION` for a pull request body or label.",
    "the driver pushes your commits.",
    "Commit every file change and end your run",
    "the driver opens a pull request only for a branch that has none.",
    "For such a branch, write the title and body to `orbit-pull.md` in your git directory (`git rev-parse --absolute-git-dir`).",
    "Change an open body with `gh pr edit --body-file`.",
  ]],
  [FIRST, [
    "The `## Parity` line of a `parity:exempt` pull request names one of these terms: BFF, direct API, cookie, SecureStore, shadcn, StyleSheet, next-intl, i18next, Radix Primitives, rn-primitives, navigation chrome, sidebar, tab bar, command palette, keyboard shortcuts, hover affordances.",
    "The title and body pass the dash ban: write no em dash and no en dash.",
    "Add no attribution line (`Co-Authored-By`, `Generated with`) to a commit or a pull request body.",
    "Delete tracked files with `git rm` and other files with Node `rmSync`, never `rm`.",
    "Stage named paths only.",
    "Never merge the pull request and never force-push.",
    "Write to GitHub only on the pull request of your own branch, with `gh pr edit` (only `--body-file`, `--add-label`, `--remove-label`) and `gh pr comment` (only `--body`, `--body-file`).",
    "Start the Bash call with that command, from your working tree, with no `-R`.",
    "Keep the pull request at or under 400 changed lines and 30 files (aim for 200), counted by tools/lib/diff-size.mjs.",
    "A hook stops new files at 300 lines and, outside a merge conflict, every change at 400.",
    "When the work does not fit, ship what fits under the cap in this pull request and name the rest in the `Remaining:` line for a follow-up pull request that tracks the same ticket.",
    "Never ask about the cap.",
  ]],
  [COMMITS, ["Commit after each coherent piece."]],
  [OPENS, [
    "Push nothing and open no pull request: the driver pushes the branch and opens a non-draft pull request.",
    "Write the pull request text to `orbit-pull.md` in your git directory (`git rev-parse --absolute-git-dir`).",
    "The first line is the title.",
    "An optional line `Labels: <label>, <label>` may follow it.",
    "The rest is the body.",
    "The body holds `Tracks owner/tickets#9` `## Assumptions`, `## Manual steps`, `## Test evidence` and a `Remaining:` line.",
    "The line says `Remaining: none`, or lists the parts that stay open, separated by semicolons.",
    "An item holds no semicolon: join the parts of one step with commas.",
    "Write each build item before the owner items, because a plain item after an owner item is a defect of the line.",
    "Start an item with `owner:` only for a step that needs the owner's hands, as section 6 of `.claude/skills/questions/SKILL.md` lists them.",
    "Start an item with `owner-work:` for a step that the owner's own Claude session runs, such as an emulator check.",
    "Start an item with `proof:` for an eval run or the suggest-setup probe on staging, which the driver runs after the merge, and name the run and its pass bar.",
    "Start an item that waits on another ticket with `blocked by #<n>`.",
    "Start an item that waits on a release or a scheduled run with `wait: <repo> <workflow>: <what to read>`.",
    "Write a technical step that stays open as a plain item.",
  ]],
  [["build", "build part", "apply-comment on main", "replan"], ["The driver closes a ticket after a merged pull request says `Remaining: none`, or after the `wait:` item of a merged one is met."]],
  [["build", "build part", "replan"], ["A run that commits nothing opens no pull request, and the ticket stays open, unless a build run ends with a `DONE:` line that the driver accepts."]],
  [["build"], ["The edit of `orbit-ticket.md` of the first step is also allowed.", "After your run, the driver checks the file and writes it to the ticket."]],
  [["build part"], ['If you stop at the size cap, end the pull request text with the line "Part remaining: <what is left of this part>".', "Write that line only when work of this part is left."]],
  [ON_PULL, ["Commit the fix on the branch of the open pull request.", "Push nothing and open no pull request: the driver pushes the commits."]],
  [ON_PULL_AND_RESUMED, [
    "When a commit changes what the body of the pull request says, write the new body with `gh pr edit --body-file`.",
    "The driver never writes your changes into the body of an open pull request.",
    "Write the choice and its evidence in the commit message.",
  ]],
  [["fix", "ci-fix", "resumed fix", "resumed ci-fix"], ["Commit the fix and push nothing: the driver pushes it."]],
  [["merge-forward", "resumed merge-forward"], ["Commit the merge and push nothing: the driver pushes it."]],
  [["apply-comment"], ["Commit the change and push nothing: the driver pushes it."]],
  [["body-fix"], ["Change only the body of the open pull request.", "Push no commit and open no other pull request."]],
  [["body-fix", "resumed body-fix"], ["Only the driver closes a ticket.", "Write the choice and its evidence in the final message."]],
  [READ_ONLY, ["This is a read-only order.", "Change no file, make no commit and write nothing to GitHub."]],
  [RESUMED, ["Your first order and its brief still hold."]],
  [["resumed fix", "resumed ci-fix", "resumed merge-forward"], ["One delivery rule changes: commit the fix on the branch of the open pull request, push nothing and open no pull request."]],
  [["resumed body-fix"], ["One delivery rule changes: change only the body of the open pull request, push no commit and open no other pull request."]],
]

const DELIVERY_LINE = /^(?:\*\*(?:Delivery|Size|End)\.\*\* |Your first order and its brief still hold\.)/
const sentencesOf = (text) => text.split("\n").flatMap((line) => line.replace(/^\*\*\w+\.\*\* /, "").split(/(?<=[.!?]) (?=[A-Z`*])/)).map((sentence) => sentence.trim()).filter(Boolean)

/** Each pair of a sentence and an order outside its row, each sentence in scope with no row, and each row that no order holds. A hook reason is delivery text. */
const sentenceProblems = (orders, table) => {
  const rows = new Map(table.flatMap(([names, sentences]) => sentences.map((sentence) => [sentence, names])))
  const held = orders.map(({ name, text, hooks = [] }) => ({ name, all: [text, ...hooks].flatMap(sentencesOf), delivery: [...text.split("\n").filter((line) => DELIVERY_LINE.test(line)), ...hooks].flatMap(sentencesOf) }))
  const scope = new Set(held.flatMap(({ all, delivery }) => [...delivery, ...all.filter((sentence) => /\b(?:driver|hook)\b/i.test(sentence))]))
  const pairs = [...scope].flatMap((sentence) => rows.has(sentence)
    ? held.filter(({ name, all }) => all.includes(sentence) && !rows.get(sentence).includes(name)).map(({ name }) => `false for ${name}: ${sentence}`)
    : [`no row: ${sentence}`])
  const unheld = [...rows.keys()].filter((sentence) => !held.some(({ all }) => all.includes(sentence)))
  return [...new Set(pairs), ...unheld.map((sentence) => `no order holds: ${sentence}`)]
}

export const cases = async () => {
  const forms = [
    ["Part 1 of 3", { number: 1, total: 3 }],
    ["## Part 1 of 3", { number: 1, total: 3 }],
    ["# Part 1 of 3", { number: 1, total: 3 }],
    ["# #7 Part 1 of 13", { number: 1, total: 13 }],
    ["### #2 Part 4 of 8", { number: 4, total: 8 }],
    ["# #7 Part 12 of 13: the title", { number: 12, total: 13 }],
    ["Part 3 of 4\n\nBody that says Part 9 of 9.", { number: 3, total: 4 }],
    ["#Part 1 of 3", { number: 1, total: 3 }],
    ["part 1 of 3", { number: 1, total: 3 }],
    [" Part 1 of 3", { number: 1, total: 3 }],
    ["## **Part 2 of 5**: bold", { number: 2, total: 5 }],
    ["###### Part 2 of 5", { number: 2, total: 5 }],
  ]
  for (const [heading, want] of forms) same(`lib/order.mjs: the heading "${heading.split("\n")[0]}" reads as a part`, partOf({ body: heading }), want)

  const none = ["See Part 1 of 3", "The rebrand is Part 1 of 3", "# Title\nPart 1 of 3", "# #7Part 1 of 3", "Parts of speech", "Part 1 of", "# #abc Part 1 of 3", "####### Part 1 of 3", "Superseded: # Part 1 of 2"]
  for (const body of none) same(`lib/order.mjs: "${body.replaceAll("\n", "\\n")}" reads as no part`, partOf({ body }), null)

  const sets = [
    owner("Part 1 of 2: old one", "2026-11-01T10:00:00Z"),
    owner("Part 2 of 2: old two", "2026-11-01T10:01:00Z"),
    owner("# #7 Part 1 of 13: new one", "2026-11-10T10:00:00Z"),
    owner("# #7 Part 2 of 13: new two", "2026-11-10T10:01:00Z"),
  ]
  same("lib/order.mjs: a ticket with two part sets uses the newest set", ownerParts(sets).map((comment) => partOf(comment).total), [13, 13])
  same("lib/order.mjs: a ticket with no part comment has no part set", ownerParts([owner("A note", "2026-11-01T10:00:00Z")]), [])

  const fiveParts = Array.from({ length: 5 }, (_, index) => owner(`# #9 Part ${index + 1} of 5: step ${index + 1}\n\nBODY-${index + 1}`, `2026-11-10T10:0${index}:00Z`))
  const part = renderOrder({ kind: "build part", ticket: TICKET, comments: fiveParts, place: PLACE, partNumber: 2 })
  T("lib/order.mjs: the build part order for part 2 of 5 asks for a title that ends with (Part 2 of 5)", part.includes('End the pull request title with "(Part 2 of 5)".'))
  T("lib/order.mjs: the build part order shows the heading of the part without its # marks", part.includes("### #9 Part 2 of 5: step 2 (this order)") && part.includes("- #9 Part 1 of 5: step 1") && !part.includes("# #9 Part 2 of 5: step 2\n\nBODY-2\n\n## "))
  const mixed = renderOrder({ kind: "build part", ticket: TICKET, comments: sets, place: PLACE, partNumber: 2 })
  T("lib/order.mjs: a build part order of a ticket with two part sets reads the newest set", mixed.includes("(Part 2 of 13)") && !mixed.includes("old one") && !mixed.includes("old two"))

  const applyTicket = { number: 9, title: "T", body: "B", repository: "owner/tickets" }
  const applyMain = renderOrder({ kind: "apply-comment", ticket: applyTicket, place: PLACE, failure: { changes: ["a decision"] } })
  const applyOpen = renderOrder({ kind: "apply-comment", ticket: applyTicket, place: PLACE, pull: { number: 5, headSha: "abc" }, failure: { changes: ["a decision"] } })
  same("lib/order.mjs: an apply-comment order with no pull request builds on main and opens its own, and one with a pull request pushes to it", [applyMain.includes("Every pull request of this ticket merged"), applyMain.includes("`orbit-pull.md`"), applyMain.includes("Never build the ticket again"), applyOpen.includes("The pull request 5 has the head"), applyOpen.includes("`orbit-pull.md`")], [true, true, true, true, false])

  const fixtures = JSON.parse(readFileSync(join(REPO_ROOT, "tools/__tests__/fixtures/ticket-comments.json"), "utf8"))
  const live = (number) => fixtures[number].map((entry) => ({ ...entry, kind: null }))
  const numbers = (number) => ownerParts(live(number)).map((comment) => partOf(comment).number)

  const first = live(2121)
  same("lib/order.mjs: #2121 real comments, the four `# Part n of 4` comments are parts", first.slice(0, 4).map((comment) => partOf(comment)), [1, 2, 3, 4].map((number) => ({ number, total: 4 })))
  const ticket2121 = { number: 2121, title: "T", body: "B", repository: "owner/tickets" }
  const unique2121 = first.filter((comment) => !comment.body.startsWith("# Part 3 of 4, owner order"))
  const order2121 = renderOrder({ kind: "build part", ticket: ticket2121, comments: unique2121, place: PLACE, partNumber: 3 })
  T("lib/order.mjs: #2121 build part order holds the full part 3 and the first line of the other three", order2121.includes("### Part 3 of 4: Move onboarding and auth to the Orbit logic (this order)") && order2121.includes("- Part 1 of 4: Build the guided create and edit flows: one question in each step") && order2121.includes("- Part 4 of 4: Move Perfil and settings to the Orbit logic, and move the AI settings slug") && order2121.includes("(Part 3 of 4)"))
  T("lib/order.mjs: #2121 build part order holds the owner order of the ticket, the comment that no part number marks", order2121.includes("## Other comments on the ticket") && order2121.includes("# Owner order: no spinner anywhere, a skeleton everywhere"))
  T("lib/order.mjs: #2121 order holds no driver note and no run note", !order2121.includes("orbit-run-note") && !order2121.includes("orbit-drive:"))

  const PULL = { number: 50, headSha: "abc123" }
  const FIX_INPUTS = {
    fix: { pull: PULL, review: { blocking: [{ path: "a.mjs", line: 4, body: "BLOCKING: x" }] } },
    "ci-fix": { pull: PULL, failure: { checks: [{ name: "Unit Tests", logLines: ["boom"] }] } },
    "body-fix": { pull: PULL, failure: { lines: ["Closes owner/tickets#9"] } },
    "merge-forward": { pull: PULL },
  }
  const ORDER_INPUTS = { ...FIX_INPUTS, "apply-comment": { pull: PULL, failure: { changes: ["the ticket body", "a decision"] } } }
  const noted = [
    owner("<!-- orbit-owner -->\nOWNER-NOTE-TEXT", "2026-11-11T10:00:00Z"),
    owner("<!-- orbit-decision -->\nDECISION-NOTE-TEXT", "2026-11-11T10:01:00Z"),
    owner("Plain remark PLAIN-NOTE-TEXT\n\nSecond paragraph.", "2026-11-11T10:02:00Z"),
    owner("<!-- orbit-drive:launch -->\nDRIVER-LAUNCH-TEXT", "2026-11-11T10:03:00Z"),
    owner("<!-- orbit-run-note: kind=report -->\nRUN-NOTE-TEXT", "2026-11-11T10:04:00Z"),
    owner("<!-- orbit-future-marker -->\nFUTURE-NOTE-TEXT", "2026-11-11T10:05:00Z"),
    owner("<!-- orbit-owner -->\n", "2026-11-11T10:06:00Z"),
    ...fiveParts,
  ]
  same("lib/order.mjs: a note is read from its first line", noted.slice(0, 7).map(noteKind).concat(noteKind(fiveParts[0]), noteKind({ body: "  <!-- orbit-owner -->\nx" })), ["owner", "decision", "other", "driver", "driver", "driver", "owner", "part", "owner"])
  const sections = noteSections(noted)
  T("lib/order.mjs: the note sections come in this order: owner orders, decisions, other comments", sections.indexOf("## Owner orders\n\nOWNER-NOTE-TEXT") >= 0 && sections.indexOf("## Owner orders") < sections.indexOf("## Decisions of the owner session") && sections.indexOf("## Decisions of the owner session") < sections.indexOf("## Other comments on the ticket"))
  T("lib/order.mjs: a note keeps its full text without its marker", sections.includes("DECISION-NOTE-TEXT") && sections.includes("Plain remark PLAIN-NOTE-TEXT\n\nSecond paragraph.") && !sections.includes("<!-- orbit-owner -->"))
  T("lib/order.mjs: no driver note, run note, unknown marker, empty note or part reaches the sections", ["DRIVER-LAUNCH-TEXT", "RUN-NOTE-TEXT", "FUTURE-NOTE-TEXT", "BODY-1", "Part 1 of 5"].every((word) => !sections.includes(word)))
  same("lib/order.mjs: a ticket with no note has no note section", noteSections(fiveParts), "")
  for (const kind of ORDER_KINDS) {
    const text = renderOrder({ kind, ticket: TICKET, comments: noted, partNumber: 2, place: PLACE, ...(kind === "replan" ? { replan: { stuckBranch: "chore/ticket-9", mergedParts: [], currentTotal: 5, highestTotal: 5 } } : {}), ...(ORDER_INPUTS[kind] ?? {}), ...(kind === "find" ? { classStep: false } : {}) })
    T(`lib/order.mjs: the ${kind} order carries the owner order, the decision and the other comment`, ["OWNER-NOTE-TEXT", "DECISION-NOTE-TEXT", "PLAIN-NOTE-TEXT"].every((word) => text.includes(word)) && !text.includes("DRIVER-LAUNCH-TEXT"))
  }
  T("lib/order.mjs: a find order of a wait carries the notes too", renderOrder({ kind: "find", ticket: TICKET, comments: noted, place: PLACE, wait: { runs: [{ repoSlug: "o/r", workflow: "w", runId: "1", conclusion: "success", headSha: "a".repeat(40), read: "x" }] } }).includes("OWNER-NOTE-TEXT"))
  same("lib/order.mjs: #2121 real comments, the owner order that repeats part 3 is a second live comment of part 3", duplicateParts(first).map((entry) => [entry.number, entry.comments.map((comment) => comment.url)]), [[3, [first[2].url, first[4].url]]])
  T("lib/order.mjs: #2121 part problem names both comment URLs", partProblem(first)?.includes(first[2].url) && partProblem(first)?.includes(first[4].url))
  same("lib/order.mjs: #2121 work order for the sign-in part is no part and no broken heading", [partOf(first[6]), brokenPartHeadings([first[6]])], [null, []])

  same("lib/order.mjs: #2123 old sets of 2 and the set of 13 give the set of 13 with no duplicate", [numbers(2123).length, partProblem(live(2123))], [13, null])
  same("lib/order.mjs: #2124 old set of 3 and the set of 2 give the set of 2 with no duplicate", [numbers(2124), partProblem(live(2124))], [[1, 2], null])
  same("lib/order.mjs: #2125 the set of 3 is in force and notes, decisions and the Part 5 status hold nothing", [numbers(2125), partProblem(live(2125))], [[1, 2, 3], null])
  same("lib/order.mjs: #2129 \"# Work order, part 2:\" is no part and holds nothing", [numbers(2129), partProblem(live(2129))], [[], null])
  same("lib/order.mjs: #2187 the 24 parts are sound and the launch comments hold nothing", [numbers(2187).length, partProblem(live(2187))], [24, null])
  T("lib/order.mjs: #2125 \"## Part 5 is complete\" is no part", partOf(live(2125)[10]) === null && brokenPartHeadings([live(2125)[10]]).length === 0)
  T("lib/order.mjs: #2187 \"Owner-session launch for #2187 Part 2\" is no part", live(2187).slice(38).every((comment) => partOf(comment) === null && brokenPartHeadings([comment]).length === 0))

  const superseded = [owner("Part 1 of 2: old", "2026-11-01T10:00:00Z"), owner("Part 2 of 2: old", "2026-11-01T10:01:00Z")]
  const retitled = superseded.map((comment) => ({ ...comment, body: `Superseded: ${comment.body}` }))
  same("lib/order.mjs: a comment that starts with Superseded: reads as no part and is no broken heading", [retitled.map(partOf), brokenPartHeadings(retitled)], [[null, null], []])

  const broken = ["Part 1 of", "# Part 2 of two", "Part 3/4", "## Parte 2 de 5", "Part 2:", "# Part 4", "Part 1"]
  same("lib/order.mjs: a heading that starts like a part and is not one is broken", broken.map((body) => brokenPartHeadings([{ body }]).length), [1, 1, 1, 1, 1, 1, 1])
  const fault = partProblem([{ body: "Part 3/4: a", url: "https://example.test/c1" }])
  same("lib/order.mjs: a broken heading problem quotes the line and names the comment URL once", [fault.includes('"Part 3/4: a"'), fault.match(/https?:\/\/[^\s"]+/g)], [true, ["https://example.test/c1"]])
  same("lib/order.mjs: a dash ban holds in the part problem text", /[\u2013\u2014]/.test(fault), false)

  for (const kind of ORDER_KINDS.filter((name) => name !== "find" && name !== "replan")) {
    const brief = renderBrief({ kind, place: PLACE, ticket: TICKET })
    T(`lib/order.mjs: the ${kind} brief fits the byte limit`, Buffer.byteLength(brief) <= 6000)
  }
  const waiting = (extra) => [{ body: `## Part 5 of 5: close spec\n\nStart after Part 4 merges.\n\nPaths: apps/web/e2e/layout/block-close.spec.ts${extra}`, url: "https://example.test/p5" }]
  const unread = partProblem(waiting(""))
  T("lib/order.mjs: #2368 Part 5 with a prose wait, Paths and no Needs line is refused with its URL and the line to add", unread?.startsWith("The comment https://example.test/p5 ") && unread.includes("`Needs: Part 4`") && isPartProblem(unread))
  same("lib/order.mjs: #2368 Part 5 with Needs: Part 4 is sound", partProblem(waiting("\nNeeds: Part 4")), null)
  same("lib/order.mjs: each prose form of a wait is refused beside Paths, and holds nothing without Paths", ["start after Part 1", "Merge this after Part 1 merges.", "Depends on Part 1."].map((text) => [partProblem([{ body: `## Part 2 of 2: b\n${text}\nPaths: a/` }]) !== null, partProblem([{ body: `## Part 2 of 2: b\n${text}` }])]), [[true, null], [true, null], [true, null]])
  same("lib/order.mjs: the Needs line gives each part number", [needsOf("Needs: Part 3, Part 4\r\nPaths: a/"), needsOf("It needs Part 3.")], [[3, 4], []])
  T("lib/order.mjs: a split with a prose wait and no Needs line is refused", splitProblem(["## Part 1 of 2: a", "## Part 2 of 2: b\nDepends on Part 1.\nPaths: b/"], 0)?.includes("`Needs: Part 1`"))

  const SIZE = "Keep the pull request at or under 400 changed lines and 30 files (aim for 200), counted by tools/lib/diff-size.mjs. A hook stops new files at 300 lines and, outside a merge conflict, every change at 400. When the work does not fit, ship what fits under the cap in this pull request and name the rest in the `Remaining:` line for a follow-up pull request that tracks the same ticket. Never ask about the cap."
  same("lib/order.mjs: the size line is the one line of the ticket", SIZE_LINE, SIZE)
  const CAP_QUESTION = "The remaining review class needs 34 files, over the 30-file cap. Do you allow 34 files in PR 2788, or ship the 6 files as a follow-up PR after it merges?"
  T("lib/order.mjs: the ticket 2239 question is a size cap question", isSizeCapQuestion(CAP_QUESTION))
  same("lib/order.mjs: the size cap questions of other shapes are size cap questions", [
    "The ticket orders `Remaining: none` for this PR, but the tap handler test cannot fit under the size cap and the production measure needs a deploy. Do you accept carrying both in a follow-up PR?",
    "The change is 520 changed lines. Do you allow it over the 400-line limit?",
    "Should I split this into two pull requests?",
  ].map(isSizeCapQuestion), [true, true, true])
  same("lib/order.mjs: a question about money, a model, a standing order or a production act is no size cap question", [
    "Raise the price?",
    "Do you approve the spend of 40 dollars for the Apple fee?",
    "Do you want the worker to switch to Opus for this ticket?",
    "Do you allow the production database to drop the old column?",
    "The API branch of #7 needs the name of its kind. Which name do you want?",
    null,
  ].map(isSizeCapQuestion), [false, false, false, false, false, false])
  T("lib/order.mjs: the size cap decision is a decided judge verdict that names the split and the Remaining line", SIZE_CAP_DECISION.disposition === "decided" && /^Split\./.test(SIZE_CAP_DECISION.answer) && SIZE_CAP_DECISION.answer.includes("`Remaining:`"))
  for (const kind of ORDER_KINDS) {
    const holds = renderBrief({ kind, place: PLACE, ticket: TICKET }).includes(SIZE)
    T(`lib/order.mjs: the ${kind} brief ${kind === "find" || kind === "replan" ? "holds no size line" : "holds the size line once"}`, holds === (kind !== "find" && kind !== "replan"))
  }
  const sized = renderOrder({ kind: "build part", ticket: TICKET, comments: fiveParts, place: PLACE, partNumber: 2 })
  same("lib/order.mjs: a build part order holds the size line once", sized.split(SIZE).length - 1, 1)
  const holdsDone = (kind) => renderOrder({ kind, ticket: TICKET, comments: fiveParts, partNumber: 2, place: PLACE, ...ORDER_INPUTS[kind] }).split(DONE_RULE).length - 1
  same("lib/order.mjs: only a build order holds the done rule, once, and the rule names the DONE line, its two proofs, no commit and no orbit-pull.md", [ORDER_KINDS.filter((kind) => kind !== "find" && kind !== "replan").map(holdsDone), ["make no commit and write no `orbit-pull.md`", "`DONE: <URL of the ticket comment or merged pull request that proves it>`", "the text of this order or a merged commit on `origin/main`"].every((words) => DONE_RULE.includes(words))], [ORDER_KINDS.filter((kind) => kind !== "find" && kind !== "replan").map((kind) => (kind === "build" || kind === "build part" ? 1 : 0)), true])
  const build = renderBrief({ kind: "build", place: PLACE, ticket: TICKET })
  T("lib/order.mjs: a build brief says to push nothing, to write orbit-pull.md in the git directory with an optional Labels line, and that the driver opens the pull request", build.includes("Push nothing and open no pull request: the driver pushes the branch and opens a non-draft pull request.") && build.includes("`orbit-pull.md` in your git directory (`git rev-parse --absolute-git-dir`)") && build.includes("`Labels: <label>, <label>`") && !build.includes("Commit and push"))
  T("lib/order.mjs: a build brief tells the worker to write a ticket wait as blocked by #<n> and a run wait as wait:", build.includes("Start an item that waits on another ticket with `blocked by #<n>`.") && build.includes("Start an item that waits on a release or a scheduled run with `wait: <repo> <workflow>: <what to read>`."))
  const fix = renderBrief({ kind: "fix", place: PLACE, ticket: TICKET })
  T("lib/order.mjs: a build brief says that only a merged Remaining: none closes the ticket, so a run with no commit leaves it open", build.includes(CLOSE_RULE) && renderBrief({ kind: "build part", place: PLACE, ticket: TICKET }).includes(CLOSE_RULE) && CLOSE_RULE === "The driver closes a ticket after a merged pull request says `Remaining: none`, or after the `wait:` item of a merged one is met. A run that commits nothing opens no pull request, and the ticket stays open, unless a build run ends with a `DONE:` line that the driver accepts.")
  T("lib/order.mjs: an apply-comment order on main commits nothing when the code meets the ticket and the driver then closes it, so it holds no rule that a run with no commit leaves the ticket open", !applyMain.includes("the ticket stays open") && !applyMain.includes("A run that commits nothing opens no pull request") && applyMain.includes("commit nothing and say so"))
  T("lib/order.mjs: a fix brief says to commit on the open pull request and to push nothing", !fix.includes("orbit-pull.md") && fix.includes("Commit the fix on the branch of the open pull request. Push nothing and open no pull request: the driver pushes the commits."))
  same("lib/order.mjs: OPEN_BODY_RULE tells a worker on an open pull request to rewrite its body with gh pr edit --body-file", OPEN_BODY_RULE, "When a commit changes what the body of the pull request says, write the new body with `gh pr edit --body-file`. The driver never writes your changes into the body of an open pull request.")
  T("lib/order.mjs: a brief that commits on an open pull request says to rewrite its body with gh pr edit, because the driver never writes its changes into that body",["fix", "ci-fix", "merge-forward"].every((kind) => renderBrief({ kind, place: PLACE, ticket: TICKET }).includes(OPEN_BODY_RULE)) && !build.includes(OPEN_BODY_RULE) && !renderBrief({ kind: "build part", place: PLACE, ticket: TICKET }).includes(OPEN_BODY_RULE) && !renderBrief({ kind: "body-fix", place: PLACE, ticket: TICKET }).includes(OPEN_BODY_RULE))
  T("lib/order.mjs: a resumed order that commits on an open pull request holds OPEN_BODY_RULE, because its first order was a build brief", ["fix", "ci-fix", "merge-forward"].every((kind) => renderResumeOrder({ kind, ...FIX_INPUTS[kind] }).includes(OPEN_BODY_RULE)) && !renderResumeOrder({ kind: "body-fix", ...FIX_INPUTS["body-fix"] }).includes(OPEN_BODY_RULE))
  const stated = ["never \`Closes\`", "--no-verify", "CI runs every full suite", "Never start Vitest without a file name", "Never run the complete tools suite", "node tools/test-tools.mjs", "against \`BRAND.md\`", "needs the label \`parity:exempt\`"]
  T("lib/order.mjs: a brief holds no line that CLAUDE.md already states", ORDER_KINDS.every((kind) => { const brief = renderBrief({ kind, place: PLACE, ticket: TICKET }); return stated.every((line) => !brief.includes(line)) }))
  T("lib/order.mjs: a build brief keeps the facts that CLAUDE.md does not state", build.includes("Tracks owner/tickets#9") && build.includes("Remaining: none") && build.includes("Start Vitest with `--run` and a file name.") && build.includes("The `## Parity` line of a `parity:exempt` pull request names one of these terms: BFF"))
  T("lib/order.mjs: a find brief has no delivery rule", !renderBrief({ kind: "find", place: PLACE, ticket: TICKET }).includes("first push"))

  const OWN_WRITES = "only on the pull request of your own branch, with `gh pr edit` (only `--body-file`, `--add-label`, `--remove-label`) and `gh pr comment` (only `--body`, `--body-file`). Start the Bash call with that command, from your working tree, with no `-R`."
  for (const kind of ORDER_KINDS.filter((name) => name !== "find" && name !== "replan")) {
    const brief = renderBrief({ kind, place: PLACE, ticket: TICKET })
    T(`lib/order.mjs: the ${kind} brief allows the edit and the comment of its own pull request`, brief.includes(OWN_WRITES))
    T(`lib/order.mjs: the ${kind} brief ties the parity:exempt label to the ## Parity line`, brief.includes("The `## Parity` line of a `parity:exempt` pull request names one of these terms: BFF"))
    T(`lib/order.mjs: the ${kind} brief ends the run after the last commit, bans a push, a wait on a check and a local suite, and never asks the owner for a body or a label`, brief.includes(END_RULE) && END_RULE.startsWith("Commit every file change and end your run.") && END_RULE.includes("Never run `git push` or `gh pr create`.") && END_RULE.includes("never run a local test suite again after your last commit") && END_RULE.includes("A label change starts no `PR Metadata` run: change the label first, then change the body with `gh pr edit --body-file`.") && END_RULE.includes("`NEEDS_DECISION` for a pull request body or label"))
  }
  const pushingKinds = ORDER_KINDS.filter((name) => name !== "find" && name !== "replan")
  for (const kind of pushingKinds) {
    const first = renderOrder({ kind, ticket: TICKET, comments: fiveParts, partNumber: 2, place: PLACE, ...ORDER_INPUTS[kind] })
    T(`lib/order.mjs: the first ${kind} order holds the end rule once, with no push sentence`, first.split(END_RULE).length === 2 && !/push(?!es|ed)/i.test(END_RULE.replace("Never run `git push` or `gh pr create`.", "")))
  }
  for (const kind of Object.keys(FIX_INPUTS)) {
    const resumed = renderResumeOrder({ kind, ...FIX_INPUTS[kind] })
    T(`lib/order.mjs: the resumed ${kind} order holds the end rule once, so a session with an older first order ends after its commit`, resumed.split(END_RULE).length === 2 && resumed.indexOf(END_RULE) > resumed.indexOf("Your first order and its brief still hold."))
  }
  T("lib/order.mjs: every order kind that pushes either resumes with the end rule or starts a new session with it", pushingKinds.every((kind) => kind === "build" || kind === "build part" || Object.hasOwn(ORDER_INPUTS, kind)))
  const applying = renderOrder({ kind: "apply-comment", ticket: TICKET, comments: fiveParts, partNumber: 2, place: PLACE, ...ORDER_INPUTS["apply-comment"] })
  T("lib/order.mjs: an apply-comment order names what changed, holds its part in full and commits on the open pull request", applying.includes("after the last launch on this branch: the ticket body, a decision.") && applying.includes("(this order)") && applying.includes(OPEN_BODY_RULE) && !applying.includes("orbit-pull.md"))
  const PUSH_TEXT = /Push once|Commit and push|push to the branch|push it|first push|last push|Open one non-draft|Write to GitHub only with|open the pull request after|`gh pr create`\. The body/i
  for (const kind of pushingKinds) {
    const first = renderOrder({ kind, ticket: TICKET, comments: fiveParts, partNumber: 2, place: PLACE, ...ORDER_INPUTS[kind] })
    const resumed = Object.hasOwn(FIX_INPUTS, kind) ? renderResumeOrder({ kind, ...FIX_INPUTS[kind] }) : ""
    T(`lib/order.mjs: no ${kind} order and no resumed order tells the worker to push or to open a pull request`, !PUSH_TEXT.test(first) && !PUSH_TEXT.test(resumed), (first + resumed).match(PUSH_TEXT)?.[0])
  }
  for (const kind of ["find", "replan"]) T(`lib/order.mjs: the ${kind} order pushes nothing, so it holds no end rule`, !renderBrief({ kind, place: PLACE, ticket: TICKET }).includes(END_RULE))
  T("lib/order.mjs: a find brief names no pull request write", !renderBrief({ kind: "find", place: PLACE, ticket: TICKET }).includes("gh pr "))

  for (const kind of ORDER_KINDS) {
    const claude = renderBrief({ kind, place: PLACE, ticket: TICKET })
    const gemini = renderBrief({ kind, place: PLACE, ticket: TICKET, runner: "gemini" })
    T(`lib/order.mjs: the ${kind} Gemini brief names no /second-opinion, no Grep tool and no Claude Code`, !/\/second-opinion|Grep tool|Claude Code/.test(gemini))
    T(`lib/order.mjs: the ${kind} Gemini brief reads the humanizer file and searches with rg`, gemini.includes("**Copy.** Write copy with the rules in `~/.claude/skills/humanizer/SKILL.md`. Read that file first.\n") && gemini.includes("Search with `rg`. Write a longer check as a `.mjs` file"))
    const other = (brief) => brief.split("\n").filter((line) => !line.startsWith("**Copy.**") && !line.startsWith("**Commands.**"))
    same(`lib/order.mjs: every other line of the ${kind} Gemini brief is the Claude line`, other(gemini), other(claude))
    same(`lib/order.mjs: the ${kind} brief with no runner is the claude brief`, renderBrief({ kind, place: PLACE, ticket: TICKET, runner: "claude" }), claude)
  }
  T("lib/order.mjs: an order for the gemini runner ends with the Gemini brief", renderOrder({ kind: "build", ticket: TICKET, place: PLACE, runner: "gemini" }).endsWith(renderBrief({ kind: "build", place: PLACE, ticket: TICKET, runner: "gemini" })))
  T("lib/order.mjs: an unknown runner is refused", await (async () => { try { renderBrief({ kind: "build", place: PLACE, ticket: TICKET, runner: "toString" }); return false } catch (error) { return /unknown runner/.test(error.message) } })())

  const replanBrief = renderBrief({ kind: "replan", place: PLACE, ticket: TICKET })
  T("lib/order.mjs: a replan brief is read only, fits the byte limit, names no pull request write and no delivery rule", Buffer.byteLength(replanBrief) <= 6000 && replanBrief.includes("This is a read-only order.") && !replanBrief.includes("gh pr ") && !replanBrief.includes("first push") && replanBrief.includes('Your final message is the answer of "This order", with nothing after it.'))

  const stuck = { stuckBranch: "chore/ticket-9-part-2", mergedParts: [1], currentTotal: 2, highestTotal: 2 }
  const twoParts = [owner("## Part 1 of 2: first\n\nBODY-ONE", "2026-11-10T10:00:00Z"), owner("## Part 2 of 2: second\n\nBODY-TWO", "2026-11-10T10:01:00Z")]
  const history = [{ kind: "fix", model: "claude-opus-5-5", at: "2026-11-19T10:00:00.000Z", exitCode: 1, killReason: null, headBefore: "a".repeat(40), headAfter: "b".repeat(40), blocking: [{ path: "tools/a.mjs", line: 3, body: "BLOCKING: one" }], checks: [], result: "RESULT-TAIL" }]
  const replan = renderOrder({ kind: "replan", ticket: TICKET, comments: twoParts, history, place: PLACE, replan: stuck })
  T("lib/order.mjs: a replan order holds the ticket body, every part in full, the failure history and the answer format", replan.includes("The ticket body.") && replan.includes("BODY-ONE") && replan.includes("BODY-TWO") && replan.includes("## This order (replan)") && replan.includes("## Earlier launches") && replan.includes("fix on claude-opus-5-5") && replan.includes("tools/a.mjs:3: BLOCKING: one") && replan.includes("Plan: fresh") && replan.includes("Plan: split") && replan.includes("Merged parts: 1.") && replan.includes("Total of the part set in force: 2."))
  const openOrder = renderOrder({ kind: "replan", ticket: TICKET, comments: twoParts, history, place: PLACE, replan: { ...stuck, openParts: [3] } })
  T("lib/order.mjs: a replan order names the open parts and asks the run to keep them with their number and title", openOrder.includes("Merged parts: 1.") && openOrder.includes("Open parts: 3.") && openOrder.includes("Write the merged parts and the open parts with their number and title") && openOrder.includes("write the line `Merged in #<pull request number>`"))
  T("lib/order.mjs: a replan order asks for one pull request in each part and puts an owner step on the Remaining line, never in a part", replan.includes("Each part ships one pull request.") && replan.includes("as an `owner:` or `owner-work:` item on the Remaining line of the last part, never as a part.") && replan.includes("Write an eval run on staging as a `proof:` item on that line, never as a part."))
  T("lib/order.mjs: a replan order gives the cap, target, one-behaviour, Paths and source-branch rules for a split", replan.includes("Each new part is about 200 changed lines and never more than 400 lines or 30 files, counted by `tools/lib/diff-size.mjs`, with one behaviour each.") && replan.includes("Write a `Paths:` line on every part that can run beside another, and name the branch `chore/ticket-9-part-2` as the source."))
  const overCapOrder = renderOrder({ kind: "replan", ticket: TICKET, comments: twoParts, history: [], place: PLACE, replan: { ...stuck, stuckPull: 30, overCap: ["size-over-cap:59000"] } })
  T("lib/order.mjs: an over-cap replan order names the pull request, the cap reason, the branch and pull ref as the source, and the split rules", overCapOrder.includes("The pull request #30 on the branch `chore/ticket-9-part-2` (`pull/30/head`) is over the size cap (size-over-cap:59000).") && overCapOrder.includes("Each new part is about 200 changed lines and never more than 400 lines or 30 files, counted by `tools/lib/diff-size.mjs`, with one behaviour each.") && overCapOrder.includes("Write a `Paths:` line on every part that can run beside another, and name the branch `chore/ticket-9-part-2` (`pull/30/head`) as the source."))
  T("lib/order.mjs: a build brief names the owner-work Remaining item", renderBrief({ kind: "build", place: PLACE, ticket: TICKET }).includes("Start an item with `owner-work:` for a step that the owner's own Claude session runs"))
  const planCap = `never more than ${MAX_CHANGED_LINES} lines or ${MAX_CHANGED_FILES} files, counted by \`tools/lib/diff-size.mjs\``
  for (const skill of ["ticket", "questions"]) {
    const text = readFileSync(join(REPO_ROOT, ".claude", "skills", skill, "SKILL.md"), "utf8")
    T(`lib/order.mjs: the ${skill} skill plans parts of about ${TARGET_CHANGED_LINES} lines under the cap of the one count`, text.includes(`about ${TARGET_CHANGED_LINES} changed lines, and ${planCap}`))
  }
  T("lib/order.mjs: a replan order with no open part says none", replan.includes("Open parts: none."))
  T("lib/order.mjs: a replan order for a ticket with no part set says so", renderOrder({ kind: "replan", ticket: TICKET, history, place: PLACE, replan: { stuckBranch: "chore/ticket-9", mergedParts: [], currentTotal: 0, highestTotal: 0 } }).includes("Merged parts: none. Total of the part set in force: 0."))
  T("lib/order.mjs: a replan order says that a fresh note never asks for a build with no commit, and that only a merged Remaining: none closes the ticket", replan.includes("A `Plan: fresh` note never asks the next build to end with no commit. The driver closes a ticket after a merged pull request says `Remaining: none`, or after the `wait:` item of a merged one is met."))
  T("lib/order.mjs: a replan order without its facts is refused", await (async () => { try { renderOrder({ kind: "replan", ticket: TICKET, place: PLACE }); return false } catch (error) { return /needs its stuck branch/.test(error.message) } })())

  same("lib/order.mjs: a fresh answer carries its note", parseReplanAnswer("Thinking.\nPlan: fresh\nThe slice is too wide.\nStart with the hook."), { plan: "fresh", note: "The slice is too wide.\nStart with the hook.", parts: [] })
  same("lib/order.mjs: a missing answer is fresh with no note", [parseReplanAnswer("I could not decide."), parseReplanAnswer("")], Array(2).fill({ plan: "fresh", note: "", parts: [] }))
  const split = parseReplanAnswer("Plan: split\n## Part 1 of 3: one\nline a\n\n## Part 2 of 3: two\n\n## Part 3 of 3: three\nend")
  same("lib/order.mjs: a split answer gives one body for each part heading", [split.plan, split.parts], ["split", ["## Part 1 of 3: one\nline a", "## Part 2 of 3: two", "## Part 3 of 3: three\nend"]])
  same("lib/order.mjs: the last answer line wins", parseReplanAnswer("Plan: split\n## Part 1 of 2: a\nPlan: fresh\nnote").plan, "fresh")
  same("lib/order.mjs: a split with a usable set has no problem", splitProblem(split.parts, 2), null)
  T("lib/order.mjs: a split with fewer than 2 parts, a gap, mixed totals or a total that is not higher is refused", [splitProblem(["## Part 1 of 1: a"], 0), splitProblem(["## Part 1 of 2: a", "## Part 3 of 2: b"], 0), splitProblem(["## Part 1 of 2: a", "## Part 2 of 3: b"], 0), splitProblem(["## Part 1 of 2: a", "## Part 2 of 2: b"], 2), splitProblem(["no heading", "## Part 2 of 2: b"], 0)].every((problem) => typeof problem === "string"))
  const olderLarger = [...Array.from({ length: 4 }, (_, index) => owner(`## Part ${index + 1} of 4: old ${index + 1}`, `2026-11-01T10:0${index}:00Z`)), ...Array.from({ length: 3 }, (_, index) => owner(`## Part ${index + 1} of 3: new ${index + 1}`, `2026-11-10T10:0${index}:00Z`))]
  same("lib/order.mjs: the highest total reads every part comment, so an older and larger set counts", [highestTotal(olderLarger), highestTotal(olderLarger.slice(4)), highestTotal([owner("A note", "2026-11-01T10:00:00Z")])], [4, 3, 0])
  same("lib/order.mjs: a split that brings back the total of an older set is refused", [splitProblem(Array.from({ length: 4 }, (_, index) => `## Part ${index + 1} of 4: x`), highestTotal(olderLarger)) !== null, splitProblem(Array.from({ length: 5 }, (_, index) => `## Part ${index + 1} of 5: x`), highestTotal(olderLarger))], [true, null])
  const largerOrder = renderOrder({ kind: "replan", ticket: TICKET, comments: olderLarger, history: [], place: PLACE, replan: { stuckBranch: "chore/ticket-9", mergedParts: [], currentTotal: 3, highestTotal: 4 } })
  T("lib/order.mjs: a replan order tells the run to beat the highest total of any set", largerOrder.includes("Total of the part set in force: 3. Highest total of any part set on the ticket: 4.") && largerOrder.includes("make m higher than 4."))
  same("lib/order.mjs: a merged part keeps its text and takes the new total", [withTotal("## Part 2 of 3: two\nBody that says Part 2 of 3.", 5), withTotal("# #7 Part 1 of 2: x", 4)], ["## Part 2 of 5: two\nBody that says Part 2 of 3.", "# #7 Part 1 of 4: x"])
  same("lib/order.mjs: parseWaitAnswer reads the last Measured or Failed verdict line", [parseWaitAnswer("Notes\nMeasured: ok on run 1"), parseWaitAnswer("Measured: old\nFailed: step failed"), parseWaitAnswer("no prefix here"), parseWaitAnswer("Measured: smoke passed").outcome], [{ outcome: "measured", line: "Measured: ok on run 1" }, { outcome: "failed", reason: "step failed" }, { outcome: "failed", reason: "no prefix here" }, "failed"])
  same("lib/order.mjs: an answer parser adds no fallback for a missing text, because resultText always gives a string", [parseWaitAnswer, parseReplanAnswer].map((parse) => { try { return parse(undefined) } catch (error) { return error.name } }), ["TypeError", "TypeError"])
  const waitOrder = renderOrder({ kind: "find", ticket: TICKET, place: PLACE, wait: { pullNumber: 11, hasOtherItems: false, runs: [{ repoSlug: "owner/api", workflow: "release.yml", runId: 42, conclusion: "success", headSha: "a".repeat(40), read: "read smoke" }] } })
  same("lib/order.mjs: parseWaitAnswer reads a Pending verdict as pending with what is still missing, and the last verdict line wins", [parseWaitAnswer("Pending: 1 of 10 runs"), parseWaitAnswer("Pending: job skipped\nMeasured: 10 of 10 on run 9"), parseWaitAnswer("Measured: x on run 1\nPending: production skipped")], [{ outcome: "pending", reason: "1 of 10 runs" }, { outcome: "measured", line: "Measured: 10 of 10 on run 9" }, { outcome: "pending", reason: "production skipped" }])
  T("lib/order.mjs: a wait find order reads the jobs of each run and lists the Pending verdict", waitOrder.includes("--json jobs") && waitOrder.includes("- `Pending: <what is still missing>` on its own line when no run meets an item yet and no run proves that it fails"))
  same("lib/order.mjs: parseWaitAnswer reads an Unmeetable verdict with its reason", parseWaitAnswer("Pending: old\nUnmeetable: no job runs the eval"), { outcome: "unmeetable", reason: "no job runs the eval" })
  T("lib/order.mjs: a wait find order lists the Unmeetable verdict and judges it from the workflow file", waitOrder.includes("- `Unmeetable: <reason>` on its own line when no job of the named workflow can meet an item above") && waitOrder.includes("gh api repos/<repo>/contents/.github/workflows/<workflow>"))
  T("lib/order.mjs: a wait find order needs no part comment, names the run and stays read only", waitOrder.includes("`owner/api` workflow `release.yml` run `42`") && waitOrder.includes("This is a read-only order.") && waitOrder.includes('Your final message is the answer of "This order", with nothing after it.'))

  const CLASS = "A Bug ticket needs a `Class: <name>` line."
  const FIX = "A Bug ticket needs a `## Permanent fix` section."
  const BEST = "A ticket needs a `## Best approach` section."
  const PLACE_SECTION = "A ticket needs a `## Every place` section."
  const MEASURE = "The `## Best approach` section needs a `Measure:` line: what is measured, the target value and where, or `Measure: none: <reason>`."
  const WRITE = "write every missing line into `orbit-ticket.md` in your git directory (`git rev-parse --absolute-git-dir`). The file holds the ticket body. Keep every other line. After your run, the driver checks the file and writes it to the ticket."
  const BUG_HINT = "Name the code that holds the class, or write `none: <reason>`."
  const stepped = renderOrder({ kind: "build", ticket: TICKET, place: PLACE, classStep: [CLASS, FIX] })
  T("lib/order.mjs: a Bug class step lists each refused problem and puts the step first in the section This order", stepped.includes(`## This order (build)\n\nThe ticket check refuses this ticket for a missing line:\n- ${CLASS}\n- ${FIX}\n\nBefore any code, read the ticket and the code, then ${WRITE} ${BUG_HINT}\n\nBuild the ticket.`))
  T("lib/order.mjs: a Bug class step carries no Best approach words", !stepped.includes("## Best approach` with one or more"))
  const both = renderOrder({ kind: "build", ticket: TICKET, place: PLACE, classStep: [BEST, PLACE_SECTION] })
  T("lib/order.mjs: an order for an older ticket starts with the step that writes Best approach and Every place, then builds", both.includes(`## This order (build)\n\nThe ticket check refuses this ticket for a missing line:\n- ${BEST}\n- ${PLACE_SECTION}\n\nBefore any code, read the ticket and the code, then ${WRITE} Write \`## Best approach\` with one or more \`Precedent:\` lines`) && both.indexOf("## Every place` with a `Search:` line") < both.indexOf("Build the ticket."))
  T("lib/order.mjs: a Best approach step carries no Bug class hint", !both.includes(BUG_HINT))
  const classAndMeasure = renderOrder({ kind: "build", ticket: TICKET, place: PLACE, classStep: [CLASS, MEASURE] })
  T("lib/order.mjs: a step for a Bug ticket that also misses a Measure line holds both hints and names the line", classAndMeasure.includes(BUG_HINT) && classAndMeasure.includes("one `Measure:` line (what, the target value") && classAndMeasure.includes(MEASURE))
  const NO_COST = "A ticket that adds repeated or high-volume work (a loop, a poll, a tick, a schedule, a render path, or a query or model call for each item) needs a `Cost:` line in `## Best approach`: `Cost: <unit of work>: <calls or renders per hour at today's size> and <at ten times that size>: <the limit it must stay under>`."
  const REAL_MEASURE = "A ticket that adds repeated or high-volume work cannot carry `Measure: none`. The `Measure:` line names the real target and the measured number."
  for (const refusal of [NO_COST, REAL_MEASURE]) T(`lib/order.mjs: a step for the repeated work refusal ${refusal.slice(-40)} holds the Best approach hint and names the Cost line`, renderOrder({ kind: "build", ticket: TICKET, place: PLACE, classStep: [refusal] }).includes("write `Cost: <unit of work>:"))
  const OTHER_HINT = "Change only the body lines that each refusal names, so that the check accepts the ticket. Read the code for each real path and invent none."
  for (const refusal of [
    "The `## Permanent fix` section names no path under `eslint-rules/`, no primitive file and no test file. Name the code that holds the class, or write `none: <reason>`.",
    'The class "a-class" repeats #3. Name the code of that ticket in the `## Permanent fix` section: eslint-rules/earlier.mjs.',
    'The acceptance criterion "Over the next 5 merges" counts later events, so no build can finish it.',
  ]) {
    const otherOrder = renderOrder({ kind: "build", ticket: TICKET, place: PLACE, classStep: [refusal] })
    T(`lib/order.mjs: classStep holds the body-line hint for ${refusal.slice(0, 28)}`, otherOrder.includes(`- ${refusal}`) && otherOrder.includes(OTHER_HINT))
  }
  T("lib/order.mjs: an order with no classStep holds no class step and no ticket file", !renderOrder({ kind: "build", ticket: TICKET, place: PLACE }).includes("orbit-ticket.md") && !renderOrder({ kind: "build", ticket: TICKET, place: PLACE, classStep: [] }).includes("orbit-ticket.md"))
  const elsewhere = renderOrder({ kind: "build", ticket: TICKET, place: { ...PLACE, repoKey: "api" }, classStep: [BEST] })
  T("lib/order.mjs: an order of another repository names the same ticket file, because the worker token reads no ticket", elsewhere.includes(WRITE) && !elsewhere.includes("update-ticket"))
  const ALSO = "The edit of `orbit-ticket.md` of the first step is also allowed."
  T("lib/order.mjs: the delivery rules of an order with a first step allow its ticket write", stepped.includes(ALSO) && both.includes(ALSO) && !renderOrder({ kind: "build", ticket: TICKET, place: PLACE }).includes(ALSO))
  const findStep = renderOrder({ kind: "find", ticket: TICKET, comments: twoParts, partNumber: 1, place: PLACE, classStep: [BEST] })
  T("lib/order.mjs: a find order with a first step stays read only apart from the ticket write", findStep.includes(`- ${BEST}`) && findStep.includes(`write nothing to GitHub. ${ALSO}`))
  for (const kind of ["build", "build part", "find"]) {
    const bytes = Buffer.byteLength(renderBrief({ kind, place: PLACE, ticket: TICKET, classStep: true }))
    T(`lib/order.mjs: the ${kind} brief with a class step fits the byte limit (${bytes})`, bytes <= 6000)
  }

  const RULE = [
    'Ask the question "which real product already solved this, and with what?" and write the links.',
    "The candidate set holds the precedent's approach and the ready tool.",
    'The number on the real target decides. "Defer until a profile shows a cost" is not allowed.',
    "An objection counts only with a precedent link or a measured number. Without one, it falls, and the loop ends.",
  ]
  same("lib/order.mjs: PROOF_RULE holds the four sentences of the proven-best rule", PROOF_RULE, RULE)
  const proven = [renderOrder({ kind: "build", ticket: TICKET, place: PLACE }), renderOrder({ kind: "build part", ticket: TICKET, comments: fiveParts, place: PLACE, partNumber: 2 })]
  for (const [index, text] of proven.entries()) {
    const label = index === 0 ? "build" : "build part"
    T(`lib/order.mjs: the ${label} order holds the four sentences of the proven-best rule`, RULE.every((sentence) => text.includes(sentence)))
    T(`lib/order.mjs: the ${label} order says to measure on the real target and never on a proxy`, text.includes("Measure on the real target, never on a proxy: a Node script, a laptop, a mock or a desktop browser decides nothing."))
    T(`lib/order.mjs: the ${label} order says never to defer a measurement`, text.includes("Never defer a measurement."))
    T(`lib/order.mjs: the ${label} order says to fix every hit of ## Every place`, text.includes("Fix every hit of `## Every place`, or write the reason for a hit that stays."))
    T(`lib/order.mjs: the ${label} order says to write Measured in the last pull request body`, text.includes("Write `Measured: <value> on <where>` in the body of the last pull request when the `Measure:` line of the ticket is not `none`."))
  }
  const REST = 'If you stop at the size cap, end the pull request text with the line "Part remaining: <what is left of this part>". Write that line only when work of this part is left.'
  same("lib/order.mjs: only a part order names the Part remaining line", [proven[1].includes(REST), proven[0].includes("Part remaining:")], [true, false])
  const partBrief = Buffer.byteLength(renderBrief({ kind: "build part", place: PLACE, ticket: TICKET, classStep: true }))
  T(`lib/order.mjs: the part brief with the Part remaining line fits the byte limit (${partBrief})`, partBrief <= 6000)
  T("lib/order.mjs: a fix order holds no proven-best step",!renderOrder({ kind: "fix", ticket: TICKET, pull: { number: 5, headSha: "a".repeat(40) }, review: { blocking: [{ path: "a.mjs", line: 1, body: "B" }] }, place: PLACE }).includes("Never defer a measurement."))
  for (const file of [".claude/skills/ticket/SKILL.md", ".claude/skills/questions/SKILL.md", "CLAUDE.md"]) {
    const text = readFileSync(join(REPO_ROOT, file), "utf8")
    T(`lib/order.mjs: ${file} holds the four sentences of the proven-best rule`, RULE.every((sentence) => text.includes(sentence)))
  }
  const ticketSkill = readFileSync(join(REPO_ROOT, ".claude/skills/ticket/SKILL.md"), "utf8")
  T("lib/order.mjs: the ticket skill and the worker order name the suggest-setup probe as a proof item", ticketSkill.includes("the suggest-setup probe, is a step of the driver and never an `owner-work` step") && !ticketSkill.includes("stays an `owner-work` step") && build.includes("Start an item with `proof:` for an eval run or the suggest-setup probe on staging"))

  const hooks = ["git push", "gh pr create"].map((command) => ghDenial({ command, cwd: PLACE.worktree, own: null }))
  const order = (name, kind, inputs = {}) => ({ name, text: renderOrder({ kind, ticket: TICKET, comments: fiveParts, partNumber: 2, place: PLACE, ...inputs }), hooks: READ_ONLY.includes(name) ? [] : hooks })
  const orders = [
    ...ORDER_KINDS.filter((kind) => kind !== "find" && kind !== "replan").map((kind) => order(kind, kind, ORDER_INPUTS[kind])),
    order("build", "build", { classStep: [BEST] }),
    order("apply-comment on main", "apply-comment", { failure: { changes: ["a decision"] } }),
    order("find part", "find"),
    order("find wait", "find", { wait: { runs: [{ repoSlug: "o/r", workflow: "w", runId: "1", conclusion: "success", headSha: "a".repeat(40), read: "x" }] } }),
    order("replan", "replan", { replan: stuck }),
    ...Object.keys(FIX_INPUTS).map((kind) => ({ name: `resumed ${kind}`, text: renderResumeOrder({ kind, ...FIX_INPUTS[kind] }), hooks })),
  ]
  same("lib/order.mjs: each delivery sentence and each driver or hook sentence is true for each order that holds it", sentenceProblems(orders, TRUE_IN), [])
  const appended = (name, extra) => orders.map((entry) => (entry.name === name ? { ...entry, text: `${entry.text}${extra}` } : entry))
  same("lib/order.mjs: the sentence check reports the close rule on an apply-comment order on main, the #3098 instance", sentenceProblems(appended("apply-comment on main", ` ${CLOSE_RULE}`), TRUE_IN), [`false for apply-comment on main: ${sentencesOf(CLOSE_RULE)[1]}`])
  same("lib/order.mjs: the sentence check reports a shared sentence with no row, in a delivery paragraph or with the word driver", sentenceProblems(appended("fix", "\n**End.** Sing one song.\nThe driver sings too."), TRUE_IN), ["no row: Sing one song.", "no row: The driver sings too."])
  same("lib/order.mjs: the sentence check reports a row that no order holds", sentenceProblems(orders, [...TRUE_IN, [["build"], ["The driver sleeps."]]]), ["no order holds: The driver sleeps."])
}
