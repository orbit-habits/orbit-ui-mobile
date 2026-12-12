import { spawnSync } from "node:child_process"
import { readdirSync } from "node:fs"
import { createRequire } from "node:module"
import { join } from "node:path"

import { classBody, flakeBody, outsideBody } from "../drive.mjs"
import { escapeRegex } from "../lib/escape-regex.mjs"
import { ORDER_KINDS, renderOrder, renderResumeOrder } from "../lib/order.mjs"
import { ciFinding, gapFinding, stalePullFinding } from "../lib/work-finder.mjs"
import { CODE_WORKER_DENY, WORKER_DENY, ticketLiftsStandards, workerSettings } from "../lib/worker.mjs"
import { REPO_ROOT, T, same, stage, toolPath } from "./_harness.mjs"

const requireModule = createRequire(import.meta.url)

/** A rule of the form `Read(**\/path)`, `Edit(**\/path)` or `Write(**\/path)`: the file rules of a deny list. The `Bash(...)` rules are another class. */
const FILE_RULE = /^(?:Read|Edit|Write)\(\*\*\/(.+)\)$/

const pathsOf = (rules) => new Set(rules.map((rule) => FILE_RULE.exec(rule)?.[1]).filter((path) => path !== undefined))

/**
 * The denied files of two deny lists: the list of a run with no lift and the list of a run that holds the lift. A lifted path is denied
 * only without the lift. A hard path is denied in both, so no ticket text makes it safe to touch.
 */
const deniedPaths = ({ without, lifted }) => {
  const kept = pathsOf(lifted)
  const all = pathsOf(without)
  return { hard: [...all].filter((path) => kept.has(path)), lifted: [...all].filter((path) => !kept.has(path)) }
}

/** The sentences of a text: a line, a `;` clause or a run up to a full stop, a question mark or an exclamation mark that a space follows. */
const sentencesOf = (text) => text.split(/\n+|;\s*|(?<=[.!?])\s+/).map((sentence) => sentence.trim()).filter((sentence) => sentence !== "")

/** A path that a sentence cites as a rule source, as `(CODING_STANDARDS.md LIE-3)`. The citation carries its own rule text and tells the worker nothing to open. */
const withoutCitation = (sentence, path) => sentence.replace(new RegExp(`\\(\\s*${escapeRegex(path)}\\s+[A-Z]+-\\d+\\s*\\)`, "gi"), "")

/** What one sentence says of one path: "none", "citation", "prohibition" or "instruction". The path matches in any letter case, as a macOS file system does. */
const verdictOf = (sentence, path) => {
  const named = new RegExp(escapeRegex(path), "i")
  if (!named.test(sentence)) return "none"
  if (!named.test(withoutCitation(sentence, path))) return "citation"
  return new RegExp(`\\b(?:never|do not|no)\\b[^]*${escapeRegex(path)}`, "i").test(sentence) ? "prohibition" : "instruction"
}

/**
 * Every sentence of `texts` that tells a worker to touch a denied file. A text is `{ name, text, ticket }`. `ticket` is the ticket whose
 * body is the text, or null for text that no ticket carries. A lifted path is allowed in a ticket that `lifts` says drops the read deny.
 */
const instancesOf = ({ texts, denied, lifts = ticketLiftsStandards }) => texts.flatMap(({ name, text, ticket }) => {
  const holdsLift = ticket !== null && lifts(ticket)
  return [...denied.hard.map((path) => ({ path, lifted: false })), ...denied.lifted.map((path) => ({ path, lifted: true }))]
    .filter((denial) => !(denial.lifted && holdsLift))
    .flatMap(({ path }) => sentencesOf(text).filter((sentence) => verdictOf(sentence, path) === "instruction").map((sentence) => ({ name, path, sentence })))
})

const textOf = (name, text) => ({ name, text, ticket: null })
const templateOf = (name, body) => ({ name, text: body, ticket: { body, comments: [] } })

const PLACE = { repoKey: "ui", repoPath: "/work/repo", worktree: "/work/tree", branch: "chore/ticket-9", base: "main" }
const TICKET = { number: 9, title: "A ticket title", body: "The ticket body.", repository: "owner/tickets" }
const PULL = { number: 50, headSha: "abc123" }
const OWNER_PARTS = [1, 2].map((number) => ({ body: `# #9 Part ${number} of 2: step ${number}\n\nBODY-${number}`, createdAt: `2026-11-10T10:0${number}:00Z`, kind: null }))
const ORDER_INPUTS = {
  fix: { pull: PULL, review: { blocking: [{ path: "a.mjs", line: 4, body: "BLOCKING: x" }] } },
  "ci-fix": { pull: PULL, failure: { checks: [{ name: "Unit Tests", logLines: ["boom"] }] } },
  "body-fix": { pull: PULL, failure: { lines: ["Closes owner/tickets#9"] } },
  "merge-forward": { pull: PULL },
  "apply-comment": { pull: PULL, failure: { changes: ["the ticket body"] } },
  replan: { replan: { stuckBranch: "chore/ticket-9", mergedParts: [], currentTotal: 2, highestTotal: 2 } },
}
const CLASS_STEP = ["The ticket has no `Class:` line.", "The ticket has no `## Every place` section.", "The `## Permanent fix` section names no path."]

/** Every order a code worker receives: each kind, each runner, the resumed orders, the class step and the wait order. */
const orderTexts = () => {
  const texts = []
  for (const kind of ORDER_KINDS) {
    for (const runner of ["claude", "gemini"]) {
      const inputs = { kind, ticket: TICKET, comments: OWNER_PARTS, partNumber: 2, place: PLACE, runner, ...ORDER_INPUTS[kind] }
      texts.push(textOf(`renderOrder ${kind} ${runner}`, renderOrder(inputs)))
      if (kind === "build" || kind === "find") texts.push(textOf(`renderOrder ${kind} ${runner} class step`, renderOrder({ ...inputs, classStep: CLASS_STEP })))
    }
  }
  texts.push(textOf("renderOrder find wait", renderOrder({ kind: "find", ticket: TICKET, place: PLACE, wait: { runs: [{ repoSlug: "o/r", workflow: "w", runId: "1", conclusion: "success", headSha: "a".repeat(40), read: "x" }] } })))
  for (const kind of ["fix", "ci-fix", "body-fix", "merge-forward"]) texts.push(textOf(`renderResumeOrder ${kind}`, renderResumeOrder({ kind, ...ORDER_INPUTS[kind] })))
  return texts
}

/** Every ticket template of the driver that a worker later reads as the ticket body. */
const templateTexts = () => [
  templateOf("classBody", classBody({ key: "order-names-denied-path", repoKey: "ui", check: "test", at: "tools/lib/worker.mjs:87", sentence: "A driver order tells a code worker to read a file that its deny list blocks.", slug: "o/r", number: 7, closed: [{ number: 3, title: "An earlier ticket" }] })),
  templateOf("outsideBody", outsideBody({ slug: "o/r", number: 7, sections: ["A defect outside the change."] })),
  templateOf("flakeBody", flakeBody({ name: "Unit Tests", slug: "o/r", number: 7, headSha: "abc123", runId: 1, lines: "FAIL a test" })),
  templateOf("ciFinding", ciFinding({ repoKey: "ui", slug: "o/r", run: { workflow: "CI", id: 1, url: "https://github.com/o/r/actions/runs/1", sha: "abc123" } }).body),
  templateOf("stalePullFinding", stalePullFinding({ repoKey: "ui", slug: "o/r", pull: { number: 7, url: "https://github.com/o/r/pull/7", title: "A pull request", updatedAt: "2026-11-01T10:00:00Z" } }).body),
  templateOf("gapFinding", gapFinding({ gates: "## Launch gates\n\n- A gate", date: "2026-11-01" }).body),
]

/** The text that a gate prints to a worker: the real failure message of `check-test-mocks.mjs` and the real messages of each lint rule. */
const gateTexts = () => {
  const file = stage(join("order-denied-paths", "mock-assertion.test.tsx"), [
    "const mocks = vi.hoisted(() => ({ apiClient: vi.fn() }))",
    "vi.mock('@/lib/api-client', () => ({ apiClient: mocks.apiClient }))",
    "it('lists', () => { expect(mocks.apiClient).toHaveBeenCalledWith(1) })",
  ].join("\n"))
  const run = spawnSync(process.execPath, [toolPath("check-test-mocks.mjs"), "--files", file], { encoding: "utf8" })
  const texts = [textOf("check-test-mocks failure message", run.stderr)]
  const rulesDirectory = join(REPO_ROOT, "eslint-rules")
  for (const name of readdirSync(rulesDirectory).filter((entry) => entry.endsWith(".cjs") && !entry.startsWith("_"))) {
    const rule = requireModule(join(rulesDirectory, name))
    const lines = [rule.meta?.docs?.description, ...Object.values(rule.meta?.messages ?? {})].filter((line) => typeof line === "string")
    texts.push(textOf(`eslint-rules/${name}`, lines.join("\n")))
  }
  return { texts, run }
}

const realDenied = () => {
  const settings = (own) => workerSettings({ hotPath: "/hot.md", skillNames: [], own }).permissions.deny
  return deniedPaths({ without: settings(null), lifted: settings({ worktree: "/w", branch: "fix/x", standards: true }) })
}

const report = (found) => found.map(({ name, path, sentence }) => `${name} names ${path}: ${sentence}`).join("\n     ")

const PROHIBITION_TABLE = [
  ["Never write `.github/migration-locks.json`.", ".github/migration-locks.json", "prohibition"],
  ["Edit `.github/migration-locks.json` to add the lock.", ".github/migration-locks.json", "instruction"],
  ["Add the name of the check to `CODING_STANDARDS.md`.", "CODING_STANDARDS.md", "instruction"],
  ["Do not open CODING_STANDARDS.md", "CODING_STANDARDS.md", "prohibition"],
  ["NEVER read coding_standards.md.", "CODING_STANDARDS.md", "prohibition"],
  ["Read coding_standards.md.", "CODING_STANDARDS.md", "instruction"],
  ["Never write a barrier: `.github/migration-contracts.json` and `.github/migration-locks.json`.", ".github/migration-contracts.json", "prohibition"],
  ["Never write a barrier: `.github/migration-contracts.json` and `.github/migration-locks.json`.", ".github/migration-locks.json", "prohibition"],
  ["Edit `.github/migration-contracts.json` and `.github/migration-locks.json`.", ".github/migration-locks.json", "instruction"],
  ["Notes: edit `.github/migration-locks.json`.", ".github/migration-locks.json", "instruction"],
  ["Open no browser.", "CODING_STANDARDS.md", "none"],
  ["Assert the behaviour that the constant drives (CODING_STANDARDS.md LIE-1).", "CODING_STANDARDS.md", "citation"],
  ["See (CODING_STANDARDS.md LIE-1) and edit CODING_STANDARDS.md.", "CODING_STANDARDS.md", "instruction"],
]

const sentenceCases = () => {
  for (const [sentence, path, want] of PROHIBITION_TABLE) same(`order-denied-paths: "${sentence}" about ${path} is ${want}`, verdictOf(sentence, path), want)
}

const deniedCases = () => {
  const denied = realDenied()
  same("order-denied-paths: the hard paths are the Edit and Write rules of WORKER_DENY", denied.hard, [".github/migration-contracts.json", ".github/migration-locks.json"])
  same("order-denied-paths: the lifted path is the Read rule that the standards lift removes", denied.lifted, ["CODING_STANDARDS.md"])
  const fileRules = [...WORKER_DENY, ...CODE_WORKER_DENY].filter((rule) => FILE_RULE.test(rule))
  same("order-denied-paths: every file rule of the real lists is read, and no Bash rule", [...denied.hard, ...denied.lifted].sort(), [...pathsOf(fileRules)].sort())
  const added = deniedPaths({ without: [...CODE_WORKER_DENY, "Edit(**/docs/lock.md)"], lifted: [...CODE_WORKER_DENY.filter((rule) => rule !== "Read(**/CODING_STANDARDS.md)"), "Edit(**/docs/lock.md)"] })
  same("order-denied-paths: a rule added to a copy of the list is read at once and fails a text that names its path", instancesOf({ texts: [textOf("order", "Edit `docs/lock.md` to add the lock.")], denied: added }).map(({ path }) => path), ["docs/lock.md"])
}

const fixtureCases = () => {
  const standards = deniedPaths({ without: ["Read(**/CODING_STANDARDS.md)"], lifted: ["Read(**/CODING_STANDARDS.md)"] })
  const copy = instancesOf({ texts: [textOf("fixture", "Add the name of the check to `CODING_STANDARDS.md`.")], denied: standards })
  same("order-denied-paths: the copy of the instance at tools/lib/worker.mjs:87 reports one instance", copy.map(({ name, path, sentence }) => [name, path, sentence]), [["fixture", "CODING_STANDARDS.md", "Add the name of the check to `CODING_STANDARDS.md`."]])
  const locks = deniedPaths({ without: ["Edit(**/.github/migration-locks.json)"], lifted: ["Edit(**/.github/migration-locks.json)"] })
  same("order-denied-paths: an order that tells the worker to edit a barrier file reports it", instancesOf({ texts: [textOf("fixture", "Edit `.github/migration-locks.json` to add the lock.")], denied: locks }).length, 1)
  same("order-denied-paths: a prohibition of a barrier file passes", instancesOf({ texts: [textOf("fixture", "Never write `.github/migration-locks.json`.")], denied: locks }), [])
  const lift = deniedPaths({ without: ["Read(**/CODING_STANDARDS.md)"], lifted: [] })
  const template = templateOf("fixture template", "Add the name of the check to `CODING_STANDARDS.md`.")
  same("order-denied-paths: a lifted path in a template passes when the lift fires for the ticket that holds it", instancesOf({ texts: [template], denied: lift, lifts: () => true }), [])
  same("order-denied-paths: a lifted path in a template fails when the lift does not fire", instancesOf({ texts: [template], denied: lift, lifts: () => false }).length, 1)
  same("order-denied-paths: a lifted path in an order that no ticket carries fails even when the lift fires", instancesOf({ texts: [textOf("fixture order", template.text)], denied: lift, lifts: () => true }).length, 1)
  same("order-denied-paths: a hard path in a template fails even when the lift fires", instancesOf({ texts: [templateOf("fixture template", "Edit `.github/migration-locks.json`.")], denied: locks, lifts: () => true }).length, 1)
  same("order-denied-paths: the real lift fires for a body that names the standards file and not for one that names a lookalike", [ticketLiftsStandards(template.ticket), ticketLiftsStandards({ body: "Add the name to `CODING_STANDARD.md`.", comments: [] })], [true, false])
  same("order-denied-paths: the real lift reads a plain comment and ignores a driver note", [ticketLiftsStandards({ body: "x", comments: [{ kind: null, body: "Edit CODING_STANDARDS.md" }] }), ticketLiftsStandards({ body: "x", comments: [{ kind: "launch", body: "CODING_STANDARDS.md" }] })], [true, false])
}

const realCases = () => {
  const denied = realDenied()
  const gate = gateTexts()
  same("order-denied-paths: the failure message of check-test-mocks is read from a real run that exits 1", gate.run.status, 1)
  const texts = [...orderTexts(), ...templateTexts(), ...gate.texts]
  T(`order-denied-paths: ${texts.length} real texts are read: every order kind and runner, each template, the gate message and each lint message`, texts.length >= ORDER_KINDS.length * 2 + 6 + 2 && texts.every(({ text }) => text.length > 0))
  const found = instancesOf({ texts, denied })
  T("order-denied-paths: no real order, template or gate message tells a worker to touch a denied file", found.length === 0, `${found.length} instance(s):\n     ${report(found)}`)
  const naming = texts.filter(({ text }) => sentencesOf(text).some((sentence) => [...denied.hard, ...denied.lifted].some((path) => verdictOf(sentence, path) !== "none"))).map(({ name }) => name)
  T("order-denied-paths: the check sees the real sentences that name a denied path", naming.includes("renderOrder build claude") && naming.includes("classBody"), naming.join(", "))
  T("order-denied-paths: the class template is allowed only through the real lift", ticketLiftsStandards(templateTexts().find(({ name }) => name === "classBody").ticket) === true)
}

export const cases = () => {
  sentenceCases()
  deniedCases()
  fixtureCases()
  realCases()
}
