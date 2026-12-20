#!/usr/bin/env node
/**
 * The check of one change before its push: type check, lint and the tests that the change reaches, all at the same time.
 * It reads the three checkouts of the run folder, and it skips a checkout with no change.
 */
import { spawn, spawnSync } from "node:child_process"
import { existsSync, rmSync } from "node:fs"
import { basename, dirname, join, relative, resolve } from "node:path"
import { fileURLToPath } from "node:url"
import { inTurn, savePass } from "./shared.mjs"

const ui = resolve(dirname(fileURLToPath(import.meta.url)), "..")
const CODE = /\.[cm]?[jt]sx?$/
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

/** The commands for the changed paths of each checkout. */
export function commandsOf({ ui: uiPaths = [], api: apiPaths = [], landing: landingPaths = [] }, roots) {
  const commands = []
  const bin = (name) => join(roots.ui, "node_modules", ".bin", name)
  const code = uiPaths.filter((path) => CODE.test(path))
  if (code.length > 0) commands.push({ name: "types", cwd: roots.ui, program: bin("turbo"), args: ["run", "type-check"] })
  for (const workspace of WORKSPACES) {
    const files = code.filter((path) => path.startsWith(`${workspace}/`)).map((path) => relative(workspace, path))
    if (files.length > 0) commands.push({ name: `lint ${workspace}`, cwd: join(roots.ui, workspace), program: bin("eslint"), args: ["--", ...files] })
  }
  const shared = code.some((path) => path.startsWith("packages/shared/"))
  for (const workspace of ["apps/web", "apps/mobile", "packages/shared"]) {
    if (!shared && !code.some((path) => path.startsWith(`${workspace}/`))) continue
    const project = workspace === "apps/web" ? ["--project=jsdom"] : []
    commands.push({ name: `tests ${workspace}`, cwd: join(roots.ui, workspace), program: bin("vitest"), args: ["run", "--changed", "origin/main", "--passWithNoTests", ...project] })
  }
  if (uiPaths.length > 0) commands.push({ name: "product rules", cwd: roots.ui, program: "node", args: ["tools/guards.mjs"] })
  if (uiPaths.some((path) => path.startsWith("factory/"))) commands.push({ name: "factory", cwd: roots.ui, program: "node", args: ["--test", "factory/*.test.mjs"] })
  if (apiPaths.some((path) => /\.(cs|csproj|props|targets)$/.test(path))) commands.push({ name: "api", cwd: roots.api, program: "bash", args: ["-c", API_CHECK, "api", relatedTests(apiPaths)] })
  if (landingPaths.length > 0) commands.push({ name: "landing", cwd: roots.landing, program: "sh", args: ["-c", "npm ci --no-audit --fund=false && npm run build"] })
  return commands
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
  const commands = commandsOf(paths, roots)
  const results = await inTurn(() => {
    if (commands.some(({ name }) => name === "types")) removeMetroTypes(ui)
    return Promise.all(commands.map(runOne))
  })
  for (const { name, ok, seconds, output } of results) console.log(ok ? `ok   ${name} (${seconds} s)` : `FAIL ${name} (${seconds} s)\n${output.slice(-5000)}`)
  const passed = results.every(({ ok }) => ok)
  if (passed) savePass(resolve(ui, ".."), "check")
  process.exit(passed ? 0 : 1)
}
