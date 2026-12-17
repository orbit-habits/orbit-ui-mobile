import { fileURLToPath } from "node:url"

const SMOKE_CONTEXT = "web-staging-smoke"
const ATTEMPTS = 3

async function github({ env, fetch }, path, body) {
  const response = await fetch(`${env.GITHUB_API_URL}/repos/${env.GITHUB_REPOSITORY}/${path}`, {
    method: body ? "POST" : "GET",
    headers: { Authorization: `Bearer ${env.GH_TOKEN}`, Accept: "application/vnd.github+json", "Content-Type": "application/json" },
    body: body && JSON.stringify(body),
    signal: AbortSignal.timeout(30_000),
  })
  if (!response.ok) throw new Error(`GitHub ${path}: HTTP ${response.status}`)
  return response.json()
}

/**
 * GitHub can answer a write with an error after it saves it. A failed write passes when `find` reads what it saved.
 * When the read shows nothing, the write runs again, up to three times.
 */
async function confirmedWrite({ sleep }, write, find) {
  for (let attempt = 1; ; attempt++) {
    try {
      return await write()
    } catch (error) {
      const saved = await find().catch(() => null)
      if (saved) return saved
      if (attempt === ATTEMPTS) throw error
      await sleep(attempt * 2000)
    }
  }
}

async function recordDeployment(context) {
  const { SOURCE_SHA: sha, SOURCE_REF, DIGEST: digest, DEPLOYMENT_URL: url, RELEASE_ENVIRONMENT: environment, GITHUB_RUN_ID: runId } = context.env
  // The run id ties the record to this run, so a failed write never takes the record of an earlier release of the same image.
  const payload = { source_ref: SOURCE_REF, sha, digest, url, run_id: runId }
  const deployment = await confirmedWrite(context,
    () => github(context, "deployments", {
      ref: sha, environment, auto_merge: false, required_contexts: [], production_environment: environment === "production",
      description: `Web image ${digest}`, payload,
    }),
    async () => (await github(context, `deployments?sha=${sha}&environment=${environment}&per_page=100`))
      .find((record) => record.payload.run_id === runId && record.payload.digest === digest))
  if (!Number.isInteger(deployment.id)) throw new Error("GitHub returned a deployment without a numeric id")
  const statuses = `deployments/${deployment.id}/statuses`
  await confirmedWrite(context,
    () => github(context, statuses, { state: "success", environment, environment_url: url }),
    async () => (await github(context, `${statuses}?per_page=100`)).find((status) => status.state === "success"))
}

async function recordSmoke(context, state) {
  const { SOURCE_SHA: sha, GITHUB_SERVER_URL, GITHUB_REPOSITORY, GITHUB_RUN_ID } = context.env
  const target = `${GITHUB_SERVER_URL}/${GITHUB_REPOSITORY}/actions/runs/${GITHUB_RUN_ID}`
  await confirmedWrite(context,
    () => github(context, `statuses/${sha}`, { state, context: SMOKE_CONTEXT, target_url: target }),
    // GitHub lists the newest status first, and only the newest status of a context counts.
    async () => {
      const latest = (await github(context, `commits/${sha}/statuses?per_page=100`)).find((status) => status.context === SMOKE_CONTEXT)
      return latest?.state === state && latest.target_url === target ? latest : null
    })
}

const COMMANDS = {
  deployment: recordDeployment,
  "smoke-pending": (context) => recordSmoke(context, "pending"),
  "smoke-success": (context) => recordSmoke(context, "success"),
}

/** Writes one record of the web release. Every side effect goes through the dependencies, so a test can drive it with fakes. */
export async function recordRelease(command, dependencies) {
  if (!Object.hasOwn(COMMANDS, command)) throw new Error(`Usage: node record-release.mjs ${Object.keys(COMMANDS).join("|")}`)
  await COMMANDS[command](dependencies)
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  await recordRelease(process.argv[2], {
    env: process.env,
    fetch,
    sleep: (milliseconds) => new Promise((resolve) => setTimeout(resolve, milliseconds)),
  })
}
