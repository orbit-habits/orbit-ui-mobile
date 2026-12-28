#!/usr/bin/env node
/**
 * The proof of one change. Each flow that the change adds or edits must pass on the new code and fail on the old code.
 * A flow that also passes on the old code proves nothing, so the change goes back to its agent.
 */
import { spawnSync } from "node:child_process"
import { existsSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs"
import { tmpdir } from "node:os"
import { dirname, join, resolve } from "node:path"
import { fileURLToPath } from "node:url"
import { phoneFlowTags } from "./app.mjs"
import { exec, savePass } from "./shared.mjs"

const here = dirname(fileURLToPath(import.meta.url))
const ui = resolve(here, "..")
const api = resolve(process.env.ORBIT_API ?? join(ui, "..", "api"))
const APP_CODE = { ui: /^(apps\/(web|mobile)|packages\/shared\/src)\/(?!.*(__tests__|e2e|test-|\.test\.|\.spec\.|eslint|vitest|playwright))/, api: /^src\// }

const changedPaths = (cwd) => spawnSync("git", ["diff", "--name-only", "--diff-filter=d", "origin/main...HEAD"], { cwd, encoding: "utf8" }).stdout.split("\n").filter(Boolean)

/**
 * The staged, unstaged and new files of each checkout. The old-code run switches each checkout away and back with `--discard-changes`,
 * which deletes them, so the proof runs only on committed work.
 */
function uncommittedOf(checkouts) {
  return checkouts.flatMap(({ name, cwd }) => {
    const status = spawnSync("git", ["status", "--porcelain"], { cwd, encoding: "utf8" })
    if (status.status !== 0) throw new Error(`git status in ${name}: ${status.stderr}`)
    const files = status.stdout.split("\n").filter(Boolean)
    return files.length > 0 ? [{ name, files }] : []
  })
}

/** The flows of a change, by the way that each one runs. `read` gives the text of an API file, because only its tests tell a test file from a helper. */
export function flowsOf({ ui: uiPaths = [], api: apiPaths = [] }, read = () => "") {
  return {
    web: uiPaths.filter((path) => /^apps\/web\/e2e\/flows\/.*\.spec\.ts$/.test(path)),
    phone: uiPaths.filter((path) => /^\.maestro\/flows\/[^/]+\.yaml$/.test(path)),
    api: apiPaths.filter((path) => /^tests\/.*\.cs$/.test(path) && testFilter(read(path)) !== null),
  }
}

const testClasses = (source) => [...new Set([...source.matchAll(/\bclass\s+([A-Za-z_]\w*)/g)].map(([, name]) => name))]

/**
 * The `dotnet test` filter of the classes in one API test file, or null for a file with no test.
 * The name of a file does not name its class: `AiApprovalPathTests.Suggestions.cs` holds a part of `AiApprovalPathTests`.
 * A nested class has a `+` before its name in the full name of a test.
 */
export function testFilter(source) {
  if (!/\[(Fact|Theory)\b/.test(source)) return null
  return testClasses(source).flatMap((name) => [`FullyQualifiedName~.${name}.`, `FullyQualifiedName~+${name}.`]).join("|")
}

/**
 * The result of each API test file from the TRX report of one run. A file with no test that ran fails, because `dotnet test` exits 0 then.
 * https://learn.microsoft.com/en-us/dotnet/core/testing/unit-testing-platform-extensions-test-reports
 */
export function apiResults(report, files) {
  const classOf = new Map([...report.matchAll(/<UnitTest\s[^>]*\bid="([^"]+)"[\s\S]*?<TestMethod\s[^>]*\bclassName="([^"]+)"/g)].map(([, id, name]) => [id, name.split(/[.+]/)]))
  const runs = [...report.matchAll(/<UnitTestResult\s([^>]*?)(?:\/>|>([\s\S]*?)<\/UnitTestResult>)/g)].map(([, head, body = ""]) => {
    const value = (name) => new RegExp(`\\b${name}="([^"]*)"`).exec(head)?.[1]
    return { classes: classOf.get(value("testId")) ?? [], name: value("testName"), outcome: value("outcome"), message: /<Message>([\s\S]*?)<\/Message>/.exec(body)?.[1] ?? "" }
  })
  return files.map(({ file, classes }) => {
    const own = runs.filter((result) => result.outcome !== "NotExecuted" && classes.some((name) => result.classes.includes(name)))
    const failed = own.filter(({ outcome }) => outcome !== "Passed")
    const output = own.length === 0 ? `no test ran for ${classes.join(", ")}` : failed.map(({ name, message }) => `${name}\n${message}`).join("\n").slice(0, 5000)
    return { file, ok: own.length > 0 && failed.length === 0, output }
  })
}

/** Runs the API test files, with one build and one test run for each project, because the build is the slow part. */
async function apiTests(files) {
  const results = []
  for (const project of new Set(files.map(projectOf))) {
    const own = files.filter((file) => projectOf(file) === project).map((file) => {
      const source = readFileSync(join(api, file), "utf8")
      return { file, classes: testClasses(source), filter: testFilter(source) }
    })
    const build = await run("dotnet", ["build", "--nologo", "-v", "q", project], api)
    const folder = mkdtempSync(join(tmpdir(), "orbit-proof-"))
    const test = build.ok
      ? await run("dotnet", ["test", "--no-build", "--nologo", "-v", "q", "--filter", own.map(({ filter }) => filter).join("|"), "--logger", "trx;LogFileName=proof.trx", "--results-directory", folder, project], api)
      : build
    const report = join(folder, "proof.trx")
    results.push(...(existsSync(report) ? apiResults(readFileSync(report, "utf8"), own) : own.map(({ file }) => ({ file, ok: false, output: test.output }))))
    rmSync(folder, { recursive: true, force: true })
  }
  return results
}

/** The node tests of the scripts, the tools and the factory. They are the flows of a ticket with no screen. */
export const scriptTestsOf = (uiPaths = []) => uiPaths.filter((path) => /^(\.github\/scripts|tools|factory)\/.+\.test\.mjs$/.test(path))

/** A change to what a person uses needs a flow. A change to tools, text files or tests does not. */
export const needsFlow = ({ ui: uiPaths = [], api: apiPaths = [] }) => uiPaths.some((path) => APP_CODE.ui.test(path)) || apiPaths.some((path) => APP_CODE.api.test(path))

/**
 * What the old-code run covers. API test files alone leave the code of the API as it is, so the old code runs the same tests and cannot fail them:
 * a file with a fixture and an assertion would only get its fixed fixture back. Those tests pass on the new code, and the old-code run skips them.
 */
export function oldCodeOf(changed, flows) {
  const testsOnly = (changed.api ?? []).length > 0 && changed.api.every((path) => /^tests\//.test(path))
  return testsOnly ? { changed: { ...changed, api: [] }, flows: { ...flows, api: [] } } : { changed, flows }
}

/**
 * The phone flows, the web flows and their shared parts that go back to the old code with it. With no app code in the change, the change is in those files,
 * so the old-code run uses their old text, and keeps the new factory for the fixtures of the new flows: a flow or a part that the change fixes must fail there.
 */
export const oldFlowTextOf = (changed) => (needsFlow(changed) ? [] : (changed.ui ?? []).filter((path) => /^(\.maestro\/flows|apps\/web\/e2e)\//.test(path)))

/**
 * The results of the old code that refuse the proof: a flow that fails where it should pass, and a flow that passes where it should fail.
 * With app code, a tag regression-<platform> names the only phones where the old code fails. A change with no app code fixes flows that were stale on one phone
 * or on both, and their tags describe the app bug that each one guards, so each of its phone flows must fail on at least one phone.
 */
export function oldCodeVerdict(old, changed) {
  if (needsFlow(changed)) {
    return { regressions: old.filter(({ ok, passesOnOldCode }) => !ok && passesOnOldCode), empty: old.filter(({ ok, passesOnOldCode }) => ok && !passesOnOldCode) }
  }
  const phone = old.filter(({ flow }) => flow)
  const redSomewhere = new Set(phone.filter(({ ok }) => !ok).map(({ flow }) => flow))
  return { regressions: [], empty: [...old.filter(({ flow, ok }) => !flow && ok), ...phone.filter(({ flow }) => !redSomewhere.has(flow))] }
}

const git = (cwd, ...args) => {
  const result = spawnSync("git", args, { cwd, encoding: "utf8" })
  if (result.status !== 0) throw new Error(`git ${args.join(" ")}: ${result.stderr}`)
  return result.stdout.trim()
}

/** The branch of each checkout while the old code is in it. A proof that was killed there leaves this file. */
const OLD_CODE = join(resolve(ui, ".."), "old-code.json")

/** Puts each checkout back on its branch after a proof that was killed on the old code. */
export function backToBranches(file = OLD_CODE) {
  if (!existsSync(file)) return
  for (const { cwd, head } of JSON.parse(readFileSync(file, "utf8"))) git(cwd, "switch", "-q", "--discard-changes", head)
  rmSync(file, { force: true })
}

async function run(program, args, cwd) {
  const { failed = false, stdout, stderr } = await exec(program, args, { cwd, encoding: "utf8", maxBuffer: 1 << 28 }).catch((error) => ({ failed: true, stdout: error.stdout ?? "", stderr: error.stderr || error.message }))
  return { ok: !failed, output: `${stdout}\n${stderr}`.slice(-5000) }
}

const app = (...args) => run("node", [join(here, "app.mjs"), ...args], ui)

/** Runs independent device flows in parallel and gives flows that raise the API version floor exclusive access. */
async function runFlows({ web, phone, api: tests, scripts = [] }) {
  const platforms = ["android", "ios"]
  const phoneFlows = phone.map((file) => ({ file, tags: phoneFlowTags(join(ui, file)) }))
  const independent = phoneFlows.filter(({ tags }) => !tags.includes("minimum-version"))
  const minimumVersion = phoneFlows.filter(({ tags }) => tags.includes("minimum-version"))
  const line = async (files, work) => {
    const results = []
    for (const file of files) results.push(await work(file))
    return results
  }
  const runPhone = async (platform, { file, tags }) => {
    const regressions = tags.filter((tag) => ["regression-android", "regression-ios"].includes(tag))
    const passesOnOldCode = regressions.length > 0 && !regressions.includes(`regression-${platform}`)
    return { file: `${file} (${platform})`, flow: file, passesOnOldCode, ...(await app("flow", platform, join(ui, file))) }
  }
  const results = await Promise.all([
    line(web, async (file) => ({ file, ...(await app("flow", "web", join(ui, file))) })),
    ...platforms.map((platform) => line(independent, (flow) => runPhone(platform, flow))),
    apiTests(tests),
    line(scripts, async (file) => ({ file, ...(await run("node", ["--test", file], ui)) })),
  ])
  for (const platform of platforms) {
    results.push(await line(minimumVersion, (flow) => runPhone(platform, flow)))
  }
  return results.flat()
}

const projectOf = (file) => file.split("/").slice(0, 2).join("/")

async function start({ web, phone }) {
  const parts = [...(web.length > 0 ? ["web"] : []), ...(phone.length > 0 ? ["android", "ios"] : [])]
  if (parts.length === 0) return
  const up = await app("up", ...parts)
  if (!up.ok) throw new Error(`the app does not start:\n${up.output}`)
}

/** Puts the old code in the checkouts with the new flows on top, runs `work`, and puts the change back. */
async function onOldCode(flows, changed, work) {
  const checkouts = [
    { name: "ui", cwd: ui, keep: [...(needsFlow(changed) || oldFlowTextOf(changed).length > 0 ? ["factory"] : []), "apps/web/e2e", "apps/web/playwright.flows.config.ts", ".maestro", ...(flows.scripts ?? [])] },
    { name: "api", cwd: api, keep: flows.api },
  ].filter(({ name }) => changed[name]?.length > 0)
  const heads = checkouts.map(({ cwd }) => git(cwd, "symbolic-ref", "--short", "HEAD"))
  if (changed.api?.length > 0) await app("stop", "api")
  writeFileSync(OLD_CODE, JSON.stringify(checkouts.map(({ cwd }, index) => ({ cwd, head: heads[index] }))))
  try {
    checkouts.forEach(({ name, cwd, keep }, index) => {
      git(cwd, "switch", "-q", "--detach", git(cwd, "merge-base", "origin/main", "HEAD"))
      const kept = keep.filter((path) => spawnSync("git", ["cat-file", "-e", `${heads[index]}:${path}`], { cwd }).status === 0)
      if (kept.length > 0) git(cwd, "checkout", "-q", heads[index], "--", ...kept)
      const oldText = name === "ui" ? oldFlowTextOf(changed).filter((path) => spawnSync("git", ["cat-file", "-e", `HEAD:${path}`], { cwd }).status === 0) : []
      if (oldText.length > 0) git(cwd, "checkout", "-q", "HEAD", "--", ...oldText)
    })
    return await work()
  } finally {
    if (changed.api?.length > 0) await app("stop", "api")
    backToBranches()
  }
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const folder = resolve(ui, "..")
  backToBranches()
  const dirty = uncommittedOf([{ name: "ui", cwd: ui }, { name: "api", cwd: api }])
  for (const { name, files } of dirty) console.log(`DIRTY: ${name} has changes that are not committed:\n${files.join("\n")}`)
  if (dirty.length > 0) {
    console.log("Commit them, then run the proof again. The proof puts the old code in each checkout and back, and that deletes uncommitted work.")
    process.exit(1)
  }
  const changed = { ui: changedPaths(ui), api: changedPaths(api) }
  const flows = flowsOf(changed, (path) => readFileSync(join(api, path), "utf8"))
  const count = flows.web.length + flows.phone.length + flows.api.length
  // An already-works close (ORBIT_PROOF_WORKS=1) adds only flows, so they pass on both revisions: each must pass on this code.
  if (process.env.ORBIT_PROOF_WORKS === "1") {
    const scripts = scriptTestsOf(changed.ui)
    if (count + scripts.length === 0) {
      console.log("NO FLOW: an already-works close needs the flow of the ticket that passes on this code. Write it, commit it, and run `ORBIT_PROOF_WORKS=1 node ui/factory/proof.mjs`.")
      process.exit(1)
    }
    await start(flows)
    const results = [...(await runFlows(flows)), ...(await Promise.all(scripts.map(async (file) => ({ file, ...(await run("node", ["--test", file], ui)) }))))]
    const broken = results.filter(({ ok }) => !ok)
    for (const { file, output } of broken) console.log(`FAIL ${file} fails on this code, so the ticket does not work yet:\n${output}`)
    if (broken.length === 0) {
      savePass(folder, "proof")
      console.log(`ok   ${results.length} flows show that the ticket already works`)
    }
    process.exit(broken.length === 0 ? 0 : 1)
  }
  flows.scripts = scriptTestsOf(changed.ui)
  if (count + flows.scripts.length === 0) {
    console.log(needsFlow(changed) ? "NO FLOW: the change has no flow test." : "ok   the change needs no flow")
    if (!needsFlow(changed)) savePass(folder, "proof")
    process.exit(needsFlow(changed) ? 1 : 0)
  }
  await start(flows)
  const broken = (await runFlows(flows)).filter(({ ok }) => !ok)
  for (const { file, output } of broken) console.log(`FAIL ${file} fails on the new code:\n${output}`)
  if (broken.length > 0) process.exit(1)
  const before = oldCodeOf(changed, flows)
  const old = await onOldCode(before.flows, before.changed, async () => {
    await start(before.flows)
    return await runFlows(before.flows)
  })
  // An API test file can hold old tests too, and a build error on the old code also counts as a failure.
  const { regressions, empty } = oldCodeVerdict(old, before.changed)
  for (const { file, output } of regressions) console.log(`FAIL ${file} fails on the old code but should pass on both revisions:\n${output}`)
  for (const { file } of empty) console.log(`FAIL ${file} also passes on the old code, so it does not prove the change. Make it check what was wrong or missing before.`)
  const passed = empty.length === 0 && regressions.length === 0
  if (passed) {
    savePass(folder, "proof")
    console.log(`ok   ${count + flows.scripts.length} flows prove the change and pass on the new code`)
  }
  process.exit(passed ? 0 : 1)
}
