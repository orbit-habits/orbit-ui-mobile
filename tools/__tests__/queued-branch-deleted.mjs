import { spawnSync } from "node:child_process"
import { readFileSync, writeFileSync } from "node:fs"
import { join } from "node:path"

import ts from "typescript"

import * as drive from "../drive.mjs"
import { blockingChanges, comment, leftBehind, only, pull, scenario, ticket } from "./_drive-tick.mjs"
import { REPO_ROOT, T, same } from "./_harness.mjs"

const ROOTS = ["tools", ".github", "scripts", "evals"]

/** The one deletion that stays, as `<file>:<top level name>`, with its reason. Each entry allows one hit, so a second one fails. */
export const KEPT = {
  "tools/drive.mjs:deleteLocalBranch": "It is the one primitive: it reads pushes.json at the moment of the deletion and keeps a queued branch.",
}

const textOf = (node) => (ts.isStringLiteralLike(node) ? node.text : ts.isTemplateExpression(node) ? node.head.text : null)

/** Whether the words of one git command delete a local branch. A ref that is no literal counts, because it can name a branch. */
const deletesBranch = (words) => {
  const branch = words.indexOf("branch")
  if (branch !== -1 && words.slice(branch + 1).some((word) => /^(-[a-zA-Z]*[dD][a-zA-Z]*|--delete)$/.test(word ?? ""))) return true
  const update = words.indexOf("update-ref")
  const flag = words.findIndex((word, index) => index > update && (word === "-d" || word === "--delete"))
  if (update === -1 || flag === -1) return false
  const ref = words[flag + 1]
  return !ref?.startsWith("refs/") || ref.startsWith("refs/heads/")
}

const ownerOf = (node) => {
  let top = node
  while (!ts.isSourceFile(top.parent)) top = top.parent
  if (ts.isVariableStatement(top)) return top.declarationList.declarations[0].name.getText()
  return ts.isFunctionDeclaration(top) ? top.name.text : "top level"
}

/** Every argument list or array that deletes a local branch: `{ file, line, key }` for each. */
export const findBranchDeletions = (file, text) => {
  const source = ts.createSourceFile(file, text, ts.ScriptTarget.Latest, true, ts.ScriptKind.JS)
  const found = []
  const visit = (node) => {
    const list = ts.isArrayLiteralExpression(node) ? node.elements : ts.isCallExpression(node) ? node.arguments : null
    if (list !== null && deletesBranch(list.map(textOf))) found.push({ file, line: source.getLineAndCharacterOfPosition(node.getStart()).line + 1, key: `${file}:${ownerOf(node)}` })
    ts.forEachChild(node, visit)
  }
  visit(source)
  return found
}

/** The failures of a `KEPT` list against the hits: a hit that no entry allows, a kept entry without a reason, a kept entry that matches no hit. */
export const keptFailures = (hits, kept) => {
  const allowed = new Set()
  const unfixed = hits.filter((hit) => {
    if (!(hit.key in kept) || allowed.has(hit.key)) return true
    allowed.add(hit.key)
    return false
  })
  return [
    ...unfixed.map((hit) => `${hit.file}:${hit.line} deletes a local branch outside the one primitive`),
    ...Object.entries(kept).filter(([, reason]) => typeof reason !== "string" || reason.trim() === "").map(([key]) => `KEPT ${key} has no reason`),
    ...Object.keys(kept).filter((key) => !allowed.has(key)).map((key) => `KEPT ${key} matches no hit`),
  ]
}

const isTestCode = (path) => /(^|\/)(__tests__|__fixtures__|fixtures|node_modules)\//.test(path) || /\.test\.(mjs|js|cjs)$/.test(path)

const sourceFiles = () => {
  const listed = spawnSync("git", ["ls-files", "-z", "--", ...ROOTS], { cwd: REPO_ROOT, encoding: "utf8" })
  if (listed.status !== 0) throw new Error(`git ls-files failed: ${listed.stderr}`)
  return listed.stdout.split("\0").filter((path) => /\.(mjs|js|cjs)$/.test(path) && !isTestCode(path))
}

/** A removal that never reads the queue, behind the close of a done ticket. */
const UNGUARDED_CLOSE = `const removeWorktrees = async (env, repoKey, branches) => {
  for (const branch of branches) await env.git(env.config.repos[repoKey], ["branch", "-D", branch])
}
const closeDoneTicket = async (env, exit) => {
  await env.github.closeTicket(exit.ticketNumber)
  await removeWorktrees(env, exit.repoKey, [exit.branch])
}`

const scanCases = () => {
  const linesOf = (text) => findBranchDeletions("f.mjs", text).map((hit) => hit.line)
  same("queued-branch-deleted: the close that never reads the queue is a hit", keptFailures(findBranchDeletions("tools/drive.mjs", UNGUARDED_CLOSE), KEPT), ["tools/drive.mjs:2 deletes a local branch outside the one primitive", "KEPT tools/drive.mjs:deleteLocalBranch matches no hit"])
  for (const text of ['gitText(env, path, ["branch", "-D", name])', 'spawnSync("git", ["-C", dir, "branch", "-d", name])', 'execFileSync("git", ["branch", "--delete", "--force", name])', 'git("branch", "-D", name)', 'env.git(path, ["update-ref", "-d", `refs/heads/${name}`])', 'env.git(path, ["update-ref", "--delete", ref])']) same(`queued-branch-deleted: ${text} is a hit`, linesOf(text), [1])
  for (const text of ['env.git(path, ["branch", "--remotes", "--contains", head])', 'env.git(path, ["update-ref", "-d", "refs/remotes/origin/x"])', 'env.git(path, ["worktree", "remove", path])', 'run("adb", ["-d", "shell"])']) same(`queued-branch-deleted: ${text} is no hit`, linesOf(text), [])

  const hit = { file: "a.mjs", line: 2, key: "a.mjs:remove" }
  same("queued-branch-deleted: a second hit under one KEPT entry fails", keptFailures([hit, { ...hit, line: 5 }], { [hit.key]: "A reason." }), ["a.mjs:5 deletes a local branch outside the one primitive"])
  same("queued-branch-deleted: a KEPT entry with no reason fails", keptFailures([hit], { [hit.key]: " " }), [`KEPT ${hit.key} has no reason`])

  const files = sourceFiles()
  T("queued-branch-deleted: the scan reads the tool files", files.length > 50 && files.includes("tools/drive.mjs"))
  same("queued-branch-deleted: only the primitive deletes a local branch", keptFailures(files.flatMap((file) => findBranchDeletions(file, readFileSync(join(REPO_ROOT, file), "utf8"))), KEPT), [])
}

const HEAD = "a".repeat(40)
const AT = "2026-11-19T11:00:00.000Z"
const entryOf = (repoKey, branch) => ({ repoKey, branch, ticketNumber: 7, partNumber: null, prNumber: null, head: "b".repeat(40), finishedAt: AT, worktree: "/r/w", sessionId: null, shas: [], gate: "gate red" })
const writeQueue = (scene, text) => writeFileSync(join(scene.env.stateDir, "pushes.json"), text)
const queue = (scene, repoKey, branch) => writeQueue(scene, JSON.stringify([entryOf(repoKey, branch)]))
const gitLines = (scene) => only(scene.calls, "git").map((entry) => entry.slice(1).join(" "))
const deletionsOf = (scene, branch) => gitLines(scene).filter((line) => line === `branch -D ${branch}`).length
const keptLines = (scene) => scene.messages.filter((line) => line.includes(" branch-kept ("))
const resultLine = (text) => `${JSON.stringify({ type: "result", result: text })}\n`

const primitiveCases = async () => {
  const run = async (label, prepare, expected) => {
    const scene = scenario()
    prepare(scene)
    await drive.deleteLocalBranch?.(scene.env, "ui", "chore/ticket-7")
    same(`queued-branch-deleted: the primitive ${label}`, [deletionsOf(scene, "chore/ticket-7"), keptLines(scene).map((line) => line.slice(line.indexOf(" ") + 1))], expected)
  }
  await run("keeps a queued branch and logs why", (scene) => queue(scene, "ui", "chore/ticket-7"), [0, ["ui branch-kept (chore/ticket-7: a queued push holds it)"]])
  await run("deletes a branch when another branch is queued", (scene) => queue(scene, "ui", "chore/ticket-8"), [1, []])
  await run("deletes a branch when another repository queues the name", (scene) => queue(scene, "api", "chore/ticket-7"), [1, []])
  await run("deletes a branch on an empty queue", (scene) => writeQueue(scene, "[]"), [1, []])
  await run("deletes a branch when pushes.json is unreadable", (scene) => writeQueue(scene, "{"), [1, []])
}

/** One deletion path, with a queued entry for its branch and then with none. `build(hold)` returns the scene, and `hold` queues the entry. */
const pathCase = async (label, branch, build, { ticks = 1 } = {}) => {
  for (const held of [true, false]) {
    const scene = build((live) => { if (held) queue(live, "ui", branch) })
    for (let tick = 0; tick < ticks; tick += 1) await scene.run()
    same(`queued-branch-deleted: ${label} ${held ? "keeps a queued branch" : "deletes a branch with no entry"}`, [deletionsOf(scene, branch), keptLines(scene).length], held ? [0, 1] : [1, 0])
  }
}

const reapScene = (hold, branch, extra, text) => {
  const scene = scenario({ tickets: [ticket(7)] })
  const stem = branch.replaceAll("/", "-")
  leftBehind(scene, { branch, worktree: `/r/orbit-worktrees/ui/${stem}`, ...extra }, resultLine(text), stem)
  hold(scene)
  return scene
}

const pathCases = async () => {
  await pathCase("the close of a stuck pull request", "chore/ticket-7-30", (hold) => {
    const record = comment("replan", JSON.stringify({ plan: "split", branch: "chore/ticket-7-30", pr: null, part: null, count: 1, at: AT }))
    const scene = scenario({ tickets: [ticket(7, { comments: [record] })], pulls: { ui: [pull(30, { reviews: [blockingChanges()] })] } })
    hold(scene)
    return scene
  })

  // The refusal of a DONE answer reads the queue first, so the entry arrives after it, at the ticket close.
  await pathCase("the close of a done ticket", "chore/ticket-7", (hold) => {
    const scene = scenario({ tickets: [ticket(7)] })
    const result = { usageLimitReached: false, authenticationFailed: false, error: null, needsDecision: null, done: "https://example.test/done" }
    scene.env.worker.launch = () => Promise.resolve({ exitCode: 0, killed: null, sessionId: "s1", utilization: null, resetsAt: null, result })
    scene.env.github.closeTicket = async () => hold(scene)
    return scene
  }, { ticks: 2 })

  await pathCase("the reap of a re-plan run", "chore/ticket-7-replan", (hold) => reapScene(hold, "chore/ticket-7-replan", { kind: "replan", stuck: null }, "Plan: fresh"))
  await pathCase("the reap of a find run", "chore/ticket-7", (hold) => reapScene(hold, "chore/ticket-7", { kind: "find", partNumber: 1 }, "Area: tools"))

  await pathCase("the close of a finished ticket", "chore/ticket-7", (hold) => {
    const launch = comment("launch", JSON.stringify({ kind: "build", part: null, branch: "chore/ticket-7" }))
    const merged = { number: 30, body: "Tracks thomasluizon/orbit-tickets#7\n\nRemaining: none", mergedAt: AT, headRefName: "chore/ticket-7" }
    const scene = scenario({ tickets: [ticket(7, { comments: [launch] })], routes: [["--state merged", JSON.stringify([merged])]] })
    hold(scene)
    return scene
  })

  await pathCase("the worktree sweep", "chore/done", (hold) => {
    const scene = scenario({ routes: [["pullRequests(headRefName", JSON.stringify({ data: { repository: { b0: { nodes: [{ number: 1, state: "MERGED", headRefOid: HEAD }] } } } })]] })
    const fake = scene.env.git
    const listing = "worktree /r/ui\nHEAD abc\nbranch refs/heads/main\n\nworktree /r/orbit-worktrees/ui/chore-done\nHEAD abc\nbranch refs/heads/chore/done\n"
    scene.env.git = async (cwd, args) => (args[0] === "worktree" && args[1] === "list" ? { status: 0, stderr: "", stdout: cwd === "/r/ui" ? listing : "" } : fake(cwd, args))
    hold(scene)
    return scene
  })

  // An empty local branch that is not on origin. A kept one goes into the new worktree as it is.
  const resets = []
  await pathCase("the reset of an empty branch before a fresh worktree", "chore/ticket-7", (hold) => {
    const scene = scenario({ tickets: [ticket(7)], localBranches: ["chore/ticket-7"], gitRoutes: [["rev-list --count", "0\n"]] })
    hold(scene)
    resets.push(scene)
    return scene
  })
  same("queued-branch-deleted: the worktree takes a kept branch and makes a deleted one new", resets.map((scene) => [scene.launched.length, gitLines(scene).filter((line) => line.startsWith("worktree add")).map((line) => line.includes(" -b "))]), [[1, [false]], [1, [true]]])
}

export const cases = async () => {
  scanCases()
  await primitiveCases()
  await pathCases()
}
