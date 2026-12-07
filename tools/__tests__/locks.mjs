import { existsSync, readdirSync, readFileSync, statSync } from "node:fs"
import { join, posix } from "node:path"

import { lockReport } from "../lib/github.mjs"
import { balancedSlice, ciOpenChanges, featureKeysOf, flagKeysOf, flagLockedPaths, flagReferencesOf, importGraph, isFlagSource, isLockedJsonName, jsonLockChanged, lockKindOf, lockSetsOf, lockedPathsOf, parseJsonc, withoutComments } from "../lib/locks.mjs"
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

const flagCases = () => {
  const union = (...keys) => `export type FeatureKey =\n${keys.map((key) => `  | '${key}'`).join("\n")}\n\nconst other = 1\n`
  const cs = 'public static class FeatureFlagKeys\n{\n    public const string OrbitGuidedFlows = "orbit_guided_flows";\n    public const string AiChangePlan = "ai_change_plan";\n}\n'
  const ui = flagKeysOf("ui", { config: union("analytics", "sub_habits", "scheduled_reminders", "offline_mode") })
  const api = flagKeysOf("api", { config: union("sub_habits", "scheduled_reminders", "offline_mode"), keysClass: cs })
  same(`${N}: ui counts the union keys and api counts the keys and the member names of FeatureFlagKeys.cs only`, [ui, api], [{ values: ["analytics", "offline_mode", "scheduled_reminders", "sub_habits"], names: [] }, { values: ["ai_change_plan", "orbit_guided_flows"], names: ["AiChangePlan", "OrbitGuidedFlows"] }])
  same(`${N}: the union keys are read in order, a text with no union gives null and an unknown repository throws`, [featureKeysOf(union("b", "a")), featureKeysOf("const x = 1"), flagKeysOf("ui", {}).values, (() => { try { return flagKeysOf("landing", {}) } catch (error) { return error.message } })()], [["a", "b"], null, [], "flagKeysOf reads the repositories ui and api, not landing"])
  const locked = (path, base, head, keys = ui) => flagLockedPaths([{ path, base, head }], keys)
  const view = "export const View = () => {\n  return null\n}\n"
  same(`${N}: a diff that adds useFlag('analytics') in ui needs flag:approved`, locked("apps/web/a.tsx", view, `${view}const guided = useFlag('analytics')\n`), ["apps/web/a.tsx"])
  same(`${N}: a diff that adds analytics.captureHabitLogged() in ui passes`, locked("apps/web/a.tsx", view, `${view}analytics.captureHabitLogged()\n`), [])
  const refs = (text, keys = ui) => Object.fromEntries([...flagReferencesOf(text, keys)].sort())
  same(`${N}: each ui reference form counts and FeatureFlagKeys is no ui reference`, refs('features.analytics; features?.sub_habits; features["analytics"]; const { analytics, sub_habits: s } = config.features; FeatureFlagKeys.OrbitGuidedFlows; isFeatureEnabled(c, k); resolveFlag(c, k)'), { "call isFeatureEnabled": 1, "call resolveFlag": 1, "literal analytics": 1, "pattern analytics": 1, "pattern sub_habits": 1, "property analytics": 1, "property sub_habits": 1 })
  same(`${N}: each api reference form counts: a key literal, a member of FeatureFlagKeys and a call`, refs('("ai_change_plan", v); FeatureFlagKeys.AiChangePlan; FeatureFlagKeys.Unknown; useFlag(c)', api), { "call useFlag": 1, "literal ai_change_plan": 1, "member AiChangePlan": 1 })
  same(`${N}: a key in a comment or in a pattern of another source is no reference`, refs("// useFlag('analytics')\nconst { analytics } = tracker\nanalytics.track()"), {})
  same(`${N}: a moved reference and a removed reference pass`, [locked("apps/web/a.tsx", "useFlag('analytics')\nx()", "x()\nuseFlag('analytics')"), locked("apps/web/a.tsx", "useFlag('analytics')", "")], [[], []])
  const apiLocked = (path, base, head) => locked(path, base, head, api)
  same(`${N}: a C# member reference counts in api`, apiLocked("src/Orbit.Api/A.cs", "class A {}", "class A { bool b = FeatureFlagKeys.AiChangePlan != null; }"), ["src/Orbit.Api/A.cs"])
  same(`${N}: an api source line that adds a union key of ui as a JSON field name passes`, apiLocked("src/Orbit.Application/Chat/PendingOperationChangePreviewer.cs", "class A { }", 'class A { void M() => Add(("scheduled_reminders", value)); }'), [])
  const designer = (key) => `modelBuilder.Entity("AppFeatureFlag").HasData(\n    new\n    {\n        Key = "${key}",\n        Enabled = true\n    });\n`
  same(`${N}: a new migration designer file and a model snapshot that repeat a seeded flag row pass and the hand-written migration locks`, [apiLocked("src/Orbit.Infrastructure/Migrations/20261130235843_AddAiChangePlanFlag.Designer.cs", null, designer("orbit_guided_flows")), apiLocked("src/Orbit.Infrastructure/Migrations/20261130235843_AddAiChangePlanFlag.cs", null, 'migrationBuilder.InsertData(table: "AppFeatureFlags", values: new object[] { "orbit_guided_flows", false });'), apiLocked("src/Orbit.Infrastructure/Migrations/AppDbContextModelSnapshot.cs", designer("a"), designer("orbit_guided_flows"))], [[], ["src/Orbit.Infrastructure/Migrations/20261130235843_AddAiChangePlanFlag.cs"], []])
  same(`${N}: a generated file is no flag source and a hand-written file is`, ["src/Orbit.Infrastructure/Migrations/X.Designer.cs", "src/Orbit.Infrastructure/Migrations/X.cs", "src/Orbit.Api/openapi.json", "apps/web/__snapshots__/a.snap"].map(isFlagSource), [false, true, false, false])
  same(`${N}: a test file is no flag source`, ["apps/web/__tests__/a.test.tsx", "apps/web/a.spec.ts", "tests/Orbit.Application.Tests/A.cs", "packages/shared/src/utils/config.type-test.ts", "apps/web/e2e/a.ts", "apps/web/a.tsx", "src/Orbit.Api/A.cs", "apps/web/a.json"].map(isFlagSource), [false, false, false, false, false, true, true, false])
  same(`${N}: a new reference in a test file passes`, locked("apps/web/__tests__/a.test.tsx", "", "useFlag('analytics')"), [])
  const config = "packages/shared/src/types/config.ts"
  same(`${N}: a new FeatureKey key needs flag:approved and another edit of the config does not`, [locked(config, union("a"), union("a", "b")), locked(config, union("a"), `${union("a")}const more = 2\n`)], [[config], []])
  same(`${N}: any edit of FeatureFlagKeys.cs needs flag:approved`, apiLocked("src/Orbit.Application/Common/FeatureFlagKeys.cs", cs, cs.replace("}\n", "    public const string X = \"x\";\n}\n")), ["src/Orbit.Application/Common/FeatureFlagKeys.cs"])
  same(`${N}: the flag set locks flag:approved`, lockedPathsOf(["apps/web/a.tsx", "apps/web/b.tsx"], { flag: ["apps/web/a.tsx"] }), { "flag:approved": ["apps/web/a.tsx"] })
}

/** The changes of the real `test.yml` at base and head, read as `readLock` of the driver reads them, and the lock failures of a ticket with no label. */
const ciCases = () => {
  const path = ".github/workflows/test.yml"
  const real = readFileSync(join(REPO_ROOT, path), "utf8")
  const failures = (head) => {
    const open = ciOpenChanges(real, head)
    return lockReport({ files: [path] }, { lock: open === null ? {} : { openCi: { [path]: open } } }).map((entry) => entry.failure)
  }
  const edit = (pattern, replace) => {
    const head = real.replace(pattern, replace)
    T(`${N}: the edit ${pattern} hits the real test.yml`, head !== real)
    return head
  }
  const pin = edit(/(SonarSource\/sonarqube-scan-action@)[0-9a-f]{40}/, (_, action) => `${action}${"a".repeat(40)}`)
  same(`${N}: a new SHA of the SonarSource/sonarqube-scan-action pin is open and gives no lock failure with no label`, [ciOpenChanges(real, pin)?.map((kind) => kind.replace(/\[\d+\]/, "[n]")), failures(pin)], [["pin SonarSource/sonarqube-scan-action at jobs.unit-tests.steps[n].uses"], []])
  const step = /(- name: Run mobile shard with coverage\n\s+timeout-minutes: )(\d+)/
  const limit = Number(step.exec(real)?.[2])
  const grown = edit(step, (_, head) => `${head}${limit + 1}`).replace(/(\n {8}shard: )\[1, 2\]\n( {8}total: )\[2\]/, "$1[1, 2, 3]\n$2[3]")
  same(`${N}: a higher step limit and a mobile shard list of 3 with total [3] are open and give no lock failure`, [ciOpenChanges(real, grown), failures(grown)], [["shard 2 to 3 at jobs.mobile-tests.strategy.matrix", `timeout-minutes ${limit} to ${limit + 1} at jobs.mobile-tests.steps[4].timeout-minutes`], []])
  const mobileStep = "      - name: Run mobile shard with coverage\n"
  const locked = {
    "a removed step": edit("      - run: npm ci || npm ci\n", ""),
    "a changed run text": edit("npm run test -- --shard=", "npm run test -- --passWithNoTests --shard="),
    "a new if": edit(mobileStep, `${mobileStep}        if: false\n`),
    "a new continue-on-error": edit(mobileStep, `${mobileStep}        continue-on-error: true\n`),
    "a lower timeout-minutes": edit(step, (_, head) => `${head}${limit - 1}`),
    "a removed Checks job": edit(/\n {2}checks:\n[\s\S]*?\n(?= {2}unit-tests:\n)/, "\n"),
    "a new step": edit(mobileStep, `      - run: echo extra\n${mobileStep}`),
    "a pin of another action": edit(/SonarSource\/sonarqube-scan-action@[0-9a-f]{40}/, `Other/scan-action@${"a".repeat(40)}`),
    "a SHA pin and a removed matrix value": edit(/(\n {8}shard: )\[1, 2\]/, "$1[1]").replace(/(SonarSource\/sonarqube-scan-action@)[0-9a-f]{40}/, `$1${"a".repeat(40)}`),
    "a comment only": edit("# Shards split files", "# The shards split files"),
  }
  same(`${N}: each other change of test.yml keeps lock:design-system`, Object.fromEntries(Object.entries(locked).map(([name, head]) => [name, failures(head)])), Object.fromEntries(Object.keys(locked).map((name) => [name, ["lock:design-system"]])))
  same(`${N}: a missing or unparsed text keeps the lock`, [ciOpenChanges(null, pin), ciOpenChanges(real, null), ciOpenChanges(real, "jobs: [")], [null, null, null])
}

export const cases = async () => {
  flagCases()
  ciCases()
  same(`${N}: the lock reads a package.json and a tsconfig*.json of any directory and no other JSON file`, ["package.json", "apps/web/tsconfig.json", "apps/mobile/tsconfig.base.json", "apps/web/tsconfig.json.bak", "apps/web/package-lock.json", "apps/web/my-package.json"].map(isLockedJsonName), [true, true, true, false, false, false])
  pathCases()
  jsonCases()
  await graphCases()
  await realTreeCases()
}
