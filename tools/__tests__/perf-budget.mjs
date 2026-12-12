import { spawnSync } from "node:child_process"
import { mkdirSync, writeFileSync } from "node:fs"
import { join } from "node:path"

import { REPO_ROOT, T, root, same } from "./_harness.mjs"

const CONFIG = "apps/web/perf/config.json"

const git = (cwd, ...args) => {
  const result = spawnSync("git", ["-c", "user.email=gate@orbit.test", "-c", "user.name=Orbit Gate", "-c", "commit.gpgsign=false", ...args], { cwd, encoding: "utf8" })
  return { status: result.status, stdout: result.stdout, stderr: result.stderr }
}

/** The `budgets` object of the perf config at `ref`, or null when the ref or the file does not exist. */
export const budgetsAt = (cwd, ref) => {
  const shown = git(cwd, "show", `${ref}:${CONFIG}`)
  if (shown.status !== 0) return null
  return JSON.parse(shown.stdout).budgets ?? {}
}

/** One message for each budget that goes up or goes away between `before` and `after`. A new key passes. */
export const budgetRises = (before, after) => {
  const found = []
  for (const [key, value] of Object.entries(before)) {
    if (!(key in after)) found.push(`${key} was removed (was ${value})`)
    else if (after[key] > value) found.push(`${key} rose from ${value} to ${after[key]}`)
  }
  return found
}

/** The rises between `HEAD^1` and `HEAD` of a repository. A repository with no parent or no earlier config has none. */
export const headRises = (cwd) => {
  const before = budgetsAt(cwd, "HEAD^1")
  const after = budgetsAt(cwd, "HEAD")
  if (!before || !after) return []
  return budgetRises(before, after)
}

const fixture = (name, beforeBudgets, afterBudgets) => {
  const directory = join(root, "perf-budget", name)
  mkdirSync(join(directory, "apps/web/perf"), { recursive: true })
  git(directory, "init", "-q")
  const commit = (budgets) => {
    writeFileSync(join(directory, CONFIG), JSON.stringify({ budgets }))
    git(directory, "add", "-A")
    git(directory, "commit", "-q", "-m", "change")
  }
  commit(beforeBudgets)
  if (afterBudgets) commit(afterBudgets)
  return directory
}

export const cases = () => {
  const base = { "total-blocking-time": 1200, "resource-summary:script:size": 820000 }
  same("a budget that goes up fails", headRises(fixture("up", base, { ...base, "total-blocking-time": 1201 })), ["total-blocking-time rose from 1200 to 1201"])
  same("a budget that goes away fails", headRises(fixture("gone", base, { "total-blocking-time": 1200 })), ["resource-summary:script:size was removed (was 820000)"])
  same("a budget that stays passes", headRises(fixture("same", base, { ...base })), [])
  same("a budget that goes down passes", headRises(fixture("down", base, { ...base, "resource-summary:script:size": 800000 })), [])
  same("a new budget key passes", headRises(fixture("new", base, { ...base, "cumulative-layout-shift": 1 })), [])
  same("a commit with no parent passes", headRises(fixture("root", base, null)), [])
  same("a directory that is not a repository passes", headRises(join(root, "perf-budget")), [])
  const rises = headRises(REPO_ROOT)
  T("no perf budget of the real tree rose or went away at HEAD", rises.length === 0, rises.join("; "))
}
