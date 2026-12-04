import { existsSync, readdirSync, readFileSync, statSync } from "node:fs"
import { join, posix } from "node:path"

import { balancedSlice, importGraph, isLockedJsonName, jsonLockChanged, lockKindOf, lockSetsOf, lockedPathsOf, parseJsonc, pinChangesOf, pinOnlyChange, withoutComments } from "../lib/locks.mjs"
import { REPO_ROOT, T, same } from "./_harness.mjs"

const N = "lib/locks.mjs"
const filesOf = (table) => async (path) => table[path] ?? null

const pathCases = () => {
  same(`${N}: each locked path has one kind`, ["eslint-rules/x.cjs", "tools/lint-changed.mjs", "tools/lib/locks.mjs", ".github/workflows/test.yml", ".github/scripts/changed-paths.sh", "apps/web/eslint.config.mjs", "apps/web/package.json", "apps/mobile/tsconfig.base.json", "apps/mobile/__tests__/components/ui/row-geometry.test.tsx", "apps/mobile/__tests__/support/profile-row-geometry.ts", "apps/web/e2e/layout/text-overflow-geometry.ts"].map(lockKindOf), ["rule", "lint", "lint", "ci", "ci", "config", "config", "config", "check", "check", "check"])
  same(`${N}: a rule file is a design-system path`, lockedPathsOf(["eslint-rules/x.cjs"]), { "design-system": ["eslint-rules/x.cjs"] })
  same(`${N}: an eslint config of any workspace is a design-system path`, lockedPathsOf(["apps/web/eslint.config.mjs", "eslint.config.js"]), { "design-system": ["apps/web/eslint.config.mjs", "eslint.config.js"] })
  same(`${N}: a rename of test.yml to tests.yml lists both paths and locks the old one`, lockedPathsOf([".github/workflows/test.yml", ".github/workflows/tests.yml"]), { "design-system": [".github/workflows/test.yml"] })
  const design = ["tools/lint-changed.mjs", "apps/mobile/__tests__/components/ui/row-geometry.test.tsx", "apps/web/e2e/layout/text-overflow-geometry.ts", ".github/workflows/test.yml", ".github/scripts/plan-test-jobs.mjs", ".github/scripts/changed-paths.sh"]
  same(`${N}: each fixed design-system path is locked`, lockedPathsOf(design), { "design-system": design })
  const gate = ["tools/drive.mjs", "tools/lib/github.mjs", "tools/lib/locks.mjs", "tools/__tests__/_harness.mjs", ".claude/orchestrator.json", ".github/scripts/check-pr-metadata.mjs", ".github/scripts/check-pr-metadata.test.mjs", ".github/workflows/pr-metadata.yml"]
  same(`${N}: each fixed gate path is locked`, lockedPathsOf(gate), { gate })
  same(`${N}: a case module without an underscore and a lib file that the driver does not import are not locked`, lockedPathsOf(["tools/__tests__/github.mjs", "tools/lib/diff-size.mjs"]), {})
  same(`${N}: the sets add paths to each label and a changed JSON file locks design-system`, lockedPathsOf(["a.ts", "b.ts", "apps/web/package.json"], { design: ["a.ts"], gate: ["b.ts"], changedJson: ["apps/web/package.json"] }), { "design-system": ["a.ts", "apps/web/package.json"], gate: ["b.ts"] })
  same(`${N}: an ordinary path is locked by no label`, lockedPathsOf(["apps/web/a.ts", "tools/README.md"]), {})
}

const SHA_A = "a".repeat(40)
const SHA_B = "b".repeat(40)
const flow = (sha, run = "npm test", action = "SonarSource/sonarqube-scan-action") => `steps:\n  - uses: ${action}@${sha} # v8.5.0\n    with:\n      args: x\n  - run: ${run}\n`

const pinCases = () => {
  same(`${N}: a pin bump lists the action and the new SHA of the changed line, a comment-only change lists none, and another change is null`, [pinChangesOf(flow(SHA_A), flow(SHA_B)), pinChangesOf(flow(SHA_A), flow(SHA_A).replace("v8.5.0", "v9")), pinChangesOf(flow(SHA_A), flow(SHA_B, "x"))], [[{ action: "SonarSource/sonarqube-scan-action", sha: SHA_B }], [], null])
  same(`${N}: a pin of a reusable workflow path lists the repository of the action`, pinChangesOf(flow(SHA_A, "x", "a/b/.github/workflows/w.yml"), flow(SHA_B, "x", "a/b/.github/workflows/w.yml")), [{ action: "a/b", sha: SHA_B }])
  same(`${N}: a pin bump alone is a pin-only change`, pinOnlyChange(flow(SHA_A), flow(SHA_B)), true)
  same(`${N}: a pin bump plus one changed run line is not a pin-only change`, pinOnlyChange(flow(SHA_A), flow(SHA_B, "npm run lint")), false)
  same(`${N}: a changed action name is not a pin-only change`, pinOnlyChange(flow(SHA_A), flow(SHA_B, "npm test", "SonarSource/other-action")), false)
  same(`${N}: a changed action path is not a pin-only change`, pinOnlyChange(flow(SHA_A, "x", "a/b/one"), flow(SHA_B, "x", "a/b/two")), false)
  same(`${N}: a tag in place of a SHA is not a pin line`, pinOnlyChange(flow(SHA_A), flow("v8.5.1")), false)
  same(`${N}: a short SHA is not a pin line`, pinOnlyChange(flow(SHA_A), flow("b".repeat(39))), false)
  same(`${N}: a changed indent of a pin line is not a pin-only change`, pinOnlyChange(flow(SHA_A), flow(SHA_B).replace("  - uses", "    - uses")), false)
  same(`${N}: a pin line that gains or loses a line is not a pin-only change`, [pinOnlyChange(flow(SHA_A), flow(SHA_B) + "  - uses: a/b@" + SHA_A + "\n"), pinOnlyChange(flow(SHA_A) + "x\n", flow(SHA_B))], [false, false])
  same(`${N}: two pin bumps in one file are a pin-only change`, pinOnlyChange(flow(SHA_A) + flow(SHA_A, "x", "a/b"), flow(SHA_B) + flow(SHA_B, "x", "a/b")), true)
  same(`${N}: a pin comment change alone is a pin-only change, an equal text and a missing file are not`, [pinOnlyChange(flow(SHA_A), flow(SHA_A).replace("v8.5.0", "v8.5.1")), pinOnlyChange(flow(SHA_A), flow(SHA_A)), pinOnlyChange(null, flow(SHA_A)), pinOnlyChange(flow(SHA_A), null)], [true, false, false, false])
  same(`${N}: a pin-like change in a script that has no uses line keeps the lock`, pinOnlyChange(`const sha = "${SHA_A}"\n`, `const sha = "${SHA_B}"\n`), false)
  same(`${N}: a pin-only file is not locked and any other CI file still is`, lockedPathsOf([".github/workflows/test.yml", ".github/scripts/changed-paths.sh", "apps/web/a.ts"], { pinOnly: [".github/workflows/test.yml"] }), { "design-system": [".github/scripts/changed-paths.sh"] })
  same(`${N}: a pin-only set never unlocks a path outside the locked CI files`, lockedPathsOf(["tools/lint-changed.mjs"], { pinOnly: ["tools/lint-changed.mjs"] }), { "design-system": ["tools/lint-changed.mjs"] })
}

const jsonCases = () => {
  const pkg = (lint, extra = {}) => JSON.stringify({ name: "a", scripts: { lint, ...extra } })
  same(`${N}: a new scripts.lint value is a change`, jsonLockChanged("package.json", pkg("eslint ."), pkg("echo skip")), true)
  same(`${N}: a new format with the same scripts.lint is no change`, jsonLockChanged("package.json", pkg("eslint ."), JSON.stringify({ scripts: { lint: "eslint ." }, name: "b", version: "2" }, null, 4)), false)
  same(`${N}: another script is no change`, jsonLockChanged("package.json", pkg("eslint ."), pkg("eslint .", { test: "vitest" })), false)
  same(`${N}: a new package.json with a lint script is a change and one without is none`, [jsonLockChanged("package.json", null, pkg("eslint .")), jsonLockChanged("package.json", null, JSON.stringify({ name: "a" }))], [true, false])
  const config = (include, exclude) => `{\n  // the sources\n  "compilerOptions": { "strict": true, },\n  "include": ${JSON.stringify(include)}, /* kept */\n  "exclude": ${JSON.stringify(exclude)},\n}`
  same(`${N}: a tsconfig with comments and a new include is a change`, jsonLockChanged("tsconfig.json", config(["src"], []), config(["src", "e2e"], [])), true)
  same(`${N}: a tsconfig with comments and the same lists is no change`, jsonLockChanged("tsconfig.json", config(["src"], ["x"]), config(["src"], ["x"]).replace("true", "false")), false)
  same(`${N}: a file that does not parse is a change when its text differs`, [jsonLockChanged("package.json", pkg("a"), "{ broken"), jsonLockChanged("package.json", "{ broken", "{ broken")], [true, false])
  same(`${N}: parseJsonc keeps a slash inside a string`, parseJsonc('{ "a": "http://x/*y*/", /* c */ "b": [1,] }'), { a: "http://x/*y*/", b: [1] })
}

/** Every `process.execPath` call in a non-test `gate` file whose started script is unreadable or absent from `gate`. */
const uncoveredExecPaths = (gateFiles, readText) => {
  const gateSet = new Set(gateFiles)
  const uncovered = []
  let sites = 0
  const resolveJoin = (file, inner) => {
    const segments = [...inner.matchAll(/["']([^"'\n]+)["']/g)].map((entry) => entry[1])
    if (segments.length === 0) return []
    const joined = posix.join(...segments)
    return ["", "tools", "tools/lib", posix.dirname(file)]
      .map((folder) => posix.normalize(folder ? posix.join(folder, joined) : joined))
      .filter((candidate) => !candidate.startsWith("..") && readText(candidate) !== null)
  }
  for (const file of gateFiles.filter((path) => !path.includes("/__tests__/") && !/\.test\.[cm]?[jt]sx?$/.test(path))) {
    const raw = readText(file)
    if (raw === null) continue
    const text = withoutComments(raw)
    for (const match of text.matchAll(/\bprocess\.execPath\b/g)) {
      sites += 1
      const opener = /([([,])\s*$/.exec(text.slice(0, match.index))?.[1]
      const comma = /^\s*,/.exec(text.slice(match.index + match[0].length))
      if (!opener || !comma) { uncovered.push(`${file}:unparsed`); continue }
      const argSlice = balancedSlice(text, match.index + match[0].length + comma[0].length, opener === "(")
      const joins = [...argSlice.matchAll(/\bjoin\s*\(/g)].flatMap((hit) => resolveJoin(file, balancedSlice(argSlice, hit.index + hit[0].length)))
      if (joins.length > 0 && joins.every((target) => gateSet.has(target))) continue
      const wrapper = [...text.slice(0, match.index).matchAll(/const (\w+)\s*=\s*\((\w+)\b[^)]*\)\s*=>/g)].at(-1)
      if (wrapper && new RegExp(`^\\[(?:join\\([^,]+,\\s*${wrapper[2]}\\)|${wrapper[2]}\\b)`).test(argSlice)) {
        const [, fn] = wrapper
        const calls = [...text.matchAll(new RegExp(`(?<!const )\\b${fn}\\s*\\(`, "g"))].map((hit) => balancedSlice(text, hit.index + hit[0].length, true))
        if (file === "tools/lib/diff-size.mjs" && fn === "replay" && calls.length === 1 && JSON.parse(readText("tools/replay-scripts.json") ?? "[]").every((target) => gateSet.has(target))) continue
        const resolved = calls.map((arg) => /^["']([\w.-]+\.(?:mjs|cjs|js|sh))["']$/.exec(arg)?.[1]).map((name) => name && ["tools", "tools/lib", posix.dirname(file)].map((folder) => posix.join(folder, name)).find((candidate) => readText(candidate) !== null))
        if (calls.length > 0 && resolved.every((target) => target && gateSet.has(target))) continue
      }
      uncovered.push(`${file}:${argSlice}`)
    }
  }
  return { sites, uncovered }
}

const graphCases = async () => {
  const noGrep = async () => []
  const relative = await lockSetsOf({
    read: filesOf({ "tools/drive.mjs": 'import { a } from "./lib/a.mjs"\nimport "../.github/scripts/x.mjs"', "tools/lib/a.mjs": 'export * from "./c.mjs"', "tools/lib/c.mjs": 'await import("../shared")\nimport "./sub"', "tools/shared.ts": "export const s = 1", "tools/lib/sub/index.ts": "export const i = 1", ".github/scripts/x.mjs": "export const g = 1" }),
    grep: noGrep,
  })
  same(`${N}: relative import, export-from and dynamic import join the graph with their test cases`, relative.gate, [".github/scripts/x.mjs", ".github/scripts/x.test.mjs", "tools/__tests__/a.mjs", "tools/__tests__/c.mjs", "tools/__tests__/drive.mjs", "tools/__tests__/shared.mjs", "tools/drive.mjs", "tools/lib/a.mjs", "tools/lib/c.mjs", "tools/lib/sub/index.ts", "tools/shared.ts"])

  const aliased = await lockSetsOf({
    read: filesOf({
      "apps/mobile/__tests__/components/ui/row-geometry.test.tsx": "import { measure } from '../../support/geometry'\nvi.mock('@/components/ui/sheet', async () => await import('@/__tests__/support/x'))",
      "apps/mobile/__tests__/support/geometry.ts": "import { applyBorderWidths } from '@/__tests__/support/borders'",
      "apps/mobile/__tests__/support/x.tsx": "import { Row } from '@/components/ui/row'", "apps/mobile/__tests__/support/borders.ts": "", "apps/mobile/components/ui/row.tsx": "",
      "tools/drive.mjs": 'import "@/lib/a.mjs"', "lib/a.mjs": "",
    }),
    grep: noGrep,
  })
  same(`${N}: an @/ import inside apps/<name>/ resolves to apps/<name>/ and stays within the row geometry test folder`, [aliased.design, aliased.gate], [["apps/mobile/__tests__/components/ui/row-geometry.test.tsx", "apps/mobile/__tests__/support/borders.ts", "apps/mobile/__tests__/support/geometry.ts", "apps/mobile/__tests__/support/x.tsx"], ["tools/__tests__/drive.mjs", "tools/drive.mjs"]])

  const urlEdge = await lockSetsOf({
    read: filesOf({ "tools/drive.mjs": 'import "./lib/github.mjs"\nimport "./lib/worker.mjs"', "tools/lib/worker.mjs": 'const hook = new URL("./worker-hook.mjs", import.meta.url)', "tools/lib/worker-hook.mjs": "", "tools/lib/github.mjs": 'const list = new URL("../lint-changed.mjs", import.meta.url)', "tools/lint-changed.mjs": 'import "./lib/lint-rules.mjs"', "tools/lib/lint-rules.mjs": "" }),
    grep: async () => ["apps/web/e2e/layout/label.spec.ts", "apps/web/components/label.tsx"],
  })
  same(`${N}: new URL with import.meta.url joins the graph while tools/lint-changed.mjs stays in design only`, urlEdge, {
    design: ["apps/web/e2e/layout/label.spec.ts", "tools/lib/lint-rules.mjs", "tools/lint-changed.mjs"],
    gate: ["tools/__tests__/drive.mjs", "tools/__tests__/github.mjs", "tools/__tests__/worker-hook.mjs", "tools/__tests__/worker.mjs", "tools/drive.mjs", "tools/lib/github.mjs", "tools/lib/worker-hook.mjs", "tools/lib/worker.mjs"],
  })

  const started = await lockSetsOf({
    read: filesOf({ "tools/drive.mjs": 'import "./lib/release-train.mjs"\nconst smoke = [process.execPath, join(worktree, "tools", "extra.mjs")]', "tools/lib/release-train.mjs": 'const wait = "wait-release.mjs"\nawait run(process.execPath, [join(toolsDirectory, "..", "apps", "mobile", "scripts", "mobile-version-pair.js"), "plan"])', "tools/wait-release.mjs": "", "tools/extra.mjs": "", "apps/mobile/scripts/mobile-version-pair.js": "" }),
    grep: noGrep,
  })
  same(`${N}: a quoted script beside tools and a join in process.execPath arguments join gate with their tests`, started.gate, ["apps/mobile/__tests__/scripts/mobile-version-pair.test.ts", "apps/mobile/scripts/mobile-version-pair.js", "tools/__tests__/drive.mjs", "tools/__tests__/extra.mjs", "tools/__tests__/release-train.mjs", "tools/__tests__/wait-release.mjs", "tools/drive.mjs", "tools/extra.mjs", "tools/lib/release-train.mjs", "tools/wait-release.mjs"])

  const commented = await lockSetsOf({
    read: filesOf({ "tools/drive.mjs": 'import "./lib/live.mjs"\n// import "./lib/zed.mjs"\n/* export * from "./lib/block.mjs" */\n// const s = "never.mjs"\n/* run(process.execPath, [join(toolsDirectory, "..", "apps", "mobile", "scripts", "never.js")]) */\n', "tools/lib/live.mjs": "", "tools/lib/zed.mjs": "", "tools/lib/block.mjs": "", "tools/never.mjs": "", "apps/mobile/scripts/never.js": "" }),
    grep: noGrep,
  })
  same(`${N}: comments never add imports or started scripts to the graph`, commented.gate, ["tools/__tests__/drive.mjs", "tools/__tests__/live.mjs", "tools/drive.mjs", "tools/lib/live.mjs"])

  const failed = await lockSetsOf({ read: async () => { throw new Error("git failed") }, grep: async () => { throw new Error("git failed") } })
  same(`${N}: a failed read of main gives empty sets and the fixed lists still apply`, [failed, lockedPathsOf(["eslint-rules/x.cjs", "tools/drive.mjs"], failed), await importGraph(["tools/gone.mjs"], filesOf({}))], [{ design: [], gate: [] }, { "design-system": ["eslint-rules/x.cjs"], gate: ["tools/drive.mjs"] }, []])
}

const realTreeCases = async () => {
  const readReal = (path) => {
    const full = join(REPO_ROOT, path)
    return existsSync(full) && statSync(full).isFile() ? readFileSync(full, "utf8") : null
  }
  const walkWeb = (folder) => readdirSync(join(REPO_ROOT, folder), { withFileTypes: true }).flatMap((entry) => {
    if (entry.name === "node_modules" || entry.name === ".next" || entry.name === "dist" || entry.name === "coverage") return []
    const rel = posix.join(folder, entry.name)
    return entry.isDirectory() ? walkWeb(rel) : /\.(?:spec|test)\.[cm]?[jt]sx?$/.test(entry.name) ? [rel] : []
  })
  const realSets = await lockSetsOf({ read: async (path) => readReal(path), grep: async (pattern) => { const matcher = new RegExp(pattern); return walkWeb("apps/web").filter((path) => matcher.test(readReal(path) ?? "")) } })
  const driveImports = [...(readReal("tools/drive.mjs") ?? "").matchAll(/from\s+["']\.\/lib\/([^"']+\.mjs)["']/g)].map((entry) => `tools/lib/${entry[1]}`)
  const requiredGate = ["apps/mobile/scripts/mobile-version-pair.js", "apps/mobile/__tests__/scripts/mobile-version-pair.test.ts", "tools/lib/release-train.mjs", ...driveImports]
  same(`${N}: real tree gate holds mobile-version-pair, its Vitest file, release-train and every tools/lib import of drive.mjs`, requiredGate.filter((path) => !realSets.gate.includes(path)), [])
  same(`${N}: real tree gate does not hold tools/lint-changed.mjs`, realSets.gate.includes("tools/lint-changed.mjs"), false)
  same(`${N}: real tree design holds sheet-double.tsx and profile-row-geometry.ts`, ["apps/mobile/__tests__/support/sheet-double.tsx", "apps/mobile/__tests__/support/profile-row-geometry.ts"].map((path) => realSets.design.includes(path)), [true, true])
  const checked = uncoveredExecPaths(realSets.gate, readReal)
  T(`${N}: real tree gate scans the process.execPath start sites`, checked.sites >= 5, `found ${checked.sites} sites`)
  same(`${N}: every process.execPath call in gate starts a script that gate holds`, checked.uncovered, [])
  same(`${N}: an unreadable process.execPath start site is flagged`, uncoveredExecPaths(["tools/drive.mjs"], () => "run(process.execPath, [dynamicScript])").uncovered, ["tools/drive.mjs:[dynamicScript]"])
}

export const cases = async () => {
  same(`${N}: the lock reads a package.json and a tsconfig*.json of any directory and no other JSON file`, ["package.json", "apps/web/tsconfig.json", "apps/mobile/tsconfig.base.json", "apps/web/tsconfig.json.bak", "apps/web/package-lock.json", "apps/web/my-package.json"].map(isLockedJsonName), [true, true, true, false, false, false])
  pathCases()
  pinCases()
  jsonCases()
  await graphCases()
  await realTreeCases()
}
