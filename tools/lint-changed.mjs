#!/usr/bin/env node

import { spawnSync } from "node:child_process"
import { existsSync, readFileSync, realpathSync } from "node:fs"
import { createRequire } from "node:module"
import { dirname, join, resolve } from "node:path"
import { fileURLToPath, pathToFileURL } from "node:url"

const REPO_ROOT = resolve(dirname(fileURLToPath(import.meta.url)), "..")
const localRequire = createRequire(import.meta.url)

export const PRIMITIVE_FILES = Object.freeze([
  "apps/mobile/components/ui/personal-text.tsx",
  "apps/mobile/components/ui/text.tsx",
  "apps/web/components/ui/personal-text.tsx",
  "apps/web/components/ui/text.tsx",
])

const PRIMITIVE_SET = new Set(PRIMITIVE_FILES)
const WORKSPACES = [["apps", "mobile"], ["apps", "web"]].map((parts) => parts.join("/"))
const SOURCE_FILE = /\.[cm]?[jt]sx?$/
const SKIP_FILE = /\.d\.[cm]?ts$|(?:^|\/)(?:__tests__|e2e|test-mocks|test-support)\/|\.(?:test|spec)\.[cm]?[jt]sx?$/
const RULE_FILES = [["no-raw-text", "no-raw-text.cjs"], ["no-truncation-outside-primitives", "no-truncation-outside-primitives.cjs"], ["no-style-on-primitive", "no-style-on-primitive.cjs"], ["no-arbitrary-text-size", "no-arbitrary-text-size.cjs"], ["no-t-in-html-element", "no-t-in-html-element.cjs"]]
const WEB_ONLY_RULES = new Set(["no-t-in-html-element"])
const RULE_IDS = RULE_FILES.map(([name]) => `local/${name}`)
const USAGE = "usage: lint-changed.mjs [--base <ref>] [--head <ref>] [--root <dir>] [--workspace <dir>]"

const failUsage = (msg) => { console.error(`lint-changed: ${msg}\n${USAGE}`); process.exit(2) }
const git = (root, args) => spawnSync("git", ["-C", root, ...args], { encoding: "utf8", windowsHide: true, maxBuffer: 64 * 1024 * 1024 })

const resolveBase = (root, explicit) => {
  const refs = explicit ? [explicit] : [process.env.GITHUB_BASE_REF ? `refs/remotes/origin/${process.env.GITHUB_BASE_REF}` : null, "origin/main", "main"].filter(Boolean)
  const found = refs.find((ref) => git(root, ["rev-parse", "--verify", "--quiet", `${ref}^{commit}`]).status === 0)
  return found ?? failUsage(`cannot resolve base ref (${refs.join(", ")})`)
}

const parseDiff = (nameOnlyOut, statusOut) => {
  const listed = new Set(nameOnlyOut.split("\0").filter(Boolean)), fields = statusOut.split("\0"), touchedSources = new Set(), entries = [], deleted = []
  for (let i = 0; i < fields.length - 1;) {
    const status = fields[i++], moved = status.startsWith("R") || status.startsWith("C"), first = fields[i++], headPath = moved ? fields[i++] : first
    const basePath = status === "A" ? null : first
    if (basePath && !status.startsWith("C")) touchedSources.add(basePath)
    if (status === "D") deleted.push(first); else if (listed.has(headPath)) entries.push({ status, basePath, headPath })
  }
  return { entries, deleted, touchedSources }
}

const loadLinter = (root, workspace) => {
  const tryLoad = (base) => {
    const manifest = join(base, workspace, "package.json")
    if (!existsSync(manifest)) return null
    try { const req = createRequire(manifest); return { ESLint: req("eslint").ESLint, parser: req("@typescript-eslint/parser") } } catch { return null }
  }
  const loaded = tryLoad(root) ?? tryLoad(REPO_ROOT) ?? failUsage(`cannot load eslint for ${workspace}`)
  const rulesDir = existsSync(join(root, "eslint-rules")) ? join(root, "eslint-rules") : join(REPO_ROOT, "eslint-rules")
  const pluginRules = Object.fromEntries(RULE_FILES.map(([name, file]) => [name, localRequire(join(rulesDir, file))]))
  return new loaded.ESLint({
    cwd: existsSync(join(root, workspace)) ? join(root, workspace) : join(REPO_ROOT, workspace),
    overrideConfigFile: true,
    allowInlineConfig: false,
    overrideConfig: [{
      files: ["**/*.{js,jsx,mjs,cjs,ts,tsx,mts,cts}"],
      languageOptions: { parser: loaded.parser, ecmaVersion: "latest", sourceType: "module", parserOptions: { ecmaFeatures: { jsx: true } } },
      plugins: { local: { rules: pluginRules } },
      rules: Object.fromEntries(RULE_FILES.filter(([name]) => workspace === "apps/web" || !WEB_ONLY_RULES.has(name)).map(([name]) => [`local/${name}`, "error"])),
    }],
  })
}

const countMessages = (messages) => {
  const counts = Object.fromEntries(RULE_IDS.map((id) => [id, 0]))
  for (const m of messages) if (m.ruleId && Object.hasOwn(counts, m.ruleId)) counts[m.ruleId] += 1
  return counts
}

export const lintChanged = async ({ root = REPO_ROOT, base = null, head = null, workspace = null } = {}) => {
  const baseRef = resolveBase(root, base), headRef = head ?? "HEAD"
  if (git(root, ["rev-parse", "--verify", "--quiet", `${headRef}^{commit}`]).status !== 0) failUsage(`cannot resolve head ref ${headRef}`)
  const mb = git(root, ["merge-base", baseRef, headRef])
  if (mb.status !== 0) failUsage(`cannot find merge-base of ${baseRef} and ${headRef}`)
  const mergeBase = mb.stdout.trim()
  const useWorktree = head === null && git(root, ["status", "--porcelain", "--untracked-files=normal"]).stdout.trim() !== ""
  const range = useWorktree ? [mergeBase] : [`${mergeBase}...${headRef}`]
  const nameOnly = git(root, ["diff", "--name-only", "--find-renames", "--find-copies", "-z", ...range])
  const nameStatus = git(root, ["diff", "--name-status", "--find-renames", "--find-copies", "-z", ...range])
  if (nameOnly.status !== 0 || nameStatus.status !== 0) failUsage("git diff failed")
  const { entries, deleted, touchedSources } = parseDiff(nameOnly.stdout, nameStatus.stdout)
  if (useWorktree) {
    const seen = new Set(entries.map((e) => e.headPath))
    for (const rel of git(root, ["ls-files", "--others", "--exclude-standard", "-z"]).stdout.split("\0").filter(Boolean)) if (!seen.has(rel)) entries.push({ status: "A", basePath: null, headPath: rel })
  }
  const workspaces = workspace ? WORKSPACES.filter((w) => w === workspace) : WORKSPACES
  const isChecked = (rel) => workspaces.some((w) => rel.startsWith(`${w}/`)) && SOURCE_FILE.test(rel) && !SKIP_FILE.test(rel) && !PRIMITIVE_SET.has(rel)
  const checkedEntries = entries.filter((e) => isChecked(e.headPath) && (!useWorktree || existsSync(join(root, e.headPath))))
  const failures = [], bySource = new Map(), added = []
  for (const ws of workspaces) {
    const wsEntries = checkedEntries.filter((e) => e.headPath.startsWith(`${ws}/`))
    if (wsEntries.length === 0) continue
    const eslint = loadLinter(root, ws)
    for (const entry of wsEntries) {
      const filePath = join(root, entry.headPath)
      const headText = useWorktree ? readFileSync(filePath, "utf8") : git(root, ["show", `${headRef}:${entry.headPath}`]).stdout
      const canBorrow = entry.basePath && !PRIMITIVE_SET.has(entry.basePath) && (!entry.status.startsWith("C") || touchedSources.has(entry.basePath))
      const [headResult] = await eslint.lintText(headText, { filePath })
      const fatal = headResult.messages.find((m) => m.fatal)
      if (fatal) { failures.push(`${entry.headPath}:${fatal.line ?? 1} parse-error ${fatal.message}`); continue }
      const baseCounts = countMessages(canBorrow ? (await eslint.lintText(git(root, ["show", `${mergeBase}:${entry.basePath}`]).stdout, { filePath }))[0].messages : [])
      const headCounts = countMessages(headResult.messages)
      if (canBorrow) {
        for (const id of RULE_IDS) if (headCounts[id] > baseCounts[id]) for (const m of headResult.messages.filter((msg) => msg.ruleId === id)) failures.push(`${entry.headPath}:${m.line}:${m.column} ${id} (${baseCounts[id]} -> ${headCounts[id]}) ${m.message}`)
        bySource.set(entry.basePath, { ws: bySource.get(entry.basePath)?.ws ?? ws, baseCounts, items: [...(bySource.get(entry.basePath)?.items ?? []), { entry, headCounts, messages: headResult.messages }] })
      } else added.push({ ws, entry, headCounts, messages: headResult.messages })
    }
    if (added.some((item) => item.ws === ws)) for (const rel of deleted.filter((p) => p.startsWith(`${ws}/`) && isChecked(p) && !bySource.has(p))) bySource.set(rel, { ws, baseCounts: countMessages((await eslint.lintText(git(root, ["show", `${mergeBase}:${rel}`]).stdout, { filePath: join(root, rel) }))[0].messages), items: [] })
  }
  for (const { baseCounts, items } of bySource.values()) {
    if (items.length < 2) continue
    for (const id of RULE_IDS) {
      const total = items.reduce((sum, item) => sum + item.headCounts[id], 0)
      if (total > baseCounts[id]) for (const item of items) for (const m of item.messages.filter((msg) => msg.ruleId === id)) failures.push(`${item.entry.headPath}:${m.line}:${m.column} ${id} (split ${baseCounts[id]} -> ${total}) ${m.message}`)
    }
  }
  for (const ws of workspaces) for (const id of RULE_IDS) {
    const wsAdded = added.filter((item) => item.ws === ws), drop = [...bySource.values()].filter((g) => g.ws === ws).reduce((sum, g) => sum + Math.max(0, g.baseCounts[id] - g.items.reduce((s, it) => s + it.headCounts[id], 0)), 0)
    if (wsAdded.reduce((sum, item) => sum + item.headCounts[id], 0) > drop) for (const item of wsAdded) for (const m of item.messages.filter((msg) => msg.ruleId === id)) failures.push(`${item.entry.headPath}:${m.line}:${m.column} ${id} (0 -> ${item.headCounts[id]}) ${m.message}`)
  }
  return [...new Set(failures)]
}

const main = async () => {
  const argv = process.argv.slice(2), opts = { root: REPO_ROOT, base: null, head: null, workspace: null }
  for (let i = 0; i < argv.length; i += 2) {
    if (argv[i] === "--help" || argv[i] === "-h") { console.log(USAGE); process.exit(0) }
    if (!["--base", "--head", "--root", "--workspace"].includes(argv[i]) || !argv[i + 1] || argv[i + 1].startsWith("--")) failUsage(`invalid argument ${argv[i]}`)
    opts[argv[i].slice(2)] = argv[i] === "--root" ? resolve(argv[i + 1]) : argv[i + 1]
  }
  const failures = await lintChanged(opts)
  for (const line of failures) console.log(line)
  process.exitCode = failures.length === 0 ? 0 : 1
}

if (process.argv[1] && import.meta.url === pathToFileURL(realpathSync(process.argv[1])).href) await main()
