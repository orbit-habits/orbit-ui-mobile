#!/usr/bin/env node
/**
 * The check of one change before its push: type check, lint and the tests that the change reaches, all at the same time.
 * It reads the three checkouts of the run folder, and it skips a checkout with no change.
 */
import { spawn, spawnSync } from "node:child_process"
import { existsSync, rmSync } from "node:fs"
import { basename, dirname, join, relative, resolve } from "node:path"
import { fileURLToPath } from "node:url"

const ui = resolve(dirname(fileURLToPath(import.meta.url)), "..")
const CODE = /\.[cm]?[jt]sx?$/
/** The files that change the result of the type check with no change of the code: the compiler, the types of a package and the settings. */
const TYPE_SETUP = /(^|\/)(package(-lock)?|tsconfig[^/]*)\.json$/
const WORKSPACES = ["apps/web", "apps/mobile", "apps/desktop", "packages/shared"]

export function changedPaths(cwd) {
  const git = (...args) => spawnSync("git", args, { cwd, encoding: "utf8" }).stdout.split("\n").filter(Boolean)
  return [...new Set([...git("diff", "--name-only", "--diff-filter=d", "origin/main...HEAD"), ...git("diff", "--name-only", "--diff-filter=d", "HEAD"), ...git("ls-files", "--others", "--exclude-standard")])]
}

/**
 * Metro writes these two ignored files when the phone app runs, and they turn on the typed routes, which CI never sees.
 * The type check runs without them, as CI does. https://docs.expo.dev/router/reference/typed-routes/
 */
const METRO_TYPES = ["apps/mobile/expo-env.d.ts", "apps/mobile/.expo/types/router.d.ts"]

export function removeMetroTypes(root) {
  const removed = METRO_TYPES.filter((path) => existsSync(join(root, path)) && spawnSync("git", ["check-ignore", "-q", path], { cwd: root }).status === 0)
  for (const path of removed) rmSync(join(root, path))
  return removed
}

/** The fast API suites run whole. The slow database suite runs only the test classes that carry the name of a changed file, and CI runs all of it. */
const API_CHECK = `set -e
dotnet build --nologo -v q
python3 .github/scripts/openapi_artifacts.py freshness
status=0
for name in Domain Application Analyzers; do dotnet test "tests/Orbit.$name.Tests" --no-build --nologo -v q & done
dotnet test tests/Orbit.Infrastructure.Tests --no-build --nologo -v q --filter "$1" || status=1
for job in $(jobs -p); do wait "$job" || status=1; done
exit $status`

export const relatedTests = (paths) =>
  [...new Set(paths.filter((path) => path.endsWith(".cs")).map((path) => basename(path).split(".")[0].replace(/Tests?$/, "")))].map((name) => `FullyQualifiedName~${name}`).join("|") || "FullyQualifiedName~Guards"

/**
 * The web tests that import a changed file by name, and the changed tests. All the tests that open a browser need ten machines, so they run on `main`,
 * and a pull request runs the ones that look at the changed component itself.
 */
export function browserTestsOf(paths, root) {
  const isTest = (path) => /^apps\/web\/__tests__\/.*\.test\.tsx?$/.test(path)
  const imports = paths.filter((path) => path.startsWith("apps/web/") && !path.startsWith("apps/web/__tests__/") && CODE.test(path))
    .flatMap((path) => ["-e", `'@/${relative("apps/web", path).replace(CODE, "").replace(/\/index$/, "")}'`])
  const found = imports.length === 0 ? "" : (spawnSync("git", ["grep", "-l", "-F", ...imports, "--", "apps/web/__tests__"], { cwd: root, encoding: "utf8" }).stdout ?? "")
  return [...new Set([...paths, ...found.split("\n")].filter(isTest))].map((path) => relative("apps/web", path))
}

/** The paths that the tests of `.github/scripts/` read or run. */
const GITHUB_SCRIPT_INPUTS = /^(?:\.github\/|apps\/web\/vitest\.config\.ts$|apps\/web\/vitest\/|apps\/web\/__tests__\/(?:harness\/stall-diagnostics\.test\.ts$|perf\/|hook-extraction-footprint\.test\.ts$)|tools\/__tests__\/(?:fixtures\/gate-github-responses|render-release-fixture)\.json$)/

/** The commands for the changed paths of each checkout. */
export function commandsOf({ ui: uiPaths = [], api: apiPaths = [], landing: landingPaths = [] }, roots, browserTests = browserTestsOf(uiPaths, roots.ui)) {
  const commands = []
  const bin = (name) => join(roots.ui, "node_modules", ".bin", name)
  const code = uiPaths.filter((path) => CODE.test(path))
  if (code.length > 0 || uiPaths.some((path) => TYPE_SETUP.test(path))) commands.push({ name: "types", cwd: roots.ui, program: bin("turbo"), args: ["run", "type-check"] })
  for (const workspace of WORKSPACES) {
    const files = code.filter((path) => path.startsWith(`${workspace}/`)).map((path) => relative(workspace, path))
    if (files.length > 0) commands.push({ name: `lint ${workspace}`, cwd: join(roots.ui, workspace), program: bin("eslint"), args: ["--", ...files] })
  }
  const shared = code.some((path) => path.startsWith("packages/shared/"))
  // WHY: the cross-app project of apps/web reads files of apps/mobile and apps/desktop, so a change there reaches it. https://github.com/orbit-habits/orbit-tickets/issues/3054
  const readsOtherApps = (workspace) => workspace === "apps/web" && code.some((path) => /^apps\/(?:mobile|desktop)\//.test(path))
  for (const workspace of ["apps/web", "apps/mobile", "packages/shared"]) {
    if (!shared && !readsOtherApps(workspace) && !code.some((path) => path.startsWith(`${workspace}/`))) continue
    const project = workspace === "apps/web" ? ["--project=jsdom", "--project=cross-app"] : []
    commands.push({ name: `tests ${workspace}`, cwd: join(roots.ui, workspace), program: bin("vitest"), args: ["run", "--changed", "origin/main", "--passWithNoTests", ...project] })
  }
  if (browserTests.length > 0) commands.push({ name: "browser tests apps/web", cwd: join(roots.ui, "apps/web"), program: bin("vitest"), args: ["run", "--project=chromium", "--passWithNoTests", ...browserTests] })
  if (uiPaths.length > 0) commands.push({ name: "product rules", cwd: roots.ui, program: "node", args: ["tools/guards.mjs"] })
  // WHY: the guard tests of tools/ start Chromium, so a part of ci.yml with Chromium runs them. https://github.com/orbit-habits/orbit-tickets/issues/3064
  if (uiPaths.some((path) => path.startsWith("tools/"))) commands.push({ name: "tools", cwd: roots.ui, program: "node", args: ["--test", "tools/*.test.mjs"] })
  // WHY: these tests read the workflows, the actions, the Vitest harness of apps/web and two fixtures of tools/, and guards.yml runs them only after the merge. https://github.com/orbit-habits/orbit-tickets/issues/3068
  if (uiPaths.some((path) => GITHUB_SCRIPT_INPUTS.test(path))) commands.push({ name: "github scripts", cwd: roots.ui, program: "node", args: ["--test", ".github/scripts/*.test.mjs"] })
  // The tests of factory/ also compare the flow machines of ci.yml with the Playwright config, so a change of one of them runs the tests.
  if (uiPaths.some((path) => path.startsWith("factory/") || [".github/workflows/ci.yml", "apps/web/playwright.flows.config.ts"].includes(path))) commands.push({ name: "factory", cwd: roots.ui, program: "node", args: ["--test", "factory/*.test.mjs"] })
  if (apiPaths.some((path) => /\.(cs|csproj|props|targets)$/.test(path))) commands.push({ name: "api", cwd: roots.api, program: "bash", args: ["-c", API_CHECK, "api", relatedTests(apiPaths)] })
  if (landingPaths.length > 0) commands.push({ name: "landing", cwd: roots.landing, program: "sh", args: ["-c", "npm ci --no-audit --fund=false && npm run build"] })
  return commands
}

/**
 * One part of the check, for one CI machine: the commands whose name starts with one of the names of `only`, and one shard of each test run.
 * A CI machine has 2 cores, so one machine for all the parts runs over its time limit. https://vitest.dev/guide/improving-performance#sharding
 */
export function partOf(commands, { only, shard } = {}) {
  return commands
    .filter(({ name }) => !only || only.split(",").some((start) => name.startsWith(start)))
    .map((command) => (shard && /^(browser )?tests /.test(command.name) ? { ...command, args: [...command.args, `--shard=${shard}`] } : command))
}

const report = (result) => {
  const { name, ok, seconds, output } = result
  console.log(ok ? `ok   ${name} (${seconds} s)` : `FAIL ${name} (${seconds} s)\n${output.slice(-5000)}`)
  return result
}

const runOne = ({ name, cwd, program, args }) =>
  new Promise((done) => {
    const started = Date.now()
    let output = ""
    const child = spawn(program, args, { cwd, env: { ...process.env, CI: "1", FORCE_COLOR: "0" } })
    const keep = (chunk) => {
      output = (output + chunk).slice(-200_000)
    }
    child.stdout.on("data", keep)
    child.stderr.on("data", keep)
    child.on("error", (error) => done({ name, ok: false, seconds: 0, output: error.message }))
    child.on("close", (code) => done({ name, ok: code === 0, seconds: Math.round((Date.now() - started) / 1000), output }))
  })

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const roots = { ui, api: resolve(process.env.ORBIT_API ?? join(ui, "..", "api")), landing: join(ui, "..", "landing") }
  const paths = Object.fromEntries(Object.entries(roots).map(([name, root]) => [name, existsSync(root) ? changedPaths(root) : []]))
  const option = (flag) => (process.argv.includes(flag) ? process.argv[process.argv.indexOf(flag) + 1] : undefined)
  const only = option("--only")
  const commands = partOf(commandsOf(paths, roots), { only, shard: option("--shard") })
  if (commands.some(({ name }) => name === "types")) removeMetroTypes(ui)
  const results = await Promise.all(commands.map((command) => runOne(command).then(report)))
  process.exit(results.every(({ ok }) => ok) ? 0 : 1)
}
