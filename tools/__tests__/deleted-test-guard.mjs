import { execFileSync, spawnSync } from "node:child_process"
import { existsSync, mkdirSync, rmSync, symlinkSync, writeFileSync } from "node:fs"
import { dirname, join } from "node:path"
import { createVitest } from "vitest/node"
import { mapLine, mapLines, parseDiff, toRanges } from "../lib/deleted-test-guard/diff.mjs"
import { coveredLines, parseLcov } from "../lib/deleted-test-guard/lcov.mjs"
import { findLostTests, isTestFile, workspaceOf } from "../lib/deleted-test-guard/lost-tests.mjs"
import { GENERATED_CONFIG, generatedConfigText, projectOf, relatedTests, runCoverage } from "../lib/deleted-test-guard/vitest.mjs"
import { REPO_ROOT, T, root, same, toolPath } from "./_harness.mjs"

const git = (cwd, ...args) =>
  execFileSync("git", ["-c", "user.email=gate@orbit.test", "-c", "user.name=Orbit Gate", "-c", "core.quotepath=false", ...args], { cwd, encoding: "utf8", stdio: ["ignore", "pipe", "pipe"] })

const BASE_FILES = {
  "apps/web/lib/add.ts": "export const add = (a: number, b: number) => a + b\nexport const twice = (n: number) => add(n, n)\n",
  "apps/web/lib/sub.ts": "export const sub = (a: number, b: number) => a - b\n",
  "apps/web/lib/space name.ts": "const flag = true\n-- old note\n",
  "apps/web/__tests__/sub.test.ts": "import { sub } from '../lib/sub'\nit('subtracts', () => {\n  expect(sub(5, 2)).toBe(3)\n})\n",
  "apps/mobile/__tests__/math.test.tsx": "import { add } from '../../web/lib/add'\n// header comment\n\ndescribe('math', () => {\n  it('adds', () => { expect(add(1, 2)).toBe(3) })\n  it('doubles', () => { expect(add(2, 2)).toBe(4) })\n})\n",
  "packages/shared/src/__tests__/clamp.test.ts": "it('clamps', () => {\n  expect(Math.min(5, 3)).toBe(3)\n  expect(Math.max(0, -1)).toBe(0)\n})\n",
  "apps/desktop/__tests__/config.test.ts": "it('desktop', () => {\n  expect(1).toBe(1)\n})\n",
  "apps/web/public/icon.png": Buffer.from([0, 1, 2, 3, 4, 5]),
  "apps/web/public/old.png": Buffer.from([0, 9, 8, 7]),
}

const stageRepository = (name = "deleted-test-guard-repo", files = BASE_FILES) => {
  const repository = join(root, name)
  for (const [path, body] of Object.entries(files)) { mkdirSync(dirname(join(repository, path)), { recursive: true }); writeFileSync(join(repository, path), body) }
  git(repository, "init", "-q", "--initial-branch=main")
  git(repository, "add", "-A")
  git(repository, "commit", "-q", "-m", "base")
  return repository
}

const branch = (repository, name, changes) => {
  git(repository, "checkout", "-q", "-f", "main")
  git(repository, "clean", "-fdq")
  git(repository, "checkout", "-q", "-b", name)
  for (const [path, body] of Object.entries(changes)) {
    const full = join(repository, path)
    if (body === null) rmSync(full)
    else { mkdirSync(dirname(full), { recursive: true }); writeFileSync(full, body) }
  }
  git(repository, "add", "-A")
  git(repository, "commit", "-q", "-m", name)
}

const pureCases = () => {
  const files = parseDiff([
    "diff --git a/lib/a.ts b/lib/a.ts", "--- a/lib/a.ts", "+++ b/lib/a.ts", "@@ -3,2 +3,1 @@", "-  one", "-  two", "+  three", "@@ -10,0 +10,2 @@", "+  four", "+  five",
    "diff --git a/lib/gone.ts b/lib/gone.ts", "deleted file mode 100644", "--- a/lib/gone.ts", "+++ /dev/null", "@@ -1,2 +0,0 @@", "-x", "-y",
    "diff --git a/lib/old.ts b/lib/new.ts", "similarity index 90%", "rename from lib/old.ts", "rename to lib/new.ts", "--- a/lib/old.ts", "+++ b/lib/new.ts", "@@ -1 +1 @@", "-a", "+b", "",
  ].join("\n"))
  same("parseDiff reads modified, deleted and renamed entries", files.map((f) => [f.oldPath, f.newPath, f.status]), [["lib/a.ts", "lib/a.ts", "modified"], ["lib/gone.ts", null, "deleted"], ["lib/old.ts", "lib/new.ts", "renamed"]])
  same("parseDiff reads removed and added line numbers", [files[0].removed, files[0].added.map((l) => l.line)], [[{ line: 3, text: "  one" }, { line: 4, text: "  two" }], [3, 10, 11]])
  const hunks = files[0].hunks
  same("mapLine handles unchanged, changed and shifted lines", [mapLine(hunks, 2), mapLine(hunks, 3), mapLine(hunks, 4), mapLine(hunks, 5), mapLine(hunks, 12)], [2, null, null, 4, 13])
  same("mapLines joins consecutive runs and reports changed lines", mapLines(hunks, [1, 2, 3, 5, 6, 12]), { ranges: [{ start: 1, end: 2 }, { start: 4, end: 5 }, { start: 13, end: 13 }], changed: [3] })
  const [contextual] = parseDiff(["diff --git a/lib/c.ts b/lib/c.ts", "--- a/lib/c.ts", "+++ b/lib/c.ts", "@@ -1,3 +1,3 @@", "-a", "+b", " keep", "-c", "+d", ""].join("\n"))
  same("parseDiff counts a context line inside a hunk in the base and in the head", [contextual.removed.map((l) => l.line), contextual.added.map((l) => l.line)], [[1, 3], [1, 3]])
  same("toRanges joins and sorts consecutive numbers", toRanges([5, 1, 2, 3, 9, 3]), [{ start: 1, end: 3 }, { start: 5, end: 5 }, { start: 9, end: 9 }])
  T("isTestFile matches only web, mobile and shared test files", isTestFile("apps/web/__tests__/a/b.test.tsx") && isTestFile("apps/web/e2e/layout/x.spec.ts") && isTestFile("apps/mobile/__tests__/a.test.ts") && isTestFile("packages/shared/src/__tests__/x.test.ts") && !isTestFile("apps/web/lib/a.ts") && !isTestFile("apps/desktop/__tests__/config.test.ts") && !isTestFile("tools/__tests__/ci-minutes.test.mjs") && !isTestFile(".github/scripts/check-pr-metadata.test.mjs"))
  same("workspaceOf names web and mobile and returns null for shared", [workspaceOf("apps/web/__tests__/a.test.ts"), workspaceOf("apps/mobile/__tests__/a.test.ts"), workspaceOf("packages/shared/src/__tests__/a.test.ts")], ["apps/web", "apps/mobile", null])
}

const repoCases = (repository) => {
  const cli = (...args) => spawnSync(process.execPath, [toolPath("deleted-test-guard.mjs"), ...args], { cwd: repository, encoding: "utf8" })
  T("--help exits 0 and invalid arguments exit 2", cli("--help").status === 0 && cli("-h").stdout.startsWith("usage: deleted-test-guard.mjs") && cli().status === 2 && cli("--base", "main", "--nope").status === 2 && cli("--base", "no-such-ref").status === 2)

  branch(repository, "real-git-diff", {
    "apps/web/lib/sub.ts": null, "apps/web/lib/subtract.ts": BASE_FILES["apps/web/lib/sub.ts"], "apps/web/lib/space name.ts": "const flag = true\n++ new note\n",
    "apps/web/public/icon.png": Buffer.from([0, 9, 9, 9]), "apps/web/public/old.png": null, "apps/web/public/new.png": Buffer.from([0, 7, 7]),
  })
  const withRenames = parseDiff(git(repository, "diff", "-U0", "main", "HEAD"))
  same("parseDiff handles real git diff -U0 output with a rename, binaries and a space path", withRenames.map((f) => [f.oldPath, f.newPath, f.status, f.binary]), [
    ["apps/web/lib/space name.ts", "apps/web/lib/space name.ts", "modified", false], ["apps/web/lib/sub.ts", "apps/web/lib/subtract.ts", "renamed", false],
    ["apps/web/public/icon.png", "apps/web/public/icon.png", "modified", true], [null, "apps/web/public/new.png", "added", true], ["apps/web/public/old.png", null, "deleted", true],
  ])
  same("parseDiff keeps --- and +++ lines inside hunks as content", [withRenames[0].removed, withRenames[0].added], [[{ line: 2, text: "-- old note" }], [{ line: 2, text: "++ new note" }]])

  branch(repository, "no-lost-tests", {
    "apps/web/__tests__/sub.test.ts": `${BASE_FILES["apps/web/__tests__/sub.test.ts"]}it('zero', () => { expect(sub(2, 2)).toBe(0) })\n`,
    "apps/mobile/__tests__/math.test.tsx": BASE_FILES["apps/mobile/__tests__/math.test.tsx"].replace("// header comment\n\n", ""),
    "packages/shared/src/__tests__/clamp.test.ts": "it('clamps', () => {\n  expect(Math.max(0, -1)).toBe(0)\n  expect(Math.min(5, 3)).toBe(3)\n})\n",
    "apps/web/lib/add.ts": "export const add = (a: number, b: number) => a + b\n", "apps/web/lib/sub.ts": null, "apps/desktop/__tests__/config.test.ts": null,
  })
  const planFalse = cli("--plan", "--repo", repository, "--base", "main", "--head", "HEAD")
  T("--plan prints false when test files only gain lines, reorder lines or lose comments and source files change", planFalse.status === 0 && planFalse.stdout.trim() === "deleted-test-guard=false", planFalse.stdout)
  same("JSON mode prints an empty list when no guarded test file loses lines", JSON.parse(cli("--repo", repository, "--base", "main").stdout), [])

  branch(repository, "lost-tests", {
    "apps/web/__tests__/sub.test.ts": null, "apps/mobile/__tests__/math.test.tsx": BASE_FILES["apps/mobile/__tests__/math.test.tsx"].replace("  it('doubles', () => { expect(add(2, 2)).toBe(4) })\n", ""),
    "packages/shared/src/__tests__/clamp.test.ts": "it('clamps', () => {\n  expect(Math.min(5, 3)).toBe(3)\n})\n",
    "apps/web/__tests__/extra.test.ts": BASE_FILES["apps/web/__tests__/sub.test.ts"], "apps/web/lib/sub.ts": null,
  })
  const planTrue = cli("--plan", "--repo", repository, "--base", "main")
  T("--plan prints true when a test file loses lines", planTrue.status === 0 && planTrue.stdout.trim() === "deleted-test-guard=true", planTrue.stdout)
  const listed = JSON.parse(cli("--repo", repository, "--base", "main").stdout)
  same("deleted and narrowed test files are listed while gaining tests and source files are not", listed.map((i) => [i.file, i.deleted, i.workspace, i.lostLines.length]), [
    ["apps/mobile/__tests__/math.test.tsx", false, "apps/mobile", 1], ["apps/web/__tests__/sub.test.ts", true, "apps/web", 2], ["packages/shared/src/__tests__/clamp.test.ts", false, null, 1],
  ])
  same("findLostTests returns nothing on an empty diff", findLostTests(""), [])
}

const source = (name) => `export function ${name}(value: number): number {\n  return value\n}\n`
const unit = (name, from) => `import { ${name} } from '${from}'\nit('${name}', () => {\n  expect(${name}(1)).toBe(1)\n})\n`

/** A web workspace with a Vitest config of two projects, and a shared folder. */
const VITEST_FILES = {
  "package.json": '{ "name": "fixture", "private": true, "type": "module" }\n',
  "apps/web/vitest.config.ts": `export default {
  test: {
    globals: true,
    setupFiles: ['./setup.ts'],
    projects: [
      { extends: true, test: { name: 'jsdom', include: ['__tests__/**/*.test.ts'], exclude: ['__tests__/layout.test.ts'] } },
      { extends: true, test: { name: 'chromium', include: ['__tests__/layout.test.ts'], setupFiles: ['./motion.ts'], globalSetup: ['./global.ts'] } },
    ],
    coverage: { provider: 'v8', include: ['lib/**/*.ts'], exclude: ['lib/hidden.ts'], thresholds: { lines: 100 } },
  },
}
`,
  "apps/web/setup.ts": "export {}\n",
  "apps/web/motion.ts": "export {}\n",
  "apps/web/global.ts": "export default () => {}\n",
  "apps/web/lib/hidden.ts": source("hidden"),
  "apps/web/lib/orphan.ts": source("orphan"),
  "apps/silent/vitest.config.ts": "process.exit(0)\n",
  "apps/web/lib/clamp.ts": "export { clamp } from '../../../packages/shared/src/clamp'\n",
  "packages/shared/src/clamp.ts": source("clamp"),
  "apps/web/__tests__/hidden.test.ts": unit("hidden", "../lib/hidden"),
  "apps/web/__tests__/clamp.test.ts": unit("clamp", "../lib/clamp"),
  "apps/web/__tests__/layout.test.ts": "it('layout', () => {})\n",
}

const resolvedProjects = async (workspace, config) => {
  const context = await createVitest("test", { root: workspace, config: join(workspace, config), watch: false, reporters: [] }, {}, {})
  const projects = context.projects.map(({ name, config: own }) => ({ name, setupFiles: own.setupFiles, globalSetup: own.globalSetup }))
  await context.close()
  return projects
}

const failureOf = (promise) => promise.then((value) => `resolved ${JSON.stringify(value)}`, (error) => error.message)

const vitestCases = async () => {
  same("parseLcov reads relative and absolute paths, and counts the line of a function that ran",
    [...parseLcov("SF:lib/m.ts\nFN:3,add\nFNDA:1,add\nDA:4,2\nDA:8,0\nend_of_record\nSF:/abs/x.ts\nDA:1,1\nend_of_record\n", "/ws")].map(([path, lines]) => [path, coveredLines(lines)]),
    [["/ws/lib/m.ts", [3, 4]], ["/abs/x.ts", [1]]])

  same("parseLcov gives no file for an empty report, and no covered line for rows outside a record, an idle function or an unknown one",
    [[...parseLcov("", "/ws")], [...parseLcov("DA:1,1\nSF:lib/n.ts\nFN:2,idle\nFNDA:0,idle\nFNDA:5,unknown\nDA:3,0\nend_of_record\nDA:9,9\n", "/ws")].map(([path, lines]) => [path, coveredLines(lines)])],
    [[], [["/ws/lib/n.ts", []]]])

  const repository = stageRepository("deleted-test-guard-vitest", VITEST_FILES)
  symlinkSync(join(REPO_ROOT, "node_modules"), join(repository, "node_modules"))
  const workspace = join(repository, "apps/web")
  writeFileSync(join(workspace, GENERATED_CONFIG), generatedConfigText({ project: "chromium", include: ["__tests__/layout.test.ts"], root: workspace, coverageDirectory: join(root, "unused-coverage") }))
  same("the generated config holds one project with the original setupFiles and globalSetup, and no doubled root setupFiles",
    await resolvedProjects(workspace, GENERATED_CONFIG), (await resolvedProjects(workspace, "vitest.config.ts")).filter((project) => project.name === "chromium"))
  rmSync(join(workspace, GENERATED_CONFIG))

  same("projectOf names the project of a test file, and null for a file that no project runs",
    await Promise.all(["__tests__/clamp.test.ts", "__tests__/layout.test.ts", "lib/hidden.ts"].map((file) => projectOf(repository, "apps/web", `apps/web/${file}`))), ["jsdom", "chromium", null])
  same("relatedTests finds the test that imports a shared source", await relatedTests(repository, "apps/web", "jsdom", ["packages/shared/src/clamp.ts"]), ["apps/web/__tests__/clamp.test.ts"])
  same("relatedTests gives no test for a source that no test imports", await relatedTests(repository, "apps/web", "jsdom", ["apps/web/lib/orphan.ts"]), [])
  const unknown = await failureOf(relatedTests(repository, "apps/web", "nope", ["packages/shared/src/clamp.ts"]))
  T("relatedTests rejects when the helper exits non-zero", unknown.startsWith("vitest helper related failed"), unknown)
  const silent = await failureOf(projectOf(repository, "apps/silent", "apps/silent/a.test.ts"))
  T("projectOf rejects when the helper exits 0 and prints no result", silent.startsWith("vitest helper project-of failed"), silent)
  const slow = await failureOf(projectOf(repository, "apps/web", "apps/web/__tests__/clamp.test.ts", 1))
  same("projectOf rejects when the helper times out", slow, "vitest helper project-of failed: timed out")

  const messages = []
  const run = (tests, name, options) => runCoverage({ checkout: repository, workspace: "apps/web", project: "jsdom", tests, coverageDirectory: join(root, name), log: (line) => messages.push(line), ...options })
  const covered = await run(["apps/web/__tests__/clamp.test.ts", "apps/web/__tests__/hidden.test.ts"], "coverage-pass")
  same("runCoverage reports the covered lines of a shared file and of a file in the workspace coverage.exclude",
    ["packages/shared/src/clamp.ts", "apps/web/lib/hidden.ts"].map((file) => covered?.get(file)?.has(2)), [true, true])
  same("runCoverage reports no covered line for a source that no test loads", [...(covered?.get("apps/web/lib/orphan.ts") ?? [])], [])
  const alone = await run(["apps/web/__tests__/clamp.test.ts"], "coverage-alone")
  same("runCoverage runs only the given test files, not the whole project", [alone?.get("apps/web/lib/hidden.ts")?.has(2), alone?.get("packages/shared/src/clamp.ts")?.has(2)], [false, true])
  T("runCoverage returns null and logs the timeout when the run exceeds its time", await run(["apps/web/__tests__/clamp.test.ts"], "coverage-slow", { timeoutMs: 1 }) === null && messages.at(-1)?.startsWith("vitest failed (timed out)"), messages.join("\n"))
  T("runCoverage returns null and names a project that the workspace config does not have", await run(["apps/web/__tests__/clamp.test.ts"], "coverage-nope", { project: "nope" }) === null && messages.at(-1)?.includes("The workspace config has no project named nope"), messages.join("\n"))
  writeFileSync(join(workspace, "__tests__/hidden.test.ts"), "it('fails', () => { expect(1).toBe(2) })\n")
  T("runCoverage returns null and logs the output when the run fails", await run(["apps/web/__tests__/hidden.test.ts"], "coverage-fail") === null && messages.some((line) => line.startsWith("vitest failed (exit 1)")), messages.join("\n"))
  T("a run leaves no generated config", !existsSync(join(workspace, GENERATED_CONFIG)))
}

export const cases = async () => { pureCases(); repoCases(stageRepository()); await vitestCases() }
