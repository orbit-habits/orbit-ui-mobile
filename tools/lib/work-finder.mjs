import { readFileSync, writeFileSync } from "node:fs"
import { homedir } from "node:os"
import { join } from "node:path"

/**
 * The work finder of the delivery driver. When a tick has a free worker slot and no admissible order, the driver looks for work
 * on a ladder and queues one finding for each hit. Each finding becomes a ticket of the tickets repository through the same
 * `/ticket --auto` run as every other finding, and the next tick drives it. The module holds the reads and the texts. It
 * writes no ticket and runs no worker. The engine work finder of the software factory
 * (`core/engine/finder.mjs`) uses the same ladder.
 *
 * The ladder, first hit first:
 * 1. failing-ci: the newest run of a workflow on main of a repository (a push or schedule run, never a manual dispatch run) failed, and no open ticket holds that workflow.
 * 2. alert: a Sentry issue or a security alert that no ticket holds (the hourly intake of the driver, run now).
 * 3. stale-pr: an open pull request with no update for 3 days, with no hold label on it or on its ticket.
 * 4. gap: once a day, an audit of the launch gates of the vault note `Orbit State.md` against the live state.
 */

/** The driver looks for work at most this often while it has a free slot and nothing to start. */
export const FINDER_EVERY_MS = 10 * 60 * 1000
export const GAP_EVERY_MS = 24 * 60 * 60 * 1000
export const STALE_PULL_MS = 3 * 24 * 60 * 60 * 1000
export const FINDER_FILE = "finder.json"
export const RUNGS = Object.freeze(["failing-ci", "alert", "stale-pr", "gap"])

/** The conclusions of a finished workflow run that mean the run failed. A cancelled or skipped run is no failure. */
const FAILED = new Set(["failure", "timed_out", "startup_failure"])
/** A ticket or a pull request with one of these labels waits for the owner or for a re-plan, so the pull request is no stale work of the driver. */
const HELD_LABELS = new Set(["needs:owner", "needs:conversation", "owner-work", "parked"])
const isHeld = (labels) => (labels ?? []).some((label) => HELD_LABELS.has(label.name ?? label))
const TRACKS = /^Tracks\s+\S+#(\d+)/im
const GATE_SECTIONS = new Set(["Launch stage", "Launch gates"])

/** The path of the vault note that holds the launch gates, under the owner's home. */
export const orbitStatePath = (home = homedir()) => join(home, "Developer", "brain", "2 Areas", "10-19 Orbit Business", "Orbit State.md")

/**
 * The workflow runs that fail on main: the newest run of each workflow, when it has finished and its conclusion is a failure.
 * A manual dispatch run is no main CI: the reviewer bot (`pullfrog.yml`) and the release train (`release.yml`, `android-release.yml`,
 * `ios-release.yml`) run on main by dispatch, and the train tickets its own failure. A dispatch run never hides the push or schedule run.
 */
export const failingRuns = (runs) => {
  const seen = new Set()
  const failing = []
  for (const run of [...runs].filter((entry) => entry.event !== "workflow_dispatch").sort((left, right) => Date.parse(right.createdAt) - Date.parse(left.createdAt))) {
    if (seen.has(run.workflowName)) continue
    seen.add(run.workflowName)
    // The newest run decides: while it has not finished, an older failing run is no new work.
    if (run.status !== "completed") continue
    if (FAILED.has(run.conclusion)) failing.push({ workflow: run.workflowName, id: run.databaseId, url: run.url, sha: run.headSha })
  }
  return failing
}

export const ciFinding = ({ repoKey, slug, run }) => ({
  key: `ci ${repoKey} ${run.workflow} ${run.id}`,
  workflowKey: `ci ${repoKey} ${run.workflow}`,
  title: `Main is red: ${run.workflow} in ${slug}`,
  labels: [`repo:${repoKey}`, "Bug"],
  body: `The newest finished run of the workflow ${run.workflow} on main of ${slug} failed: ${run.url}\n\nCommit: ${run.sha}\n\nRead the failing job, find the cause and fix it. A flaky check gets its own cause fixed, never a rerun.`,
})

/** True when the body of a ticket or of a driver notice names a run, of any run id, of the workflow that `workflowKey` names. */
export const holdsWorkflow = (body, workflowKey) => workflowKey !== undefined && String(body ?? "").split("\n").some((line) => line.trim().replace(/^.* filed no ticket for /, "").replace(/\. Last cause:.*$/, "").replace(/ \d+$/, "") === `Finding: ${workflowKey}`)

/** The open pull requests with no update for `STALE_PULL_MS`, except a draft and a pull request that is held itself or through its ticket. */
export const stalePulls = ({ pulls, tickets, now }) => {
  const held = new Set(tickets.filter((ticket) => isHeld(ticket.labels)).map((ticket) => ticket.number))
  return pulls.filter((pull) => {
    if (pull.isDraft || isHeld(pull.labels) || now - Date.parse(pull.updatedAt) < STALE_PULL_MS) return false
    const tracked = TRACKS.exec(pull.body ?? "")?.[1]
    return tracked === undefined || !held.has(Number(tracked))
  })
}

export const stalePullFinding = ({ repoKey, slug, pull }) => ({
  key: `stale-pr ${slug}#${pull.number}`,
  title: `Stale pull request: ${slug}#${pull.number}`,
  labels: [`repo:${repoKey}`, "Bug"],
  body: `The pull request ${pull.url} ("${pull.title}") has had no update since ${pull.updatedAt}.\n\nFind what blocks it (a failing check, a review finding, a conflict, a missing ticket line), fix the cause, and take it to the merge bar or close it with the reason.`,
})

/** The text of the launch sections of the vault note, or null when the note has none. */
export const launchGates = (note) => {
  const sections = []
  let keep = false
  for (const line of String(note).split(/\r?\n/)) {
    const heading = /^##\s+(.+?)\s*$/.exec(line)
    if (heading !== null) keep = GATE_SECTIONS.has(heading[1])
    if (keep) sections.push(line)
  }
  const text = sections.join("\n").trim()
  return text === "" ? null : text
}

/** The read of the launch sections, or null when the note cannot be read. */
export const readLaunchGates = (home) => {
  try { return launchGates(readFileSync(orbitStatePath(home), "utf8")) } catch { return null }
}

/** The gap audit of one day. It is optional: a run that finds no gap files no ticket, and the driver then asks nothing of the owner. */
export const gapFinding = ({ gates, date }) => ({
  key: `gap ${date}`,
  optional: true,
  title: `Launch gate audit ${date}`,
  labels: ["Improvement"],
  body: `Audit the launch gates of Orbit against the live state. The gates, from the vault note Orbit State.md:\n\n${gates}\n\nRead the live state: \`gh issue list --repo thomasluizon/orbit-tickets --label priority:first --state open\`, the open ticket queue, and each platform line above against its real source. A gap is one thing that stops a person from using the app, or one step of the launch pack that no open ticket holds. A gap that an open ticket already holds is no gap.\n\nFile one ticket for each gap, with one repo label and one of Bug or Improvement. Add no priority label: only the owner sets priority:first, and the guard of the driver refuses it. When there is no gap, file no ticket and end with the line "Gap audit: none".`,
})

/** The state of the finder: the day of the last gap audit. */
export const readFinderState = (stateDir) => {
  try { return JSON.parse(readFileSync(join(stateDir, FINDER_FILE), "utf8")) ?? {} } catch { return {} }
}

export const writeFinderState = (stateDir, state) => writeFileSync(join(stateDir, FINDER_FILE), `${JSON.stringify(state)}\n`)

export const dayOf = (ms) => new Date(ms).toISOString().slice(0, 10)
