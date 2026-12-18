import { load } from "js-yaml"
import { execFileSync, spawnSync } from "node:child_process"
import { mkdtempSync, readFileSync, writeFileSync } from "node:fs"
import { join } from "node:path"
import { pathToFileURL } from "node:url"
import { BASH, T, root, stage, toolPath } from "./_harness.mjs"

const workflow = readFileSync(toolPath("../.github/workflows/release.yml"), "utf8")

const guard = workflow.match(/      - name: Validate release selection\n[\s\S]*?        run: \|\n((?:          .*\n|\n)+)/)?.[1]
const stepScript = (name) => {
  const script = workflow.split(`      - name: ${name}\n`)[1]?.match(/        run: \|\n((?:          .*\n|\n)+)/)?.[1]
  if (!script) throw new Error(`Missing release script: ${name}`)
  return script.replace(/^ {10}/gm, "")
}

const renderFixture = JSON.parse(readFileSync(toolPath("__tests__/render-release-fixture.json"), "utf8"))
const gateFixture = JSON.parse(readFileSync(toolPath("__tests__/fixtures/gate-github-responses.json"), "utf8"))

function checkSourceIdentity() {
  // A fresh repository for each call: release-plan.mjs runs these cases a second time in the same fixture root.
  const directory = mkdtempSync(join(root, "release-source-"))
  const environment = { ...process.env, GIT_AUTHOR_NAME: "Fixture", GIT_AUTHOR_EMAIL: "fixture@example.invalid",
    GIT_COMMITTER_NAME: "Fixture", GIT_COMMITTER_EMAIL: "fixture@example.invalid" }
  const git = (...args) => execFileSync("git", args, { cwd: directory, env: environment, encoding: "utf8" }).trim()
  git("init", "-q", "-b", "main")
  writeFileSync(join(directory, "source"), "planned")
  git("add", "source")
  git("commit", "-qm", "Planned source")
  const planned = git("rev-parse", "HEAD")
  writeFileSync(join(directory, "source"), "advanced")
  git("commit", "-qam", "Advance source")
  const advanced = git("rev-parse", "HEAD")
  git("update-ref", "refs/remotes/origin/main", advanced)
  const output = stage("release-source/output", "")
  const resolve = () => spawnSync(BASH, ["-c", stepScript("Resolve source")], { cwd: directory, encoding: "utf8",
    env: { ...environment, SOURCE_SHA: planned, GITHUB_OUTPUT: output } })
  const wrongCheckout = resolve()
  T("source rejects the advanced branch checkout", wrongCheckout.status === 1 && wrongCheckout.stdout.includes("Checkout does not match"), wrongCheckout.stderr)
  git("checkout", "-q", "--detach", planned)
  const pinned = resolve()
  T("source accepts the checkout of the selected SHA", pinned.status === 0 && readFileSync(output, "utf8").includes(`sha=${planned}`), pinned.stderr)
  const onBranch = (sha) => spawnSync(BASH, ["-c", stepScript("Require the selected SHA on the source branch")], { cwd: directory, encoding: "utf8",
    env: { ...environment, SOURCE_SHA: sha, SOURCE_BRANCH: "main" } })
  const ancestor = onBranch(planned)
  T("selection accepts the planned ancestor after the branch advances", ancestor.status === 0, ancestor.stdout + ancestor.stderr)
  git("update-ref", "refs/remotes/origin/main", planned)
  const outside = onBranch(advanced)
  T("selection rejects a commit outside the selected branch", outside.status === 1 && outside.stdout.includes("not reachable"), outside.stderr)
}

function checkPinnedRelease() {
  const parsed = load(workflow)
  const checkout = parsed.jobs.build.steps.find((step) => step.uses?.startsWith("actions/checkout@"))
  T("build checks out the selected SHA", parsed.jobs.build.needs === "select" &&
    parsed.jobs.select.outputs.sha === "${{ steps.selection.outputs.sha }}" && checkout.with.ref === "${{ needs.select.outputs.sha }}")
  T("source resolution verifies checkout identity", stepScript("Resolve source").includes('"$sha" != "$SOURCE_SHA"'))
  // The ancestry refusal must run before every job that builds, admits or publishes, so it lives in select, which they all need.
  const ancestry = 'git merge-base --is-ancestor "$SOURCE_SHA" "refs/remotes/origin/$SOURCE_BRANCH"'
  const selectSteps = parsed.jobs.select.steps
  const selectCheckout = selectSteps.findIndex((step) => step.uses?.startsWith("actions/checkout@"))
  const refusal = selectSteps.findIndex((step) => step.run?.includes(ancestry))
  T("select refuses a SHA off the source branch after a full-history checkout", selectCheckout >= 0 && refusal > selectCheckout &&
    selectSteps[selectCheckout].with?.["fetch-depth"] === 0 && selectSteps[refusal].env?.SOURCE_SHA === "${{ steps.selection.outputs.sha }}" &&
    selectSteps[refusal].env?.SOURCE_BRANCH === "${{ inputs.branch }}")
  const ownersOfAncestry = Object.entries(parsed.jobs).filter(([, job]) => (job.steps ?? []).some((step) => step.run?.includes(ancestry))).map(([id]) => id)
  T("only select owns the branch ancestry refusal", JSON.stringify(ownersOfAncestry) === JSON.stringify(["select"]), ownersOfAncestry.join(", "))
  const needsOf = (job) => [job.needs ?? []].flat()
  const dependsOnSelect = (id, seen = new Set()) => id === "select" ||
    (!seen.has(id) && (seen.add(id), needsOf(parsed.jobs[id]).some((need) => dependsOnSelect(need, seen))))
  const publishers = Object.keys(parsed.jobs).filter((id) => id !== "select")
  T("every job that builds, admits or publishes waits for the selection", publishers.length > 0 && publishers.every((id) => dependsOnSelect(id)),
    publishers.filter((id) => !dependsOnSelect(id)).join(", "))
  T("the desktop shell publish waits for the selection directly", needsOf(parsed.jobs["desktop-release"]).includes("select"))
  const admission = parsed.jobs.admission.steps.find((step) => step.name === "Require healthy staging commit")
  T("production admits staging before deploying", !!admission && parsed.jobs.production.needs.includes("admission") &&
    !parsed.jobs.production.steps.some((step) => step.name === "Require healthy staging commit"))
  if (!admission) return
  T("production retains staging admission", admission.if === "inputs.environment == 'production'")
  const summary = stage("release-admission/summary", "")
  const script = admission.run
  const smokeStatus = stage("release-admission/status.json", JSON.stringify([{ ...gateFixture.combinedStatus,
    sha: renderFixture.health.commit, state: "success", total_count: 1, statuses: [gateFixture.commitStatus],
  }]))
  for (const [status, commit, override, accepted] of [
    ["ok", renderFixture.health.commit, "false", true],
    ["ok", "b".repeat(40), "false", false],
    ["unhealthy", renderFixture.health.commit, "false", false],
    ["ok", "b".repeat(40), "true", true],
  ]) {
    const health = stage("release-admission/health", JSON.stringify({ ...renderFixture.health, status, commit }))
    const result = spawnSync(BASH, ["-c", `gh() { cat "$STAGING_STATUS_RESPONSE"; }\ncurl() { if [[ "$*" == *api.render.com* ]]; then
      local output='' previous='' argument; for argument in "$@"; do [[ "$previous" == -o ]] && output="$argument"; previous="$argument"; done
      cat "$SERVICE_RESPONSE" > "$output"; printf 200
      else cat "$HEALTH_RESPONSE"; fi; }\n${script}`], { encoding: "utf8", env: {
      ...process.env, GITHUB_WORKSPACE: toolPath(".."), SOURCE_SHA: renderFixture.health.commit, FORCE_UNSTAGED: override,
      OVERRIDE_REASON: override === "true" ? "Staging service is unavailable" : "",
      STAGING_STATUS_RESPONSE: smokeStatus, GITHUB_REPOSITORY: "fixture/repository", GH_TOKEN: "fixture",
      STAGING_SERVICE_ID: "srv-staging", RENDER_API_KEY: "fixture",
      SERVICE_RESPONSE: stage("release-admission/service", JSON.stringify(renderFixture.service)),
      HEALTH_RESPONSE: health, GITHUB_STEP_SUMMARY: summary,
    } })
    T(`staging admission ${status} ${commit} override ${override}`, result.status === (accepted ? 0 : 1), result.stdout + result.stderr)
  }
  T("production override is recorded with its reason", readFileSync(summary, "utf8").includes("force_unstaged: true") && readFileSync(summary, "utf8").includes("Staging service is unavailable"))
}

// Loaded into each Node process of a health step: the clock is virtual, and fetch is a web instance swap.
const HEALTH_FAKE = `import { readFileSync, writeFileSync } from "node:fs"
const state = JSON.parse(readFileSync(process.env.HEALTH_STATE, "utf8"))
const save = () => writeFileSync(process.env.HEALTH_STATE, JSON.stringify(state))
Object.defineProperty(globalThis, "performance", { value: { now: () => state.elapsed } })
globalThis.setTimeout = (callback, delay) => { state.elapsed += delay; save(); queueMicrotask(callback) }
globalThis.fetch = async (url) => {
  const count = state.reads.filter((read) => read.url === url).length
  const answers = url.startsWith(state.swapped) ? state.answers : [{}]
  const { http = 200, raw, transport, ...body } = answers[Math.min(count, answers.length - 1)]
  const answer = { status: "ok", commit: process.env.SOURCE_SHA, ...body }
  const fresh = http === 200 && !raw && !transport && answer.status === "ok" && answer.commit === process.env.SOURCE_SHA
  state.reads.push({ url, at: state.elapsed, fresh })
  save()
  if (transport) throw new TypeError("fetch failed")
  return new Response(raw ?? JSON.stringify(answer), { status: http })
}
`

// The shell side of the same clock and instance, for a health read that a step makes with curl and sleep.
const HEALTH_SHELL = `unset SECONDS; SECONDS=0
sleep() { SECONDS=$((SECONDS + $1)); node -e 'setTimeout(() => {}, process.argv[1] * 1000)' "$1"; }
curl() {
  if [[ "$*" == *api.render.com* ]]; then
    local output='' previous='' argument; for argument in "$@"; do [[ "$previous" == -o ]] && output="$argument"; previous="$argument"; done
    cat "$SERVICE_RESPONSE" > "$output"; printf 200
  else node -e 'fetch(process.argv[1]).then(async (r) => { process.stdout.write(await r.text()); process.exitCode = r.ok ? 0 : 22 }, () => { process.exitCode = 7 })' "\${@: -1}"; fi
}
`

function replayHealth(script, smokeOrigin, answers) {
  const directory = mkdtempSync(join(root, "release-health-"))
  const [fake, state, output] = ["fake.mjs", "state.json", "output"].map((name) => join(directory, name))
  writeFileSync(fake, HEALTH_FAKE)
  writeFileSync(state, JSON.stringify({ elapsed: 0, reads: [], swapped: smokeOrigin, answers }))
  writeFileSync(output, "")
  const result = spawnSync(BASH, ["-c", HEALTH_SHELL + script], { encoding: "utf8", timeout: 120_000, env: {
    ...process.env, NODE_OPTIONS: `--import=${pathToFileURL(fake)}`, HEALTH_STATE: state, GITHUB_WORKSPACE: toolPath(".."),
    SOURCE_SHA: renderFixture.health.commit, SERVICE_ID: "srv-web", RENDER_API_KEY: "fixture", RELEASE_ENVIRONMENT: "production",
    PRODUCTION_WEB_HOST: "public.invalid", STAGING_WEB_ORIGIN: "https://staging.invalid",
    SERVICE_RESPONSE: stage("release-health/service", JSON.stringify(renderFixture.service)),
    GITHUB_OUTPUT: output, GITHUB_STEP_SUMMARY: join(directory, "summary"),
  } })
  return { ...result, ...JSON.parse(readFileSync(state, "utf8")), output: readFileSync(output, "utf8") }
}

function checkWebHealthHold() {
  const { jobs } = load(workflow)
  const deployers = Object.keys(jobs).filter((id) => jobs[id].steps?.some((step) => step.run?.includes("deploy_web_image")))
  T("production and staging are the jobs that deploy", JSON.stringify(deployers) === JSON.stringify(["production", "staging"]), deployers.join(", "))
  // Each SMOKE_BASE_URL, followed back to the job, step and output that set it.
  const smokeSources = Object.entries(jobs).flatMap(([id, job]) => [job, ...(job.steps ?? [])].flatMap((owner) => {
    const value = owner.env?.SMOKE_BASE_URL
    if (!value) return []
    const needed = value.match(/needs\.(\w+)\.outputs\.(\w+)/)
    const jobId = needed ? needed[1] : id
    const [, stepId, name] = (needed ? jobs[jobId].outputs[needed[2]] : value).match(/steps\.(\w+)\.outputs\.(\w+)/)
    return [{ jobId, stepId, name }]
  }))
  const stale = { commit: "b".repeat(40) }
  for (const id of deployers) {
    const source = smokeSources.find((entry) => entry.jobId === id)
    const steps = jobs[id].steps
    const deploy = steps.findIndex((step) => step.run?.includes("deploy_web_image"))
    const health = steps.findIndex((step) => step.id === source?.stepId)
    T(`${id}: a step after the deploy sets the smoke URL`, health > deploy, JSON.stringify(source))
    if (health <= deploy) continue
    T(`${id}: no earlier step after the deploy gives the URL to a smoke suite`,
      !steps.slice(deploy + 1, health + 1).some((step) => step.env?.SMOKE_BASE_URL || step.run?.includes("test:smoke")))
    const host = id === "production" ? "https://public.invalid" : "https://staging.invalid"
    const replay = (answers) => replayHealth(steps[health].run, host, answers)
    for (const [kind, answers, restartsAt] of [
      ["new answers only", [{}], 0],
      ["an old commit after a new one", [{}, stale, {}], 10_000],
      ["a bad status after a new answer", [{}, { status: "down" }, {}], 10_000],
      ["an HTTP error after a new answer", [{}, { http: 502 }, {}], 10_000],
      ["a bad body after a new answer", [{}, { raw: "<html>" }, {}], 10_000],
      ["a network error after a new answer", [{}, { transport: true }, {}], 10_000],
    ]) {
      const run = replay(answers)
      const url = run.output.split("\n").find((line) => line.startsWith(`${source.name}=`))?.slice(source.name.length + 1)
      const reads = run.reads.filter((read) => read.url === `${url}/api/health`)
      const heldFrom = reads[reads.findLastIndex((read) => !read.fresh) + 1]?.at
      T(`${id}: ${kind} passes 60 s after the last run of new answers starts`,
        run.status === 0 && url === host && heldFrom === restartsAt && run.elapsed - heldFrom === 60_000,
        `status ${run.status}, url ${url}, held from ${heldFrom} to ${run.elapsed}\n${run.stdout}${run.stderr}`)
    }
    const deadline = id === "production" ? 240_000 : 960_000
    const old = replay([stale])
    T(`${id}: old answers fail at the deadline with the URL, the commit and the last answer`,
      old.status === 1 && old.elapsed === deadline && !old.output.includes(source.name) &&
      [`${host}/api/health`, renderFixture.health.commit, stale.commit].every((part) => old.stderr.includes(part)),
      `status ${old.status}, elapsed ${old.elapsed}\n${old.stderr}`)
    const hostile = replay([{ http: 502, raw: "bad\r\n::error::injected" }])
    T(`${id}: the last answer cannot start a workflow command`,
      hostile.status === 1 && hostile.stderr.includes("\\u000a::error::injected") && !/^::/m.test(hostile.stdout + hostile.stderr), hostile.stderr)
  }
}

function checkRunTitles() {
  // The driver reads the built commit from the end of the run title, because the head of a release run is the dispatch commit.
  for (const [file, input] of [["release.yml", "sha"], ["ios-release.yml", "source_sha"], ["android-release.yml", "source_sha"]]) {
    const name = load(readFileSync(toolPath(`../.github/workflows/${file}`), "utf8"))["run-name"]
    T(`${file} ends its run title with the commit input ${input}`, typeof name === "string" && name.endsWith(`\${{ inputs.${input} && format(' at {0}', inputs.${input}) || '' }}`), String(name))
  }
}

// The record step runs the real script against a gh that fails its first calls and logs each call.
function checkAndroidRecord() {
  const steps = load(readFileSync(toolPath("../.github/workflows/android-release.yml"), "utf8")).jobs["release-android"].steps
  const step = steps.find((value) => value.name === "Record Android deployment")
  T("Android records only after Google Play accepts the upload", !step.if && steps[steps.indexOf(step) - 1].name === "Submit build to Google Play")
  const fixture = JSON.parse(readFileSync(toolPath("__tests__/android-deployment-fixture.json"), "utf8")).deployment
  const stub = `sleep() { :; }
gh() {
  local path="\$4" input=''
  [[ "\$*" == *--input* ]] && input=\$(jq -c . "\$RUNNER_TEMP/deployment.json")
  printf '%s\\t%s\\t%s\\n' "\$path" "\$input" "\$*" >> "\$CALLS"
  local count=\$(grep -c "^\$path[[:space:]]" "\$CALLS")
  if [ "\$MODE" = down ] || { [ "\$MODE" = retry ] && [ "\$count" = 1 ]; }; then return 1; fi
  [[ "\$path" == */statuses ]] || printf '4242\\n'
}
`
  const runUrl = "https://github.com/example/repository/actions/runs/123"
  for (const mode of ["normal", "retry", "down"]) {
    const directory = mkdtempSync(join(root, "android-record-"))
    const calls = join(directory, "calls")
    writeFileSync(calls, "")
    const result = spawnSync(BASH, ["-c", stub + step.run], { encoding: "utf8", timeout: 5000, env: { ...process.env, MODE: mode, CALLS: calls,
      RUNNER_TEMP: directory, GITHUB_REPOSITORY: "example/repository", GITHUB_SERVER_URL: "https://github.com", GITHUB_RUN_ID: "123",
      GITHUB_STEP_SUMMARY: join(directory, "summary"), GH_TOKEN: "fixture", SOURCE_SHA: fixture.sha, APP_VERSION: fixture.payload.app_version,
      ANDROID_VERSION_CODE: fixture.payload.android_version_code, RELEASE_TRACK: fixture.payload.track,
      DEPLOYMENT_ENVIRONMENT: fixture.environment, BUILD_API_BASE: fixture.payload.api_base } })
    const lines = readFileSync(calls, "utf8").trim().split("\n").filter(Boolean)
    const created = lines.filter((line) => line.startsWith("repos/example/repository/deployments\t"))
    const marked = lines.filter((line) => line.startsWith("repos/example/repository/deployments/4242/statuses\t"))
    if (mode === "down") {
      T("Android record stops after three failed creates and writes no status", result.status !== 0 && created.length === 3 && marked.length === 0, result.stderr)
      continue
    }
    const body = JSON.parse(created[0].split("\t")[1])
    T(`Android record ${mode} creates the deployment with its task, environment and payload`, result.status === 0 && body.ref === fixture.sha &&
      body.task === "android-release" && body.environment === fixture.environment && body.auto_merge === false &&
      JSON.stringify(body.payload) === JSON.stringify(fixture.payload), result.stdout + result.stderr)
    T(`Android record ${mode} marks success with the run URL`, marked.length === (mode === "retry" ? 2 : 1) && marked.at(-1).split("\t")[2].split(" ").includes("state=success") &&
      marked.at(-1).split("\t")[2].split(" ").includes(`log_url=${runUrl}`), lines.join("\n"))
  }
}

// GitHub refuses a dispatch that sends an undeclared input, so the hand command must match the workflow.
function checkHandDispatch() {
  const skill = readFileSync(toolPath("../.claude/skills/android-release/SKILL.md"), "utf8")
  const command = skill.match(/gh workflow run android-release\.yml[\s\S]*?\n```/)?.[0] ?? ""
  const declared = Object.keys(load(readFileSync(toolPath("../.github/workflows/android-release.yml"), "utf8")).on.workflow_dispatch.inputs)
  const sent = [...command.matchAll(/-f (\w+)=/g)].map((match) => match[1])
  const unknown = sent.filter((name) => !declared.includes(name))
  T("the hand dispatch of android-release sends only declared inputs", sent.length > 0 && unknown.length === 0, unknown.join(", "))
}

export async function cases() {
  T("release workflow exposes only production and staging", JSON.stringify(load(workflow).on.workflow_dispatch.inputs.environment.options) === JSON.stringify(["production", "staging"]))
  T("release selection guard is present", typeof guard === "string")
  if (!guard) return
  for (const [environment, branch, accepted, message] of [
    ["production", "main", true],
    ["production", "integration/next", false, "Production must build main"],
    ["production", "feature/release", false, "Production must build main"],
    ["staging", "feature/release", true],
  ]) {
    const result = spawnSync(BASH, ["-c", guard], { encoding: "utf8", env: {
      ...process.env, FORCE_UNSTAGED: "false", OVERRIDE_REASON: "", GITHUB_REF_NAME: "main", RELEASE_ENVIRONMENT: environment, SOURCE_BRANCH: branch,
      SOURCE_SHA: renderFixture.health.commit, DISPATCH_SHA: renderFixture.health.commit, GITHUB_OUTPUT: stage("release-guard/output", ""),
    } })
    T(`workflow ${environment} from ${branch} ${accepted ? "passes" : "fails"}`, accepted
      ? result.status === 0 : result.status === 1 && result.stdout.includes(message), result.stdout + result.stderr)
  }
  for (const [environment, selected, accepted] of [
    ["staging", "", false], ["staging", "abc", false], ["staging", "A".repeat(40), false],
    ["production", "", true],
  ]) {
    const output = stage("release-selection/output", "")
    const result = spawnSync(BASH, ["-c", stepScript("Validate release selection")], { encoding: "utf8", env: {
      ...process.env, FORCE_UNSTAGED: "false", OVERRIDE_REASON: "", GITHUB_REF_NAME: "main", RELEASE_ENVIRONMENT: environment,
      SOURCE_BRANCH: "main",
      SOURCE_SHA: selected, DISPATCH_SHA: renderFixture.health.commit, GITHUB_OUTPUT: output,
    } })
    T(`selection ${environment} ${selected || "without SHA"}`, result.status === (accepted ? 0 : 1), result.stdout + result.stderr)
    if (accepted) T("production defaults to dispatch commit", readFileSync(output, "utf8").includes(`sha=${renderFixture.health.commit}`))
  }
  const wrongWorkflow = spawnSync(BASH, ["-c", guard], { encoding: "utf8", env: {
    ...process.env, GITHUB_REF_NAME: "feature/release", RELEASE_ENVIRONMENT: "production", SOURCE_BRANCH: "main",
  } })
  T("production dispatches the workflow from main", wrongWorkflow.status === 1 && wrongWorkflow.stdout.includes("Dispatch release.yml from main"))
  checkRunTitles()
  checkAndroidRecord()
  checkHandDispatch()
  checkPinnedRelease()
  checkSourceIdentity()
  checkWebHealthHold()
}
