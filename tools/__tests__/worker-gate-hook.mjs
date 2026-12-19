import { spawnSync } from "node:child_process"
import { copyFileSync, existsSync, mkdirSync, readFileSync, realpathSync, rmSync, symlinkSync, writeFileSync } from "node:fs"
import { basename, dirname, join } from "node:path"
import { workerSettings } from "../lib/worker.mjs"
import { GATE_TIMEOUT_SECONDS } from "../lib/gate-commands.mjs"
import { MOBILE_COMMAND_FILES, VITEST_BUDGET_MS, gate, gateCommands, tailOf } from "../lib/worker-gate-hook.mjs"
import { REPO_ROOT, T, root, same, toolPath } from "./_harness.mjs"
const dir =join(root, "gate-hook")
const git = (...args) => spawnSync("git", ["-c", "user.email=g@o.test", "-c", "user.name=G", "-c", "commit.gpgsign=false", ...args], { cwd: dir, encoding: "utf8" }).stdout.trim()
const write = (path, body) => { mkdirSync(dirname(join(dir, path)), { recursive: true }); writeFileSync(join(dir, path), body) }
const text = ({ program, args }) => [program, ...args].join(" ")
/** The driver checkout has no node_modules, so a copy of the helper outside every install must load the Vitest of its workspace. The checks prove the load, not the size of a set, so they name a source file with one related chromium test: a large graph passed the spawn limit on a loaded machine. */
const helperCases = () => {
  const copy = join(root, "gate-hook-driver", "vitest-helper.mjs")
  mkdirSync(dirname(copy), { recursive: true })
  copyFileSync(toolPath("lib/deleted-test-guard/vitest-helper.mjs"), copy)
  const start = (cwd, ...args) => spawnSync(process.execPath, [copy, ...args], { cwd, encoding: "utf8", windowsHide: true, timeout: 5 * 60 * 1000 })
  const resultOf = ({ stdout }) => JSON.parse(/@@RESULT@@(.*)$/m.exec(stdout)?.[1] ?? "null")
  const web = join(REPO_ROOT, "apps/web")
  const related = start(web, "related", "chromium", "components/calendar/calendar-load-error.tsx")
  T("worker-gate-hook: a helper in a folder with no node_modules lists each related chromium test with the files that it reaches, with the Vitest of the workspace", related.status === 0 && Object.entries(resultOf(related) ?? {}).some(([test, reached]) => test.endsWith(".test.tsx") && reached.includes("components/calendar/calendar-load-error.tsx")), related.stderr)
  const projectOf = start(web, "project-of", "__tests__/lib/app-version.test.ts")
  same("worker-gate-hook: the same helper copy names the project of a web test file", [projectOf.status, resultOf(projectOf)], [0, "jsdom"])
  const bare = start(dirname(copy), "project-of", "a.test.ts")
  T("worker-gate-hook: a workspace with no Vitest above it makes the helper fail with the resolve error", bare.status !== 0 && bare.stderr.includes("Cannot find module 'vitest/node'"), bare.stderr)
  // A two-project workspace of its own keeps the graph small: `related-by-project` walks every test file of every project.
  const two = join(root, "gate-hook-projects")
  const projects = ["jsdom", "chromium"].map((name) => ({ test: { name, include: [`${name}.test.mjs`] } }))
  for (const [name, body] of [["package.json", "{}"], ["vitest.config.mjs", `export default ${JSON.stringify({ test: { projects } })}\n`], ["used.mjs", "export default 1\n"], ["jsdom.test.mjs", 'import "./used.mjs"\n'], ["chromium.test.mjs", 'import "./used.mjs"\n']]) { mkdirSync(two, { recursive: true }); writeFileSync(join(two, name), body) }
  symlinkSync(join(REPO_ROOT, "node_modules"), join(two, "node_modules"), "junction")
  const byProject = start(two, "related-by-project", "used.mjs")
  const listed = Object.fromEntries(Object.entries(resultOf(byProject) ?? {}).map(([project, paths]) => [project, paths.map((path) => basename(path))]))
  same("worker-gate-hook: one helper call lists the related test files of each project by its name", [byProject.status, listed.jsdom, listed.chromium], [0, ["jsdom.test.mjs"], ["chromium.test.mjs"]])
}
const quiet = (run) => { const keep = console.error; const logged = []; console.error = (message) => logged.push(message); try { return [run(), logged] } finally { console.error = keep } }
/** A web workspace with real Vitest and one test in each of the `jsdom` and `chromium` projects, so the gate lists, starts and stops real commands. */
const chromiumLimitCases = () => {
  const top = join(root, "gate-hook-limit")
  const put = (path, body) => { mkdirSync(dirname(join(top, path)), { recursive: true }); writeFileSync(join(top, path), body) }
  const commit = (message) => { for (const args of [["add", "-A"], ["commit", "-q", "-m", message]]) spawnSync("git", ["-c", "user.email=g@o.test", "-c", "user.name=G", "-c", "commit.gpgsign=false", ...args], { cwd: top }) }
  const slow = (milliseconds) => `test("slow", () => new Promise((done) => setTimeout(done, ${milliseconds})), ${milliseconds * 2})\n`
  const browserTest = (body) => put("apps/web/chromium.test.mjs", `import { expect, test } from "vitest"\nimport "./used.mjs"\n${body}`)
  const projects = ["jsdom", "chromium"].map((name) => ({ test: { name, include: [`${name}.test.mjs`] } }))
  put(".gitignore", "node_modules\n")
  put("apps/web/package.json", "{}")
  put("apps/web/vitest.config.mjs", `export default ${JSON.stringify({ test: { projects } })}\n`)
  put("apps/web/vitest/shard-timings.json", JSON.stringify({ durationMsByFile: { chromium: {} } }))
  put("apps/web/used.mjs", "export default 1\n")
  browserTest(slow(60000))
  mkdirSync(join(top, "tools", "lib", "deleted-test-guard"), { recursive: true })
  copyFileSync(toolPath("lib/deleted-test-guard/vitest-helper.mjs"), join(top, "tools", "lib", "deleted-test-guard", "vitest-helper.mjs"))
  spawnSync("git", ["init", "-q", "--initial-branch=main"], { cwd: top })
  commit("base")
  spawnSync("git", ["update-ref", "refs/remotes/origin/main", "HEAD"], { cwd: top })
  symlinkSync(join(REPO_ROOT, "node_modules"), join(top, "node_modules"), "junction")
  put("apps/web/used.mjs", "export default 2\n")
  commit("work")
  const record = () => JSON.parse(readFileSync(join(top, ".git", "orbit-gate.json"), "utf8"))
  const isBrowser = ({ args }) => args.includes("--project=chromium")
  const stubbed = (name, browser) => quiet(() => [gate({ cwd: top, run: name, execute: (where, entry) => ({ command: text(entry), ok: true, tail: "", ...(isBrowser(entry) ? browser : {}) }) })?.decision ?? null, record().green])
  const [stopped, stoppedLog] = stubbed("stub-limit", { ok: false, timedOut: true, tail: "spawnSync npx ETIMEDOUT" })
  same("worker-gate-hook: a chromium command that ends with ETIMEDOUT records green and writes to stderr that CI runs the tests", [stopped, stoppedLog.length, /CI runs those tests.*--project=chromium/s.test(stoppedLog[0])], [[null, true], 1, true])
  same("worker-gate-hook: a chromium command that exits 1 records red", stubbed("stub-exit", { ok: false, timedOut: false })[0], ["block", false])
  const [spent] = quiet(() => { let calls = 0; return [gate({ cwd: top, run: "spent", clock: () => (calls++ < 2 ? 0 : 2000000), execute: (where, entry) => ({ command: text(entry), ok: true, tail: "" }) }), record().green] })
  same("worker-gate-hook: a chromium command with no time left in the hook does not run and records green", spent, [null, true])
  // The clock gives the chromium command, the last one, only `limitMs` of the hook time, so the real command reaches a real limit.
  const real = (name, limitMs) => { let calls = 0; return quiet(() => [gate({ cwd: top, run: name, clock: () => (calls++ < 2 ? 0 : GATE_TIMEOUT_SECONDS * 1000 - 30000 - limitMs) })?.reason ?? "", record().green]) }
  const [[, cut], cutLog] = real("real-limit", 10000)
  T("worker-gate-hook: a real chromium command that passes its limit records green", cut === true && cutLog.length === 1 && cutLog[0].includes("--project=chromium"), JSON.stringify([cut, cutLog]))
  browserTest(`test("broken", () => expect(1).toBe(2))\n${slow(300000)}`)
  commit("broken")
  const [[reason, green], brokenLog] = real("real-fail", 180000)
  T("worker-gate-hook: a real chromium assertion failure stops the command before a slow test and records red", green === false && brokenLog.length === 0 && reason.includes("--bail=1") && reason.includes("AssertionError"), JSON.stringify([reason, green, brokenLog]))
  const order = gateCommands(top, ["apps/web/used.mjs", "tools/lib/x.mjs"], () => true, (program, args, options) => (put("tools/check-dashes.mjs", ""), spawnSync(program, args, options))).map(text)
  T("worker-gate-hook: the chromium command is the last one, so its limit takes no time from another command", order.length === 3 && order[2].includes("--project=chromium") && order[1].startsWith("node tools/check-dashes.mjs"), JSON.stringify(order))
}
export const cases = () => {
  helperCases()
  chromiumLimitCases()
  write("apps/web/package.json", JSON.stringify({ scripts: { "type-check": "x", lint: "x" } }))
  for (const path of ["tools/lib/alpha.mjs", "tools/__tests__/alpha.mjs", "tools/test-tools.mjs", "tools/check-dashes.mjs", "eslint-rules/package.json"]) write(path, "")
  write("tools/__tests__/skills.mjs", 'export const named = ["SKILL.md", "../replay-scripts.json"]\n')
  for (const args of [["init", "-q", "--initial-branch=main"], ["add", "-A"], ["commit", "-q", "-m", "base"], ["update-ref", "refs/remotes/origin/main", "HEAD"], ["switch", "-q", "-c", "work"]]) git(...args)
  write("apps/web/src/a.ts", "export {}\n")
  const record = () => JSON.parse(readFileSync(join(git("rev-parse", "--absolute-git-dir"), "orbit-gate.json"), "utf8"))
  const options = { cwd: dir, run: "r", now: new Date(0), execute: (top, entry) => ({ command: text(entry), ok: !text(entry).includes("type-check"), tail: "TS2322" }) }
  const first = gate(options)
  T("worker-gate-hook: a failing type check gives decision block with the command and its output, and writes one block", first.decision === "block" && first.reason.includes("Failed command: npm run type-check -w apps/web\nTS2322") && !record().green && record().blocks === 1, first.reason)
  gate(options); gate(options)
  same("worker-gate-hook: the fourth red stop does not block and writes green false", [gate(options), record().green, record().blocks], [null, false, 3])
  const allGreen = { ...options, run: "d", execute: (top, entry) => ({ command: text(entry), ok: true, tail: "" }) }
  const dirty = gate(allGreen)
  T("worker-gate-hook: every command green and an uncommitted file gives decision block and green false", dirty?.decision === "block" && dirty.reason.includes("Failed command: git -c core.excludesFile= -c core.fsmonitor=false status --porcelain --untracked-files=all --ignore-submodules=none\n?? apps/web/src/a.ts") && !record().green, JSON.stringify(dirty))
  git("add", "-A"); git("commit", "-q", "-m", "work")
  same("worker-gate-hook: a green gate writes green true and does not block", [gate({ ...options, run: "g", execute: (top, entry) => ({ command: text(entry), ok: true, tail: "" }) }), record().green], [null, true])
  // A file that only a global exclude file ignores is clean for a plain `git status` and dirty for the driver, so the hook reads it the way the driver does.
  const excludes = join(root, "gate-hook-excludes")
  writeFileSync(excludes, "apps/web/src/hidden.ts\n")
  git("config", "core.excludesFile", excludes)
  write("apps/web/src/hidden.ts", "export {}\n")
  const hidden = gate({ ...allGreen, run: "x" })
  git("config", "--unset", "core.excludesFile")
  rmSync(join(dir, "apps/web/src/hidden.ts"), { force: true })
  T("worker-gate-hook: a file that only core.excludesFile ignores gives decision block and green false", hidden?.decision === "block" && hidden.reason.includes("?? apps/web/src/hidden.ts") && !record().green, JSON.stringify(hidden))
  T("worker-gate-hook: the block reason tells the worker to commit the fix and leave the push to the driver", first.reason.includes("Fix each failure, commit the fix and end the run. The driver pushes the commit.") && !/push it/.test(first.reason), first.reason)
  same("worker-gate-hook: a tools diff runs test-tools for its module, and tailOf keeps 40 lines", [gateCommands(dir, ["tools/lib/alpha.mjs"], () => true).map(text), tailOf("x\n".repeat(99)).split("\n").length], [["node tools/test-tools.mjs --only alpha", "node tools/check-dashes.mjs --files tools/lib/alpha.mjs"], 40])
  const modules = (...paths) => gateCommands(dir, paths, () => true).map(text).filter((entry) => entry.includes("test-tools"))
  same("worker-gate-hook: a .claude file and a non-mjs file of tools select the module that names them", [modules(".claude/skills/x/SKILL.md"), modules("tools/replay-scripts.json")], [["node tools/test-tools.mjs --only skills"], ["node tools/test-tools.mjs --only skills"]])
  same("worker-gate-hook: a changed path that no module names runs the whole tool suite", [modules("tools/lib/gate-commands.mjs"), modules("tools/lib/alpha.mjs", ".claude/orchestrator.json"), modules("tools/__tests__/gone.mjs")], [["node tools/test-tools.mjs"], ["node tools/test-tools.mjs"], ["node tools/test-tools.mjs"]])
  same("worker-gate-hook: a change in the eslint-rules workspace runs vitest related in it", gateCommands(dir, ["eslint-rules/a.cjs"], () => true).map(text).filter((entry) => entry.includes("vitest")), ["npx vitest related --run --passWithNoTests a.cjs"])
  const bare = join(root, "gate-hook-bare")
  for (const path of ["tools/release-smoke.mjs", "tools/__tests__/release-smoke.test.mjs", "eslint-rules/no-comments.cjs"]) { mkdirSync(dirname(join(bare, path)), { recursive: true }); writeFileSync(join(bare, path), "") }
  same("worker-gate-hook: a repository with no test-tools.mjs, check-dashes.mjs or eslint-rules package gets no command for them", gateCommands(bare, ["tools/release-smoke.mjs", "eslint-rules/no-comments.cjs"], () => true).map(text), [])
  const split = join(root, "gate-hook-split")
  const timings = { durationMsByFile: { chromium: { "__tests__/short.test.tsx": 1000, "__tests__/mid.test.tsx": 200000, "__tests__/long.test.tsx": 299000 }, jsdom: { "__tests__/a.test.tsx": 1000, "__tests__/b.test.tsx": 250000, "__tests__/c.test.tsx": 280000 } } }
  for (const [path, body] of [["apps/web/package.json", "{}"], ["apps/web/vitest/shard-timings.json", JSON.stringify(timings)], ["apps/mobile/package.json", "{}"]]) { mkdirSync(dirname(join(split, path)), { recursive: true }); writeFileSync(join(split, path), body) }
  // The fake stands in for the process boundary: it answers like `vitest-helper.mjs`, with absolute paths under the real path of the workspace.
  const helper = (top, chromium = [], jsdom = []) => ({ status: 0, stdout: `noise\n@@RESULT@@${JSON.stringify(Object.fromEntries(Object.entries({ jsdom, chromium }).map(([project, files]) => [project, files.map((file) => join(realpathSync(join(top, "apps/web")), file))])))}\n` })
  const related = (top, path, spawn) => gateCommands(top, [path], () => true, spawn).map(text)
  const rest = "npx vitest related --run --passWithNoTests --project=!chromium a.tsx"
  const browser = "npx vitest related --run --passWithNoTests --project=chromium --bail=1 a.tsx"
  // The fake answers the `chromium` list with `names` and the list of the other projects with `others`.
  const lists = (names, others = []) => () => helper(split, names, others)
  const files = (...names) => lists(names)
  const shard = (index, count, ...names) => `npx vitest run --passWithNoTests --project=!chromium --shard=${index}/${count} ${names.join(" ")}`
  same("worker-gate-hook: a web change whose chromium tests fit the budget gets one command for chromium and one for the other projects", related(split, "apps/web/a.tsx", files("__tests__/short.test.tsx", "__tests__/long.test.tsx")), [rest, browser])
  same("worker-gate-hook: a web change whose chromium tests pass the budget leaves them to CI", related(split, "apps/web/a.tsx", files("__tests__/mid.test.tsx", "__tests__/long.test.tsx")), [rest])
  same("worker-gate-hook: a chromium file with no recorded duration counts as the median", [related(split, "apps/web/a.tsx", files("__tests__/new.test.tsx")), related(split, "apps/web/a.tsx", files("__tests__/new.test.tsx", "__tests__/mid.test.tsx"))], [[rest, browser], [rest]])
  const [a, b, c, fresh] = ["a", "b", "c", "new"].map((name) => `__tests__/${name}.test.tsx`)
  same("worker-gate-hook: other web tests that fit the budget run as one command", related(split, "apps/web/a.tsx", lists([], ["__tests__/a.test.tsx", "__tests__/b.test.tsx"])), [rest, browser])
  same("worker-gate-hook: other web tests past the budget run as timed shards of the budget each, and chromium keeps its own rule", [related(split, "apps/web/a.tsx", lists([], ["__tests__/b.test.tsx", "__tests__/c.test.tsx"])), related(split, "apps/web/a.tsx", lists(["__tests__/mid.test.tsx", "__tests__/long.test.tsx"], ["__tests__/a.test.tsx", "__tests__/b.test.tsx", "__tests__/c.test.tsx", "__tests__/new.test.tsx"]))], [[shard(1, 2, b, c), shard(2, 2, b, c), browser], [shard(1, 3, a, b, c, fresh), shard(2, 3, a, b, c, fresh)]])
  // The plan of the web tests keeps only the shards that fit the test budget, and CI runs the rest.
  const planned = (names, others) => related(split, "apps/web/a.tsx", lists(names, others))
  const shards = (commands) => commands.filter((entry) => entry.includes("--shard=")).length
  same("worker-gate-hook: a set of three shards keeps the two that fit the test budget", shards(planned([], [a, b, c, fresh])), 2)
  same("worker-gate-hook: chromium tests that fit their own budget but pass the shared test budget are left to CI", planned(["__tests__/long.test.tsx"], [b, c]), [shard(1, 2, b, c), shard(2, 2, b, c)])
  const [missing, missingLog] = quiet(() => related(split, "apps/web/a.tsx", () => ({ status: 1, stdout: "", stderr: "Error: Cannot find package 'vitest'" })))
  same("worker-gate-hook: a list that exits 1 with a missing vitest skips chromium and logs the error", [missing, missingLog.length, missingLog[0].includes("Cannot find package 'vitest'")], [[rest], 1, true])
  const [lost, lostLog] = quiet(() => related(split, "apps/web/a.tsx", () => ({ status: null, stdout: null, error: new Error("ETIMEDOUT") })))
  same("worker-gate-hook: a list that times out skips chromium and logs the error", [lost, lostLog.length, lostLog[0].includes("ETIMEDOUT")], [[rest], 1, true])
  same("worker-gate-hook: a list that exits 0 with no result skips chromium", quiet(() => related(split, "apps/web/a.tsx", () => ({ status: 0, stdout: "noise" })))[0], [rest])
  const many = Array.from({ length: 234 }, (_, index) => `__tests__/n${index}.test.tsx`)
  same("worker-gate-hook: a change that reaches 234 chromium files with no record leaves them to CI", related(split, "apps/web/a.tsx", files(...many)), [rest])
  same("worker-gate-hook: a list of 3 short recorded files runs chromium", related(split, "apps/web/a.tsx", files("__tests__/short.test.tsx", "__tests__/short.test.tsx", "__tests__/short.test.tsx")), [rest, browser])
  const calls = []
  related(split, "apps/web/a.tsx", (...call) => { calls.push(call); return helper(split) })
  same("worker-gate-hook: one helper call gets both lists with the changed files in the workspace", [calls.length, calls[0][1].slice(1), calls[0][2].cwd], [1, ["related-by-project", "a.tsx"], join(split, "apps/web")])
  same("worker-gate-hook: the list call starts the vitest-helper.mjs of the checked worktree with node", [calls[0][0], calls[0][1][0]], [process.execPath, join(split, "tools", "lib", "deleted-test-guard", "vitest-helper.mjs")])
  const empty = join(root, "gate-hook-empty")
  for (const path of ["apps/web/package.json", "apps/web/vitest/shard-timings.json"]) { mkdirSync(dirname(join(empty, path)), { recursive: true }); writeFileSync(join(empty, path), path.endsWith("package.json") ? "{}" : JSON.stringify({ durationMsByFile: { chromium: {} } })) }
  same("worker-gate-hook: an empty recorded chromium map still runs the chromium command", related(empty, "apps/web/a.tsx", files("__tests__/new.test.tsx")), [rest, browser])
  const single = "npx vitest related --run --passWithNoTests a.tsx"
  const mobileNames = (count) => Array.from({ length: count }, (_, index) => `__tests__/m${index}.test.tsx`)
  const mobile = (names) => related(split, "apps/mobile/a.tsx", () => ({ status: 0, stdout: `@@RESULT@@${JSON.stringify({ mobile: names.map((name) => join(realpathSync(join(split, "apps/mobile")), name)) })}\n` }))
  same("worker-gate-hook: a mobile change gets one related command", [mobile([]), mobile(mobileNames(MOBILE_COMMAND_FILES))], [[single], [single]])
  const three = mobileNames(MOBILE_COMMAND_FILES * 2 + 1)
  const mobileShard = (index, count, names) => `npx vitest run --passWithNoTests --shard=${index}/${count} ${names.join(" ")}`
  same("worker-gate-hook: a mobile related list past one command becomes shards of the listed files", mobile(mobileNames(MOBILE_COMMAND_FILES + 1)), [1, 2].map((index) => mobileShard(index, 2, mobileNames(MOBILE_COMMAND_FILES + 1))))
  // A shard holds at most `MOBILE_COMMAND_FILES`, which the budget counts as half a command limit, so the kept shards fit the test budget.
  same("worker-gate-hook: a mobile list of three shards keeps only the two that fit VITEST_BUDGET_MS", [mobile(three), mobile(three).length * 5 * 60 * 1000 <= VITEST_BUDGET_MS], [[mobileShard(1, 3, three), mobileShard(2, 3, three)], true])
  const [unlisted, unlistedLog] = quiet(() => related(split, "apps/mobile/a.tsx", () => ({ status: 1, stdout: "", stderr: "boom" })))
  same("worker-gate-hook: a failed mobile list keeps the single related command and logs the error", [unlisted, unlistedLog.length, unlistedLog[0].includes("boom")], [[single], 1, true])
  // The hook stops at the limit before it writes the record, so a command that would start past the limit is red and the record is written.
  const started = []
  let time = 0
  const late = gate({ ...options, run: "t", clock: () => (time += 600000), execute: (top, entry, limitMs) => { started.push([text(entry), limitMs]); return { command: text(entry), ok: true, tail: "" } } })
  same("worker-gate-hook: a started command gets the time that is left, and a command that would start past the hook limit does not run, is red and leaves a record", [started, late.reason.split("Failed command: ").filter((part) => part.includes("not run: the gate spent the time limit of the Stop hook")).length, record().run, record().green], [[["npm run type-check -w apps/web", 600000], ["npx eslint --no-warn-ignored src/a.ts", 270000]], 2, "t", false])
  const noRelated = () => ({ status: 0, stdout: "@@RESULT@@{}\n" })
  const isLintCommand = ({ program, args }) => args[0] === "eslint" || args[0] === "tools/lint-changed.mjs" || (program === "npm" && args[1] === "lint")
  const lintOf = (paths, exists = () => true) => gateCommands(REPO_ROOT, paths, exists, noRelated).filter(isLintCommand).map(({ program, args, directory }) => `${directory === "" ? "" : `(in ${directory}) `}${program} ${args.join(" ")}`)
  const sample = ["apps/mobile/components/ui/list-row.tsx", "apps/web/lib/api-fetch.ts"]
  same("worker-gate-hook: changed source files run eslint on those files and lint-changed per workspace, with no npm run lint", gateCommands(REPO_ROOT, sample, () => true, noRelated).filter((entry) => /lint/.test(entry.args.join(" "))).map(({ program, args, directory }) => `${directory === "" ? "" : `(in ${directory}) `}${program} ${args.join(" ")}`), [
    "(in apps/mobile) npx eslint --no-warn-ignored components/ui/list-row.tsx",
    "node tools/lint-changed.mjs --workspace apps/mobile",
    "(in apps/web) npx eslint --no-warn-ignored lib/api-fetch.ts",
    "node tools/lint-changed.mjs --workspace apps/web",
  ])
  same("worker-gate-hook: a changed workspace eslint config or suppressions file runs full npm run lint in that workspace only", [
    lintOf(["apps/web/eslint.config.mjs", ...sample]),
    lintOf(["apps/web/eslint-suppressions.json", "apps/web/lib/api-fetch.ts"]),
  ], [
    ["(in apps/mobile) npx eslint --no-warn-ignored components/ui/list-row.tsx", "node tools/lint-changed.mjs --workspace apps/mobile", "npm run lint -w apps/web"],
    ["npm run lint -w apps/web"],
  ])
  same("worker-gate-hook: a changed file in eslint-rules runs full npm run lint in every touched workspace", lintOf(["eslint-rules/spacing-scale.cjs", ...sample]), ["npm run lint -w apps/mobile", "npm run lint -w apps/web"])
  same("worker-gate-hook: a deleted source file is not passed to eslint, and deleting every changed source file skips eslint", [
    lintOf(["apps/web/lib/gone.ts", "apps/web/lib/api-fetch.ts"], (path) => !path.endsWith("gone.ts")),
    lintOf(["apps/web/lib/gone.ts"], () => false),
  ], [
    ["(in apps/web) npx eslint --no-warn-ignored lib/api-fetch.ts", "node tools/lint-changed.mjs --workspace apps/web"],
    ["node tools/lint-changed.mjs --workspace apps/web"],
  ])
  const lintDir = join(root, "gate-hook-lint")
  const lintGit = (...args) => spawnSync("git", ["-c", "user.email=g@o.test", "-c", "user.name=G", "-c", "commit.gpgsign=false", ...args], { cwd: lintDir, encoding: "utf8" }).stdout.trim()
  const writeLint = (path, body) => { mkdirSync(dirname(join(lintDir, path)), { recursive: true }); writeFileSync(join(lintDir, path), body) }
  writeLint(".gitignore", "node_modules\n")
  writeLint("apps/web/package.json", JSON.stringify({ type: "module", scripts: { lint: "eslint ." } }))
  writeLint("apps/web/eslint.config.mjs", 'export default [{ ignores: ["eslint.config.mjs", "vitest.config.mjs"] }, { rules: { "no-debugger": "error" } }]\n')
  writeLint("apps/web/vitest.config.mjs", 'export default { test: { include: ["**/*.test.mjs"] } }\n')
  writeLint("apps/web/untouched.js", "debugger\n")
  writeLint("apps/web/changed.js", "export const ok = 1\n")
  for (const args of [["init", "-q", "--initial-branch=main"], ["add", "-A"], ["commit", "-q", "-m", "base"], ["update-ref", "refs/remotes/origin/main", "HEAD"], ["switch", "-q", "-c", "work"]]) lintGit(...args)
  symlinkSync(join(REPO_ROOT, "node_modules"), join(lintDir, "node_modules"), "junction")
  writeLint("apps/web/changed.js", "debugger\n")
  lintGit("add", "-A"); lintGit("commit", "-q", "-m", "bad")
  const lintRecord = () => JSON.parse(readFileSync(join(lintGit("rev-parse", "--absolute-git-dir"), "orbit-gate.json"), "utf8"))
  const redLint = gate({ cwd: lintDir, run: "lint-red" })
  T("worker-gate-hook: a lint error in a changed file makes the gate red with the eslint command and rule output", redLint?.decision === "block" && redLint.reason.includes("Failed command: (in apps/web) npx eslint --no-warn-ignored changed.js") && redLint.reason.includes("no-debugger") && !lintRecord().green, JSON.stringify(redLint))
  writeLint("apps/web/changed.js", "export const ok = 2\n")
  lintGit("add", "-A"); lintGit("commit", "-q", "-m", "clean")
  same("worker-gate-hook: fixing the changed file turns the gate green while an untouched file still holds a lint error", [gate({ cwd: lintDir, run: "lint-green" }), lintRecord().green], [null, true])
  const stop = workerSettings({ hotPath: "/h", skillNames: [], gate: { run: "r", head: "a" } }).hooks.Stop[0].hooks[0].command
  T("worker-gate-hook: a code worker gets the Stop hook, and a find or replan run gets none", stop.includes("worker-gate-hook.mjs") && stop.includes("--run 'r' --head 'a'") && workerSettings({ hotPath: "/h", skillNames: [], gate: null }).hooks.Stop === undefined, stop)
}
