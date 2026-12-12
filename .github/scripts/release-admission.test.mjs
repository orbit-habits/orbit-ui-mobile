import assert from "node:assert/strict"
import { spawnSync } from "node:child_process"
import { chmodSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs"
import { tmpdir } from "node:os"
import { join } from "node:path"
import test from "node:test"
import { fileURLToPath } from "node:url"
import yaml from "js-yaml"

const root = new URL("../../", import.meta.url)
const load = (name) => yaml.load(readFileSync(name === "release" && process.env.RELEASE_WORKFLOW_FIXTURE ? process.env.RELEASE_WORKFLOW_FIXTURE : new URL(`.github/workflows/${name}.yml`, root), "utf8"))
const web = load("release")
const recorded = JSON.parse(readFileSync(new URL("tools/__tests__/fixtures/gate-github-responses.json", root), "utf8"))
const render = JSON.parse(readFileSync(new URL("tools/__tests__/render-release-fixture.json", root), "utf8")).service
const sha = "a".repeat(40)
const stepNamed = (job, name) => {
  const step = job.steps.find((candidate) => candidate.name === name)
  assert.ok(step, `missing workflow step: ${name}`)
  return step
}
const execute = (script, environment = {}, responses = {}) => {
  const directory = mkdtempSync(join(tmpdir(), "release-admission-"))
  try {
    mkdirSync(join(directory, ".github/scripts"), { recursive: true })
    writeFileSync(join(directory, ".github/scripts/render-api.sh"), 'render_get() { printf "%s\\n" "$RENDER_FIXTURE"; }\n')
    const curl = join(directory, "curl")
    writeFileSync(curl, `#!${process.execPath}\nprocess.stdout.write(process.env.HEALTH_FIXTURE);\n`)
    chmodSync(curl, 0o755)
    const gh = join(directory, "gh")
    writeFileSync(gh, `#!${process.execPath}\nconst responses = JSON.parse(process.env.RESPONSES); const command = process.argv.slice(2).join(' '); const key = command.includes('/check-runs') ? 'checks' : command.includes('/test.yml/') ? 'test' : command.includes('/guards.yml/') ? 'guards' : 'statuses'; if (!(key in responses)) process.exit(1); process.stdout.write(JSON.stringify(responses[key]));\n`)
    chmodSync(gh, 0o755)
    const summary = join(directory, "summary")
    writeFileSync(summary, "")
    const result = spawnSync("bash", ["-e", "-c", script], { cwd: directory, encoding: "utf8", env: {
      ...process.env, PATH: `${directory}:${process.env.PATH}`, GITHUB_WORKSPACE: directory,
      RENDER_FIXTURE: JSON.stringify(render), HEALTH_FIXTURE: JSON.stringify(responses.health ?? { status: "ok", commit: sha }),
      GITHUB_REPOSITORY: "fixture/repository", GITHUB_STEP_SUMMARY: summary, GITHUB_OUTPUT: join(directory, "outputs"),
      SOURCE_SHA: sha, RESPONSES: JSON.stringify(responses), ...environment,
    } })
    return { ...result, summary: readFileSync(summary, "utf8") }
  } finally { rmSync(directory, { recursive: true, force: true }) }
}

const green = () => ({
  checks: [{ total_count: 2, check_runs: [1, 2].map((id) => ({ ...structuredClone(recorded.check), name: `check ${id}`, head_sha: sha, status: "completed", conclusion: "success", check_suite: { id } })) }],
  ...Object.fromEntries(["test", "guards"].map((name, index) => [name, [{ total_count: 1, workflow_runs: [{ ...structuredClone(recorded.run), head_sha: sha, path: `.github/workflows/${name}.yml`, event: "push", check_suite_id: index + 1, status: "completed", conclusion: "success" }] }]])),
})

const executeWake = (attempts, environment = {}) => {
  const directory = mkdtempSync(join(tmpdir(), "release-api-wake-"))
  try {
    writeFileSync(join(directory, "attempts.json"), JSON.stringify(attempts))
    writeFileSync(join(directory, "count"), "0")
    writeFileSync(join(directory, "clock"), "1000")
    writeFileSync(join(directory, "calls"), "")
    writeFileSync(join(directory, "summary"), "")
    const transport = `
      curl() {
        printf '%s\\n' "$*" >> calls
        local output count response
        while (( $# )); do
          if [ "$1" = --output ]; then output="$2"; shift; fi
          shift
        done
        count=$(cat count)
        printf '%s' "$((count + 1))" > count
        response=$(jq -c --argjson index "$count" '.[$index] // .[-1]' attempts.json)
        jq -r '.body' <<< "$response" > "$output"
        jq -r '.code' <<< "$response"
        return "$(jq -r '.exitCode // 0' <<< "$response")"
      }
      date() {
        [ "$*" = +%s ] || return 1
        cat clock
      }
      sleep() {
        local advance="\${SLEEP_ADVANCE:-$1}" now
        now=$(cat clock)
        if (( advance > deadline - now )); then advance=$((deadline - now)); fi
        printf '%s' "$((now + advance))" > clock
      }
    `
    const result = spawnSync("bash", ["-c", `${transport}\n${stepNamed(web.jobs.staging, "Wake staging API").run}`], {
      cwd: directory, encoding: "utf8", timeout: 10000, env: {
        ...process.env, STAGING_NEXT_PUBLIC_EVENT_API_BASE: "https://api.example.invalid/",
        GITHUB_STEP_SUMMARY: join(directory, "summary"), ...environment,
      },
    })
    return { ...result, summary: readFileSync(join(directory, "summary"), "utf8"),
      calls: readFileSync(join(directory, "calls"), "utf8").trim().split("\n").filter(Boolean) }
  } finally { rmSync(directory, { recursive: true, force: true }) }
}

const healthyApi = { status: "Healthy", commit: sha, checks: [{ name: "database", status: "Healthy", description: "Database reachable" }] }

test("CI runs automatically on main and supports dispatch without overriding the event checkout", () => {
  for (const name of ["test", "guards"]) {
    const workflow = load(name)
    assert.deepEqual(workflow.on.push.branches, ["main"])
    assert.ok(Object.hasOwn(workflow.on, "workflow_dispatch"))
    for (const job of Object.values(workflow.jobs)) {
      assert.doesNotMatch(job.if ?? "", /github\.event_name\s*==\s*'push'/, "push jobs must also run on dispatch")
      for (const step of job.steps ?? []) {
        assert.doesNotMatch(step.if ?? "", /github\.event_name\s*==\s*'push'/, "push steps must also run on dispatch")
        if (step.uses?.startsWith("actions/checkout@")) assert.equal(step.with?.ref, undefined, "CI must test the event commit")
      }
    }
    assert.equal(workflow.concurrency.group, "${{ github.workflow }}-${{ github.event_name != 'pull_request' && github.sha || github.ref }}")
  }
})

// WHY: An image build applies .dockerignore, so this pull request build finds an image-only failure before a release.
test("a pull request that changes an image input builds the image that the release builds", () => {
  const releaseBuilds = web.jobs.build.steps.filter((step) => step.uses?.startsWith("docker/build-push-action@"))
  assert.deepEqual(releaseBuilds.map((step) => [step.with.context, step.with.file]), [[".", "Dockerfile"], [".", "Dockerfile"]])
  const { on, jobs } = load("web-image-build")
  for (const input of ["Dockerfile", ".dockerignore", "package.json", "package-lock.json", "turbo.json", "tsconfig.base.json", "apps/web/**", "packages/shared/**"]) {
    assert.ok(on.pull_request.paths.includes(input), input)
  }
  assert.ok(jobs.image.steps.some((step) => step.run === "docker build ."))
  assert.equal(jobs.image.if, undefined)
})

test("web release requires both successful workflows and their actual checks before building", () => {
  const step = stepNamed(web.jobs.select, "Require successful release CI")
  const android = stepNamed(load("android-release").jobs["release-android"], "Require successful release CI")
  assert.equal(android.run, step.run)
  assert.equal(android.env.SOURCE_SHA, "${{ inputs.source_sha || github.sha }}")
  for (const name of ["build", "admission"]) assert.equal(web.jobs[name].needs, "select")
  assert.deepEqual(web.jobs["desktop-release"].needs, ["select", "admission"])
  assert.ok(web.jobs.build.steps.some((candidate) => candidate.uses?.startsWith("docker/build-push-action@")))
  assert.equal(execute(step.run, {}, green()).status, 0)
  for (const mutate of [
    (response) => { response.test[0].workflow_runs = [] },
    (response) => { response.test[0].workflow_runs[0].conclusion = "failure" },
    (response) => { response.guards[0].workflow_runs[0].conclusion = "cancelled" },
    (response) => { response.test[0].workflow_runs[0].head_sha = "b".repeat(40) },
    (response) => { response.checks[0].check_runs[0].conclusion = "failure" },
    (response) => { response.checks[0].check_runs[0].app.id = 999 },
    (response) => { response.checks[0].check_runs = [] },
  ]) {
    const response = green()
    mutate(response)
    const result = execute(step.run, {}, response)
    assert.notEqual(result.status, 0, result.stdout + result.stderr)
  }
})

test("web and Android reject PR merge-tree evidence associated with the selected feature head", () => {
  for (const step of [stepNamed(web.jobs.select, "Require successful release CI"), stepNamed(load("android-release").jobs["release-android"], "Require successful release CI")]) {
    const response = green()
    for (const name of ["test", "guards"]) response[name][0].workflow_runs[0].event = "pull_request"
    const result = execute(step.run, {}, response)
    assert.notEqual(result.status, 0, "PR head metadata cannot authenticate the merge checkout")
    for (const name of ["test", "guards"]) response[name][0].workflow_runs[0].event = "push"
    assert.equal(execute(step.run, {}, response).status, 0)
  }
})

test("web and Android accept dispatch evidence only for the selected SHA", () => {
  for (const step of [stepNamed(web.jobs.select, "Require successful release CI"), stepNamed(load("android-release").jobs["release-android"], "Require successful release CI")]) {
    const response = green()
    for (const name of ["test", "guards"]) response[name][0].workflow_runs[0].event = "workflow_dispatch"
    const accepted = execute(step.run, {}, response)
    assert.equal(accepted.status, 0, accepted.stdout + accepted.stderr)
    for (const name of ["test", "guards"]) {
      const stale = structuredClone(response)
      stale[name][0].workflow_runs[0].head_sha = "b".repeat(40)
      const rejected = execute(step.run, {}, stale)
      assert.notEqual(rejected.status, 0)
      assert.match(rejected.stdout + rejected.stderr, /dispatch test\.yml and guards\.yml on that ref, then rerun the release/)
    }
    for (const name of ["test", "guards"]) response[name][0].workflow_runs[0].event = "schedule"
    assert.notEqual(execute(step.run, {}, response).status, 0)
  }
})

test("web build refuses a missing selected browser variable without using the other environment", () => {
  const step = stepNamed(web.jobs.select, "Validate browser build variables")
  const names = { production: ["PRODUCTION_DSN", "PRODUCTION_APPLE_CLIENT_ID"], staging: ["STAGING_DSN", "STAGING_APPLE_CLIENT_ID"] }
  for (const environment of ["production", "staging"]) {
    const settings = {
      RELEASE_ENVIRONMENT: environment, PRODUCTION_DSN: "production-dsn", STAGING_DSN: "staging-dsn",
      PRODUCTION_APPLE_CLIENT_ID: "production-apple", STAGING_APPLE_CLIENT_ID: "staging-apple",
    }
    assert.equal(execute(step.run, settings).status, 0)
    for (const [name, message] of [[names[environment][0], /NEXT_PUBLIC_SENTRY_DSN/], [names[environment][1], /NEXT_PUBLIC_APPLE_CLIENT_ID/]]) {
      for (const empty of ["", " \t"]) {
        const rejected = execute(step.run, { ...settings, [name]: empty })
        assert.notEqual(rejected.status, 0)
        assert.match(rejected.stdout + rejected.stderr, message)
      }
    }
  }
})

test("the production gate requires a written override reason, and production deploys only after it", () => {
  assert.ok(web.jobs.production.needs.includes("admission"))
  assert.equal(web.jobs.production.steps.some((step) => step.name === "Require healthy staging commit"), false)
  for (const job of [web.jobs.admission]) {
    const step = stepNamed(job, "Require healthy staging commit")
    assert.notEqual(execute(step.run, { FORCE_UNSTAGED: "true", OVERRIDE_REASON: "" }).status, 0)
    const allowed = execute(step.run, { FORCE_UNSTAGED: "true", OVERRIDE_REASON: "Staging service is unavailable" })
    assert.equal(allowed.status, 0, allowed.stderr)
    assert.match(allowed.summary, /Staging service is unavailable/)
    assert.match(step.run, /web-staging-smoke/)
  }
})

test("staging smoke success is published only after the selected build passes smoke", () => {
  const steps = web.jobs.staging.steps
  const smoke = stepNamed(web.jobs.staging, "Run staging smoke suite")
  assert.equal(smoke.run, "npm run test:smoke --workspace @orbit/web")
  assert.equal(smoke.env.SMOKE_BASE_URL, "${{ steps.health.outputs.deployment_url }}")
  assert.equal(smoke.env.SMOKE_TEST_EMAIL, "${{ secrets.STAGING_SMOKE_TEST_EMAIL }}")
  const record = stepNamed(web.jobs.staging, "Record staging smoke pass")
  const wake = stepNamed(web.jobs.staging, "Wake staging API")
  assert.equal(wake.env.STAGING_NEXT_PUBLIC_EVENT_API_BASE, "${{ vars.STAGING_NEXT_PUBLIC_EVENT_API_BASE }}")
  assert.ok(steps.indexOf(stepNamed(web.jobs.staging, "Check staging web health")) < steps.indexOf(wake))
  assert.equal(steps.indexOf(wake) + 1, steps.indexOf(smoke))
  assert.equal(wake.if, undefined)
  assert.equal(wake["continue-on-error"], undefined)
  assert.ok(steps.indexOf(record) > steps.indexOf(smoke))
  assert.equal(smoke["continue-on-error"], undefined)
  assert.equal(record.if, undefined)
  assert.match(record.run, /state=success/)
  assert.match(record.run, /web-staging-smoke/)
  assert.equal(web.jobs.staging.permissions.statuses, "write")
})

test("staging API wake retries until HTTP 200 and Healthy, then records the observed API commit", () => {
  const body = JSON.stringify(healthyApi)
  const result = executeWake([
    { code: "000", body: "", exitCode: 1 },
    { code: "503", body },
    { code: "200", body: JSON.stringify({ ...healthyApi, status: "Unhealthy" }) },
    { code: "200", body: "starting" },
    { code: "200", body },
  ])
  assert.equal(result.status, 0, result.stdout + result.stderr)
  assert.equal(result.calls.length, 5)
  for (const call of result.calls) {
    assert.match(call, /--max-time 10 /)
    assert.match(call, / https:\/\/api\.example\.invalid\/health$/)
  }
  assert.match(result.summary, new RegExp(`commit ${sha}`))
})

test("staging API wake refuses an empty origin before making a request", () => {
  const result = executeWake([], { STAGING_NEXT_PUBLIC_EVENT_API_BASE: "" })
  assert.equal(result.status, 1, result.stdout + result.stderr)
  assert.match(result.stderr, /Missing STAGING_NEXT_PUBLIC_EVENT_API_BASE/)
  assert.deepEqual(result.calls, [])
})

test("staging API wake caps the final request at the remaining budget and reports the last body", () => {
  const result = executeWake([{ code: "503", body: "database unavailable" }, { code: "000", body: "", exitCode: 1 }], { SLEEP_ADVANCE: "297" })
  assert.equal(result.status, 1, result.stdout + result.stderr)
  assert.equal(result.calls.length, 2)
  assert.match(result.calls[1], /--max-time 3 /)
  assert.match(result.stderr, /Staging API at https:\/\/api\.example\.invalid\/health/)
  assert.match(result.stderr, /within 5 minutes\. Last observed body: database unavailable/)
  assert.equal(result.summary, "")
})

test("staging API wake reports the absence of a response when transport never succeeds", () => {
  const result = executeWake([{ code: "000", body: "", exitCode: 1 }], { SLEEP_ADVANCE: "300" })
  assert.equal(result.status, 1, result.stdout + result.stderr)
  assert.equal(result.calls.length, 1)
  assert.match(result.stderr, /Last observed body: <no response>/)
})

// The commit-status fields come from components.schemas.status in GitHub's REST OpenAPI schema.
const smokeStatus = (state, id = 1) => ({
  ...structuredClone(recorded.commitStatus), state, id,
  created_at: `2000-01-01T00:00:0${id}Z`, updated_at: `2000-01-01T00:00:0${id}Z`,
})

test("the staging status gate rejects absent, stale and failed smoke evidence", () => {
  for (const job of [web.jobs.admission]) {
    const step = stepNamed(job, "Require healthy staging commit")
    const settings = { FORCE_UNSTAGED: "false", OVERRIDE_REASON: "", STAGING_SERVICE_ID: "fixture-service", RENDER_API_KEY: "fixture-key" }
    for (const statuses of [[], [smokeStatus("failure")], [smokeStatus("pending")], [smokeStatus("success"), smokeStatus("pending", 2)], [smokeStatus("success"), smokeStatus("failure", 2)]]) {
      const response = { statuses: [{ ...recorded.combinedStatus, state: "failure", statuses, sha, total_count: statuses.length }] }
      const rejected = execute(step.run, settings, response)
      assert.notEqual(rejected.status, 0, rejected.stdout + rejected.stderr)
      assert.match(rejected.stdout + rejected.stderr, /web-staging-smoke/)
    }
    const response = { statuses: [{ ...recorded.combinedStatus, state: "success", statuses: [smokeStatus("success")], sha, total_count: 1 }] }
    const accepted = execute(step.run, settings, response)
    assert.equal(accepted.status, 0, accepted.stdout + accepted.stderr)
    assert.notEqual(execute(step.run, settings, { ...response, health: { status: "ok", commit: "b".repeat(40) } }).status, 0)
  }
})

test("web admission refuses a Render service that pulls another image repository", () => {
  const step = stepNamed(web.jobs.admission, "Require the Render service to pull this image repository")
  assert.equal(step.if, undefined, "staging and production both deploy an image")
  const settings = { SERVICE_ID: "fixture-service", RENDER_API_KEY: "fixture-key", GITHUB_REPOSITORY_OWNER: "Orbit-Habits" }
  const pulling = (imagePath) => execute(step.run, { ...settings, RENDER_FIXTURE: JSON.stringify({ ...render, imagePath }) })
  for (const suffix of [`@sha256:${"c".repeat(64)}`, ":latest", ""]) {
    const accepted = pulling(`ghcr.io/orbit-habits/orbit-web${suffix}`)
    assert.equal(accepted.status, 0, accepted.stdout + accepted.stderr)
    const rejected = pulling(`ghcr.io/thomasluizon/orbit-web${suffix}`)
    assert.equal(rejected.status, 1, rejected.stdout + rejected.stderr)
    assert.match(rejected.stdout, /pulls ghcr\.io\/thomasluizon\/orbit-web, but this release pushes ghcr\.io\/orbit-habits\/orbit-web\./)
  }
  assert.notEqual(execute(step.run, settings).status, 0, "a service with no imagePath cannot take an image deploy")
  for (const name of ["SERVICE_ID", "RENDER_API_KEY"]) assert.equal(execute(step.run, { ...settings, [name]: "" }).status, 0)
})

test("a refused Render request prints the reason that Render sent, on one line", () => {
  const directory = mkdtempSync(join(tmpdir(), "render-refusal-"))
  try {
    // The stub keeps the body only without --fail, as curl does: https://curl.se/docs/manpage.html#--fail-with-body
    const curl = join(directory, "curl")
    writeFileSync(curl, `#!${process.execPath}
const { writeFileSync } = require("node:fs")
const args = process.argv.slice(2)
const post = args.includes("POST")
const status = post || process.env.READ_REFUSED ? 400 : 200
if (!args.includes("--fail")) writeFileSync(args[args.indexOf("-o") + 1], status === 200 ? "[]" : process.env.REFUSAL)
process.stdout.write(String(status))
process.exit(status === 400 && (args.includes("--fail") || args.includes("--fail-with-body")) ? 22 : 0)
`)
    chmodSync(curl, 0o755)
    const library = fileURLToPath(new URL("render-api.sh", import.meta.url))
    // The members of the Render error schema: https://api-docs.render.com/reference/create-deploy
    const refusal = JSON.stringify({ id: "fixture", message: "fixture reason" }, null, 2) + "\n::warning::fixture"
    const run = (call, environment = {}) => spawnSync("bash", ["-c", `source "$1"; ${call}`, "bash", library], { encoding: "utf8", env: {
      ...process.env, PATH: `${directory}:${process.env.PATH}`, SERVICE_ID: "fixture-service", RENDER_API_KEY: "fixture-key",
      REFUSAL: refusal, ...environment,
    } })
    const line = (prefix) => `${prefix} with HTTP 400: ${refusal.replaceAll("\n", " ")}\n`
    const deploy = run("render_deploy ghcr.io/fixture/orbit-web@sha256:fixture")
    assert.equal(deploy.status, 1, deploy.stdout + deploy.stderr)
    assert.equal(deploy.stdout, "")
    assert.equal(deploy.stderr, line("Render deploy request failed"))
    const read = run("render_get https://api.render.com/v1/services/fixture-service", { READ_REFUSED: "1" })
    assert.equal(read.status, 22, read.stdout + read.stderr)
    assert.equal(read.stdout, "")
    assert.equal(read.stderr, line("Render read failed"))
  } finally { rmSync(directory, { recursive: true, force: true }) }
})

test("web build copies the Node base image only when the owner namespace holds none", () => {
  const steps = web.jobs.build.steps
  const restore = stepNamed(web.jobs.build, "Restore a missing Node base image")
  assert.ok(steps.indexOf(restore) > steps.findIndex((step) => step.uses?.startsWith("docker/login-action@")))
  assert.ok(steps.indexOf(restore) < steps.findIndex((step) => step.uses?.startsWith("docker/build-push-action@")))
  assert.equal(restore.if, undefined)
  const image = restore.env.NODE_BASE.replace("${{ steps.owner.outputs.owner }}", "fixture")
  for (const step of steps.filter((candidate) => candidate.uses?.startsWith("docker/build-push-action@"))) {
    assert.ok(step.with["build-args"].includes(`NODE_IMAGE=${restore.env.NODE_BASE}\n`))
  }
  const run = (inspectStatus, createStatus = 0) => execute(
    `docker() { echo "docker $*"; if [ "$3" = inspect ]; then return ${inspectStatus}; fi; return ${createStatus}; }\n${restore.run}`,
    { NODE_BASE: image },
  )
  const present = run(0)
  assert.equal(present.status, 0, present.stderr)
  assert.doesNotMatch(present.stdout, /imagetools create/)
  assert.equal(present.summary, "")
  const missing = run(1)
  assert.equal(missing.status, 0, missing.stderr)
  assert.ok(missing.stdout.includes(`docker buildx imagetools create --tag ${image} docker.io/library/node:22-bookworm-slim`))
  assert.match(missing.summary, /Restored the missing/)
  assert.notEqual(run(1, 1).status, 0)
})

test("Android validates the public DSN and Apple client ID with its release settings", () => {
  const job = load("android-release").jobs["release-android"]
  const step = stepNamed(job, "Validate release secrets")
  const environment = Object.fromEntries(Object.keys(step.env).map((name) => [name, "fixture-setting"]))
  environment.EXPO_PUBLIC_SENTRY_DSN = "fixture-dsn"
  environment.EXPO_PUBLIC_APPLE_CLIENT_ID = "fixture-apple"
  assert.equal(execute(step.run, environment).status, 0)
  for (const name of ["EXPO_PUBLIC_SENTRY_DSN", "EXPO_PUBLIC_APPLE_CLIENT_ID"]) {
    for (const empty of ["", "  "]) {
      const rejected = execute(step.run, { ...environment, [name]: empty })
      assert.notEqual(rejected.status, 0)
      assert.match(rejected.stdout + rejected.stderr, new RegExp(`Missing required release setting: ${name}`))
    }
  }
})
