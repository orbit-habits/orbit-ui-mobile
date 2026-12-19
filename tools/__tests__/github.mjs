/** Table tests of the required checks file: its shape, its reads, the protection write and the merge bar that follows it. */

import { spawnSync } from "node:child_process"
import { mkdirSync, readFileSync, writeFileSync } from "node:fs"
import { dirname, join } from "node:path"

import { REQUIRED_CHECKS_FILE, requiredChecksOf } from "../lib/github-read.mjs"
import { bodyFindings, readRepositoryState, sentryCandidate, sentryLatestEvent } from "../lib/github.mjs"
import { FIRST_STEP_PROBLEMS, PRIORITY_LABEL, bestApproachOf, capAfterReview, checkTicket, classOf, closesTicket, closingLines, createTicket, driverLockedLabels, ensureOnBoard, editLabels, everyPlaceOf, gateSealHolds, isAncestor, isPartProblem, lockReport, measureOf, mergeBar, ownerGateReviewsOf, ownerLockReviewsOf, pathLockOf, permanentFixKinds, permanentFixOf, priorityLabelProblem, protectionForMerge, pullLockGrant, pullOverCap, pullfrogWeek, readBoardFor, readProtectionChecks, readRequiredChecksFile, readTicket, readTickets, sameRequiredChecks, trackedMergeSha, trackedSearch, tracksOf, updateBody, updatePullBody, withPermanentFixPaths, writeProtectionChecks } from "../lib/github.mjs"
import { REPO_ROOT, T, pullComments, root, same } from "./_harness.mjs"

const HEAD = "a".repeat(40)
const ACTIONS = 15368
const PULLFROG = 1768019

const required = (...contexts) => ({ strict: false, checks: contexts.map((context) => ({ context, app_id: ACTIONS })) })
const protectionOf = (...contexts) => contexts.map((context) => ({ context, appId: ACTIONS }))
const green = (name, appId = ACTIONS, conclusion = "SUCCESS") => ({ __typename: "CheckRun", databaseId: 1, name, status: "COMPLETED", conclusion, startedAt: "2026-11-20T09:00:00Z", detailsUrl: "", checkSuite: { app: { databaseId: appId } } })

/** A pull request that holds the bar apart from its checks: protection requires `Checks`, and only `PR Tests` reports. */
const pull = (extra = {}) => ({
  number: 30, state: "OPEN", draft: false, author: "thomasluizon", labels: [], headSha: HEAD, tracks: 7, body: "Tracks thomasluizon/orbit-tickets#7", ticketRepository: "thomasluizon/orbit-tickets", projectOwner: "thomasluizon", mergeState: "BLOCKED", changedFiles: 1, diffFiles: [], files: [REQUIRED_CHECKS_FILE], commitMessages: ["ci: rename a required check"], commits: [{ sha: HEAD, parents: 1 }],
  checks: [green("PR Tests")], checksComplete: true, requiredChecks: protectionOf("Checks"),
  reviews: [{ state: "APPROVED", commit: HEAD, submittedAt: "2026-11-20T10:00:00Z", body: "", author: "pullfrog", blocking: [] }], threads: [], threadsComplete: true,
  requiredChecksChange: { base: required("Checks"), head: required("PR Tests") }, ...extra,
})

const barCases = () => {
  same("lib/github.mjs: a head file that drops Checks and adds PR Tests passes the bar with PR Tests green and no Checks run", mergeBar(pull()), [])
  same("lib/github.mjs: a head file that creates the list stands for the protection", mergeBar(pull({ requiredChecksChange: { base: null, head: required("PR Tests") } })), [])
  same("lib/github.mjs: a pull request with no change of the file keeps the protection", mergeBar(pull({ requiredChecksChange: null })), ["required-check-missing:Checks", "merge-state:BLOCKED"])
  same("lib/github.mjs: a check that the head file adds must report", mergeBar(pull({ checks: [] })), ["required-check-missing:PR Tests"])
  same("lib/github.mjs: a check that the head file adds must come from its app", mergeBar(pull({ checks: [green("PR Tests", 1)] })), ["required-check-missing:PR Tests"])
  same("lib/github.mjs: an added check with a null app id accepts every app", mergeBar(pull({ checks: [green("PR Tests", 1)], requiredChecksChange: { base: required("Checks"), head: { strict: false, checks: [{ context: "PR Tests", app_id: null }] } } })), [])
  same("lib/github.mjs: a branch behind its base keeps a check that the base gained", mergeBar(pull({ requiredChecks: protectionOf("Checks", "Gained") })), ["required-check-missing:Gained"])
  same("lib/github.mjs: a branch behind its base does not bring back a check that the base removed", mergeBar(pull({ requiredChecks: [], mergeState: "CLEAN", requiredChecksChange: { base: required("Old"), head: required("Old", "PR Tests") } })), [])
  same("lib/github.mjs: a head file of another shape fails the bar and keeps the protection", mergeBar(pull({ requiredChecksChange: { base: required("Checks"), head: null } })), ["required-checks-invalid", "required-check-missing:Checks", "merge-state:BLOCKED"])
  same("lib/github.mjs: BLOCKED with no removed check still fails the bar", mergeBar(pull({ requiredChecksChange: { base: required("Checks"), head: required("Checks", "PR Tests") }, checks: [green("Checks"), green("PR Tests")] })), ["merge-state:BLOCKED"])
  same("lib/github.mjs: BLOCKED fails the bar when the removed check reports on the head", mergeBar(pull({ checks: [green("Checks"), green("PR Tests")] })), ["merge-state:BLOCKED"])
  same("lib/github.mjs: another merge state fails the bar of a change that removes a check", mergeBar(pull({ mergeState: "DIRTY" })), ["merge-state:DIRTY"])
  same("lib/github.mjs: a removed check that failed on the head still fails the bar", mergeBar(pull({ checks: [green("Checks", ACTIONS, "FAILURE"), green("PR Tests")] })), ["check-not-green:Checks", "merge-state:BLOCKED"])
}

const protectionCases = () => {
  const current = required("Checks", "Guards")
  const change = { base: current, head: required("Guards", "PR Tests") }
  same("lib/github.mjs: the protection of a merge drops the removed check, adds the new one and keeps strict", protectionForMerge({ ...current, strict: true }, change), { ...required("Guards", "PR Tests"), strict: true })
  same("lib/github.mjs: a change that only adds a check needs no protection write before the merge", protectionForMerge(current, { base: current, head: required("Checks", "Guards", "PR Tests") }), null)
  T("lib/github.mjs: the order of the checks does not matter", sameRequiredChecks(required("a", "b"), required("b", "a")))
  same("lib/github.mjs: another strict value, app id or check is a difference", [
    sameRequiredChecks(required("a"), { ...required("a"), strict: true }),
    sameRequiredChecks(required("a"), { strict: false, checks: [{ context: "a", app_id: 1 }] }),
    sameRequiredChecks(required("a"), required("a", "b")),
    sameRequiredChecks(required("a", "b"), required("a")),
  ], [false, false, false, false])
}

const shapeCases = () => {
  same("lib/github-read.mjs: the app id -1 reads as every app", requiredChecksOf({ strict: false, checks: [{ context: "a", app_id: -1 }] }), { strict: false, checks: [{ context: "a", app_id: null }] })
  const wrong = [null, {}, { strict: "no", checks: [{ context: "a", app_id: 1 }] }, { strict: false, checks: [] }, { strict: false, checks: [{ context: "", app_id: 1 }] }, { strict: false, checks: [{ context: "a" }] }, { strict: false, checks: [{ context: "a", app_id: "1" }] }, { strict: false, contexts: ["a"] }]
  same("lib/github-read.mjs: another shape is refused", wrong.map(requiredChecksOf), wrong.map(() => null))
  const file = requiredChecksOf(JSON.parse(readFileSync(join(REPO_ROOT, REQUIRED_CHECKS_FILE), "utf8")))
  T(`${REQUIRED_CHECKS_FILE}: the committed file has the shape that the driver applies`, file !== null)
  T(`${REQUIRED_CHECKS_FILE}: the committed file requires no check of the Pullfrog app, whose review state owns its checks`, file?.checks.every((check) => check.app_id !== PULLFROG))
  T(`${REQUIRED_CHECKS_FILE}: the committed file names each check once`, new Set(file?.checks.map((check) => check.context)).size === file?.checks.length)
}

/** The recorded shape of `GET /repos/{owner}/{repo}/contents/{path}?ref=<sha>`: base64 content in lines of 60 characters. */
const contents = (text) => JSON.stringify({ name: "required-checks.json", path: REQUIRED_CHECKS_FILE, type: "file", content: `${Buffer.from(text).toString("base64").match(/.{1,60}/g).join("\n")}\n`, encoding: "base64" })

/** A repository whose origin names `slug`, which is how the adapter finds the repository of a key. */
const stageRepository = (slug) => {
  const path = join(root, "required-checks")
  mkdirSync(path, { recursive: true })
  for (const args of [["init", "-q"], ["remote", "add", "origin", `https://github.com/${slug}.git`]]) {
    const result = spawnSync("git", ["-C", path, ...args], { encoding: "utf8" })
    if (result.status !== 0) throw new Error(`git ${args.join(" ")} failed: ${result.stderr}`)
  }
  return path
}

const adapterCases = async () => {
  const slug = "thomasluizon/orbit-ui-mobile"
  const config = { tickets: { repository: "thomasluizon/orbit-tickets" }, repos: { ui: stageRepository(slug) } }
  const seams = (answer) => {
    const calls = []
    return { calls, config, run: async (args, options = {}) => { calls.push({ text: args.join(" "), input: options.input }); return answer(args) } }
  }
  const fails = (message) => () => { throw new Error(message) }

  const found = seams(() => contents(JSON.stringify(required("PR Tests"))))
  same("lib/github.mjs: the file at a ref is read through the contents endpoint", [await readRequiredChecksFile("ui", HEAD, found), found.calls.map((call) => call.text)], [{ required: required("PR Tests") }, [`api repos/${slug}/contents/.github/required-checks.json?ref=${HEAD}`]])
  same("lib/github.mjs: a ref with no file reads as null", await readRequiredChecksFile("ui", HEAD, seams(fails(`gh api repos/${slug}/contents/x failed: gh: Not Found (HTTP 404)`))), null)
  same("lib/github.mjs: a file that is not JSON has no required checks", await readRequiredChecksFile("ui", HEAD, seams(() => contents("{ not json"))), { required: null })
  const refused = await readRequiredChecksFile("ui", HEAD, seams(fails("gh api failed: gh: Server Error (HTTP 502)"))).catch((error) => error.message)
  T("lib/github.mjs: a read that fails for another reason is no missing file", /HTTP 502/.test(refused), String(refused))

  const answer = { url: "u", strict: true, contexts: ["a", "b"], contexts_url: "c", checks: [{ context: "a", app_id: ACTIONS }, { context: "b", app_id: null }] }
  const read = seams(() => JSON.stringify(answer))
  same("lib/github.mjs: the protection reads in the shape of the file", [await readProtectionChecks("ui", "main", read), read.calls[0].text], [{ strict: true, checks: answer.checks }, `api repos/${slug}/branches/main/protection/required_status_checks`])
  const written = seams(() => "{}")
  await writeProtectionChecks("ui", "main", { strict: false, checks: answer.checks }, written)
  same("lib/github.mjs: the protection write is one PATCH that sends -1 for every app", [written.calls.map((call) => call.text), JSON.parse(written.calls[0].input)], [[`api repos/${slug}/branches/main/protection/required_status_checks --method PATCH --input -`], { strict: false, checks: [{ context: "a", app_id: ACTIONS }, { context: "b", app_id: -1 }] }])

  const note = (id) => ({ id, url: `https://example.test/c/${id}`, body: `Note ${id}`, createdAt: "2026-11-20T00:00:00Z", author: { login: "thomasluizon" } })
  const issue = (comments, hasNextPage) => ({ data: { repository: { issue: { number: 7, title: "T", body: null, state: "CLOSED", createdAt: "2026-11-01T00:00:00Z", labels: { nodes: [{ name: "Bug" }] }, comments: { pageInfo: { hasNextPage, endCursor: hasNextPage ? "c1" : null }, nodes: comments } } } } })
  const paged = seams((args) => JSON.stringify(args.join(" ").includes("query DriveComments") ? issue([note("C2")], false) : issue([note("C1")], true)))
  const ticket = await readTicket(7, paged)
  same("lib/github.mjs: readTicket reads a closed ticket and a second page of comments", [ticket.number, ticket.state, ticket.body, ticket.labels, ticket.comments.map((entry) => entry.id), paged.calls.length], [7, "CLOSED", "", ["Bug"], ["C1", "C2"], 2])
  const missing = await readTicket(8, seams(() => JSON.stringify({ data: { repository: { issue: null } } }))).catch((error) => error.message)
  T("lib/github.mjs: readTicket refuses a ticket that does not exist", /does not exist/.test(String(missing)), String(missing))
  const edited = seams(() => "")
  await updateBody(7, "New body", edited)
  same("lib/github.mjs: updateBody sends the body on stdin to gh issue edit", [edited.calls.map((call) => [call.text, call.input])], [[[`issue edit 7 --repo thomasluizon/orbit-tickets --body-file -`, "New body"]]])
  const blank = await updateBody(7, " ", edited).catch((error) => error.message)
  T("lib/github.mjs: updateBody refuses an empty body", /non-empty/.test(String(blank)) && edited.calls.length === 1, String(blank))
  const pullEdited = seams(() => "")
  await updatePullBody("ui", 30, "New pull body", pullEdited)
  same("lib/github.mjs: updatePullBody sends the body on stdin to gh pr edit", pullEdited.calls.map((call) => [call.text, call.input]), [["pr edit 30 --repo thomasluizon/orbit-ui-mobile --body-file -", "New pull body"]])
  const blankPull = await updatePullBody("ui", 30, " ", pullEdited).catch((error) => error.message)
  T("lib/github.mjs: updatePullBody refuses an empty body", /non-empty/.test(String(blankPull)) && pullEdited.calls.length === 1, String(blankPull))

  const sinceIso = "2026-11-22T12:00:00Z"
  const emptyWeek = seams(() => JSON.stringify([{ number: 2700, createdAt: "2026-11-21T08:00:00Z", mergedAt: "2026-11-22T09:00:00Z" }]))
  same("lib/github.mjs: pullfrogWeek skips runs when no pull request merged at or after sinceIso", [await pullfrogWeek("ui", sinceIso, emptyWeek), emptyWeek.calls.map((call) => call.text)], [{ pulls: 0, minutes: 0 }, [`pr list --repo ${slug} --state merged --search merged:>=2026-11-22 --json number,createdAt,mergedAt --limit 1000`]])
  const noiseRuns = (count, day, baseId) => Array.from({ length: count }, (_, index) => ({
    databaseId: baseId + index, createdAt: `${day}T12:00:00Z`, startedAt: `${day}T12:00:00Z`, updatedAt: `${day}T12:01:00Z`, displayTitle: "Respond to mention on #9999 [other]",
  }))
  const allWeekRuns = [
    { databaseId: 1, createdAt: "2026-11-18T19:00:00Z", startedAt: "2026-11-18T19:00:00Z", updatedAt: "2026-11-18T19:10:00Z", displayTitle: "Respond to mention on #2491 [early]" },
    { databaseId: 2, createdAt: "2026-11-22T10:00:00Z", startedAt: "2026-11-22T10:00:00Z", updatedAt: "2026-11-22T10:30:00Z", displayTitle: "Respond to mention on #2700 [oldpr]" },
    ...noiseRuns(600, "2026-11-25", 100),
    ...noiseRuns(600, "2026-11-28", 1000),
    { databaseId: 3, createdAt: "2026-11-29T19:00:00Z", startedAt: "2026-11-29T19:00:00Z", updatedAt: "2026-11-29T19:20:00Z", displayTitle: "Respond to mention on #24910 [prefix]" },
    { databaseId: 4, createdAt: "2026-11-29T19:10:00Z", startedAt: "2026-11-29T19:10:00Z", updatedAt: "2026-11-29T19:15:00Z", displayTitle: "Respond to mention on #2732 [ab12c]" },
    { databaseId: 5, createdAt: "2026-11-29T19:11:00Z", startedAt: "0001-01-01T00:00:00Z", updatedAt: "2026-11-29T19:12:00Z", displayTitle: "Respond to mention on #2732 [queue]" },
    { databaseId: 6, createdAt: "2026-11-29T19:58:16Z", startedAt: "2026-11-29T19:58:16Z", updatedAt: "2026-11-29T20:04:46Z", displayTitle: "Respond to mention on #2491 [od0ry]" },
    { databaseId: 7, createdAt: "2026-11-29T20:08:32Z", startedAt: "2026-11-29T20:08:32Z", updatedAt: "2026-11-29T20:12:02Z", displayTitle: "Respond to mention on #2491 [puqaj]" },
  ]
  const inCreatedSpec = (createdAt, spec) => {
    const day = createdAt.slice(0, 10)
    if (spec.startsWith(">=")) return day >= spec.slice(2)
    const [from, to] = spec.split("..")
    return day >= from && day <= to
  }
  const weekSeam = seams((args) => {
    if (args[0] === "pr") {
      return JSON.stringify([
        { number: 2491, createdAt: "2026-11-18T10:00:00Z", mergedAt: "2026-11-29T20:13:37Z" },
        { number: 2732, createdAt: "2026-11-29T18:50:00Z", mergedAt: "2026-11-29T19:26:15Z" },
        { number: 2700, createdAt: "2026-11-20T10:00:00Z", mergedAt: "2026-11-22T11:59:59Z" },
      ])
    }
    const spec = args[args.indexOf("--created") + 1]
    return JSON.stringify([...allWeekRuns].filter((run) => inCreatedSpec(run.createdAt, spec)).sort((left, right) => right.createdAt.localeCompare(left.createdAt)).slice(0, 1000))
  })
  same("lib/github.mjs: pullfrogWeek reads consecutive windows past 1,000 total runs and sums every run naming a merged pull request", await pullfrogWeek("ui", sinceIso, weekSeam), { pulls: 2, minutes: 25 })
  const cappedRunsSeam = seams((args) => JSON.stringify(args[0] === "pr"
    ? [{ number: 2732, createdAt: "2026-11-29T18:50:00Z", mergedAt: "2026-11-29T19:26:15Z" }]
    : noiseRuns(1000, "2026-11-29", 1)))
  const cappedRunsError = await pullfrogWeek("ui", sinceIso, cappedRunsSeam).then(() => "resolved", (error) => error.message)
  T("lib/github.mjs: pullfrogWeek throws when one run window hits GitHub's 1,000-run search cap", /1,?000/.test(cappedRunsError), cappedRunsError)
  const cappedPullsSeam = seams(() => JSON.stringify(Array.from({ length: 1000 }, (_, index) => ({ number: index + 1, createdAt: "2026-11-29T18:00:00Z", mergedAt: "2026-11-29T19:00:00Z" }))))
  const cappedPullsError = await pullfrogWeek("ui", sinceIso, cappedPullsSeam).then(() => "resolved", (error) => error.message)
  T("lib/github.mjs: pullfrogWeek throws when the merged pull request search hits GitHub's 1,000-result cap", /1,?000/.test(cappedPullsError), cappedPullsError)

  const slugCalls = []
  const slugOnly = {
    slugOf: (key) => `example/${key}`,
    run: async (args) => (slugCalls.push(args.join(" ")), args.join(" ").includes("/compare/") ? "ahead\n" : args[0] === "pr" ? JSON.stringify([{ number: 4, body: "Tracks example/tickets#7", mergedAt: "2026-11-20T00:00:00Z", mergeCommit: { oid: HEAD } }]) : "[]"),
  }
  same("lib/github.mjs: slugOf seams resolve repository and ticket slugs without reading config or git remotes", [await isAncestor("missing", HEAD, "b".repeat(40), slugOnly), await trackedMergeSha("missing", 7, slugOnly), await readBoardFor({ number: 9, body: "Class: Clipped label" }, slugOnly), slugCalls], [
    true, HEAD, [], [`api repos/example/missing/compare/${HEAD}...${"b".repeat(40)} --jq .status`, 'pr list --repo example/missing --state merged --search "Tracks example/tickets#7" in:body --json number,body,mergedAt,mergeCommit --limit 50', "pr list --repo example/missing --state merged --json number,body,mergedAt,mergeCommit --limit 100", 'issue list --repo example/tickets --state all --search "Class: Clipped label" in:body --limit 200 --json number,state,body,labels'],
  ])
  const bare = { ...slugOnly, run: async () => JSON.stringify([{ number: 4, body: "Tracks example/tickets#7", mergedAt: "2026-11-20T00:00:00Z" }]) }
  same("lib/github.mjs: trackedMergeSha adds no fallback for a merged pull request with no merge commit", await trackedMergeSha("missing", 7, bare).catch((error) => error.name), "TypeError")
}

const FIX = "## Permanent fix\n\n"
const SECTIONS = "\n\n## Best approach\n\nPrecedent: Rust RFCs need prior art: https://example.test/rfc\nMeasure: none: no cost to measure\n\n## Every place\n\nSearch: `grep -rn x tools`\n"
const bug = (fix, name = "Clipped label") => `Problem\n\nClass: ${name}\n\n${fix}${SECTIONS}`
const part = (number, line = `## Part ${number} of 2: Build it`, extra = {}) => ({ number, url: `https://example.test/c/${number}`, body: `${line}\n\nWork`, createdAt: `2026-11-2${number}T00:00:00Z`, kind: null, ...extra })

const BEST = "## Best approach\n\n"
const RFC = "https://github.com/rust-lang/rfcs/blob/master/0000-template.md"
const best = (lines) => `Problem\n\n${BEST}${lines}\n\n## Every place\n\nSearch: \`grep -rn x tools\`\n- \`tools/a.mjs\`\n`

/** The readers of the `## Best approach` and `## Every place` sections of a ticket body. */
const sectionCases = () => {
  const N = "lib/github.mjs: bestApproachOf, measureOf and everyPlaceOf"
  same(`${N}: a body with no section reads null`, [bestApproachOf("Problem"), measureOf("Problem"), everyPlaceOf("Problem"), bestApproachOf(null)], [null, null, null, null])
  const sound = best(`Precedent: Rust RFCs need prior art: ${RFC}.\n- Precedent: Lighthouse CI fails a build on a number (https://example.test/lhci).\nMeasure: open tickets without both sections, target 0, on the live board\nRejected: a rule in a skill only, because nothing enforced it.\nRejected: one CI job for each rule.`)
  same(`${N}: a sound section reads every line`, bestApproachOf(sound), {
    precedents: [{ none: false, link: RFC, text: `Rust RFCs need prior art: ${RFC}.` }, { none: false, link: "https://example.test/lhci", text: "Lighthouse CI fails a build on a number (https://example.test/lhci)." }],
    measure: { real: true, text: "open tickets without both sections, target 0, on the live board" },
    rejected: ["a rule in a skill only, because nothing enforced it.", "one CI job for each rule."],
  })
  same(`${N}: a precedent with no link has no link and is not none`, bestApproachOf(best("Precedent: Duolingo uses Rive for this")).precedents, [{ none: false, link: null, text: "Duolingo uses Rive for this" }])
  same(`${N}: a link without https is no link`, bestApproachOf(best("Precedent: Rive at http://rive.app/blog")).precedents[0].link, null)
  same(`${N}: none with searches is a valid precedent`, bestApproachOf(best("Precedent: none: searched rive.app and lottiefiles.com for a habit mascot")).precedents, [{ none: true, link: null, text: "none: searched rive.app and lottiefiles.com for a habit mascot" }])
  same(`${N}: none with no searches is not valid`, bestApproachOf(best("Precedent: none:")).precedents, [{ none: false, link: null, text: "none:" }])
  same(`${N}: a missing Measure line reads null`, [measureOf(best("Precedent: a https://example.test/a")), bestApproachOf(best("Precedent: a https://example.test/a")).measure], [null, null])
  same(`${N}: a Measure line outside the section is ignored`, measureOf(`Measure: 3 ms\n\n${BEST}Precedent: a https://example.test/a`), null)
  same(`${N}: a real Measure line`, measureOf(best("Measure: frame time under 8 ms on a Pixel 6")), { real: true, text: "frame time under 8 ms on a Pixel 6" })
  same(`${N}: Measure none with a reason`, measureOf(best("Measure: none: the change has no cost to measure")), { real: false, reason: "the change has no cost to measure" })
  same(`${N}: Measure none with no reason reads null`, [measureOf(best("Measure: none:")), measureOf(best("Measure: none"))], [null, null])
  same(`${N}: the section ends at the next heading and a CRLF body reads`, bestApproachOf("## Best approach\r\nPrecedent: a https://example.test/a\r\n## Other\r\nRejected: later\r\n").rejected, [])
  const place = everyPlaceOf(best("Precedent: a https://example.test/a"))
  same(`${N}: an Every place section reads the search and the hits`, place, { search: "grep -rn x tools", hits: [{ path: "tools/a.mjs", text: "\`tools/a.mjs\`" }] })
  same(`${N}: an Every place section with no Search line has a null search`, everyPlaceOf("## Every place\n\n- \`tools/lib/github.mjs\` (\`checkTicket\`, \`FIRST_STEP_PROBLEMS\`)\n- CLAUDE.md\n* a hit with no path, because it is out of scope\n1. packages/shared:12.\n"), {
    search: null,
    hits: [{ path: "tools/lib/github.mjs", text: "\`tools/lib/github.mjs\` (\`checkTicket\`, \`FIRST_STEP_PROBLEMS\`)" }, { path: "CLAUDE.md", text: "CLAUDE.md" }, { path: null, text: "a hit with no path, because it is out of scope" }, { path: "packages/shared", text: "packages/shared:12." }],
  })
}

const ticketCases = async () => {
  const N = "lib/github.mjs: checkTicket"
  const check = (name, ticket, board, want, options = { primitives: null }) => same(`${N} ${name}`, checkTicket(ticket, board, options).length, want)
  const bugTicket = (body, labels = ["Bug"]) => ({ body, labels })
  check("ignores a notice issue, which is no ticket", bugTicket("Restarted three times.", ["Bug", "notice"]), [], 0)
  check("accepts a sound Bug ticket", bugTicket(bug(`${FIX}Add \`eslint-rules/label-fit.cjs\`.`)), [], 0)
  check("refuses a Bug ticket with no Class line", bugTicket(`${FIX}Add eslint-rules/x.cjs${SECTIONS}`), [], 1)
  check("accepts a ticket of another type with no Class line", bugTicket(`Problem${SECTIONS}`, ["Improvement"]), [], 0)
  check("refuses a Bug ticket with no Permanent fix section", bugTicket(`Class: Clipped label${SECTIONS}`), [], 1)
  check("refuses a Permanent fix section that names no code", bugTicket(bug(`${FIX}Fix it in the code.`)), [], 1)
  check("accepts none with a reason", bugTicket(bug(`${FIX}none: the class has no code home`)), [], 0)
  check("refuses none with no reason", bugTicket(bug(`${FIX}none:`)), [], 1)
  check("accepts a JS test file", bugTicket(bug(`${FIX}Test in \`apps/web/__tests__/label.test.tsx\`.`)), [], 0)
  check("accepts a spec file", bugTicket(bug(`${FIX}Test in packages/shared/src/label.spec.ts.`)), [], 0)
  check("accepts an orbit-api test file", bugTicket(bug(`${FIX}tests/Orbit.Api.Tests/Habits/HabitTests.cs`)), [], 0)
  check("refuses a tests/Shared file", bugTicket(bug(`${FIX}tests/Shared/HabitTests.cs`)), [], 1)
  check("refuses a file of an app that is no primitive", bugTicket(bug(`${FIX}apps/web/components/habits/card.tsx`)), [], 1)
  check("accepts a ui folder file when no list exists", bugTicket(bug(`${FIX}apps/web/components/ui/text.tsx`)), [], 0)
  check("accepts a primitive that the list names", bugTicket(bug(`${FIX}apps/mobile/components/text.tsx`)), [], 0, { primitives: ["apps/mobile/components/text.tsx"] })
  const criteria = (items) => ({ body: `Problem\n\n## Acceptance criteria\n\n${items.map((item) => `- [ ] ${item}`).join("\n")}\n\n## Test scenarios\n\n1. Over the next 5 driver commits, a scenario may count events.${SECTIONS}`, labels: ["Improvement"] })
  check("refuses an acceptance criterion that counts later merges", criteria(["A tick test passes.", "Over the next 5 driver commits, each shows in `pin.json` within 5 minutes of its merge."]), [], 1)
  check("refuses a criterion over the next days", criteria(["The error rate stays under 1% for the next 7 days."]), [], 1)
  check("accepts criteria that a build proves at merge time, and a count outside the criteria", criteria(["A tick test passes.", "Each driver switch writes a stage sample with a 5 minute budget."]), [], 0)
  check("accepts a time window that is product behavior", criteria(["The code screen shows \"You have 4 attempts remaining in the next 15 minutes.\" after one wrong code.", "The Upcoming list shows every habit due in the next 7 days.", "A weekly habit shows its due dates for the next 4 weeks."]), [], 0)
  same(`${N}: a later-events refusal names the Measure line and is no first step problem`, checkTicket(criteria(["Over the next 5 driver commits, each shows in `pin.json` within 5 minutes of its merge."]), [], { primitives: null }).map((problem) => problem.includes("(a test, a stage budget or a CI gate)") && problem.includes("`Measure:`") && !FIRST_STEP_PROBLEMS.includes(problem)), [true])
  check("refuses a ui folder file that the list leaves out", bugTicket(bug(`${FIX}apps/web/components/ui/text.tsx`)), [], 1, { primitives: ["apps/mobile/components/text.tsx"] })

  const earlier = [{ number: 7, state: "CLOSED", body: bug(`${FIX}eslint-rules/label-fit.cjs`) }]
  check("refuses a repeat of a class that names none of the earlier code", bugTicket(bug(`${FIX}eslint-rules/other.cjs`, "clipped LABEL")), earlier, 1)
  check("accepts a repeat that names the earlier code", bugTicket(bug(`${FIX}eslint-rules/other.cjs and eslint-rules/label-fit.cjs`)), earlier, 0)
  check("ignores an earlier ticket of another class", bugTicket(bug(`${FIX}eslint-rules/other.cjs`, "Other class")), earlier, 0)
  check("ignores an earlier ticket with no paths", bugTicket(bug(`${FIX}eslint-rules/other.cjs`)), [{ number: 8, body: bug(`${FIX}none: no home`) }], 0)
  check("ignores an earlier none section whose reason holds a slash word", bugTicket(bug(`${FIX}eslint-rules/new.cjs`)), [{ number: 3, body: bug(`${FIX}none: an iOS/Android store setting`) }], 0)
  const manyPaths = Array.from({ length: 9 }, (_, index) => `eslint-rules/earlier-${index}.cjs`)
  same(`${N}: the repeat refusal names every path of the earlier ticket`, manyPaths.map((path) => checkTicket(bugTicket(bug(`${FIX}eslint-rules/other.cjs`)), [{ number: 7, state: "CLOSED", body: bug(`${FIX}${manyPaths.map((own) => `\`${own}\``).join(", ")}`) }], { primitives: null }).some((problem) => problem.includes(path))), manyPaths.map(() => true))
  check("refuses a repeat whose own none reason holds the earlier path", bugTicket(bug(`${FIX}none: see eslint-rules/label-fit.cjs`)), earlier, 1)

  const driver = `Problem\n\nFiled by: driver${SECTIONS}`
  for (const label of ["design-system", "gate", "flag:approved", "priority:first"]) check(`refuses a driver ticket with ${label}`, bugTicket(driver, ["Improvement", label]), [], 1)
  check("accepts a driver ticket with no lock label", bugTicket(driver, ["Improvement"]), [], 0)
  check("accepts a lock label on an owner ticket", bugTicket(`Problem${SECTIONS}`, ["Improvement", "gate"]), [], 0)
  same(`${N}: driverLockedLabels lists lock labels only on non-notice driver tickets`, [driverLockedLabels(bugTicket(driver, ["Bug", "design-system", "gate"])), driverLockedLabels(bugTicket(`Problem${SECTIONS}`, ["Bug", "gate"])), driverLockedLabels(bugTicket(driver, ["Bug", "notice", "gate"]))], [["design-system", "gate"], [], []])
  const commentAt = (body, { author = "thomasluizon", kind = null, createdAt = "2026-12-13T09:37:49Z" } = {}) => ({ author, body, createdAt, kind })
  const designQuestion = "Add the `design-system` label to open ui#30 (apps/mobile/eslint.config.js)?"
  const grantOf = (extra = {}) => ({ ticket: 7, repoKey: "ui", pull: 30, labels: ["design-system"], paths: ["apps/mobile/eslint.config.js"], id: "t7-1", at: "2026-12-13T09:37:49Z", ...extra })
  const driverWith = (labels, comments = [], number = 7) => ({ number, body: driver, labels, comments })
  same(`${N}: driverLockedLabels and checkTicket keep a lock label only while an open driver grant names the ticket and label`, [
    driverLockedLabels(driverWith(["design-system"]), [grantOf()]),
    checkTicket(driverWith(["Improvement", "design-system"]), [], { primitives: null, grants: [grantOf()] }),
    driverLockedLabels(driverWith(["design-system", "gate"]), [grantOf({ labels: ["design-system", "gate"], paths: ["apps/mobile/eslint.config.js", "tools/drive.mjs"] })]),
    driverLockedLabels(driverWith(["design-system", "gate"]), [grantOf()]),
    checkTicket(driverWith(["Improvement", "design-system", "gate"]), [], { primitives: null, grants: [grantOf()] }),
  ], [[], [], [], ["gate"], ["A ticket that the driver filed never carries `gate`. Only the owner adds that label."]])
  same(`${N}: driverLockedLabels strips a lock label with no matching open grant, whatever ticket comments or notes say`, [
    driverLockedLabels(driverWith(["design-system"]), []),
    driverLockedLabels(driverWith(["design-system"]), [grantOf({ ticket: 8 })]),
    driverLockedLabels(driverWith(["design-system"]), [grantOf({ labels: ["gate"] })]),
    driverLockedLabels(driverWith(["design-system"]), [grantOf({ open: false })]),
    driverLockedLabels(driverWith(["design-system"]), [grantOf({ paths: [] })]),
    driverLockedLabels(driverWith(["design-system"], [], null), [grantOf()]),
    driverLockedLabels(driverWith(["design-system"], [commentAt(`<!-- orbit-drive:owner-answer -->\n2026-12-13: Decided in Ecliptic: yes. Question: ${designQuestion}`, { kind: "owner-answer" })])),
    driverLockedLabels(driverWith(["design-system"], [commentAt("<!-- orbit-decision -->\nThe `design-system` label is added")])),
    driverLockedLabels(driverWith(["design-system"], [commentAt("<!-- orbit-owner -->\nThe `design-system` label is added")])),
    driverLockedLabels(driverWith(["design-system"], [commentAt("<!-- orbit-decision -->\n- 2026-12-13: Decided by judge: The `design-system` label is added.")])),
    driverLockedLabels(driverWith(["design-system"], [commentAt(`<!-- orbit-drive:owner-answer -->\n2026-12-13: Decided by judge: yes. Question: ${designQuestion}`, { kind: "owner-answer" })])),
  ], Array.from({ length: 11 }, () => ["design-system"]))

  const sound = { body: SECTIONS }
  check("accepts a strict part heading", { ...sound, comments: [part(1)] }, [], 0)
  check("refuses a part heading with a hash mark", { ...sound, comments: [part(1, "# Part 1 of 2: Build it")] }, [], 1)
  check("refuses a part heading with no title", { ...sound, comments: [part(1, "## Part 1 of 2")] }, [], 1)
  check("refuses a repeated part number", { ...sound, comments: [part(1), { ...part(1), url: "https://example.test/c/9" }] }, [], 1)
  check("ignores a comment of the driver", { ...sound, comments: [part(1, "## Part 1 of 2", { kind: "launch" })] }, [], 0)
  const edit = (after) => ({ ...sound, comments: [], edits: [{ before: "## Part 2 of 3: Build", after }] })
  check("accepts an edit that keeps the part number", edit("## Part 2 of 4: Build"), [], 0)
  check("refuses an edit that changes the part number", edit("## Part 3 of 3: Build"), [], 1)
  check("refuses an edit that removes the part heading", edit("Build"), [], 1)
  same(`${N}: isPartProblem matches every part comment refusal and no body refusal`, [
    ...[
      checkTicket({ ...sound, comments: [{ url: "https://example.test/c/1", body: "## Part 1 of two: broken", createdAt: "2026-11-01T00:00:00Z" }] }),
      checkTicket({ ...sound, comments: [part(1), { ...part(1), url: "https://example.test/c/9" }] }),
      checkTicket({ ...sound, comments: [part(1, "# Part 1 of 2: Build it")] }),
      checkTicket(edit("## Part 3 of 3: Build")),
    ].flat().map(isPartProblem),
    ...checkTicket(bugTicket("Problem"), [], { primitives: null }).map(isPartProblem),
  ], [true, true, true, true, false, false, false, false])

  same(`${N}: classOf and permanentFixOf read the body`, [classOf("a\r\nClass:  Clipped label \nb"), classOf("none"), permanentFixOf("x"), permanentFixOf(`${FIX}none: web/mobile or tools/a.mjs`).paths, permanentFixOf(`${FIX}See \`tools/a.mjs:12\`, then eslint-rules/b.cjs.\n## Next\nc/d`)], ["Clipped label", null, null, [], { none: false, paths: ["tools/a.mjs", "eslint-rules/b.cjs"] }])
  same(`${N}: permanentFixOf reads a brace path as each path it names, and still splits a comma list`, [
    "`apps/{web,mobile}/a/b.tsx` hold the rule.",
    "tools/a.mjs,apps/{web,mobile}/{c,d}.ts:12,tools/e.mjs",
    "(apps/{web,mobile}/f.ts) and packages/g/{h}.ts",
  ].map((text) => permanentFixOf(`${FIX}${text}`).paths), [
    ["apps/web/a/b.tsx", "apps/mobile/a/b.tsx"],
    ["tools/a.mjs", "apps/web/c.ts", "apps/web/d.ts", "apps/mobile/c.ts", "apps/mobile/d.ts", "tools/e.mjs"],
    ["apps/web/f.ts", "apps/mobile/f.ts", "packages/g/{h}.ts"],
  ])

  const noSections = (extra) => bugTicket(`Problem${extra}`, ["Improvement"])
  const problemsOf = (body, labels = ["Improvement"]) => checkTicket({ body, labels }, [], { primitives: null })
  same(`${N}: a Feature body with no Best approach section is refused once for it and once for Every place`, problemsOf("Problem"), ["A ticket needs a \`## Best approach\` section.", "A ticket needs a \`## Every place\` section."])
  check("refuses a Bug ticket that is sound but for the Best approach section", bugTicket(`Class: Clipped label\n\n${FIX}eslint-rules/x.cjs\n\n## Every place\n\nSearch: x`), [], 1)
  check("accepts a sound Feature body", noSections(SECTIONS), [], 0)
  const BEST_LINES = (lines) => `Problem\n\n## Best approach\n\n${lines}\n\n## Every place\n\nSearch: x\n`
  same(`${N}: a Precedent with no link is refused with a message that names the line`, problemsOf(BEST_LINES("Precedent: Duolingo uses Rive\nMeasure: none: no cost")).map((problem) => /\`Precedent:\`/.test(problem) && /https:\/\//.test(problem)), [true])
  same(`${N}: a Precedent with an http link only is refused`, problemsOf(BEST_LINES("Precedent: Rive http://rive.app/blog\nMeasure: none: no cost")).length, 1)
  same(`${N}: Precedent none with searches passes`, problemsOf(BEST_LINES("Precedent: none: searched rive.app and lottiefiles.com\nMeasure: none: no cost")), [])
  same(`${N}: Precedent none with no searches is refused`, problemsOf(BEST_LINES("Precedent: none:\nMeasure: none: no cost")).length, 1)
  same(`${N}: one bad Precedent line among good ones is refused`, problemsOf(BEST_LINES("Precedent: a https://example.test/a\nPrecedent: no link here\nMeasure: none: no cost")).length, 1)
  same(`${N}: a Best approach section with no Precedent line is refused`, problemsOf(BEST_LINES("Measure: none: no cost")), ["The \`## Best approach\` section needs a \`Precedent:\` line."])
  same(`${N}: a missing Measure line is refused with a message that names the line`, problemsOf(BEST_LINES("Precedent: a https://example.test/a")).map((problem) => problem.includes("\`Measure:\`")), [true])
  same(`${N}: Measure none with no reason is refused`, problemsOf(BEST_LINES("Precedent: a https://example.test/a\nMeasure: none:")).length, 1)
  same(`${N}: a real Measure line passes`, problemsOf(BEST_LINES("Precedent: a https://example.test/a\nMeasure: frame time under 8 ms on a Pixel 6")), [])
  const REPEATED = (scope, lines) => `Problem\n\n## Scope\n\n${scope}\n\n## Best approach\n\nPrecedent: a https://example.test/a\n${lines}\n\n## Every place\n\nSearch: x\n`
  const COST = "Cost: board read: 4000 points per hour and 40000 at ten times the board: 5000 points per hour"
  const NO_COST_TEXT = (problems) => problems.map((problem) => problem.includes("`Cost:`"))
  same(`${N}: every 60 seconds in Scope with Measure none is refused for the Cost line and for the none`, [NO_COST_TEXT(problemsOf(REPEATED("Read the board every 60 seconds.", "Measure: none: no profile"))), problemsOf(REPEATED("Read the board every 60 seconds.", "Measure: none: no profile")).length], [[true, false], 2])
  same(`${N}: a poll with a Cost line of the right shape and a real Measure passes`, problemsOf(REPEATED("Poll the board.", `${COST}\nMeasure: 125 points a tick, target under 4000 on the real board`)), [])
  same(`${N}: a poll with a Cost line and Measure none is refused for the none only`, problemsOf(REPEATED("Poll the board.", `${COST}\nMeasure: none: no profile`)).map((problem) => problem.includes("cannot carry `Measure: none`")), [true])
  same(`${N}: a poll with a real Measure and no Cost line is refused and names the line`, NO_COST_TEXT(problemsOf(REPEATED("Poll the board.", "Measure: 125 points on the real board"))), [true])
  same(`${N}: a Cost line that lacks the two sizes or the limit is refused`, ["Cost: board read", "Cost: board read: 4000 per hour", "Cost: board read: 4000 per hour and 40000 at ten times"].map((cost) => problemsOf(REPEATED("Poll the board.", `${cost}\nMeasure: 3 ms on the real board`)).length), [1, 1, 1])
  same(`${N}: the word in Technical details counts, and the word in Expected behaviour does not`, [problemsOf(`Problem\n\n## Technical details\n\nA query for each habit.\n\n## Best approach\n\nPrecedent: a https://example.test/a\nMeasure: 3 ms on the real board\n\n## Every place\n\nSearch: x\n`).length, problemsOf(`Problem\n\n## Expected behaviour\n\nPoll the board.\n\n## Best approach\n\nPrecedent: a https://example.test/a\nMeasure: 3 ms on the real board\n\n## Every place\n\nSearch: x\n`).length], [1, 0])
  same(`${N}: a label change, a billing subscription and a habit schedule need no Cost line`, problemsOf(REPEATED("Rename the label. Show the subscription plan and the habit schedule.", "Measure: none: no cost to measure")), [])
  const RENDERS = ["Render the card once.", "The list renders each habit.", "Stop the rendering of the hidden tab.", "Rendering the habit list draws one card per habit.", "Rendered rows show the streak.", "Renders the chart on scroll.", "Render all habits in one list.", "Render its children inside a FlatList.", "Render them on scroll.", "Render those rows.", "Render one card per habit.", "Render only the visible rows.", "Render `HabitCard` in the list."]
  same(`${N}: render as a verb is refused for the Cost line`, RENDERS.map((scope) => NO_COST_TEXT(problemsOf(REPEATED(scope, "Measure: none: no profile")))), RENDERS.map(() => [true, false]))
  same(`${N}: the Render host and a render file name need no Cost line`, problemsOf(REPEATED("Read the Render deploy of the API. Edit render.yaml and the renderer name. Deploy the API on Render. Render deploys the API on push. Render's dashboard shows the logs.", "Measure: none: no cost to measure")), [])
  const PLAIN_REPEATED = ["Add a loop that reads each pull request.", "Loop over every pull request and read its checks.", "Read the board on every driver tick.", "Call the model for each habit.", "Refresh every minute."]
  same(`${N}: a plain loop, a tick, a period with no digit and a model call for each item are refused for the Cost line`, PLAIN_REPEATED.map((scope) => NO_COST_TEXT(problemsOf(REPEATED(scope, "Measure: none: no profile")))), PLAIN_REPEATED.map(() => [true, false]))
  const PERIODS = ["Load the bridge again every 2 s.", "Refetch the list every 30s.", "Sync every 5m.", "Probe the usage each hour.", "Start the train again once an hour.", "Read the queue every five minutes.", "Refresh every few seconds."]
  same(`${N}: a period with a short unit, a word number or each and once is refused for the Cost line`, PERIODS.map((scope) => NO_COST_TEXT(problemsOf(REPEATED(scope, "Measure: none: no profile")))), PERIODS.map(() => [true, false]))
  same(`${N}: hourly rows, a rate per hour, a daily habit and a span of months need no Cost line`, problemsOf(REPEATED("Show hourly rows in the calendar. The limit is 5000 points per hour. Do the habit every day. Keep it every 3 months.", "Measure: none: no cost to measure")), [])
  same(`${N}: a checkbox tick needs no Cost line`, problemsOf(REPEATED("Tick the checkbox.", "Measure: none: no cost to measure")), [])
  same(`${N}: both repeated work refusals are first step problems`, problemsOf(REPEATED("Poll the board.", "Measure: none: x")).every((problem) => FIRST_STEP_PROBLEMS.includes(problem)), true)
  same(`${N}: an Every place section with no Search line is refused`, problemsOf("Problem\n\n## Best approach\n\nPrecedent: a https://example.test/a\nMeasure: none: no cost\n\n## Every place\n\n- tools/a.mjs\n"), ["The \`## Every place\` section needs a \`Search:\` line with the search command."])
  same(`${N}: a notice issue needs neither section`, checkTicket({ body: "Restarted.", labels: ["notice"] }), [])
  same(`${N}: every new refusal is a first step problem and each Bug refusal still is`, [problemsOf("Problem"), problemsOf(BEST_LINES("Precedent: x\nMeasure: y"))].flat().every((problem) => FIRST_STEP_PROBLEMS.includes(problem)), true)

  sectionCases()

  const slug = "thomasluizon/orbit-tickets"
  const calls = []
  const seams = { config: { tickets: { repository: slug } }, run: async (args) => { calls.push(args.join(" ")); return JSON.stringify([{ number: 7, state: "CLOSED", body: "b", labels: [{ name: "Bug" }] }, { number: 9, state: "OPEN", body: null, labels: [] }, { number: 11, state: "OPEN", body: "Class: Clipped label", labels: [{ name: "notice" }] }]) } }
  same(`${N}: a ticket with no class reads no board`, [await readBoardFor({ body: "Problem" }, seams), calls.length], [[], 0])
  same(`${N}: the board read lists the tickets of the class and skips the ticket itself and each notice`, [await readBoardFor({ number: 9, body: "Class: Clipped label" }, seams), calls], [[{ number: 7, state: "CLOSED", body: "b" }], [`issue list --repo ${slug} --state all --search "Class: Clipped label" in:body --limit 200 --json number,state,body,labels`]])
}

/** The merge bar of the last pull request of a Bug ticket: the code of its class must change. */
const fixCases = async () => {
  const last = (extra = {}) => pull({ body: "Tracks thomasluizon/orbit-tickets#7\n\nRemaining: none", mergeState: "CLEAN", requiredChecksChange: null, requiredChecks: [], ...extra })
  const fix = (section, paths = [], changedOnMain = false) => ({ permanentFix: { section, paths, changedOnMain }, ticketLabels: ["Bug", "design-system"], fixPaths: paths })
  const N = "lib/github.mjs"
  same(`${N}: a last pull request whose ticket has no section fails the bar`, mergeBar(last(), fix("missing")), ["permanent-fix-missing"])
  same(`${N}: a last pull request whose section names no path fails the bar`, mergeBar(last(), fix("paths", [])), ["permanent-fix-missing"])
  same(`${N}: a section path that this pull request changed passes`, mergeBar(last({ files: ["eslint-rules/a.cjs"] }), fix("paths", ["eslint-rules/a.cjs"])), [])
  same(`${N}: a section folder that this pull request changed passes`, mergeBar(last({ files: ["eslint-rules/a.cjs"] }), fix("paths", ["eslint-rules/"])), [])
  same(`${N}: a section path that main changed after the ticket passes`, mergeBar(last(), fix("paths", ["eslint-rules/a.cjs"], true)), [])
  same(`${N}: a section path that never changed fails the bar`, mergeBar(last(), fix("paths", ["eslint-rules/a.cjs"])), ["permanent-fix-unchanged"])
  same(`${N}: a none section skips the check`, mergeBar(last(), fix("none")), [])
  const braced = permanentFixOf("## Permanent fix\n\n`apps/{web,mobile}/a.test.tsx` hold the rule.").paths
  same(`${N}: a brace path passes when this pull request changed both of its files`, mergeBar(last({ files: ["apps/mobile/a.test.tsx", "apps/web/a.test.tsx"] }), fix("paths", braced)), [])
  same(`${N}: a pull request that is not the last one has no check`, mergeBar(last({ body: "Tracks thomasluizon/orbit-tickets#7\n\nRemaining: part 2" }), fix("missing")), [])
  same(`${N}: a pull request with no context field has no check`, mergeBar(last()), [])
  const at = "2026-11-01T00:00:00Z"
  const issue = { number: 7, title: "T", body: "B", createdAt: at, labels: { nodes: [{ name: "Bug" }] }, blockedBy: { nodes: [] }, comments: { pageInfo: { hasNextPage: false, endCursor: null }, nodes: [] } }
  const seams = { config: { tickets: { repository: "thomasluizon/orbit-tickets" } }, run: async () => JSON.stringify({ data: { repository: { issues: { pageInfo: { hasNextPage: false, endCursor: null }, nodes: [issue] } } } }) }
  same(`${N}: readTickets returns createdAt for each ticket`, (await readTickets(seams)).map((entry) => entry.createdAt), [at])
}

/** The lock report of a pull request: the ticket must carry the owner's label for each locked path. */
const lockCases = () => {
  const N = "lib/github.mjs"
  const report = (files, context = {}) => lockReport({ files, labels: [] }, { primitives: ["apps/web/components/ui/label.tsx"], ...context }).map((entry) => [entry.failure, entry.paths])
  same(`${N}: a rule file with no label on the ticket fails`, report(["eslint-rules/x.cjs"]), [["lock:design-system", ["eslint-rules/x.cjs"]]])
  same(`${N}: a rule file passes with the design-system label on the ticket`, report(["eslint-rules/x.cjs"], { ticketLabels: ["design-system"] }), [])
  same(`${N}: the label on the pull request opens nothing`, lockReport({ files: ["eslint-rules/x.cjs"], labels: ["design-system"] }, {}).map((entry) => entry.failure), ["lock:design-system"])
  same(`${N}: a rename of test.yml to tests.yml lists both paths and fails on the old one`, report([".github/workflows/test.yml", ".github/workflows/tests.yml"]), [["lock:design-system", [".github/workflows/test.yml"]]])
  same(`${N}: a driver file needs the gate label and the design-system label does not open it`, [report(["tools/lib/worker.mjs"]), report(["tools/lib/worker.mjs"], { ticketLabels: ["design-system"] }), report(["tools/drive.mjs"], { ticketLabels: ["gate"] })], [[["lock:gate", ["tools/lib/worker.mjs"]]], [["lock:gate", ["tools/lib/worker.mjs"]]], []])
  same(`${N}: a pull request on both locks fails on each label`, report(["eslint-rules/x.cjs", "tools/drive.mjs"]).map(([failure]) => failure), ["lock:design-system", "lock:gate"])
  same(`${N}: a pull request with no file list reports nothing`, lockReport({}, {}), [])
  same(`${N}: a flag file needs flag:approved in every repository and the ticket label opens it`, [report(["src/A.cs"], { pathLock: false, lock: { flag: ["src/A.cs"] } }), report(["src/A.cs"], { pathLock: false, lock: { flag: ["src/A.cs"] }, ticketLabels: ["flag:approved"] }), report([".github/workflows/test.yml"], { pathLock: false })], [[["lock:flag:approved", ["src/A.cs"]]], [], []])
  const bug = (files, fixPaths) => report(files, { ticketLabels: ["Bug", "design-system"], fixPaths })
  same(`${N}: a Bug ticket opens the locked rule file that its permanent fix names`, bug(["eslint-rules/x.cjs"], ["eslint-rules/x.cjs"]), [])
  same(`${N}: a Bug ticket does not open a locked path that its permanent fix leaves out`, bug(["eslint-rules/x.cjs", "eslint-rules/y.cjs"], ["eslint-rules/x.cjs"]), [["lock-unnamed:design-system", ["eslint-rules/y.cjs"]]])
  same(`${N}: a Bug ticket with no named path opens no locked path`, bug(["eslint-rules/x.cjs"], []), [["lock-unnamed:design-system", ["eslint-rules/x.cjs"]]])
  same(`${N}: a Bug ticket whose fix names a rule also opens the lint of the changed files`, bug(["eslint-rules/x.cjs", "tools/lint-changed.mjs"], ["eslint-rules/x.cjs"]), [])
  same(`${N}: a Bug ticket whose fix names a primitive also opens the lint of the changed files`, bug(["tools/lint-changed.mjs"], ["apps/web/components/ui/label.tsx"]), [])
  same(`${N}: a Bug ticket whose fix names only a test leaves the lint of the changed files locked`, bug(["tools/lint-changed.mjs"], ["apps/web/__tests__/a.test.ts"]), [["lock-unnamed:design-system", ["tools/lint-changed.mjs"]]])
  same(`${N}: the gate label opens its paths on a Bug ticket`, report(["tools/drive.mjs"], { ticketLabels: ["Bug", "gate"], fixPaths: [] }), [])
  same(`${N}: a ticket that is no Bug opens every design-system path`, report(["eslint-rules/x.cjs", "eslint-rules/y.cjs"], { ticketLabels: ["design-system"] }), [])
  same(`${N}: the path lock applies to ui only`, ["ui", "api", "landing", "other"].map(pathLockOf), [true, false, false, false])
  same(`${N}: a repository with pathLock false reports no locked path, and no flag defaults to locked`, [report([".github/workflows/test.yml", "eslint-rules/x.cjs", "tools/drive.mjs"], { pathLock: pathLockOf("api") }), report([".github/workflows/test.yml"])], [[], [["lock:design-system", [".github/workflows/test.yml"]]]])
  const ticketRepository = "thomasluizon/orbit-tickets"
  const projectOwner = "thomasluizon"
  const gateComment = (head, verdict, author = "thomasluizon") => pullComments([{ kind: "gate-review", author, body: `<!-- orbit-drive:gate-review -->\n${JSON.stringify({ head, verdict, summary: "s" })}\n\ndetail` }], "github.mjs gateComment")[0]
  same(`${N}: gate on the pull request opens gate paths only with an owner-authored passing gate-review at head or sameDiffAs`, [
    gateSealHolds({ ticketRepository, projectOwner, headSha: HEAD, labels: ["gate"], comments: [gateComment(HEAD, "pass")] }),
    gateSealHolds({ ticketRepository, projectOwner, headSha: "b".repeat(40), sameDiffAs: [HEAD], labels: ["gate"], comments: [gateComment(HEAD, "pass")] }),
    gateSealHolds({ ticketRepository, projectOwner, headSha: "b".repeat(40), sameDiffAs: [], labels: ["gate"], comments: [gateComment(HEAD, "pass")] }),
    gateSealHolds({ ticketRepository, projectOwner, headSha: HEAD, labels: ["gate"], comments: [gateComment(HEAD, "rework")] }),
    gateSealHolds({ ticketRepository, projectOwner, headSha: HEAD, labels: [], comments: [gateComment(HEAD, "rework")] }, ["gate"]),
    gateSealHolds({ ticketRepository, projectOwner, headSha: HEAD, labels: ["gate"], comments: [] }),
    gateSealHolds({ ticketRepository, projectOwner, headSha: HEAD, labels: ["gate"], comments: [gateComment(HEAD, "pass", "stranger")] }),
    gateSealHolds({ headSha: HEAD, labels: ["gate"], comments: [gateComment(HEAD, "pass")] }),
    lockReport({ ticketRepository, projectOwner, headSha: HEAD, files: ["tools/drive.mjs"], labels: ["gate"], comments: [gateComment(HEAD, "pass")] }, {}),
    lockReport({ ticketRepository, projectOwner, headSha: "b".repeat(40), files: ["tools/drive.mjs"], labels: ["gate"], comments: [gateComment(HEAD, "pass")] }, {}).map((entry) => entry.failure),
  ], [true, true, false, false, false, false, false, false, [], ["lock:gate"]])
  same(`${N}: grantedPaths and pullLockGrant limit a driver-filed ticket lock label to the granted pull request and paths, including gate`, [
    pullLockGrant({ number: 7, body: "Owner ticket", labels: ["Bug", "design-system", "gate"] }, { repoKey: "ui", pull: 31, grants: [] }),
    pullLockGrant({ number: 7, body: "Filed by: driver", labels: ["Bug", "design-system", "gate"] }, { repoKey: "ui", pull: 30, grants: [{ ticket: 7, repoKey: "ui", pull: 30, labels: ["design-system", "gate"], paths: ["apps/mobile/eslint.config.js, tools/drive.mjs"] }] }),
    pullLockGrant({ number: 7, body: "Filed by: driver", labels: ["Bug", "design-system", "gate"] }, { repoKey: "ui", pull: 31, grants: [{ ticket: 7, repoKey: "ui", pull: 30, labels: ["design-system", "gate"], paths: ["apps/mobile/eslint.config.js, tools/drive.mjs"] }] }),
    report(["apps/mobile/eslint.config.js"], { ticketLabels: ["design-system"], grantedPaths: { "design-system": ["apps/mobile/eslint.config.js"] } }),
    report(["apps/mobile/eslint.config.js", "apps/web/eslint.config.mjs"], { ticketLabels: ["design-system"], grantedPaths: { "design-system": ["apps/mobile/eslint.config.js"] } }),
    report(["eslint-rules/x.cjs"], { ticketLabels: ["design-system"], grantedPaths: { "design-system": ["eslint-rules/"] } }),
    report(["tools/drive.mjs"], { ticketLabels: ["gate"], grantedPaths: { gate: ["tools/drive.mjs"] } }),
    report(["tools/drive.mjs", "tools/lib/worker.mjs"], { ticketLabels: ["gate"], grantedPaths: { gate: ["tools/drive.mjs"] } }),
    lockReport({ ticketRepository, projectOwner, headSha: HEAD, files: ["tools/drive.mjs", "tools/lib/worker.mjs"], labels: ["gate"], comments: [gateComment(HEAD, "pass")] }, { ticketLabels: ["gate"], grantedPaths: { gate: ["tools/drive.mjs"] } }),
  ], [
    { ticketLabels: ["Bug", "design-system", "gate"], grantedPaths: null },
    { ticketLabels: ["Bug", "design-system", "gate"], grantedPaths: { "design-system": ["apps/mobile/eslint.config.js", "tools/drive.mjs"], gate: ["apps/mobile/eslint.config.js", "tools/drive.mjs"] } },
    { ticketLabels: ["Bug"], grantedPaths: {} },
    [], [["lock:design-system", ["apps/web/eslint.config.mjs"]]], [], [], [["lock:gate", ["tools/lib/worker.mjs"]]], [],
  ])
}

/** The merge bar of a pull request that changes a locked path: the ticket must carry the owner label, and the changed JSON files of `pull.lock` lock the design-system. */
const lockBarCases = () => {
  const N = "lib/github.mjs"
  const at = (files, context = {}, extra = {}) => mergeBar(pull({ files, ...extra }), { lintCheck: null, ...context })
  same(`${N}: a rule file with no label on the ticket fails the bar`, at(["eslint-rules/x.cjs"]), ["lock:design-system"])
  same(`${N}: a rule file passes the bar with the design-system label on the ticket`, at(["eslint-rules/x.cjs"], { ticketLabels: ["design-system"] }), [])
  same(`${N}: the label on the pull request opens nothing`, at(["eslint-rules/x.cjs"], {}, { labels: ["design-system"] }), ["lock:design-system"])
  same(`${N}: a driver file fails the bar without the gate label and passes with it`, [at(["tools/lib/worker.mjs"]), at(["tools/drive.mjs"], { ticketLabels: ["gate"] })], [["lock:gate"], []])
  same(`${N}: a changed JSON file of the lock fails the bar and passes with the label`, [at(["apps/web/tsconfig.json"], { lock: { changedJson: ["apps/web/tsconfig.json"] } }), at(["apps/web/tsconfig.json"], { lock: { changedJson: ["apps/web/tsconfig.json"] }, ticketLabels: ["design-system"] }), at(["apps/web/tsconfig.json"], { lock: { changedJson: [] } })], [["lock:design-system"], [], []])
  same(`${N}: a repository with pathLock false passes the bar when test.yml changes`, at([".github/workflows/test.yml"], { pathLock: false }), [])
}

/** Only the owner sets `priority:first`: the guard refuses before any GitHub call. */
const priorityCases = async () => {
  const calls = []
  const seams = { config: { tickets: { repository: "thomasluizon/orbit-tickets", projectId: "P", statusOptions: { Todo: "todo" } } }, run: async (args) => { calls.push(args); return "" } }
  same("lib/github.mjs: the priority label name is priority:first", PRIORITY_LABEL, "priority:first")
  same("lib/github.mjs: priorityLabelProblem refuses priority:first and allows other labels", [priorityLabelProblem(["repo:ui", "priority:first"]) !== null, priorityLabelProblem(["repo:ui", "Bug"])], [true, null])
  const priorityRefusals = []
  for (const attempt of [
    () => createTicket({ title: "Urgent", body: "Body", labels: ["repo:ui", "priority:first"] }, seams),
    () => editLabels("tickets", 5, { add: ["priority:first"] }, seams),
  ]) priorityRefusals.push(await attempt().then(() => "created", (error) => /owner label/.test(error.message)))
  same("lib/github.mjs: createTicket and editLabels refuse priority:first before any GitHub call", [priorityRefusals, calls.length], [[true, true], 0])
  const pullLabel = await editLabels("ui", 5, { add: ["priority:first"] }, { ...seams, config: { ...seams.config, repos: { ui: "/repo/orbit-ui-mobile" } } }).then(() => "edited", (error) => /owner label/.test(error.message))
  same("lib/github.mjs: the priority guard covers the tickets repository and not the label of a pull request", pullLabel, false)
}

/** A write after the issue create fails: the caller keeps the number, and a later repeat adds the card. */
const createKeepsNumberCases = async () => {
  const N = "lib/github.mjs"
  const config = { tickets: { repository: "thomasluizon/orbit-tickets", projectId: "P", statusFieldId: "F", statusOptions: { Todo: "todo" } } }
  const calls = []
  let boardFails = true
  const run = async (args) => {
    const text = args.join(" ")
    calls.push(text)
    if (text.startsWith("label list") || text.includes("/labels")) return JSON.stringify([{ name: "repo:ui" }, { name: "Bug" }])
    if (text.startsWith("issue create")) return "https://github.com/thomasluizon/orbit-tickets/issues/7\n"
    if (text.includes("DriveProjectItems")) return JSON.stringify({ data: { repository: { issue: { id: "I7", projectItems: { nodes: boardFails ? [] : [{ id: "ITEM", project: { id: "P" } }] } } } } })
    if (text.includes("DriveAddItem")) {
      if (boardFails) throw new Error("gh api graphql failed: Something went wrong while executing your query")
      return JSON.stringify({ data: { addProjectV2ItemById: { item: { id: "ITEM" } } } })
    }
    if (text.includes("DriveStatus")) return JSON.stringify({ data: { updateProjectV2ItemFieldValue: { projectV2Item: { id: "ITEM" } } } })
    return ""
  }
  const seams = { config, run }
  const created = await createTicket({ title: "Stop", body: "Body", labels: ["repo:ui", "Bug"] }, seams).catch((error) => ({ threw: error.message }))
  same(`${N}: a failed board add after the create gives the caller the number and names the failed writes`, [created.number, created.url, created.failed?.map((entry) => entry.write)], [7, "https://github.com/thomasluizon/orbit-tickets/issues/7", ["board"]])
  same(`${N}: a failed board add runs the issue create once`, calls.filter((text) => text.startsWith("issue create")).length, 1)
  boardFails = false
  calls.length = 0
  await ensureOnBoard(7, "Todo", seams)
  same(`${N}: ensureOnBoard adds the card and sets the Status, and creates no issue`, [calls.some((text) => text.includes("DriveAddItem")), calls.some((text) => text.includes("DriveStatus")), calls.some((text) => text.startsWith("issue create"))], [true, true, false])
  const ok = await createTicket({ title: "Stop", body: "Body", labels: ["repo:ui", "Bug"] }, seams)
  same(`${N}: a create with no failed write lists none`, ok.failed, [])
}

const lockNameCases = () => {
  const N = "lib/github.mjs"
  const body = "Broken.\n\n## Permanent fix\n\n- `a/rule.cjs`\n- `b/geometry.test.tsx`\n\n## Technical details\n\nText.\n"
  same(`${N}: withPermanentFixPaths adds a list item with its note at the end of the section and keeps the other sections`, withPermanentFixPaths(body, ["b/support.ts"], "named by the lock judge 2026-12-01"), "Broken.\n\n## Permanent fix\n\n- `a/rule.cjs`\n- `b/geometry.test.tsx`\n- `b/support.ts` (named by the lock judge 2026-12-01)\n\n## Technical details\n\nText.\n")
  same(`${N}: withPermanentFixPaths leaves a path that the section names, and a section at the end of the body works`, [withPermanentFixPaths(body, ["a/rule.cjs"], "x"), withPermanentFixPaths("## Permanent fix\n\n- `a.ts`\n", ["b.ts"], "n")], [body, "## Permanent fix\n\n- `a.ts`\n- `b.ts` (n)\n"])
  same(`${N}: withPermanentFixPaths names nothing in a none section or a body with no section`, [withPermanentFixPaths("## Permanent fix\n\nnone: no code holds it\n", ["a.ts"], "n"), withPermanentFixPaths("Text", ["a.ts"], "n")], [null, null])
  same(`${N}: a path that withPermanentFixPaths adds counts as named by permanentFixOf`, permanentFixOf(withPermanentFixPaths(body, ["b/support.ts"], "n")).paths, ["a/rule.cjs", "b/geometry.test.tsx", "b/support.ts"])
  same(`${N}: permanentFixKinds lists the kinds of the named paths`, [permanentFixKinds(body), permanentFixKinds("## Permanent fix\n\nnone: x\n"), permanentFixKinds("Text")], [["check"], [], []])
  const record = (head, verdict, author = "thomasluizon", extra = {}) => pullComments([{ kind: "lock-review", author, body: `<!-- orbit-drive:lock-review -->\n${JSON.stringify({ head, verdict, paths: ["a.ts"] })}\n\ntext`, ...extra }], "github.mjs record")[0]
  const pull = (comments, extra = {}) => ({ ticketRepository: "thomasluizon/orbit-tickets", projectOwner: "thomasluizon", headSha: HEAD, comments, ...extra })
  same(`${N}: ownerLockReviewsOf keeps the owner records at the head or at a commit with the same diff, and drops a forged record`, [
    ownerLockReviewsOf(pull([record(HEAD, "name"), record("b".repeat(40), "drop"), record(HEAD, "drop", "stranger")])).map((entry) => entry.verdict),
    ownerLockReviewsOf(pull([record("b".repeat(40), "drop")], { sameDiffAs: ["b".repeat(40)] })).map((entry) => entry.verdict),
    ownerLockReviewsOf({ headSha: HEAD, comments: [record(HEAD, "name")] }),
  ], [["name"], ["drop"], []])
  same(`${N}: ownerLockReviewsOf reads the owner from projectOwner, so a ticket repository of another owner keeps the record`, [
    ownerLockReviewsOf(pull([record(HEAD, "name")], { ticketRepository: "acme/orbit-tickets" })).map((entry) => entry.verdict),
    ownerLockReviewsOf(pull([record(HEAD, "name", "acme")], { ticketRepository: "acme/orbit-tickets" })).length,
  ], [["name"], 0])
}

/** A pull request body that names the ticket repository by its old or its new name tracks and closes by either name. */
const formerNameCases = async () => {
  const N = "lib/github.mjs: former ticket repository names"
  const OLD = "thomasluizon/orbit-tickets"
  const NEW = "acme/orbit-tickets"
  same(`${N}: a body with the old name and a body with the new name both track 7 when the old name is former`, [tracksOf(`Tracks ${OLD}#7`, NEW, [OLD]), tracksOf(`Tracks ${NEW}#7`, NEW, [OLD])], [7, 7])
  same(`${N}: with no former name the old name tracks nothing, and a longer number is no match`, [tracksOf(`Tracks ${OLD}#7`, NEW), tracksOf(`Tracks ${NEW}#7`, NEW), tracksOf(`Tracks ${OLD}#71`, NEW, [OLD])], [null, 7, 71])
  same(`${N}: a name that only ends like the ticket repository tracks nothing`, tracksOf("Tracks other-acme/orbit-tickets#7", NEW, [OLD]), null)
  same(`${N}: a closing word before either name closes, and Tracks closes nothing`, [closesTicket(`Closes ${OLD}#7`, NEW, [OLD]), closesTicket(`fixes https://github.com/${NEW}/issues/7`, NEW, [OLD]), closesTicket(`Tracks ${OLD}#7`, NEW, [OLD]), closesTicket(`Closes ${OLD}#7`, NEW)], [true, true, false, false])
  same(`${N}: closingLines returns the closing line under the former name`, closingLines(`Resolves ${OLD}#9`, NEW, [OLD]), [`Resolves ${OLD}#9`])
  const both = trackedSearch({ repository: NEW, formerRepositories: [OLD] }, 7)
  same(`${N}: trackedSearch quotes one phrase for each name and keeps a body that names either`, [both.search, both.tracks(`Tracks ${OLD}#7`), both.tracks(`Tracks ${NEW}#7`), both.tracks(`Tracks ${NEW}#8`)], [`("Tracks ${NEW}#7" OR "Tracks ${OLD}#7") in:body`, true, true, false])
  same(`${N}: trackedSearch with one name keeps the plain phrase`, trackedSearch({ repository: OLD }, 7).search, `"Tracks ${OLD}#7" in:body`)
  same(`${N}: trackedSearch lists the ticket repository once when a former name repeats it`, trackedSearch({ repository: OLD, formerRepositories: [OLD] }, 7).search, `"Tracks ${OLD}#7" in:body`)
  const joined = `## What\r\n\r\nTracks ${NEW}#5\r\nTracks ${NEW}#7\r\nTracks ${OLD}#9\r\n`
  const counts = (number, body) => trackedSearch({ repository: NEW, formerRepositories: [OLD] }, number).tracks(body)
  same(`${N}: a body with three Tracks lines counts for each of the three tickets, a former name on a later line included`, [5, 7, 9].map((number) => counts(number, joined)), [true, true, true])
  same(`${N}: a later mention inside a sentence counts for no ticket`, [counts(7, `Tracks ${NEW}#5\nThe line Tracks ${NEW}#7 comes later.`), counts(7, `Tracks ${NEW}#5\nTracks ${NEW}#7 stays open.`)], [false, false])
  same(`${N}: a longer number on a later line is no match`, counts(7, `Tracks ${NEW}#5\nTracks ${NEW}#71`), false)
  const calls = []
  const moved = { ticketRepository: NEW, formerTicketRepositories: [OLD], projectOwner: "thomasluizon" }
  const gateOf = (author) => pullComments([{ kind: "gate-review", author, body: `<!-- orbit-drive:gate-review -->\n${JSON.stringify({ head: "a".repeat(40), verdict: "pass", summary: "s" })}\n\ndetail` }], "github.mjs gateOf")[0]
  same(`${N}: gateSealHolds and ownerGateReviewsOf read the owner from projectOwner, so a ticket repository of another owner keeps the record`, [
    gateSealHolds({ ...moved, headSha: "a".repeat(40), labels: ["gate"], comments: [gateOf("thomasluizon")] }),
    gateSealHolds({ ...moved, headSha: "a".repeat(40), labels: ["gate"], comments: [gateOf("acme")] }),
    ownerGateReviewsOf({ ...moved, comments: [gateOf("thomasluizon")] }).length,
  ], [true, false, 1])
  const merged = [{ number: 5, body: `Tracks ${OLD}#7`, mergedAt: "2026-11-01T00:00:00Z", mergeCommit: { oid: "a".repeat(40) } }, { number: 6, body: `Tracks ${NEW}#7`, mergedAt: "2026-11-02T00:00:00Z", mergeCommit: { oid: "b".repeat(40) } }, { number: 7, body: `Tracks ${NEW}#70`, mergedAt: "2026-11-03T00:00:00Z", mergeCommit: { oid: "c".repeat(40) } }]
  const seams = { config: { tickets: { repository: NEW, formerRepositories: [OLD] } }, run: async (args) => { calls.push(args); return JSON.stringify(merged) } }
  same(`${N}: trackedMergeSha searches both names and takes the newest merge that tracks the ticket`, [await trackedMergeSha("tickets", 7, seams), calls[0].includes(`("Tracks ${NEW}#7" OR "Tracks ${OLD}#7") in:body`)], ["b".repeat(40), true])
}

const capBarCases = () => {
  const N = "lib/github.mjs"
  const file = (path, additions, deletions = 0, status = "MODIFIED") => ({ path, status, additions, deletions })
  const clean = (extra = {}) => pull({ mergeState: "CLEAN", requiredChecksChange: null, requiredChecks: [], files: ["apps/web/a.ts"], ...extra })
  same(`${N}: 400 changed lines and 30 files pass the bar`, mergeBar(clean({ changedFiles: 30, diffFiles: Array.from({ length: 30 }, (_, index) => file(`apps/web/f${index}.ts`, index === 0 ? 371 : 1)) })), [])
  same(`${N}: 401 changed lines fail the bar with size-over-cap:401 before the first review pass`, mergeBar(clean({ reviews: [], diffFiles: [file("apps/web/a.ts", 250, 151)] })), ["size-over-cap:401", "review-not-approved-at-head"])
  same(`${N}: 401 changed lines give no size reason after a review pass`, mergeBar(clean({ diffFiles: [file("apps/web/a.ts", 250, 151)] })), [])
  const manyNodes = Array.from({ length: 31 }, (_, index) => file(`apps/web/f${index}.ts`, 1))
  same(`${N}: 31 changed files fail the bar with files-over-cap:31 before the first review pass`, mergeBar(clean({ reviews: [], changedFiles: 31, diffFiles: manyNodes })), ["files-over-cap:31", "review-not-approved-at-head", "whole-diff-review-missing"])
  same(`${N}: 31 changed files give no file reason after a review pass`, mergeBar(clean({ changedFiles: 31, diffFiles: manyNodes })), ["whole-diff-review-missing"])
  const hundredGone = Array.from({ length: 100 }, (_, index) => file(`docs/old-${index}.md`, 0, 10, "DELETED"))
  same(`${N}: 101 files are over the cap even when the first 100 count 0`, [
    mergeBar(clean({ reviews: [], changedFiles: 101, diffFiles: hundredGone })),
    mergeBar(clean({ changedFiles: 101, diffFiles: hundredGone })),
    pullOverCap({ changedFiles: 101, diffFiles: [] }),
  ], [["files-over-cap:101", "review-not-approved-at-head", "whole-diff-review-missing"], ["whole-diff-review-missing"], ["files-over-cap:101"]])
  same(`${N}: capAfterReview drops the size and file reasons of a reviewed pull request and keeps the chromium deletion reason`, [
    capAfterReview(["size-over-cap:401", "files-over-cap:31", "chromium-deletions-over-cap:4"], true),
    capAfterReview(["size-over-cap:401", "files-over-cap:31", "chromium-deletions-over-cap:4"], false),
  ], [["chromium-deletions-over-cap:4"], ["size-over-cap:401", "files-over-cap:31", "chromium-deletions-over-cap:4"]])
  same(`${N}: deleted, pure-renamed, binary, generated and proved files count 0 in mergeBar`, mergeBar(clean({
    changedFiles: 5,
    diffFiles: [
      file("apps/web/gone.ts", 0, 500, "DELETED"),
      file("apps/web/moved.ts", 0, 0, "RENAMED"),
      file("apps/web/icon.png", 0, 0, "ADDED"),
      file("package-lock.json", 900, 900, "MODIFIED"),
      file("apps/web/proved.ts", 600, 0, "ADDED"),
    ],
  }), { proved: new Set(["apps/web/proved.ts"]) }), [])
  same(`${N}: a null diffFiles fails closed as diff-unknown`, mergeBar(clean({ diffFiles: null })), ["diff-unknown"])

  const repo = join(root, "github-chromium-cap")
  mkdirSync(repo, { recursive: true })
  const runGit = (...args) => {
    const res = spawnSync("git", ["-C", repo, "-c", "user.name=Gate", "-c", "user.email=gate@orbit.test", "-c", "commit.gpgsign=false", ...args], { encoding: "utf8" })
    if (res.status !== 0) throw new Error(`git ${args.join(" ")} failed: ${res.stderr}`)
    return res.stdout.trim()
  }
  runGit("init", "-q", "--initial-branch=main")
  const chromiumFiles = [1, 2, 3, 4].map((index) => `apps/web/__tests__/visual/c${index}.test.tsx`)
  for (const path of chromiumFiles) {
    mkdirSync(dirname(join(repo, path)), { recursive: true })
    writeFileSync(join(repo, path), "import { launch } from '../support/chromium'\n")
  }
  runGit("add", "-A")
  runGit("commit", "-q", "-m", "base")
  const baseSha = runGit("rev-parse", "HEAD")
  runGit("switch", "-q", "-c", "work")
  runGit("rm", "-q", ...chromiumFiles)
  runGit("commit", "-q", "-m", "drop")
  const headSha = runGit("rev-parse", "HEAD")
  const deletedNodes = chromiumFiles.map((path) => file(path, 0, 1, "DELETED"))
  const approved = [{ state: "APPROVED", commit: headSha, submittedAt: "2026-11-20T10:00:00Z", body: "", author: "pullfrog", blocking: [] }]
  same(`${N}: 4 deleted chromium tests fail mergeBar with chromium-deletions-over-cap:4`, mergeBar(clean({ baseSha, headSha, reviews: approved, commits: [{ sha: headSha, parents: 1 }], diffFiles: deletedNodes }), { cwd: repo }), ["chromium-deletions-over-cap:4"])
  same(`${N}: 4 deleted chromium tests also fail mergeBar before the first review pass`, mergeBar(clean({ baseSha, headSha, reviews: [], commits: [{ sha: headSha, parents: 1 }], diffFiles: deletedNodes }), { cwd: repo }).filter((reason) => reason.startsWith("chromium-")), ["chromium-deletions-over-cap:4"])
  // GitHub cuts the file list at 100: the 4 deletions sit past it, so the full git diff counts them for a reviewed pull request too.
  same(`${N}: 4 deleted chromium tests past the first 100 files of a reviewed pull request fail mergeBar and give no file reason`, mergeBar(clean({ baseSha, headSha, reviews: approved, commits: [{ sha: headSha, parents: 1 }], changedFiles: 104, diffFiles: hundredGone }), { cwd: repo }), ["chromium-deletions-over-cap:4", "whole-diff-review-missing"])
}

/** The real body of Pullfrog review 6160336979 (ui#2849): one finding, written as a list item under `## Spec`, with `- none` under `## Standards`. */
const LISTED_REVIEW = readFileSync(join(REPO_ROOT, "tools/__tests__/fixtures/pullfrog-review-6160336979.md"), "utf8")
/** The real Pullfrog review 6184298344 (ui#2910): one P1-badged inline finding and one `- BLOCKING (class 1, ...):` body finding. */
const BADGED_REVIEW = JSON.parse(readFileSync(join(REPO_ROOT, "tools/__tests__/fixtures/pullfrog-review-6184298344.json"), "utf8")).review

const P0_BADGE = "<a href=\"https://pullfrog.com/docs/pr-reviews#severity\"><img align=\"absmiddle\" alt=\"P0\" src=\"https://pullfrog.com/badges/p0.svg\"></a>"
const P2_BADGE = "<a href=\"https://pullfrog.com/docs/pr-reviews#severity\"><img align=\"absmiddle\" alt=\"P2\" src=\"https://pullfrog.com/badges/p2.svg\"></a>"

const readReviewBlocking = async (review) => {
  const response = {
    data: {
      repository: {
        defaultBranchRef: { name: "main" },
        open: { pageInfo: { hasNextPage: false }, nodes: [{ number: 2910 }] },
        pr2910: {
          number: 2910, state: "OPEN", isDraft: false, headRefName: "chore/ticket-2439-part-1", headRefOid: review.commit.oid,
          baseRefName: "main", baseRefOid: HEAD, mergeStateStatus: "BLOCKED", body: "", changedFiles: 2, statusCheckRollup: null,
          reviews: { pageInfo: { hasPreviousPage: false }, nodes: [review] },
        },
      },
    },
  }
  const state = await readRepositoryState("ui", {
    knownNumbers: [2910],
    slugOf: (key) => (key === "tickets" ? "thomasluizon/orbit-tickets" : "thomasluizon/orbit-ui-mobile"),
    run: async () => JSON.stringify(response),
  })
  return state.pulls[0].reviews[0].blocking
}

const bodyFindingCases = async () => {
  const N = "lib/github.mjs: bodyFindings"
  const real = bodyFindings(LISTED_REVIEW)
  same(`${N} reads the list item finding of the real review body, from BLOCKING: to the divider`, [real.length, real[0].path, real[0].line, real[0].body.startsWith("BLOCKING: Spec, class 6"), real[0].body.endsWith("at merge. That follows CLAUDE.md: \"A blocking-class bug outside the change goes to a ticket.\""), real[0].body.includes("PULLFROG")], [1, null, null, true, true, false])
  same(`${N} reads one finding under each axis with only its own text`, bodyFindings("## Standards\n\n- BLOCKING: standards finding\n  more of standards\n\n## Spec\n\n* BLOCKING: spec finding\n").map((entry) => entry.body), ["BLOCKING: standards finding\n  more of standards", "BLOCKING: spec finding"])
  same(`${N} reads each list marker and splits two findings of one list`, bodyFindings("+ BLOCKING: a\n1. BLOCKING: b\n9. BLOCKING: c").map((entry) => entry.body), ["BLOCKING: a", "BLOCKING: b", "BLOCKING: c"])
  same(`${N} gives no finding for \`- none\` under each axis`, bodyFindings("## Standards\n\n- none\n\n## Spec\n\n- none\n").length, 0)
  same(`${N} closes a list finding at a list item that is no finding, and keeps a nested item`, bodyFindings("- BLOCKING: a\n  - nested detail\n- none\n- note after").map((entry) => entry.body), ["BLOCKING: a\n  - nested detail"])
  same(`${N} still reads the old form and keeps its list lines`, bodyFindings("BLOCKING: old form\n- detail line\n\n## Spec\n- none").map((entry) => entry.body), ["BLOCKING: old form\n- detail line"])
  same(`${N} reads no finding in a line that holds the word inside a sentence, a bare dash or a marker with no space`, bodyFindings("- a BLOCKING: word\n-BLOCKING: no space\nSee BLOCKING: here").length, 0)

  const badgedBody = bodyFindings(BADGED_REVIEW.body)
  same(`${N} reads the parenthetical BLOCKING list item of review 6184298344 and starts at BLOCKING`, [
    BADGED_REVIEW.comments.nodes[0].body.startsWith("BLOCKING:"),
    badgedBody.length,
    badgedBody[0]?.path,
    badgedBody[0]?.line,
    badgedBody[0]?.body.startsWith("BLOCKING (class 1, ticket: \"The sweep logs its seconds in total and for each phase (lsof, git, gh, find, removal)\"):"),
    badgedBody[0]?.body.includes("PULLFROG_DIVIDER"),
  ], [false, 1, null, null, true, false])
  same(`${N} strips a leading anchor or img badge and reads one parenthetical before the colon`, bodyFindings([
    `${P0_BADGE} BLOCKING: top-level p0`,
    `- <img align="absmiddle" alt="P1" src="https://pullfrog.com/badges/p1.svg"> BLOCKING (Spec, class 1): badged list item`,
    "  - nested detail",
    "- none",
  ].join("\n")).map((entry) => entry.body), ["BLOCKING: top-level p0", "BLOCKING (Spec, class 1): badged list item\n  - nested detail"])
  same(`${N} reads no finding after a badge without BLOCKING, two badges, text past </a>, or malformed parentheticals`, bodyFindings([
    `${P2_BADGE} Minor naming note.`,
    `- ${P2_BADGE} Plain note that quotes BLOCKING: later.`,
    "<img alt=\"P1\" src=\"a.svg\"><img alt=\"P1\" src=\"b.svg\"> BLOCKING: two badges",
    "<a href=\"https://example.test\">note</a> plain text </a> BLOCKING: crossed anchor",
    "- BLOCKING (): empty parens",
    "- BLOCKING (first) (second): two parens",
    "- BLOCKING (first) prose: words after parens",
  ].join("\n")).length, 0)

  const badgedAll = await readReviewBlocking(BADGED_REVIEW)
  same("lib/github.mjs: review 6184298344 gives 2 findings (1 inline, 1 body), each starting at BLOCKING with no badge", [
    badgedAll.map((entry) => [entry.path, entry.line, entry.body.startsWith("BLOCKING"), entry.body.includes("<img") || entry.body.includes("<a ")]),
    badgedAll[0]?.body.startsWith("BLOCKING: Spec, class 1 (correctness bug)."),
    badgedAll[0]?.body.endsWith("```"),
  ], [[["tools/drive.mjs", 3536, true, false], [null, null, true, false]], true, true])
  const p0AndPlain = await readReviewBlocking({
    ...BADGED_REVIEW,
    body: "",
    comments: {
      nodes: [
        { path: "tools/a.mjs", line: 12, body: `${P0_BADGE} BLOCKING: data loss\n\nDetails.` },
        { path: "tools/b.mjs", line: 18, body: "<img align=\"absmiddle\" alt=\"P1\" src=\"https://pullfrog.com/badges/p1.svg\"> BLOCKING: bare img" },
        { path: "tools/c.mjs", line: 24, body: `${P2_BADGE} Plain suggestion with no blocking prefix.` },
        { path: "tools/d.mjs", line: 30, body: `${P2_BADGE} Plain text that mentions BLOCKING: later.` },
      ],
    },
  })
  same("lib/github.mjs: a P0 badge and a bare img badge each give 1 finding starting at BLOCKING, and badged plain comments give 0", p0AndPlain, [
    { path: "tools/a.mjs", line: 12, body: "BLOCKING: data loss\n\nDetails." },
    { path: "tools/b.mjs", line: 18, body: "BLOCKING: bare img" },
  ])
}

const SENTRY_EVENT = JSON.parse(readFileSync(new URL("../__fixtures__/sentry-latest-event.json", import.meta.url), "utf8"))

const sentryEventCases = async () => {
  const N = "lib/github.mjs: sentryCandidate"
  const { issue, body: event } = SENTRY_EVENT
  const body = sentryCandidate(issue, event).body
  same(`${N} builds a body with the Event section, the tag reason and each extra key of the recorded event`, [body.includes("\n\n## Event\n"), body.includes("- reason: below_window"), ["footer_height", "window_height", "sheet_position", "footer_below_window"].every((key) => body.includes(`- ${key}: `))], [true, true, true])
  same(`${N} names the release, the device model, the event count and the user count`, [body.includes("App release: org.useorbit.app@1.3.176+252."), body.includes("Device model: CPH2791."), body.includes("Events of the issue: 1. Users of the issue: 1.")], [true, true, true])
  same(`${N} keeps the first three lines of the body and adds no section without an event`, [sentryCandidate(issue).body.includes("## Event"), body.split("\n").slice(0, 5).join("\n") === sentryCandidate(issue).body], [false, true])
  same(`${N} keeps the user tag, the user id and each identifier of the recorded event out of the body`, [body.includes("0".repeat(32)), body.includes("- user:"), body.includes("- id:"), body.includes("<id>")], [false, false, false, false])
  const dirty = {
    ...event,
    user: { id: "u-1234", email: "person@example.com", ip_address: "203.0.113.9" },
    tags: [...event.tags, { key: "user", value: "email:person@example.com" }, { key: "contact", value: "write to person@example.com" }, { key: "client", value: "from 203.0.113.9 and 2001:db8:85a3:0:0:8a2e:370:7334" }],
    context: { ...event.context, email: "person@example.com", ip_address: "203.0.113.9", note: "mail person@example.com", seen_from: "198.51.100.7", header: "Bearer abcdef0123456789abcdef", leaked: "ghp_abcdefghijklmnopqrstuvwx", dsn: "sntrys_abcdefghijklmnopqrstuvwxyz0123" },
    contexts: { ...event.contexts, user: { id: "u-1234", email: "person@example.com" }, custom: { ip_address: "203.0.113.9", owner_email: "person@example.com", trace: "0cf46d3819484981a78d4cdebb400f2d" } },
  }
  const clean = sentryCandidate(issue, dirty).body
  same(`${N} leaves no email, user id, IP address or token of the event in the body`, ["person@example.com", "u-1234", "203.0.113.9", "198.51.100.7", "2001:db8", "abcdef0123456789abcdef", "ghp_abcdef", "sntrys_", "0cf46d3819484981a78d4cdebb400f2d"].filter((value) => clean.includes(value)), [])
  const named = sentryCandidate({ ...issue, title: "Error: no plan for person@example.com (3f2504e0-4f89-11d3-9a0c-0305e82c3301)" })
  same(`${N} masks a personal value of the issue title in the ticket title and in the body`, [named.title, named.body.split("\n")[0]], ["Error: no plan for <email> (<id>) (Sentry ORBIT-MOBILE-18)", "Error: no plan for <email> (<id>)"])
  const huge = sentryCandidate(issue, { ...event, context: Object.fromEntries(Array.from({ length: 400 }, (_, index) => [`key${index}`, "x".repeat(150)])) }).body
  same(`${N} cuts a very large event far under the GitHub body limit`, [huge.length < 8000, huge.endsWith("(The rest of the event is cut.)")], [true, true])
  const read = async (answer) => {
    const calls = []
    const result = await sentryLatestEvent(async (url, options) => { calls.push([url, options.headers.Authorization]); return { body: answer, link: null } }, "token-1", issue)
    return [result === null, calls]
  }
  same("lib/github.mjs: sentryLatestEvent reads the latest event path of the issue with the bearer token and returns the recorded event", await read(event), [false, [["https://sentry.io/api/0/organizations/orbit-ai-habit-tracker/issues/7881309699/events/latest/", "Bearer token-1"]]])
  same("lib/github.mjs: sentryLatestEvent returns null for a list, an empty object and no body", [(await read([event]))[0], (await read({}))[0], (await read(null))[0]], [true, true, true])
  let failure = null
  try { await sentryLatestEvent(async () => { throw new Error("HTTP 403") }, "token-1", issue) } catch (error) { failure = error.message }
  same("lib/github.mjs: sentryLatestEvent lets a failed read throw so the caller can log it", failure, "HTTP 403")
}

export const cases = async () => {
  await bodyFindingCases()
  await sentryEventCases()
  await priorityCases()
  await createKeepsNumberCases()
  await formerNameCases()
  await ticketCases()
  barCases()
  capBarCases()
  lockCases()
  lockBarCases()
  lockNameCases()
  await fixCases()
  protectionCases()
  shapeCases()
  await adapterCases()
}
