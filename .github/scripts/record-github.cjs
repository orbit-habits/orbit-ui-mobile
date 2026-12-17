/**
 * Writes the GitHub records of a release: a deployment with its status, and a commit status.
 * GitHub can store a write and still answer it with an error, so after a failed write a read-back decides.
 * render-api.sh reconciles an ambiguous Render deploy write the same way.
 *
 * As a command: `web-deployment`, or `commit-status <state> <context>`. Both read the release from the environment.
 */
const { execFileSync } = require("node:child_process");

const ATTEMPTS = 3;

function callGitHub(args, input) {
  return JSON.parse(execFileSync("gh", ["api", ...args], { encoding: "utf8", input, timeout: 30_000, maxBuffer: 4 * 1024 * 1024 }));
}

const GITHUB = {
  read: (path) => callGitHub([path]),
  write: (path, payload) => callGitHub(["--method", "POST", path, "--input", "-"], JSON.stringify(payload)),
};

function pauseFor(milliseconds) {
  Atomics.wait(new Int32Array(new SharedArrayBuffer(4)), 0, 0, milliseconds);
}

function retried(record, pause) {
  for (let attempt = 1; ; attempt++) {
    try {
      return record();
    } catch (error) {
      if (attempt === ATTEMPTS) throw error;
      pause(attempt * 2000);
    }
  }
}

/** The result of `write`, or, when it throws, what `readBack` finds. The error stands when `readBack` finds nothing. */
function confirmedWrite(write, readBack) {
  try {
    return write();
  } catch (error) {
    const stored = readBack();
    if (!stored) throw error;
    console.log(`GitHub stored a write that it answered with an error: ${error.message.split("\n")[0]}`);
    return stored;
  }
}

/**
 * One deployment of `sha` with `status`. A record whose payload holds every field of `identity` is the same record,
 * so a retry or a rerun reuses it.
 */
function recordDeployment({ repository, sha, task, environment, identity, create, status, github = GITHUB, pause = pauseFor }) {
  const deployments = `repos/${repository}/deployments`;
  const find = () => {
    const recorded = github.read(`${deployments}?sha=${sha}&task=${task}&environment=${environment}&per_page=100`);
    if (!Array.isArray(recorded)) throw new Error("GitHub returned an unexpected deployments response");
    return recorded.find((candidate) => Object.entries(identity).every(([key, value]) => candidate?.payload?.[key] === value));
  };
  return retried(() => {
    const deployment = find() ?? confirmedWrite(() => github.write(deployments, {
      ref: sha, task, environment, auto_merge: false, required_contexts: [], ...create,
    }), find);
    if (!Number.isInteger(deployment?.id)) throw new Error("GitHub returned a deployment without a numeric id");
    const statuses = `${deployments}/${deployment.id}/statuses`;
    confirmedWrite(() => github.write(statuses, status), () => github.read(`${statuses}?per_page=1`)[0]?.state === status.state);
    return deployment.id;
  }, pause);
}

/** One commit status. The read-back takes the newest status of `context`, so an older one never stands in. */
function recordCommitStatus({ repository, sha, state, context, targetUrl, github = GITHUB, pause = pauseFor }) {
  const isNewest = () => {
    const newest = github.read(`repos/${repository}/commits/${sha}/statuses?per_page=100`).find((status) => status.context === context);
    return newest?.state === state && newest.target_url === targetUrl;
  };
  const write = () => github.write(`repos/${repository}/statuses/${sha}`, { state, context, target_url: targetUrl });
  retried(() => confirmedWrite(write, isNewest), pause);
}

function required(name) {
  if (!process.env[name]) throw new Error(`Missing ${name}`);
  return process.env[name];
}

function main([command, state, context]) {
  const repository = required("GITHUB_REPOSITORY");
  const sha = required("SOURCE_SHA");
  const runId = required("GITHUB_RUN_ID");
  if (command === "commit-status" && state && context) {
    const targetUrl = `${required("GITHUB_SERVER_URL")}/${repository}/actions/runs/${runId}`;
    recordCommitStatus({ repository, sha, state, context, targetUrl });
    return;
  }
  if (command !== "web-deployment") throw new Error("Usage: record-github.cjs web-deployment | commit-status <state> <context>");
  const environment = required("RELEASE_ENVIRONMENT");
  const url = required("DEPLOYMENT_URL");
  const digest = required("DIGEST");
  // The run is part of the identity: a rollback to an older image makes a new record, and a rerun of this run does not.
  const identity = { digest, run_id: runId };
  const id = recordDeployment({
    repository, sha, task: "deploy", environment, identity,
    create: {
      production_environment: environment === "production", description: `Web image ${digest}`,
      payload: { source_ref: required("SOURCE_REF"), sha, url, ...identity },
    },
    status: { state: "success", environment, environment_url: url },
  });
  console.log(`Web deployment ${id}: ${environment}, ${sha}`);
}

module.exports = { pauseFor, recordCommitStatus, recordDeployment };

if (require.main === module) {
  try {
    main(process.argv.slice(2));
  } catch (error) {
    console.error(`::error::${error.message}`);
    process.exitCode = 1;
  }
}
