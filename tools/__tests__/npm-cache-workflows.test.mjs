import assert from "node:assert/strict"
import { spawnSync } from "node:child_process"
import { chmodSync, existsSync, mkdtempSync, readFileSync, readdirSync, rmSync, writeFileSync } from "node:fs"
import { tmpdir } from "node:os"
import { dirname, join, posix, resolve } from "node:path"
import { fileURLToPath } from "node:url"
import test from "node:test"
import yaml from "js-yaml"

const root = resolve(dirname(fileURLToPath(import.meta.url)), "../..")
const workflowsDirectory = join(root, ".github/workflows")
const workflows = readdirSync(workflowsDirectory)
  .filter((file) => /\.ya?ml$/.test(file))
  .map((file) => [file, yaml.load(readFileSync(join(workflowsDirectory, file), "utf8"))])

const actionsDirectory = join(root, ".github/actions")
const localActions = new Map(readdirSync(actionsDirectory).map((action) =>
  [`./.github/actions/${action}`, yaml.load(readFileSync(join(actionsDirectory, action, "action.yml"), "utf8"))]))
const documents = [
  ...workflows.map(([file, workflow]) => [`.github/workflows/${file}`, workflow]),
  ...[...localActions].map(([path, action]) => [`${path.slice(2)}/action.yml`, action]),
]

test("no job saves an npm cache outside main", () => {
  for (const [where, document] of documents) {
    const jobs = document.jobs ?? { action: document.runs }
    for (const [jobId, job] of Object.entries(jobs)) {
      for (const step of job.steps ?? []) {
        const uses = step.uses ?? ""
        if (uses.startsWith("actions/setup-node@")) {
          assert.equal(step.with?.["package-manager-cache"], false, `${where}: ${jobId}: setup-node must disable package-manager-cache`)
          assert.equal(step.with?.cache, undefined, `${where}: ${jobId}: setup-node must not cache`)
        }
        if (/^actions\/cache(?:\/save)?@/.test(uses) && /npm-|npm-cache\.outputs|_cacache/.test(`${step.with?.key ?? ""} ${step.with?.path ?? ""}`)) {
          const condition = `${job.if ?? ""} ${step.if ?? ""}`
          const mainOnlyPush = Array.isArray(document.on?.push?.branches) && document.on.push.branches.length === 1 && document.on.push.branches[0] === "main"
          assert.ok(condition.includes("github.ref == 'refs/heads/main'") || (mainOnlyPush && condition.includes("github.event_name != 'pull_request'")), `${where}: ${jobId}: npm cache save must stay on main`)
        }
      }
    }
  }
})

// On a runner, npx, npm exec and npm init install a package that the tree lacks with no prompt (npm 11.19.0,
// node_modules/libnpmexec/lib/index.js: noTTY() || ciInfo.isCI), and pnpm dlx, yarn dlx and bunx download a package by design.
// That install resolves version ranges at run time, so a new upstream publish can fail an unrelated pull request. So no text of a
// workflow or a local action, quoted or not, names one of these runners. A step runs an installed binary by its path, or an npm script.
const RUNNER_WORD = /(?<![\w-])(?:npx|pnpx|bunx|pnpm|yarn|bun|corepack)(?![\w-])/g
// The npm commands that run no package by name. An option before the command word, as in npm --yes exec, also fails.
const NPM_COMMANDS = new Set(["ci", "run", "test", "cache", "config", "ls", "view", "version"])
const NPM_WORD = /(?<![\w.-])npm(?![\w/-])\s*(\S*)/g
// The one reviewed install: the npm version that package.json pins, and npm bundles its own dependencies.
const REVIEWED_NPM_INSTALL = `npm install --global "$(node -p "require('./package.json').packageManager")" --no-audit --no-fund`

const textsOf = (value) => typeof value === "string" ? [value]
  : Array.isArray(value) ? value.flatMap(textsOf)
  : value && typeof value === "object" ? Object.entries(value).flatMap(([key, entry]) => [key, ...textsOf(entry)])
  : []

function runnerFindings(where, document) {
  return textsOf(document).map((text) => text.replaceAll(REVIEWED_NPM_INSTALL, "")).flatMap((text) => [
    ...[...text.matchAll(RUNNER_WORD)].map((match) => `${where}: ${match[0]} can install a package at run time`),
    ...[...text.matchAll(NPM_WORD)].filter((match) => !NPM_COMMANDS.has(match[1]))
      .map((match) => `${where}: npm ${match[1]} is not an npm command that runs no package by name`),
  ])
}

test("no workflow or local action text names a command that installs a package at run time", () => {
  assert.ok(documents.length > workflows.length, "the scan reads the local actions")
  assert.deepEqual(documents.flatMap(([where, document]) => runnerFindings(where, document)), [])
})

test("the runner ban fails each form that installs a package at run time", () => {
  const findingsOf = (step) => runnerFindings("probe.yml", { jobs: { probe: { steps: [step] } } }).join("\n")
  for (const [step, reason] of [
    [{ run: "npx -y turbo run type-check" }, /npx can install/],
    [{ run: "npm exec -- react-doctor@0.7.6 ." }, /npm exec is not/],
    [{ run: "npm --yes exec -- react-doctor@0.7.6 ." }, /npm --yes is not/],
    [{ run: "pnpm dlx turbo@2.11.10 run type-check" }, /pnpm can install/],
    [{ env: { RUNNER: "bunx" }, run: "$RUNNER turbo" }, /bunx can install/],
  ]) assert.match(findingsOf(step), reason)
  assert.equal(findingsOf({ run: `${REVIEWED_NPM_INSTALL}\n./node_modules/.bin/turbo run type-check` }), "")
})

// A line that runs an install from the npm registry: a run line of a workflow or a local action, or a RUN line of the Dockerfile.
const INSTALL_LINE = /^(?!#).*(?<![\w.-])npm (?:ci|install)(?![\w-])/

function installLines() {
  const fromSteps = documents.flatMap(([where, document]) => Object.values(document.jobs ?? { action: document.runs })
    .flatMap((job) => job.steps ?? [])
    .flatMap((step) => String(step.run ?? "").split("\n").map((line) => [where, line.trim()])))
  const fromDockerfile = readFileSync(join(root, "Dockerfile"), "utf8").split("\n")
    .filter((line) => line.startsWith("RUN ")).map((line) => ["Dockerfile", line.slice("RUN ".length)])
  return [...fromSteps, ...fromDockerfile].filter(([, line]) => INSTALL_LINE.test(line))
}

// Runs one install line as a step does, against a stand-in npm whose first calls fail with the error of a measured failed run.
function runInstall(line, failedCalls) {
  const directory = mkdtempSync(join(tmpdir(), "npm-install-"))
  try {
    const calls = join(directory, "calls.txt")
    writeFileSync(join(directory, "npm"), `#!/usr/bin/env bash
echo "$*" >> "${calls}"
if [ "$(wc -l < "${calls}")" -le ${failedCalls} ]; then echo "npm error code ERR_SSL_CIPHER_OPERATION_FAILED" >&2; exit 1; fi
`)
    chmodSync(join(directory, "npm"), 0o755)
    const result = spawnSync("bash", ["-e", "-c", line], {
      cwd: root,
      encoding: "utf8",
      env: { PATH: `${directory}:${process.env.PATH}`, RUNNER_TEMP: directory },
    })
    return { status: result.status, calls: existsSync(calls) ? readFileSync(calls, "utf8").trim().split("\n") : [] }
  } finally {
    rmSync(directory, { recursive: true, force: true })
  }
}

// npm 11.19.0 retries only the socket and timeout codes of RETRY_ERRORS in node_modules/make-fetch-happen/lib/remote.js, so one
// TLS fault in a download ends the install with ERR_SSL_CIPHER_OPERATION_FAILED.
test("every install from the npm registry passes after one failed attempt and fails after two", () => {
  const lines = installLines()
  assert.ok(lines.length >= 28,"the scan reads the installs of the workflows, the local actions and the Dockerfile")
  for (const [where, line] of lines) {
    const once = runInstall(line, 1)
    assert.equal(once.status, 0, `${where}: one failed attempt fails the step: ${line}`)
    assert.equal(once.calls.length, 2, `${where}: ${line}`)
    assert.equal(once.calls[1], once.calls[0], `${where}: the second attempt runs the same install`)
    const always = runInstall(line, 2)
    assert.notEqual(always.status, 0, `${where}: a fault that stays must fail the step: ${line}`)
    assert.equal(always.calls.length, 2, `${where}: ${line}`)
  }
})

// A step of a local composite action runs in the job that uses it, at the place of its call.
function expandedSteps(steps, where) {
  return (steps ?? []).flatMap((step, index) => {
    const name = `${where}: ${step.name ?? step.id ?? step.uses ?? index}`
    const action = localActions.get(step.uses)
    return action ? expandedSteps(action.runs?.steps, `${name} (${step.uses})`) : [[name, step]]
  })
}

// npm links the binaries of the package at <directory>/node_modules/<name> into <directory>/node_modules/.bin.
const binariesOfLockfile = new Map()
function lockedBinaryPaths(tree) {
  if (!binariesOfLockfile.has(tree)) {
    const packages = JSON.parse(readFileSync(join(root, tree, "package-lock.json"), "utf8")).packages
    binariesOfLockfile.set(tree, new Set(Object.entries(packages).flatMap(([path, entry]) => Object.keys(entry.bin ?? {})
      .map((name) => path.replace(/node_modules\/(?:@[^/]+\/)?[^/]+$/, `node_modules/.bin/${name}`)))))
  }
  return binariesOfLockfile.get(tree)
}
const BINARY_PATH = /(?<![^\s"'(=`])([^\s"'(=`]*)node_modules\/\.bin\/([^\s"'/;)&|`]+)/g
const directory = (...parts) => posix.normalize(posix.join(...parts.filter(Boolean))).replace(/^\.$|\/$/g, "")
const insideOf = (tree, path) => tree === "" || path === tree || path.startsWith(`${tree}/`)

// Lists each binary path of a run step that no lockfile of its tree links. A release workflow runs rarely, so a wrong path fails
// here, not in a release. The tree of a path is its nearest directory that holds a package-lock.json, and a checkout of this
// repository at a path is a copy of the root. A tree in the runner temp directory is written at run time, so it has no lockfile here.
function binaryPathFindings(file, workflow) {
  const findings = []
  const binaries = []
  for (const [jobId, job] of Object.entries(workflow.jobs ?? {})) {
    const jobDirectory = job.defaults?.run?.["working-directory"] ?? workflow.defaults?.run?.["working-directory"]
    const checkouts = []
    for (const [where, step] of expandedSteps(job.steps, `${file}: ${jobId}`)) {
      if (step.uses?.startsWith("actions/checkout@") && step.with?.path && !step.with.repository) checkouts.push(directory(step.with.path))
      if (typeof step.run !== "string") continue
      for (const match of step.run.matchAll(BINARY_PATH)) {
        const [path, prefix, name] = match
        if (/^(?:\$RUNNER_TEMP|\$\{\{ runner\.temp \}\})\//.test(prefix)) continue
        binaries.push(path)
        const line = step.run.slice(step.run.lastIndexOf("\n", match.index) + 1, match.index)
        const changedDirectory = /\bcd\s+(\S+)\s*&&\s*$/.exec(line)?.[1]
        let base = directory(step["working-directory"] ?? jobDirectory, changedDirectory, prefix)
        const checkout = checkouts.find((candidate) => insideOf(candidate, base))
        if (checkout) base = posix.relative(checkout, base)
        if (prefix.includes("$") || base.startsWith("..")) {
          findings.push(`${where}: ${path} is outside the repository tree`)
          continue
        }
        const tree = [base, ...base.split("/").map((_, index, parts) => parts.slice(0, parts.length - index - 1).join("/"))]
          .find((candidate) => existsSync(join(root, candidate, "package-lock.json")))
        const linked = posix.join(posix.relative(tree, base), "node_modules/.bin", name)
        if (!lockedBinaryPaths(tree).has(linked)) findings.push(`${where}: ${path} is not a binary that ${posix.join(tree, "package-lock.json")} links`)
      }
    }
  }
  return { findings, binaries }
}

test("each binary path of a workflow or local action is a binary that the lockfile of its tree links", () => {
  const results = workflows.map(([file, workflow]) => binaryPathFindings(file, workflow))
  assert.ok(results.flatMap((result) => result.binaries).length >= 25, "the scan reads the binary paths of the workflows")
  assert.deepEqual(results.flatMap((result) => result.findings), [])
})

test("the binary path rule resolves the working directory, a cd, a checkout and a nested binary", () => {
  const findingsOf = (steps) => binaryPathFindings("probe.yml", { jobs: { probe: { steps } } }).findings
  assert.deepEqual(findingsOf([{ "working-directory": "apps/mobile", run: "../../node_modules/.bin/expo prebuild" }, { run: '(cd apps/web && node_modules/.bin/eslint -- "${web[@]}")' }]), [])
  assert.match(findingsOf([{ "working-directory": "apps/mobile", run: "./node_modules/.bin/expo prebuild" }]).join("\n"), /is not a binary that package-lock\.json links/)
  assert.match(findingsOf([{ run: "tools/react-doctor-gate/node_modules/.bin/turbo run" }]).join("\n"), /tools\/react-doctor-gate\/package-lock\.json/)
  assert.match(findingsOf([{ run: "$HOME/node_modules/.bin/turbo run" }]).join("\n"), /outside the repository tree/)
})
