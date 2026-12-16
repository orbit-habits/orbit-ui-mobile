import { mkdirSync } from "node:fs"
import { join } from "node:path"

import { ciFinding, dayOf, failingRuns, gapFinding, holdsWorkflow, launchGates, orbitStatePath, readFinderState, readLaunchGates,stalePullFinding, stalePulls, writeFinderState } from "../lib/work-finder.mjs"
import { root, same } from "./_harness.mjs"

const NOW = Date.parse("2026-12-02T12:00:00Z")
const run = (workflowName, conclusion, minutesAgo, extra = {}) => ({ databaseId: 1000 - minutesAgo, workflowName, status: "completed", conclusion, createdAt: new Date(NOW - minutesAgo * 60000).toISOString(), url: `https://github.com/o/r/actions/runs/${1000 - minutesAgo}`, headSha: "a".repeat(40), ...extra })

const ciCases = () => {
  same("lib/work-finder.mjs: the newest finished run of a workflow decides, so a fixed workflow is no failure", failingRuns([run("Test", "failure", 30), run("Test", "success", 5), run("Lint", "failure", 10)]).map((entry) => entry.workflow), ["Lint"])
  same("lib/work-finder.mjs: a run that is not finished, cancelled or skipped is no failure", failingRuns([run("A", "", 1, { status: "in_progress" }), run("A", "cancelled", 2), run("B", "skipped", 1), run("C", "timed_out", 1)]).map((entry) => entry.workflow), ["C"])
  same("lib/work-finder.mjs: a failed manual dispatch run is no red main, and a failed push or schedule run is", failingRuns([run("Pullfrog", "failure", 1, { event: "workflow_dispatch" }), run("Desktop Build", "failure", 2, { event: "push" }), run("Codeql", "failure", 3, { event: "schedule" })]).map((entry) => entry.workflow), ["Desktop Build", "Codeql"])
  same("lib/work-finder.mjs: a newer dispatch run does not hide the push run of the same workflow", [failingRuns([run("Test", "success", 1, { event: "workflow_dispatch" }), run("Test", "failure", 5, { event: "push" })]).length, failingRuns([run("Test", "failure", 1, { event: "workflow_dispatch" }), run("Test", "success", 5, { event: "push" })]).length], [1, 0])
  same("lib/work-finder.mjs: an unfinished newest run keeps an older failing run of the workflow from being new work", failingRuns([run("A", "", 1, { status: "in_progress" }), run("A", "failure", 9)]).length, 0)
  const finding = ciFinding({ repoKey: "ui", slug: "o/r", run: failingRuns([run("Test", "failure", 3)])[0] })
  same("lib/work-finder.mjs: a failing run is a Bug finding keyed by its run id, so a new failing run is a new finding", [finding.key, finding.labels, finding.title], ["ci ui Test 997", ["repo:ui", "Bug"], "Main is red: Test in o/r"])
}

const pullCases = () => {
  const pull = (number, daysAgo, extra = {}) => ({ number, title: `Change ${number}`, url: `https://github.com/o/r/pull/${number}`, body: "Tracks thomasluizon/orbit-tickets#7", isDraft: false, updatedAt: new Date(NOW - daysAgo * 86400000).toISOString(), ...extra })
  const tickets = [{ number: 7, labels: [{ name: "needs:owner" }] }, { number: 8, labels: [{ name: "Bug" }] }]
  same("lib/work-finder.mjs: a pull request with no update for 3 days is stale", stalePulls({ pulls: [pull(1, 4, { body: "Tracks thomasluizon/orbit-tickets#8" }), pull(2, 1, { body: "Tracks thomasluizon/orbit-tickets#8" })], tickets, now: NOW }).map((entry) => entry.number), [1])
  same("lib/work-finder.mjs: a draft and a pull request of a ticket that the owner holds are not stale work", stalePulls({ pulls: [pull(1, 9), pull(2, 9, { body: "Tracks thomasluizon/orbit-tickets#8", isDraft: true })], tickets, now: NOW }).map((entry) => entry.number), [])
  same("lib/work-finder.mjs: a pull request with no Tracks line is stale work", stalePulls({ pulls: [pull(3, 5, { body: "" })], tickets, now: NOW }).map((entry) => entry.number), [3])
  same("lib/work-finder.mjs: a hold label on the pull request itself keeps it from the stale work", stalePulls({ pulls: [pull(4, 9, { body: "", labels: [{ name: "parked" }] }), pull(6, 9, { body: "", labels: [{ name: "needs:owner" }] })], tickets, now: NOW }), [])
  same("lib/work-finder.mjs: a ticket holds a workflow with any run id, and no workflow whose name only starts the same", ["Finding: ci ui Test 2 100", "Finding: ci ui Test 100"].map((body) => holdsWorkflow(body, "ci ui Test")), [false, true])
  same("lib/work-finder.mjs: a stale pull request is one Bug finding for the pull request", ((finding) => [finding.key, finding.labels])(stalePullFinding({ repoKey: "api", slug: "o/r", pull: pull(5, 4) })), ["stale-pr o/r#5", ["repo:api", "Bug"]])
}

const gapCases = () => {
  const note = "# Orbit State\n\n## Product\n\n- Product line.\n\n## Launch stage\n\nOrbit is in beta.\n\n## Launch gates\n\n- The gate is the launch pack.\n\n## Prices\n\n- 9.99\n"
  same("lib/work-finder.mjs: the launch gates are the Launch stage and Launch gates sections and no other", launchGates(note), "## Launch stage\n\nOrbit is in beta.\n\n## Launch gates\n\n- The gate is the launch pack.")
  same("lib/work-finder.mjs: a note with no launch section gives no gates", launchGates("# Orbit State\n\n## Prices\n\n- 9.99\n"), null)
  const audit = gapFinding({ gates: "GATES TEXT", date: "2026-12-02" })
  same("lib/work-finder.mjs: the gap audit is one optional finding for the day and holds the gate text", [audit.key, audit.optional, audit.body.includes("GATES TEXT"), audit.body.includes("Gap audit: none")], ["gap 2026-12-02", true, true, true])
  same("lib/work-finder.mjs: the gap audit reads the priority:first tickets and files its gap tickets with no priority label", [audit.body.includes("--label priority:first"), audit.body.includes("--label launch"), audit.body.includes("Add no priority label")], [true, false, true])
  same("lib/work-finder.mjs: the note lives in the brain vault under the owner's home", orbitStatePath("/Users/owner"), "/Users/owner/Developer/brain/2 Areas/10-19 Orbit Business/Orbit State.md")
  same("lib/work-finder.mjs: a home with no vault note gives no gates", readLaunchGates(join(root, "no-vault")), null)
}

const stateCases = () => {
  const directory = join(root, "work-finder-state")
  mkdirSync(directory, { recursive: true })
  same("lib/work-finder.mjs: an unreadable finder state is empty", readFinderState(directory), {})
  writeFinderState(directory, { gapAt: "2026-12-02T00:00:00.000Z" })
  same("lib/work-finder.mjs: the finder state keeps the time of the last gap audit", readFinderState(directory), { gapAt: "2026-12-02T00:00:00.000Z" })
  same("lib/work-finder.mjs: the day key is the UTC date", dayOf(NOW), "2026-12-02")
}

export const cases = () => {
  ciCases()
  pullCases()
  gapCases()
  stateCases()
}
