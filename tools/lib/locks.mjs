/**
 * The locked paths of the merge bar. A pull request that changes a `design-system` path merges only when its ticket carries the
 * owner's label. A pull request that changes a `gate` path merges only with the `gate` seal from the independent driver review
 * pass (or the owner when a safety rule gets weaker).
 * Pure: the caller passes the changed files, and the text of a JSON file or of `test.yml` at base and at head.
 *
 * `design-system`: the design rules and the checks that enforce them. `gate`: the code of the driver and its checks.
 */
import { createRequire } from "node:module"
import { dirname, join, posix } from "node:path"
import { fileURLToPath } from "node:url"
import { isDeepStrictEqual } from "node:util"

import { primaryRoot } from "./config.mjs"
import { GENERATED } from "./diff-size.mjs"
import { escapeRegex } from "./escape-regex.mjs"

export const DESIGN_LABEL = "design-system"
export const GATE_LABEL = "gate"

const LINT_ENTRY = "tools/lint-changed.mjs"
const ROW_GEOMETRY_TEST = "apps/mobile/__tests__/components/ui/row-geometry.test.tsx"
const DRIVER_ENTRY = "tools/drive.mjs"
const FIT_SPEC_PATTERN = "data-fit=[\"']?label"

const DESIGN_EXACT = new Set(["tools/lint-changed.mjs", "apps/mobile/__tests__/components/ui/row-geometry.test.tsx", "apps/web/e2e/layout/text-overflow-geometry.ts", ".github/workflows/test.yml", ".github/scripts/plan-test-jobs.mjs", ".github/scripts/plan-web-shards.mjs", ".github/scripts/changed-paths.sh"])
const DESIGN_PATTERN = /^eslint-rules\/|(?:^|\/)eslint\.config\.[^/]+$/

/** The `tools/lib` files that `tools/drive.mjs` imports on main, and the lock file itself. */
const DRIVER_LIBRARIES = ["accounts", "bounded-process", "config", "driver-health", "driver-pin", "driver-review", "escape-regex", "gate-commands", "gemini-runner", "git-worktrees", "github-auth", "github-read", "github", "hq-record", "locks", "notice-text", "order", "owner-steps", "release-train", "settle-trash", "stage-budgets", "work-finder", "worker-gate-hook", "worker"]
const GATE_EXACT = new Set(["tools/drive.mjs", ...DRIVER_LIBRARIES.map((name) => `tools/lib/${name}.mjs`), ".claude/orchestrator.json", ".github/scripts/check-pr-metadata.mjs", ".github/scripts/check-pr-metadata.test.mjs", ".github/workflows/pr-metadata.yml", ".github/scripts/record-github.cjs", ".github/scripts/record-github.test.mjs"])
/** The support helpers of the tools cases start with an underscore. */
const GATE_PATTERN = /^tools\/__tests__\/_[^/]+\.mjs$/

const EXTENSIONS = [".mjs", ".cjs", ".js", ".ts", ".tsx", ".jsx", "/index.ts", "/index.tsx", "/index.js", "/index.mjs"]
const HAS_EXTENSION = /\.(?:[cm]?[jt]sx?|sh)$/
const SPECIFIER = /(?:\bfrom\s*|\bimport\s*\(?\s*)["']((?:\.{1,2}|@)\/[^"'\n]+)["']|new URL\(\s*["'](\.{1,2}\/[^"'\n]+)["']\s*,\s*import\.meta\.url\b/g
const APP_ROOT = /^apps\/[^/]+\//
const SCRIPT_NAME = /["'`](?:tools\/)?([\w.-]+\.(?:mjs|cjs|js|sh))["'`]/g

/** The test cases of a file of the graph: a tools case module, a `.github/scripts` test, or the Vitest file of an app script. */
const testsOf = (path) => {
  const toolsFile = /^tools\/(?:lib\/)?([^/]+)\.[cm]?[jt]s$/.exec(path)
  if (toolsFile) return [`tools/__tests__/${toolsFile[1]}.mjs`]
  if (/^\.github\/scripts\/[^/]+\.[cm]?js$/.test(path) && !/\.test\.[cm]?js$/.test(path)) return [path.replace(/\.[cm]?js$/, ".test.mjs")]
  const appScript = /^apps\/([^/]+)\/scripts\/([^/]+)\.[cm]?[jt]sx?$/.exec(path)
  return appScript ? [`apps/${appScript[1]}/__tests__/scripts/${appScript[2]}.test.ts`] : []
}

export const withoutComments = (text) => text.replace(/\/\*[\s\S]*?\*\//g, "").replace(/(^|[^:\\"'`])\/\/.*$/gm, "$1")

export const balancedSlice = (text, start, stopAtComma = false) => {
  let at = start, depth = 1, quote = null
  for (; at < text.length; at += 1) {
    const char = text[at]
    if (quote !== null) { if (char === "\\") at += 1; else if (char === quote) quote = null }
    else if (char === "\"" || char === "'" || char === "`") quote = char
    else if (char === "(" || char === "[" || char === "{") depth += 1
    else if (char === ")" || char === "]" || char === "}") { if (--depth === 0) break }
    else if (char === "," && depth === 1 && stopAtComma) break
  }
  return text.slice(start, at).trim()
}

const topQuotedSegments = (inner) => {
  const segments = []
  for (let at = 0, depth = 1; at < inner.length; at += 1) {
    const char = inner[at]
    if (char === "\"" || char === "'") {
      let end = at + 1
      while (end < inner.length && inner[end] !== char) end += inner[end] === "\\" ? 2 : 1
      if (depth === 1) segments.push(inner.slice(at + 1, end))
      at = end
    } else if (char === "(" || char === "[" || char === "{") depth += 1
    else if (char === ")" || char === "]" || char === "}") depth -= 1
  }
  return segments
}

const referencesOf = (path, source) => {
  const text = withoutComments(source)
  const root = path.match(APP_ROOT)?.[0]
  const found = []
  for (const match of text.matchAll(SPECIFIER)) {
    const specifier = match[1] ?? match[2]
    if (!specifier.startsWith("@/") || root) {
      found.push({ path: posix.normalize(specifier.startsWith("@/") ? posix.join(root, specifier.slice(2)) : posix.join(posix.dirname(path), specifier)), exact: false })
    }
  }
  for (const match of text.matchAll(SCRIPT_NAME)) {
    for (const folder of ["tools", "tools/lib", posix.dirname(path)]) found.push({ path: posix.join(folder, match[1]), exact: true })
  }
  for (const match of text.matchAll(/([([,])\s*process\.execPath\s*,/g)) {
    const argSlice = balancedSlice(text, match.index + match[0].length, match[1] === "(")
    for (const joinMatch of argSlice.matchAll(/\bjoin\s*\(/g)) {
      const segments = topQuotedSegments(balancedSlice(argSlice, joinMatch.index + joinMatch[0].length))
      if (segments.length === 0) continue
      const joined = posix.join(...segments)
      for (const folder of ["", "tools", "tools/lib", posix.dirname(path)]) {
        const candidate = posix.normalize(folder ? posix.join(folder, joined) : joined)
        if (!candidate.startsWith("..") && HAS_EXTENSION.test(candidate)) found.push({ path: candidate, exact: true })
      }
    }
  }
  return found
}

const memoRead = (read) => {
  const cache = new Map()
  return (path) => (cache.has(path) || cache.set(path, Promise.resolve().then(() => read(path)).catch(() => null)), cache.get(path))
}

/** The files that `entries` import or start by path, limited to paths where `within` is true. */
export const importGraph = async (entries, read, { within = () => true } = {}) => {
  const get = memoRead(read)
  const seen = new Set()
  const queue = [...entries]
  while (queue.length > 0) {
    const path = queue.shift()
    if (!within(path) || seen.has(path)) continue
    const text = await get(path)
    if (text === null) continue
    seen.add(path)
    for (const reference of referencesOf(path, text)) {
      for (const extension of reference.exact || HAS_EXTENSION.test(reference.path) ? [""] : EXTENSIONS) {
        const candidate = `${reference.path}${extension}`
        if (!within(candidate)) continue
        if (seen.has(candidate)) break
        if ((await get(candidate)) !== null) { queue.push(candidate); break }
      }
    }
  }
  return [...seen].sort()
}

/** The `design` and `gate` path sets read from the files of `origin/main`. A failed read gives empty sets. */
export const lockSetsOf = async ({ read, grep }) => {
  const get = memoRead(read)
  const matched = await Promise.resolve().then(() => grep(FIT_SPEC_PATTERN)).catch(() => [])
  const specs = matched.filter((path) => path.startsWith("apps/web/") && /\.(?:spec|test)\.[cm]?[jt]sx?$/.test(path))
  const design = [...await importGraph([LINT_ENTRY], get), ...await importGraph([ROW_GEOMETRY_TEST], get, { within: (path) => path.startsWith("apps/mobile/__tests__/") }), ...specs]
  const graph = await importGraph([DRIVER_ENTRY], get, { within: (path) => path !== LINT_ENTRY })
  return { design: [...new Set(design)].sort(), gate: [...new Set([...graph, ...graph.flatMap(testsOf)])].sort() }
}

/**
 * The changed files that each owner label covers, as `{ "design-system": [...], gate: [...] }`. A label with no file is absent.
 * `files`: the paths of `git diff --name-only --no-renames`. `sets`: `{ design, gate, changedJson }`, paths that add to the fixed lists.
 * `changedJson` lists the changed JSON files whose locked value differs (`jsonLockChanged`). `flag` lists the files of `flagLockedPaths`.
 * `openCi` maps a path of `CI_CONTENT_LOCKED` to the open changes of `ciOpenChanges`, and that path leaves the `design-system` lock.
 */
export const lockedPathsOf = (files, sets = {}) => {
  const open = Object.keys(sets.openCi ?? {}).filter((path) => CI_CONTENT_LOCKED.has(path))
  const design = new Set([...DESIGN_EXACT, ...(sets.design ?? []), ...(sets.changedJson ?? [])].filter((path) => !open.includes(path)))
  const gate = new Set([...GATE_EXACT, ...(sets.gate ?? [])])
  const covered = {
    [DESIGN_LABEL]: files.filter((file) => design.has(file) || DESIGN_PATTERN.test(file)),
    [GATE_LABEL]: files.filter((file) => gate.has(file) || GATE_PATTERN.test(file)),
    [FLAG_LABEL]: files.filter((file) => (sets.flag ?? []).includes(file)),
  }
  return Object.fromEntries(Object.entries(covered).filter(([, paths]) => paths.length > 0))
}

/**
 * The kind of a locked path: `rule` (a lint rule), `lint` (the lint of the changed files and the tools that it imports), `ci` (a workflow or a CI script),
 * `config` (an ESLint config, a `package.json` or a `tsconfig*.json`), else `check` (a geometry test, a layout spec or the support code of one).
 * The owner's label opens the kinds that a `## Permanent fix` names. A path of a kind that the section does not name widens that label.
 */
export const lockKindOf = (path) => {
  if (path.startsWith("eslint-rules/")) return "rule"
  if (path.startsWith(".github/")) return "ci"
  if (/(?:^|\/)(?:eslint\.config\.[^/]+|package\.json|tsconfig[^/]*\.json)$/.test(path)) return "config"
  if (path.startsWith("tools/")) return "lint"
  return "check"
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

/** The workflow files that the lock reads by content. A change of open kinds only (`ciOpenChanges`) needs no `design-system` label. */
export const CI_CONTENT_LOCKED = new Set([".github/workflows/test.yml"])

/** Loads the `yaml` package from this worktree, or from the primary git checkout when a detached driver worktree has no `node_modules`. */
export const loadYamlPackage = (directory = dirname(fileURLToPath(import.meta.url))) => {
  try {
    return createRequire(join(directory, "package.json"))("yaml")
  } catch (error) {
    if (error?.code !== "MODULE_NOT_FOUND") throw error
    return createRequire(join(primaryRoot(directory), "package.json"))("yaml")
  }
}

const { parse: parseYaml } = loadYamlPackage()
const SHA_PIN = /^([A-Za-z0-9_.-]+\/[A-Za-z0-9_.-]+(?:\/[A-Za-z0-9_.-]+)*)@([0-9a-f]{40})$/
const isPlain = (value) => value !== null && typeof value === "object" && !Array.isArray(value)
const sameKeys = (left, right) => isDeepStrictEqual(Object.keys(left).sort(), Object.keys(right).sort())

const collectAll = (items, compare) => {
  const changes = []
  for (const item of items) {
    const found = compare(item)
    if (found === null) return null
    changes.push(...found)
  }
  return changes
}

const pinChange = (where, base, head) => {
  if (isDeepStrictEqual(base, head)) return []
  const [before, after] = [base, head].map((value) => (typeof value === "string" ? SHA_PIN.exec(value) : null))
  return before && after && before[1] === after[1] ? [`pin ${after[1]} at ${where}`] : null
}

const timeoutChange = (where, base, head) => {
  if (isDeepStrictEqual(base, head)) return []
  return typeof base === "number" && typeof head === "number" && Number.isFinite(base) && Number.isFinite(head) && head > base
    ? [`timeout-minutes ${base} to ${head} at ${where}`]
    : null
}

/** The open change of a `strategy.matrix`, or null: `shard` grows from `1..n` to `1..m` and `total` (when present) updates from `[n]` to `[m]`. */
const matrixChanges = (where, base, head) => {
  if (isDeepStrictEqual(base, head)) return []
  if (!isPlain(base) || !isPlain(head) || !sameKeys(base, head)) return null
  const { shard: before, total: beforeTotal, ...baseRest } = base
  const { shard: after, total: afterTotal, ...headRest } = head
  const counts = (list) => Array.isArray(list) && list.length > 0 && list.every((value, index) => value === index + 1)
  if (!isDeepStrictEqual(baseRest, headRest) || !counts(before) || !counts(after) || after.length <= before.length) return null
  if (beforeTotal === undefined ? afterTotal !== undefined : !isDeepStrictEqual(beforeTotal, [before.length]) || !isDeepStrictEqual(afterTotal, [after.length])) return null
  return [`shard ${before.length} to ${after.length} at ${where}`]
}

const stepChanges = (where, base, head) => {
  if (!isPlain(base) || !isPlain(head) || !sameKeys(base, head)) return null
  return collectAll(Object.keys(base), (key) => {
    const path = `${where}.${key}`
    if (key === "uses") return pinChange(path, base[key], head[key])
    if (key === "timeout-minutes") return timeoutChange(path, base[key], head[key])
    return isDeepStrictEqual(base[key], head[key]) ? [] : null
  })
}

const strategyChanges = (where, base, head) => {
  if (isDeepStrictEqual(base, head)) return []
  if (!isPlain(base) || !isPlain(head) || !sameKeys(base, head)) return null
  return collectAll(Object.keys(base), (key) => (key === "matrix" ? matrixChanges(`${where}.matrix`, base.matrix, head.matrix) : isDeepStrictEqual(base[key], head[key]) ? [] : null))
}

const jobChanges = (where, base, head) => {
  if (!isPlain(base) || !isPlain(head) || !sameKeys(base, head)) return null
  return collectAll(Object.keys(base), (key) => {
    const path = `${where}.${key}`
    if (key === "uses") return pinChange(path, base[key], head[key])
    if (key === "timeout-minutes") return timeoutChange(path, base[key], head[key])
    if (key === "strategy") return strategyChanges(path, base[key], head[key])
    if (key === "steps") {
      if (!Array.isArray(base.steps) || !Array.isArray(head.steps) || base.steps.length !== head.steps.length) return null
      return collectAll(base.steps.map((_, index) => index), (index) => stepChanges(`${path}[${index}]`, base.steps[index], head.steps[index]))
    }
    return isDeepStrictEqual(base[key], head[key]) ? [] : null
  })
}

const workflowChanges = (base, head) => {
  if (!isPlain(base) || !isPlain(head) || !sameKeys(base, head) || !isPlain(base.jobs) || !isPlain(head.jobs) || !sameKeys(base.jobs, head.jobs)) return null
  return collectAll(Object.keys(base), (key) => {
    if (key !== "jobs") return isDeepStrictEqual(base[key], head[key]) ? [] : null
    return collectAll(Object.keys(base.jobs), (jobId) => jobChanges(`jobs.${jobId}`, base.jobs[jobId], head.jobs[jobId]))
  })
}

/**
 * The open changes of a workflow text from base to head, as a list of kinds, or null when the lock holds. Open kinds: a new commit SHA of an existing `uses:` pin of the
 * same action, a higher numeric `timeout-minutes`, and a `strategy.matrix.shard` list that grows. Any other change, a missing or unparsed text, or no open change keeps the lock.
 */
export const ciOpenChanges = (base, head) => {
  if (typeof base !== "string" || typeof head !== "string") return null
  let parsed
  try { parsed = [parseYaml(base, { logLevel: "error" }), parseYaml(head, { logLevel: "error" })] } catch { return null }
  const changes = workflowChanges(...parsed)
  return changes !== null && changes.length > 0 ? changes : null
}

/** The owner's label for a new feature flag. Each repository counts its own keys: the `FeatureKey` union in `ui`, the `FeatureFlagKeys` class in `api`. */
export const FLAG_LABEL = "flag:approved"
export const FEATURE_KEY_FILE = "packages/shared/src/types/config.ts"
export const FLAG_KEYS_FILE = "src/Orbit.Application/Common/FeatureFlagKeys.cs"
/** The repositories whose source the flag lock reads. */
export const FLAG_REPOSITORIES = new Set(["ui", "api"])

const UNION = /\bexport\s+type\s+FeatureKey\s*=((?:\s*\|?\s*(["'])[^"'\n]+\2)+)/
const CS_KEY = /\bconst\s+string\s+(\w+)\s*=\s*"([^"\n]+)"/g
const FLAG_SOURCE = /\.(?:[cm]?[jt]sx?|cs)$/
const TEST_SOURCE = /(?:^|\/)(?:__tests__|e2e|tests?|[^/]*\.Tests)\/|\.(?:test|spec|type-test)\.[cm]?[jt]sx?$|Tests?\.cs$/
const CALLS = /\b(useFlag|resolveFlag|isFeatureEnabled)\s*\(/g

/** True for a hand-written, non-test source file of either repository, where the lock counts flag references. A generated file (`GENERATED` of `diff-size.mjs`) is no source. */
export const isFlagSource = (path) => FLAG_SOURCE.test(path) && !TEST_SOURCE.test(path) && !GENERATED.some((pattern) => pattern.test(path))

/** The sorted keys of the `FeatureKey` union in the text of the shared config, or null when the text holds no union. */
export const featureKeysOf = (text) => {
  const union = UNION.exec(withoutComments(text ?? ""))?.[1]
  return union === undefined ? null : [...union.matchAll(/(["'])([^"'\n]+)\1/g)].map((match) => match[2]).sort()
}

/**
 * The keys that the lock counts in `repository`, as `{ values, names }`. `ui` counts the `FeatureKey` union of `texts.config`. `api` counts the values and the member
 * names of the class in `texts.keysClass`. A key of the other repository never counts: a union key such as `sub_habits` is a plain JSON field name in `api`.
 */
export const flagKeysOf = (repository, { config = null, keysClass = null } = {}) => {
  if (repository === "ui") return { values: featureKeysOf(config) ?? [], names: [] }
  if (repository !== "api") throw new Error(`flagKeysOf reads the repositories ${[...FLAG_REPOSITORIES].join(" and ")}, not ${repository}`)
  const members = [...withoutComments(keysClass ?? "").matchAll(CS_KEY)]
  return { values: [...new Set(members.map((match) => match[2]))].sort(), names: [...new Set(members.map((match) => match[1]))].sort() }
}

/** The count of each flag reference in a source text, by `<kind> <key>`. A bare word such as `analytics.track()` is no reference. */
export const flagReferencesOf = (source, { values = [], names = [] }) => {
  const text = withoutComments(source ?? "")
  const counts = new Map()
  const add = (reference, count) => { if (count > 0) counts.set(reference, (counts.get(reference) ?? 0) + count) }
  const patterns = text.match(/\{[^{}]*\}\s*=[^;\n]*\bfeatures\b/g) ?? []
  for (const value of values) {
    const key = escapeRegex(value)
    add(`literal ${value}`, text.match(new RegExp(`(["'\`])${key}\\1`, "g"))?.length ?? 0)
    add(`property ${value}`, text.match(new RegExp(`\\bfeatures\\??\\.${key}\\b`, "g"))?.length ?? 0)
    add(`pattern ${value}`, patterns.reduce((sum, pattern) => sum + (pattern.slice(0, pattern.indexOf("}")).match(new RegExp(`(?<![\\w.$])${key}(?![\\w$])`, "g"))?.length ?? 0), 0))
  }
  for (const match of text.matchAll(/\bFeatureFlagKeys\.(\w+)/g)) if (names.includes(match[1])) add(`member ${match[1]}`, 1)
  for (const match of text.matchAll(CALLS)) add(`call ${match[1]}`, 1)
  return counts
}

/**
 * The changed files that need `flag:approved`: `FeatureFlagKeys.cs` when its text differs, the shared config when its `FeatureKey` union differs,
 * and a non-test source file where a flag reference counts more at head than at base. `changes`: `[{ path, base, head }]`, a text of `null` is a missing file.
 */
export const flagLockedPaths = (changes, keys) => changes.filter(({ path, base, head }) => {
  if (path === FLAG_KEYS_FILE) return (base ?? "") !== (head ?? "")
  if (path === FEATURE_KEY_FILE && JSON.stringify(featureKeysOf(base)) !== JSON.stringify(featureKeysOf(head))) return true
  if (!isFlagSource(path)) return false
  const before = flagReferencesOf(base, keys)
  return [...flagReferencesOf(head, keys)].some(([reference, count]) => count > (before.get(reference) ?? 0))
}).map(({ path }) => path).sort()
