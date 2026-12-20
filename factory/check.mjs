#!/usr/bin/env node
/**
 * The check of one change before its push: type check, lint and the tests that the change reaches, all at the same time.
 * It reads the three checkouts of the run folder, and it skips a checkout with no change.
 */
import { spawn, spawnSync } from "node:child_process"
import { existsSync } from "node:fs"
import { dirname, join, relative, resolve } from "node:path"
import { fileURLToPath } from "node:url"

const ui = resolve(dirname(fileURLToPath(import.meta.url)), "..")
const CODE = /\.[cm]?[jt]sx?$/
const WORKSPACES = ["apps/web", "apps/mobile", "apps/desktop", "packages/shared"]

export function changedPaths(cwd) {
  const git = (...args) => spawnSync("git", args, { cwd, encoding: "utf8" }).stdout.split("\n").filter(Boolean)
  return [...new Set([...git("diff", "--name-only", "--diff-filter=d", "origin/main...HEAD"), ...git("diff", "--name-only", "--diff-filter=d", "HEAD"), ...git("ls-files", "--others", "--exclude-standard")])]
}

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
  if (apiPaths.some((path) => /\.(cs|csproj|props|targets)$/.test(path))) commands.push({ name: "api", cwd: roots.api, program: "dotnet", args: ["test", "--nologo", "-v", "q"] })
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
  const results = await Promise.all(commandsOf(paths, roots).map(runOne))
  for (const { name, ok, seconds, output } of results) console.log(ok ? `ok   ${name} (${seconds} s)` : `FAIL ${name} (${seconds} s)\n${output.slice(-5000)}`)
  process.exit(results.every(({ ok }) => ok) ? 0 : 1)
}
