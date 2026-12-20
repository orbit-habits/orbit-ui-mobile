/**
 * The staging proof of a ticket: a `proof:` item on the `Remaining:` line of its last merged pull request. The driver runs
 * it after the merge, in one headless run at a time, and writes the result on the ticket.
 */

import { isAncestor } from "./github.mjs"
import { healthUrl, webChanged } from "./release-train.mjs"
import { WORKER_LIMITS } from "./worker.mjs"

export const PROOF_ITEM = /^proof:\s*\S/i

/** An eval run takes far longer than a coordinator run, and one command of it can print nothing for a long time. */
export const PROOF_LIMITS = Object.freeze({ ...WORKER_LIMITS, hardCeilingMs: 3 * 60 * 60 * 1000, noProgressMs: 30 * 60 * 1000 })

/** A proof that gave no result runs again after this time, this many times in all. */
export const PROOF_RETRY_MS = 60 * 60 * 1000
export const PROOF_TRIES = 3
/** How long the driver waits for staging to serve the merge before the wait counts as a run with no result. */
export const PROOF_SERVE_MS = 24 * 60 * 60 * 1000

/** The first line of each record. The pass is an `owner-work-done` comment whose line meets no `owner-work:` item. */
export const PROOF_RECORDS = Object.freeze({
  passed: { kind: "owner-work-done", line: (pullNumber) => `Proof passed for #${pullNumber}` },
  failed: { kind: "proof-failed", line: (pullNumber) => `Proof failed for #${pullNumber}` },
  blocked: { kind: "proof-blocked", line: (pullNumber) => `Proof blocked for #${pullNumber}` },
})

const ANSWER_LINE = /^(Measured|Failed|Blocked):[ \t]*(\S.*)$/i

/** The answer of a proof run. Only a `Measured:` line with its `on <where>` passes, and a run with no answer line is blocked. */
export const parseProofAnswer = (text) => {
  const match = text.split("\n").map((line) => ANSWER_LINE.exec(line.trim())).findLast(Boolean)
  if (!match) return { outcome: "blocked", text: "the run ended with no answer line" }
  const [, word, rest] = match
  if (word.toLowerCase() !== "measured") return { outcome: word.toLowerCase(), text: rest }
  return /\bon[ \t]+\S/.test(rest) ? { outcome: "passed", text: `Measured: ${rest}` } : { outcome: "blocked", text: `the Measured line names no on <where>: ${rest}` }
}

/** The prompt of a proof run. */
export const proofOrder = ({ ticket, pull, items, measure }) => `Run the staging proof of ticket #${ticket.number}: ${ticket.title}

Its last pull request #${pull.number} merged as ${pull.mergeCommit.oid} in the ${ticket.repoKey} repository, and staging serves that commit. This checkout is the current main of the ui repository.

The Measure line of the ticket: ${measure}

The proof items:
${items.map((item) => `- ${item.replace(/^proof:\s*/i, "")}`).join("\n")}

TESTING.md says how to run each eval. The private credentials of the eval accounts are in \`~/.orbit-eval\`, and the grader is the Claude grader. Run the suggest-setup probe with \`node tools/lib/staging-smoke-sign-in.mjs\`. Add \`--stage schedule\` or \`--stage split\` when the proof item names that stage, and give the command a 10 minute timeout. Run against staging, never against production. Change no tracked file, commit nothing and write nothing to GitHub: the driver writes the record. Never print a token, a sign-in code or the content of a credentials file. Wait for the end of each command before you answer.

End your final message with exactly one of these lines and nothing after it:
- \`Measured: <value> on <where>\` when every proof item meets its pass bar.
- \`Failed: <what missed the bar>\` when a run gave a result under the bar.
- \`Blocked: <what is missing>\` when no run could give a result.`

/** The staging service that serves the merge of a repository. A landing merge has no proof target, so it waits for none. */
const SERVICE_OF = { api: "api", ui: "web" }

/** True when staging serves the merge commit, or when the commits that it lacks change no file of the web release. */
export const stagingServes = async (env, repoKey, sha) => {
  const service = SERVICE_OF[repoKey]
  if (service === undefined) return true
  const served = (await env.fetchJson(healthUrl(service, "staging"), {})).body?.commit
  if (!served) throw new Error(`the ${service} staging health answer names no commit`)
  if (served === sha || await isAncestor(repoKey, sha, served, { run: env.gh, slugOf: env.slugOf })) return true
  return service === "web" && !webChanged(await env.releasePorts.changedFiles(repoKey, served, sha))
}
