import { existsSync, readFileSync } from "node:fs"

import { T, REPO_ROOT, check, orcaEnv, ownerStepsEnv, stage } from "./_harness.mjs"

const TOOL = "create-ticket.mjs"
const RECORDED = JSON.parse(readFileSync(new URL("../__fixtures__/drive-github.json", import.meta.url), "utf8"))
const ISSUE_URL = "https://github.com/thomasluizon/orbit-tickets/issues/900\n"

/** The gh calls of one creation, in order. A call that ran removes its marker file, so a marker that remains names a call that never ran. */
const createPlan = (label, { labels = RECORDED.ticketOperations.labels, boardExit = 0 } = {}) => {
  const markers = Object.fromEntries(["created", "board", "status"].map((step) => [step, stage(`create-ticket/${label}-${step}`, "pending")]))
  const bodyCapture = stage(`create-ticket/${label}-body`, "")
  return {
    markers,
    bodyCapture,
    plan: [
      { match: "label list --repo thomasluizon/orbit-tickets", stdout: JSON.stringify(labels) },
      { match: "issue create --repo thomasluizon/orbit-tickets", stdout: ISSUE_URL, removePath: markers.created, stdinFile: bodyCapture },
      { match: "DriveProjectItems", stdout: JSON.stringify(RECORDED.ticketStatus.projectItems) },
      { match: "DriveAddItem", stdout: JSON.stringify({ data: RECORDED.ticketOperations.addItem.data }), exit: boardExit, removePath: markers.board },
      { match: "DriveStatus", stdout: JSON.stringify(RECORDED.ticketStatus.update), removePath: markers.status },
    ],
  }
}

const SECTIONS = "\n## Best approach\n\nPrecedent: Rust RFCs need prior art: https://github.com/rust-lang/rfcs/blob/master/0000-template.md\nMeasure: none: no cost to measure\n\n## Every place\n\nSearch: `grep -rn x tools`\n"

const argv = (bodyFile) => ["--title", "Repair the harness", "--body-file", bodyFile, "--label", "repo:ui", "--label", "Improvement"]

export const cases = () => {
  check(TOOL, "refuses a missing label argument", ["--title", "x", "--body-file", "-"], { status: 2, stderr: /usage: create-ticket\.mjs/ })
  check(TOOL, "refuses a missing body file", ["--title", "x", "--body-file", "missing.md", "--label", "repo:ui"], { status: 2, stderr: /body could not be read/ })

  const bodyFile = stage("create-ticket/ticket.md", `Full ticket body\n${SECTIONS}`)
  const success = createPlan("success")
  const result = check(TOOL, "creates one issue and sets its board state", argv(bodyFile), { status: 0, stdout: /"number": 900[\s\S]*"status": "Todo"/ }, { env: orcaEnv(success.plan), cwd: REPO_ROOT })
  T(
    `${TOOL}: every creation write ran and the body travelled through stdin`,
    Object.values(success.markers).every((marker) => !existsSync(marker)) && readFileSync(success.bodyCapture, "utf8") === `Full ticket body\n${SECTIONS}`,
    result.stderr,
  )

  const unknownLabel = createPlan("unknown-label", { labels: [{ name: "repo:ui" }] })
  check(TOOL, "an unknown label refuses before issue creation", argv(bodyFile), { status: 1, stderr: /Unknown ticket label\(s\): Improvement/ }, { env: orcaEnv(unknownLabel.plan) })
  T(`${TOOL}: the unknown-label refusal wrote nothing`, existsSync(unknownLabel.markers.created))

  const bugLabels = [...RECORDED.ticketOperations.labels, { name: "Bug" }]
  const bugArgv = (file) => ["--title", "Repair the harness", "--body-file", file, "--label", "repo:ui", "--label", "Bug"]
  const noClass = createPlan("bug-no-class", { labels: bugLabels })
  check(TOOL, "refuses a Bug ticket with no Class line", bugArgv(stage("create-ticket/bug-no-class.md", "Problem\n\n## Permanent fix\n\neslint-rules/x.cjs\n")), { status: 1, stderr: /ticket check refuses[\s\S]*Class: <name>/ }, { env: orcaEnv(noClass.plan) })
  T(`${TOOL}: the refusal of a Bug ticket with no Class line made no GitHub write`, Object.values(noClass.markers).every((marker) => existsSync(marker)))

  const noFix = createPlan("bug-no-fix", { labels: bugLabels })
  noFix.plan.unshift({ match: "issue list --repo thomasluizon/orbit-tickets", stdout: "[]" })
  check(TOOL, "refuses a Bug ticket with no Permanent fix section", bugArgv(stage("create-ticket/bug-no-fix.md", "Class: Clipped label\n")), { status: 1, stderr: /## Permanent fix/ }, { env: orcaEnv(noFix.plan) })
  T(`${TOOL}: the refusal of a Bug ticket with no Permanent fix section made no GitHub write`, Object.values(noFix.markers).every((marker) => existsSync(marker)))

  const sound = createPlan("bug-sound", { labels: bugLabels })
  sound.plan.unshift({ match: "issue list --repo thomasluizon/orbit-tickets", stdout: "[]" })
  check(TOOL, "creates a sound Bug ticket after it reads the class board", bugArgv(stage("create-ticket/bug-sound.md", `Class: Clipped label\n\n## Permanent fix\n\neslint-rules/label-fit.cjs\n${SECTIONS}`)), { status: 0, stdout: /"number": 900/ }, { env: orcaEnv(sound.plan), cwd: REPO_ROOT })
  T(`${TOOL}: a sound Bug ticket ran every creation write`, Object.values(sound.markers).every((marker) => !existsSync(marker)))

  const launchLabels = [...RECORDED.ticketOperations.labels, { name: "launch" }]
  const launchArgv = (file, ...extra) => [...argv(file), "--label", "launch", ...extra]
  const unmarked = createPlan("launch-unmarked", { labels: launchLabels })
  check(TOOL, "refuses the launch label with no --stops-use", launchArgv(bodyFile), { status: 1, stderr: /launch\` label needs stopsUse/ }, { env: orcaEnv(unmarked.plan) })
  T(`${TOOL}: the refusal of the launch label made no GitHub write`, Object.values(unmarked.markers).every((marker) => existsSync(marker)))
  const marked = createPlan("launch-marked", { labels: launchLabels })
  check(TOOL, "creates a ticket with the launch label after --stops-use", launchArgv(bodyFile, "--stops-use"), { status: 0, stdout: /"number": 900/ }, { env: orcaEnv(marked.plan) })
  T(`${TOOL}: a ticket with the launch label and --stops-use ran every creation write`, Object.values(marked.markers).every((marker) => !existsSync(marker)))

  const noBest = createPlan("no-best")
  check(TOOL, "refuses a ticket with no Best approach section and no Every place section", argv(stage("create-ticket/no-best.md", "Full ticket body\n")), { status: 1, stderr: /ticket check refuses[\s\S]*## Best approach[\s\S]*## Every place/ }, { env: orcaEnv(noBest.plan) })
  T(`${TOOL}: the refusal of a ticket with no Best approach section made no GitHub write`, Object.values(noBest.markers).every((marker) => existsSync(marker)))

  const withBest = (lines, place = "Search: x") => stage(`create-ticket/best-${lines.length}.md`, `Body\n\n## Best approach\n\n${lines}\n\n## Every place\n\n${place}\n`)
  const noLink = createPlan("no-link")
  check(TOOL, "refuses a Precedent line with no https link and names the line", argv(withBest("Precedent: Duolingo uses Rive\nMeasure: none: no cost")), { status: 1, stderr: /Precedent:[\s\S]*https:\/\// }, { env: orcaEnv(noLink.plan) })
  T(`${TOOL}: the refusal of a Precedent with no link made no GitHub write`, Object.values(noLink.markers).every((marker) => existsSync(marker)))
  const noMeasure = createPlan("no-measure")
  check(TOOL, "refuses a Best approach section with no Measure line and names the line", argv(withBest("Precedent: Rive https://rive.app/blog")), { status: 1, stderr: /needs a `Measure:` line/ }, { env: orcaEnv(noMeasure.plan) })
  T(`${TOOL}: the refusal of a missing Measure line made no GitHub write`, Object.values(noMeasure.markers).every((marker) => existsSync(marker)))
  const noSearch = createPlan("no-search")
  check(TOOL, "refuses an Every place section with no Search line", argv(withBest("Precedent: none: searched rive.app\nMeasure: none: no cost", "- tools/a.mjs")), { status: 1, stderr: /needs a `Search:` line/ }, { env: orcaEnv(noSearch.plan) })
  T(`${TOOL}: the refusal of a missing Search line made no GitHub write`, Object.values(noSearch.markers).every((marker) => existsSync(marker)))
  const none = createPlan("none")
  check(TOOL, "creates a ticket whose Precedent and Measure are none with a reason", argv(withBest("Precedent: none: searched rive.app and lottiefiles.com\nMeasure: none: no cost to measure")), { status: 0, stdout: /"number": 900/ }, { env: orcaEnv(none.plan), cwd: REPO_ROOT })

  const repeated = (lines) => stage(`create-ticket/repeated-${lines.length}.md`, `Body\n\n## Scope\n\nPoll the board every 60 seconds.\n\n## Best approach\n\nPrecedent: GitHub GraphQL limits https://docs.github.com/en/graphql/overview/rate-limits-and-query-limits-for-the-graphql-api\n${lines}\n\n## Every place\n\nSearch: x\n`)
  const noCost = createPlan("no-cost")
  check(TOOL, "refuses a ticket for repeated work with no Cost line and names the line", argv(repeated("Measure: none: no profile")), { status: 1, stderr: /needs a `Cost:` line[\s\S]*cannot carry `Measure: none`/ }, { env: orcaEnv(noCost.plan) })
  T(`${TOOL}: the refusal of a missing Cost line made no GitHub write`, Object.values(noCost.markers).every((marker) => existsSync(marker)))
  const withCost = createPlan("with-cost")
  check(TOOL, "creates a ticket for repeated work with a Cost line and a measured Measure line", argv(repeated("Cost: board read: 4000 points per hour and 40000 at ten times the board: 5000 points per hour\nMeasure: 125 points a tick, target under 4000 on the real board")), { status: 0, stdout: /"number": 900/ }, { env: orcaEnv(withCost.plan), cwd: REPO_ROOT })
  T(`${TOOL}: a ticket for repeated work with a Cost line ran every creation write`, Object.values(withCost.markers).every((marker) => !existsSync(marker)))

  const ownerEnv = (plan) => ({ ...orcaEnv(plan), ...ownerStepsEnv("create-ticket/owner-steps") })
  const robotStep = createPlan("robot-step")
  check(TOOL, "refuses a ticket that gives the owner a step outside the allowed list and names the step", argv(stage("create-ticket/robot-step.md", `Full ticket body\nThe owner rejects the build in the store console.\n${SECTIONS}`)), { status: 1, stderr: /gives the owner only[\s\S]*- The owner rejects the build in the store console\./ }, { env: ownerEnv(robotStep.plan) })
  T(`${TOOL}: the refusal of a robot step made no GitHub write`, Object.values(robotStep.markers).every((marker) => existsSync(marker)))
  const allowedStep = createPlan("allowed-step")
  check(TOOL, "creates a ticket whose only owner step is in the allowed list", argv(stage("create-ticket/allowed-step.md", `Full ticket body\nType the SMS code when the robot asks.\n${SECTIONS}`)), { status: 0, stdout: /"number": 900/ }, { env: ownerEnv(allowedStep.plan), cwd: REPO_ROOT })
  T(`${TOOL}: a ticket with an allowed owner step ran every creation write`, Object.values(allowedStep.markers).every((marker) => !existsSync(marker)))

  const boardFailure = createPlan("board-failure", { boardExit: 1 })
  check(TOOL, "a failed board add stops the creation sequence", argv(bodyFile), { status: 1, stderr: /DriveAddItem[\s\S]* failed/ }, { env: orcaEnv(boardFailure.plan) })
  T(`${TOOL}: a failed board add writes no Status afterward`, existsSync(boardFailure.markers.status))
}
