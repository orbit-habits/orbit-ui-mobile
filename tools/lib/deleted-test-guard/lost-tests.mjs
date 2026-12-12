/** Finds the test files of `apps/web`, `apps/mobile` and `packages/shared` that lose lines in a diff. */

import { execFileSync } from "node:child_process"
import { parseDiff } from "./diff.mjs"

const WORKSPACES = ["apps/web", "apps/mobile"]
const TEST_FILE = /^(?:apps\/(?:web|mobile)|packages\/shared)\/.+\.(?:test|spec)\.[cm]?[jt]sx?$/
/** A line that holds no behaviour: a blank line, a bracket or a comment, an import. A lost line of this kind loses no test. */
const NO_BEHAVIOUR = /^(?:[\s)\]}[({,;]*|\/\/.*|\/\*.*|\*.*|import\b.*|export \{.*|\} from .*)$/

export const isTestFile = (path) => TEST_FILE.test(path)

/** The workspace folder of a test file when the guard runs its tests (`apps/web` or `apps/mobile`), else null. */
export const workspaceOf = (path) => WORKSPACES.find((workspace) => path.startsWith(`${workspace}/`)) ?? null

/** The `git diff -U0 --no-renames` text between two commits of a repository. */
export const gitDiff = (repo, base, head = "HEAD") =>
  execFileSync("git", ["-c", "core.quotepath=false", "diff", "-U0", "--no-color", "--no-ext-diff", "--no-renames", base, head], { cwd: repo, encoding: "utf8", maxBuffer: 256 * 1024 * 1024 })

/** The removed lines of a changed file that no added line of the same file puts back, with their base line numbers. */
const lostLinesOf = (file) => {
  const restored = new Map()
  for (const { text } of file.added) restored.set(text.trim(), (restored.get(text.trim()) ?? 0) + 1)
  return file.removed.filter(({ text }) => {
    const trimmed = text.trim()
    if (NO_BEHAVIOUR.test(trimmed)) return false
    const count = restored.get(trimmed) ?? 0
    if (count === 0) return true
    restored.set(trimmed, count - 1)
    return false
  })
}

/** The test files that lose lines: `{ file, headFile, deleted, workspace, lostLines }`. */
export const findLostTests = (diffText) => parseDiff(diffText)
  .filter((file) => file.oldPath !== null && isTestFile(file.oldPath) && !file.binary)
  .map((file) => ({ file: file.oldPath, headFile: file.newPath, deleted: file.newPath === null, workspace: workspaceOf(file.oldPath), lostLines: lostLinesOf(file) }))
  .filter((test) => test.deleted || test.lostLines.length > 0)

/** The test files that lose lines between two commits, from git alone. */
export const planLostTests = (repo, base, head = "HEAD") => findLostTests(gitDiff(repo, base, head))
