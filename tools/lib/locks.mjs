/**
 * The locked paths of the merge bar. A pull request that changes a locked path merges only when its ticket carries the owner's label.
 * Pure: the caller passes the changed files, and the text of a JSON file at base and at head.
 *
 * `design-system`: the design rules and the checks that enforce them. `gate`: the code of the driver and its checks.
 */
import { posix } from "node:path"

export const DESIGN_LABEL = "design-system"
export const GATE_LABEL = "gate"

const DESIGN_EXACT = new Set(["tools/lint-changed.mjs", "apps/mobile/__tests__/components/ui/row-geometry.test.tsx", "apps/web/e2e/layout/text-overflow-geometry.ts", ".github/workflows/test.yml", ".github/scripts/plan-test-jobs.mjs", ".github/scripts/changed-paths.sh"])
const DESIGN_PATTERN = /^eslint-rules\/|(?:^|\/)eslint\.config\.[^/]+$/

/** The `tools/lib` files that `tools/drive.mjs` imports on main, and the lock file itself. */
const DRIVER_LIBRARIES = ["accounts", "bounded-process", "codex-runner", "config", "driver-health", "driver-pin", "escape-regex", "gate-commands", "gemini-runner", "git-worktrees", "github-auth", "github-read", "github", "locks", "notice-text", "order", "release-train", "stage-budgets", "telegram", "worker-gate-hook", "worker"]
const GATE_EXACT = new Set(["tools/drive.mjs", ...DRIVER_LIBRARIES.map((name) => `tools/lib/${name}.mjs`), ".claude/orchestrator.json", ".github/scripts/check-pr-metadata.mjs", ".github/scripts/check-pr-metadata.test.mjs", ".github/workflows/pr-metadata.yml"])
/** The support helpers of the tools cases start with an underscore. */
const GATE_PATTERN = /^tools\/__tests__\/_[^/]+\.mjs$/

/**
 * The changed files that each owner label covers, as `{ "design-system": [...], gate: [...] }`. A label with no file is absent.
 * `files`: the paths of `git diff --name-only --no-renames`. `sets`: `{ design, gate, changedJson }`, paths that add to the fixed lists.
 * `changedJson` lists the changed JSON files whose locked value differs (`jsonLockChanged`).
 */
export const lockedPathsOf = (files, sets = {}) => {
  const design = new Set([...DESIGN_EXACT, ...(sets.design ?? []), ...(sets.changedJson ?? [])])
  const gate = new Set([...GATE_EXACT, ...(sets.gate ?? [])])
  const covered = {
    [DESIGN_LABEL]: files.filter((file) => design.has(file) || DESIGN_PATTERN.test(file)),
    [GATE_LABEL]: files.filter((file) => gate.has(file) || GATE_PATTERN.test(file)),
  }
  return Object.fromEntries(Object.entries(covered).filter(([, paths]) => paths.length > 0))
}

/** True for the JSON files that the lock reads: a `package.json` and a `tsconfig*.json` of any directory. */
export const isLockedJsonName = (path) => /(?:^|\/)(?:package|tsconfig[^/]*)\.json$/.test(path)

/** The text of a JSON file with comments and trailing commas, as a value, or `undefined` when it does not parse. */
export const parseJsonc = (text) => {
  let clean = ""
  for (let at = 0; at < text.length; at += 1) {
    const char = text[at]
    if (char === "\"") {
      let end = at + 1
      while (end < text.length && text[end] !== "\"") end += text[end] === "\\" ? 2 : 1
      clean += text.slice(at, end + 1)
      at = end
    } else if (char === "/" && text[at + 1] === "/") {
      while (at < text.length && text[at] !== "\n") at += 1
      clean += "\n"
    } else if (char === "/" && text[at + 1] === "*") {
      at = text.indexOf("*/", at + 2)
      if (at < 0) return undefined
      at += 1
    } else clean += char
  }
  try { return JSON.parse(clean.replace(/,(\s*[}\]])/g, "$1")) } catch { return undefined }
}

/** The value that the lock reads from a JSON file: the `scripts.lint` of a package, or the `include` and `exclude` of a tsconfig. */
const lockedValueOf = (path, text) => {
  const value = text === null ? {} : parseJsonc(text)
  if (value === undefined) return { unreadable: text }
  return posix.basename(path) === "package.json" ? { lint: value?.scripts?.lint } : { include: value?.include, exclude: value?.exclude }
}

/** True when the `scripts.lint` of a `package.json` or the `include` or `exclude` of a `tsconfig*.json` differs between base and head. A text of `null` is a missing file. A file that does not parse counts as a change when its text differs. */
export const jsonLockChanged = (path, base, head) => JSON.stringify(lockedValueOf(path, base)) !== JSON.stringify(lockedValueOf(path, head))
