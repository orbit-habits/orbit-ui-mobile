import { mkdirSync, readdirSync, readFileSync, writeFileSync } from "node:fs"
import { join } from "node:path"

import ts from "typescript"

import { accountFrom } from "../drive.mjs"
import { holderStopped } from "../lib/reviewer-move.mjs"
import { comment, pull, scenario, ticket } from "./_drive-tick.mjs"
import { TOOLS_DIR, same } from "./_harness.mjs"

/**
 * Class `pullfrog-hold-readers-disagree`: the push step and the tick plan each wrote the stop rule of the Pullfrog holder by hand, so
 * an edit of one left the other behind. `holderStopped` holds the only copy. The scan fails on a second one, and the table runs both
 * readers in one tick. Precedent for one exported predicate that every caller reads: Kubernetes `IsPodReady`
 * (https://pkg.go.dev/k8s.io/kubernetes/pkg/api/v1/pod).
 */
const HOME = "lib/reviewer-move.mjs"
const RULE = "holderStopped"
const COPIES = [/\.stopped\s*(\|\||&&)\s*!?\s*accountStopped\(/g, /accountStopped\((?:[^()]|\([^()]*\))*\)\s*(\|\||&&)\s*\S*\.stopped/g]
const BLANKED = [ts.SyntaxKind.StringLiteral, ts.SyntaxKind.NoSubstitutionTemplateLiteral, ts.SyntaxKind.TemplateHead, ts.SyntaxKind.TemplateMiddle, ts.SyntaxKind.TemplateTail, ts.SyntaxKind.RegularExpressionLiteral]

/** The text with its comments, its strings and, in `HOME`, the body of `RULE` turned to spaces, so each line keeps its number. */
const codeOf = (file, text) => {
  const source = ts.createSourceFile(file, text, ts.ScriptTarget.Latest, true, ts.ScriptKind.JS)
  const code = text.replace(/[^\n]/g, " ").split("")
  const visit = (node) => {
    if (file === HOME && ts.isVariableDeclaration(node) && node.name.getText(source) === RULE) return
    if (node.kind >= ts.SyntaxKind.FirstJSDocNode && node.kind <= ts.SyntaxKind.LastJSDocNode) return
    const children = node.getChildren(source)
    if (children.length > 0) return children.forEach(visit)
    if (BLANKED.includes(node.kind)) return
    for (let index = node.getStart(source); index < node.end; index++) code[index] = text[index]
  }
  visit(source)
  return code.join("")
}

/** Each hand-written copy of the rule in `text`, as `file:line`. */
const copiesIn = (file, text) => {
  const code = codeOf(file, text)
  return COPIES.flatMap((pattern) => [...code.matchAll(pattern)].map((match) => `${file}:${code.slice(0, match.index).split("\n").length}`))
}

const casesScan = () => {
  const found = (name, text, lines, file = "drive.mjs") => same(`scan: ${name}`, copiesIn(file, text), lines.map((line) => `${file}:${line}`))
  found("the tick plan instance is one copy", "const reviewerStopped = reviewer !== null && (paces[reviewer].stopped || accountStopped(paces, declared, reviewer))\n", [1])
  found("the push step instance is one copy", "const stopped = async () => {\n  return paces[reviewer].stopped || accountStopped(paces, reviewerOf(mem), reviewer)\n}\n", [2])
  found("the reverse order with a nested call is one copy", "const held = accountStopped(paces, reviewerOf(mem), reviewer) || paces[reviewer].stopped\n", [1])
  found("a comment and a string are no copy", "// a.stopped || accountStopped(a)\n/** a.stopped || accountStopped(a) */\nconst text = [\"a.stopped || accountStopped(a)\", `${a} a.stopped || accountStopped(a)`]\n", [])
  found("the body of holderStopped is exempt in its module only", "export const holderStopped = (paces, declared, holder) => paces[holder].stopped || accountStopped(paces, declared, holder)\n", [], HOME)
  found("a holderStopped in another module is a copy", "const holderStopped = (p, d, h) => p[h].stopped || accountStopped(p, d, h)\n", [1])
  const files = ["drive.mjs", ...readdirSync(join(TOOLS_DIR, "lib")).filter((name) => name.endsWith(".mjs")).map((name) => `lib/${name}`)]
  same("scan: the driver and tools/lib hold no copy of the rule", files.flatMap((file) => copiesIn(file, readFileSync(join(TOOLS_DIR, file), "utf8"))), [])
}

const NOW = Date.parse("2026-11-19T12:00:00Z")
const HOUR = 60 * 60 * 1000
const RESETS_AT = Math.floor((NOW + 84 * HOUR) / 1000)
const HEAD = "a".repeat(40)
const NEXT_HEAD = "b".repeat(40)
const AUTH = JSON.parse(readFileSync(new URL("../__fixtures__/drive-github.json", import.meta.url), "utf8")).driverReads.claudeAuthStatus.output
const OTHER_AUTH = { ...AUTH, email: "worker.account@example.test", orgId: "00000000-0000-4000-8000-000000000003" }
const reading = (utilization) => ({ utilization, resetsAt: RESETS_AT, at: NOW - 60 * 1000 })

/**
 * One tick with a queued branch and an open pull request that needs a review. The rows `main` (the declared row) and `lr` share one
 * account, and `dev` has its own. No row has a saved Pullfrog token, so the settle keeps `holder`. Returns which reader held its request.
 */
const heldByReaders = async ({ holder, stops = () => {}, declares = true, dev = 0.1 }) => {
  const scene = scenario({
    tickets: [ticket(7), ticket(8)], pulls: { ui: [pull(30, { reviews: [], comments: [comment("ticket", "T")], tracks: 8, headRef: "chore/ticket-8-30" })] },
    reading: reading(0.1), workerAuth: OTHER_AUTH, workerReading: reading(dev),
    gitRoutes: [["ls-remote", ""], ["rev-parse", NEXT_HEAD]],
  })
  const row = (name, home, account, reviewer = false) => ({ name, account, runner: "claude", home, workers: 3, pace: 0.9, model: null, from: null, until: null, reviewer })
  scene.env.accountTable = () => ({ status: "ok", rows: [row("main", "/home/x/.claude", AUTH.email, declares), row("lr", "/home/x/.claude-lr", AUTH.email), row("dev", "/home/x/.claude-orbit-workers", OTHER_AUTH.email)], errors: [] })
  const auth = scene.env.authStatus
  scene.env.authStatus = async (name, runner) => (name === "lr" ? { loggedIn: false } : auth(name, runner))
  scene.mem.extra.lr = { account: accountFrom(AUTH), reading: { account: accountFrom(AUTH).key, ...reading(0.1) }, lastProbeAt: NOW, probeOwed: false, stoppedUntil: null, heldUntil: null, adopted: false, runner: "claude", via: null }
  for (const state of [scene.mem, scene.mem.worker]) state.lastProbeAt = NOW
  stops(scene.mem)
  if (holder !== null) scene.env.reviewerSecret.setHolder(holder)
  const gitDir = join(scene.env.stateDir, "git-dir")
  mkdirSync(gitDir, { recursive: true })
  writeFileSync(join(gitDir, "orbit-pull.md"), "Build the thing\n\nTracks thomasluizon/orbit-tickets#7\n\nRemaining: none\n")
  writeFileSync(join(scene.env.stateDir, "pushes.json"), JSON.stringify([{ repoKey: "ui", branch: "chore/ticket-7", ticketNumber: 7, partNumber: null, prNumber: null, head: NEXT_HEAD, finishedAt: new Date(NOW).toISOString(), worktree: "/r/ui", sessionId: null, shas: [HEAD], gate: "gate green" }]))
  await scene.run()
  const requestedOn = (number) => scene.calls.some((call) => call[0] === "comment" && call[2] === number && call[3].includes("@pullfrog review"))
  const opened = scene.calls.some((call) => call[0] === "workerRun" && call[1] === "gh")
  return { pushStep: opened ? !requestedOn(40) : "no pull request", tickPlan: !requestedOn(30) }
}

const casesReaders = async () => {
  const pace = (key, extra = {}) => ({ key, stopped: false, limitedUntil: null, signInStop: false, ...extra })
  const limit = { stopped: true, limitedUntil: RESETS_AT * 1000 }
  const paces = (main = {}, lr = {}, dev = {}) => ({ main: pace("one", main), lr: pace("one", lr), dev: pace("two", dev) })
  const table = [
    { name: "a holder row with no stop", want: false, holder: "dev", paces: paces() },
    { name: "a holder row stopped by its weekly pace", want: true, holder: "dev", paces: paces({}, {}, { stopped: true }), dev: 0.92 },
    { name: "a holder on a usage-limited account", want: true, holder: "main", paces: paces({}, limit), stops: (mem) => { mem.extra.lr.stoppedUntil = RESETS_AT * 1000 } },
    { name: "a holder on the account of a stopped declared row", want: true, holder: "lr", paces: paces({ stopped: true }), stops: (mem) => { mem.heldUntil = NOW + HOUR } },
    { name: "a sign-in stop of the declared row stops no other row of its account", want: false, holder: "lr", paces: paces({ ...limit, signInStop: true }), stops: (mem) => { mem.stoppedUntil = NOW + HOUR; mem.signInStop = true } },
    { name: "no holder", want: false, holder: null, paces: paces(limit), stops: (mem) => { mem.stoppedUntil = RESETS_AT * 1000 }, declares: false },
  ]
  for (const { name, want, paces: built, ...scene } of table) {
    const readers = await heldByReaders(scene)
    same(`readers: ${name}: the rule, the push step and the tick plan answer alike`, [holderStopped(built, scene.declares === false ? null : "main", scene.holder), readers.pushStep, readers.tickPlan], [want, want, want])
  }
}

export const cases = async () => {
  casesScan()
  await casesReaders()
}
