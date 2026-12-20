/** The delivery driver's work orders: the kinds of order and the one generic brief that every worker reads. */

import { MAX_CHANGED_FILES, MAX_CHANGED_LINES, TARGET_CHANGED_LINES } from "./diff-size.mjs"
import { parityExemptTerms } from "./parity-scope.mjs"

export const ORDER_KINDS = Object.freeze(["build", "build part", "fix", "ci-fix", "body-fix", "merge-forward", "apply-comment", "find", "replan"])

/** The first line of an owner's part comment: heading marks, an optional ticket reference such as `#7`, then `Part n of m`. The rest of the line is the title. */
const PART_HEADING = /^#{0,6}\s*(?:#\d+\s+)?\**\s*Part\s+(\d+)\s+of\s+(\d+)/i

/** A first line that starts like a part heading and goes on with a total, a separator or nothing. "Part 5 is complete" goes on with prose, so it is a status note and not a broken heading. */
const PART_LIKE = /^#{0,6}\s*(?:#\d+\s+)?\**\s*Parte?\s+\d+\s*(?:$|[/:.,;\u2013\u2014-]|of\b|de\b)/i

const BRIEF_LIMIT_BYTES = 6000
/** The size rule of every order that changes code. `worker-size-hook.mjs` enforces it. */
export const SIZE_LINE = "Keep the pull request at or under 400 changed lines and 30 files (aim for 200), counted by tools/lib/diff-size.mjs. A hook stops new files at 300 lines and, outside a merge conflict, every change at 400. When the work does not fit, ship what fits under the cap in this pull request and name the rest in the `Remaining:` line for a follow-up pull request that tracks the same ticket. Never ask about the cap."

/** A question of a worker that asks about the size cap: the line cap, the file cap or a split into more pull requests. */
const SIZE_CAP_QUESTION = /\b(?:\d+[- ])?(?:size|line|file|diff)s?[- ](?:cap|limit)\b|\bsplit(?:ting)?\b[^.?!]*\b(?:PRs?|pull requests?|follow-ups?)\b|\b(?:PRs?|pull requests?|follow-ups?)\b[^.?!]*\bsplit(?:ting)?\b/i
export const isSizeCapQuestion = (question) => SIZE_CAP_QUESTION.test(String(question ?? ""))

/** The decision that the driver records for a size cap question. It matches the answer of the owner and the rule of `SIZE_LINE`. */
export const SIZE_CAP_DECISION = Object.freeze({
  disposition: "decided",
  answer: "Split. Ship what fits under the size cap in this pull request and leave the rest for a follow-up pull request that tracks the same ticket. Name that rest in the `Remaining:` line. Never ask about the cap.",
  source: "SIZE_LINE of tools/lib/order.mjs",
  nextStep: "Continue the ticket: ship the part that fits and name the rest in `Remaining:`.",
})
const LOG_LINES_PER_CHECK = 60
/** The section of earlier launches stays under this size. The oldest launch goes first. */
export const EARLIER_LAUNCHES_LIMIT_BYTES = 16000
/** The tail of a worker result that the failure history keeps. */
export const RESULT_TAIL_BYTES = 2000

const firstLineOf = (text) => text.split("\n", 1)[0]

/** The first line of every comment that looks like a part heading but does not read as one, with its comment. */
export const brokenPartHeadings = (comments) =>
  comments.filter((comment) => partOf(comment) === null && PART_LIKE.test(firstLineOf(comment.body))).map((comment) => ({ comment, line: firstLineOf(comment.body) }))

/** The part comments in force that share one part number, as one entry for each such number. */
export const duplicateParts = (comments) => {
  const live = ownerParts(comments)
  return [...new Set(live.map((comment) => partOf(comment).number))]
    .map((number) => ({ number, comments: live.filter((comment) => partOf(comment).number === number) }))
    .filter((entry) => entry.comments.length > 1)
}

/** The part numbers on the line `Needs: Part <n>[, Part <m>]` of a part comment. */
export const needsOf = (body) => [...body.matchAll(/^Needs:(.*)$/gm)].flatMap((line) => [...line[1].matchAll(/\bPart\s+(\d+)/gi)].map((match) => Number(match[1])))

/** A sentence of a part text that says the part waits for another part. */
const PROSE_NEED = /\b(?:start after part (\d+)|after part (\d+) merges|depends on part (\d+))\b/i

/** What is wrong with a part that has a `Paths:` line and states its wait only in prose, which the driver does not read; else null. */
const unreadNeed = (body) => {
  const prose = PROSE_NEED.exec(body)
  if (prose === null || !/^Paths:\s*\S/m.test(body) || needsOf(body).length > 0) return null
  return `says "${prose[0]}" and has a \`Paths:\` line but no \`Needs:\` line. Add the line \`Needs: Part ${prose[1] ?? prose[2] ?? prose[3]}\`.`
}

/** The reason that a ticket holds for the owner: a broken part heading, two live comments of one part or a wait that only prose states. Null when the part comments are sound. */
export const partProblem = (comments) => {
  const [broken] = brokenPartHeadings(comments)
  if (broken !== undefined) return `The comment ${broken.comment.url} starts with "${broken.line}", which is not a part heading. Write it as "Part <n> of <m>: <title>" or remove the part number.`
  const [duplicate] = duplicateParts(comments)
  if (duplicate !== undefined) return `Part ${duplicate.number} has two live comments: ${duplicate.comments.map((comment) => comment.url).join(" and ")}. Start the old one with "Superseded: ".`
  const unread = ownerParts(comments).find((comment) => unreadNeed(comment.body) !== null)
  if (unread !== undefined) return `The comment ${unread.url} ${unreadNeed(unread.body)}`
  return null
}

/** The part numbers and total that a comment announces, or null when the comment is not a part comment. */
export const partOf = (comment) => {
  const match = PART_HEADING.exec(firstLineOf(comment.body))
  return match ? { number: Number(match[1]), total: Number(match[2]) } : null
}

/**
 * The part comments of the newest part set, oldest first. A ticket can hold two sets (Part 1 of 2, then Part 1 of 13). The set of
 * the newest part comment is the set in force, and an older set with another total is dropped. A comment of the driver starts with
 * its hidden marker, so it never reads as a part.
 */
export const ownerParts = (comments) => {
  const parts = comments.filter((comment) => partOf(comment) !== null)
  const newest = parts.reduce((best, comment) => (best === null || String(comment.createdAt ?? "") >= String(best.createdAt ?? "") ? comment : best), null)
  return newest === null ? [] : parts.filter((comment) => partOf(comment).total === partOf(newest).total)
}

/**
 * The highest total that any part comment announces, or 0 when the ticket holds none. A set that an older comment set up and a
 * newer set replaced still counts: a new set with its total would read as a second live set.
 */
export const highestTotal = (comments) => Math.max(0, ...comments.map((comment) => partOf(comment)?.total ?? 0))

/** The line that starts the answer of a re-plan run. The last such line is the answer. */
const PLAN_LINE = /^Plan:\s*(fresh|split)\s*$/i
const WAIT_ANSWER_LINE = /^(Measured|Failed|Pending|Unmeetable):[ \t]*(\S.*)$/i

/**
 * The answer of a wait `find` run: `Measured: <value> on <where>` when the runs meet the item, `pending` with what is still
 * missing when no run meets it yet and no run proves that it fails, `unmeetable` when no job of the workflow can meet it, else
 * `failed` with its reason. A `Measured:` line with no `on <where>` fails, as the merge bar refuses it.
 */
export const parseWaitAnswer = (text) => {
  const lines = text.split("\n").map((line) => line.trim())
  const at = lines.findLastIndex((line) => WAIT_ANSWER_LINE.test(line))
  if (at >= 0 && /^Measured:/i.test(lines[at])) return /\bon[ \t]+\S/.test(lines[at]) ? { outcome: "measured", line: lines[at] } : { outcome: "failed", reason: `the Measured line names no on <where>: ${lines[at]}` }
  const open = at < 0 ? null : /^(Pending|Unmeetable):[ \t]*(.*)$/i.exec(lines[at])
  if (open !== null) return { outcome: open[1].toLowerCase(), reason: open[2] }
  const reason = at >= 0 ? lines[at].replace(/^Failed:[ \t]*/i, "") : lines.filter(Boolean).join(" ")
  return { outcome: "failed", reason }
}

/**
 * The answer of a re-plan run: `Plan: fresh` with a note, or `Plan: split` with a new part set. A part starts at a line that
 * reads as a part heading and ends before the next one. A missing or unreadable answer is `fresh` with no note.
 */
export const parseReplanAnswer = (text) => {
  const lines = text.split("\n")
  const at = lines.findLastIndex((line) => PLAN_LINE.test(line.trim()))
  if (at < 0) return { plan: "fresh", note: "", parts: [] }
  const rest = lines.slice(at + 1)
  if (PLAN_LINE.exec(lines[at].trim())[1].toLowerCase() === "fresh") return { plan: "fresh", note: rest.join("\n").trim(), parts: [] }
  const chunks = []
  for (const line of rest) {
    if (partOf({ body: line }) !== null) chunks.push([line])
    else chunks.at(-1)?.push(line)
  }
  return { plan: "split", note: "", parts: chunks.map((chunk) => chunk.join("\n").trim()) }
}

/**
 * The reason that a split answer is no usable part set, or null. The set must number its parts 1 to m with one total m, and m
 * must be higher than the highest total of any part set on the ticket: an older set with the same total would read as a second live set.
 */
export const splitProblem = (parts, highest) => {
  const heads = parts.map((body) => partOf({ body }))
  if (heads.length < 2 || heads.some((head) => head === null)) return "the answer holds fewer than 2 part headings"
  const total = heads.length
  if (heads.some((head, index) => head.number !== index + 1 || head.total !== total)) return "the parts are not numbered 1 to the total, or the totals differ"
  if (total <= highest) return `the new total ${total} is not higher than the total ${highest} of a part set on the ticket`
  const unread = parts.findIndex((body) => unreadNeed(body) !== null)
  if (unread >= 0) return `part ${unread + 1} ${unreadNeed(parts[unread])}`
  return null
}

/** A part comment with its total changed, so a merged part keeps its number and its text in the new set. */
export const withTotal = (body, total) => body.replace(/^(#{0,6}\s*(?:#\d+\s+)?\**\s*Part\s+\d+\s+of\s+)\d+/i, `$1${total}`)

const trimmed = (text) => text.replace(/\s*$/, "")

/** The heading of a part comment as a list item or a section title, without its leading `#` marks. */
const headingOf = (comment) => firstLineOf(comment.body).replace(/^#+ +/, "")

/** The full comment of the part that the order builds, and only the first line of every other part. */
const partSection = (comments, partNumber) => {
  const parts = ownerParts(comments)
  if (parts.length === 0) return ""
  const built = parts.filter((comment) => partOf(comment).number === partNumber)
  const others = parts.filter((comment) => partOf(comment).number !== partNumber)
  const sections = [
    ...built.map((comment) => `### ${headingOf(comment)} (this order)\n\n${trimmed(comment.body)}`),
    ...(others.length === 0 ? [] : [`Other parts, first line only:\n\n${others.map((comment) => `- ${headingOf(comment)}`).join("\n")}`]),
  ]
  return `\n\n## Parts\n\n${sections.join("\n\n")}`
}

/** Every part in force, in full: a re-plan run reads the whole set. */
const wholePartSection = (comments) => {
  const parts = ownerParts(comments)
  return parts.length === 0 ? "" : `\n\n## Parts\n\n${parts.map((comment) => `### ${headingOf(comment)}\n\n${trimmed(comment.body)}`).join("\n\n")}`
}

const NOTE_MARKER = /^<!-- orbit-([a-z-]+)(?: -->|:)/

/**
 * What a ticket comment is, read from its first line. `owner` and `decision` are the notes of the owner and of the owner session.
 * `driver` is any other note that starts with `<!-- orbit-`. `other` is a comment with no marker. A part comment is `part`.
 */
export const noteKind = (comment) => {
  const body = String(comment.body ?? "").trimStart()
  if (partOf({ body }) !== null) return "part"
  const marker = NOTE_MARKER.exec(body)?.[1] ?? (body.startsWith("<!-- orbit-") ? "driver" : null)
  return marker === "owner" || marker === "decision" ? marker : marker === null ? "other" : "driver"
}

const NOTE_SECTIONS = Object.freeze([["owner", "Owner orders"], ["decision", "Decisions of the owner session"], ["other", "Other comments on the ticket"]])

/** The note without its marker line, in full. */
const noteText = (comment) => trimmed(String(comment.body).trimStart().replace(/^<!-- orbit-(?:owner|decision) -->\n?/, ""))

/** The three note sections of an order, in this order: the owner orders, the decisions of the owner session and every other comment. A part comment and a driver note are left out. */
export const noteSections = (comments) => {
  const kept = comments.map((comment) => ({ comment, kind: noteKind(comment) }))
  return NOTE_SECTIONS.map(([kind, title]) => {
    const notes = kept.filter((entry) => entry.kind === kind && noteText(entry.comment) !== "")
    return notes.length === 0 ? "" : `\n\n## ${title}\n\n${notes.map((entry) => noteText(entry.comment)).join("\n\n---\n\n")}`
  }).join("")
}

/** The `findings` comments that an apply part applies, in full. */
const findingsSection = (findings) =>
  findings.length === 0 ? "" : `\n\n## Findings to apply\n\n${findings.map((comment) => trimmed(comment.body.replace(/^<!-- orbit-drive:[a-z-]+ -->\n?/, ""))).join("\n\n")}`

/** The findings of a review, each with its place and its text. */
const findingList = (review) =>
  review.blocking.map((finding) => `- ${finding.path === null ? "the review body" : `${finding.path}:${finding.line}`}\n\n${trimmed(finding.body).split("\n").map((line) => `  ${line}`).join("\n")}`).join("\n\n")

const checkSection = (check, lineLimit = LOG_LINES_PER_CHECK) => {
  const steps = check.failedSteps?.length > 0 ? ` (failed steps: ${check.failedSteps.join(", ")})` : ""
  const lines = lineLimit > 0 ? (check.logLines ?? []).slice(-lineLimit) : []
  return `### ${check.name}${steps}${lines.length === 0 ? "" : `\n\n\`\`\`\n${lines.join("\n")}\n\`\`\``}`
}

/** The instruction of a fix order: the worker fixes only the findings of the review. The class of each finding has its own ticket. */
export const FINDINGS_RULE = "Fix only the findings below. Change no line that they do not need. Search the tree for no other instance: the class of each finding has its own ticket. For a finding about behaviour, add a test that fails without the fix, and run it red before the fix."

/** The instruction of a ci-fix order: the worker fixes only what the failed checks name. */
export const CHECKS_RULE = "Fix what the failed checks name. Run each failed check red before the fix and green after it. Search the tree for no other failure."

/** The instruction of a ci-fix order that also carries the open findings of a review. */
const CHECKS_AND_FINDINGS_RULE = "Fix what the failed checks name and every finding below. Run each failed check red before the fix and green after it. For a finding about behaviour, add a test that fails without the fix, and run it red before the fix. Change no line that the checks and the findings do not need. Search the tree for no other failure and no other instance: the class of each finding has its own ticket."

/** The open findings that a ci-fix order carries, or nothing. */
const openFindingsSection = (review) => (review?.blocking?.length > 0 ? `The review at \`${review.commit}\` also blocks the merge with the findings below. A finding that the head already fixes needs no change.\n\n${findingList(review)}\n\n` : "")

const baseMergeSection = (baseMerge) => `The head is a clean merge of \`origin/main\`. The branch was green at \`${baseMerge.before}\` before the merge. The merge brought in these base commits:\n\n${baseMerge.commits.map((line) => `- ${line}`).join("\n")}\n\nThe cause is one of these commits and how it meets this branch. Find it and fix it.\n\n`

/**
 * The four sentences of the proven-best rule. `.claude/skills/ticket/SKILL.md`, `.claude/skills/questions/SKILL.md` and `CLAUDE.md`
 * hold the same words, and `tools/__tests__/order.mjs` checks all four files.
 */
export const PROOF_RULE = Object.freeze([
  'Ask the question "which real product already solved this, and with what?" and write the links.',
  "The candidate set holds the precedent's approach and the ready tool.",
  'The number on the real target decides. "Defer until a profile shows a cost" is not allowed.',
  "An objection counts only with a precedent link or a measured number. Without one, it falls, and the loop ends.",
])

/** The proof step of an order that builds. The rule, then what the worker measures, fixes and reports. */
const PROOF_STEP = `Prove the approach. ${PROOF_RULE.join(" ")} Measure on the real target, never on a proxy: a Node script, a laptop, a mock or a desktop browser decides nothing. Never defer a measurement. Fix every hit of \`## Every place\`, or write the reason for a hit that stays. Write \`Measured: <value> on <where>\` in the body of the last pull request when the \`Measure:\` line of the ticket is not \`none\`.`

/** The answer of a build run that found nothing left to build. `doneEvidenceOf` reads its last line. */
export const DONE_RULE = "When the work of the whole ticket is already done, make no commit and write no `orbit-pull.md`. End your final message with the line `DONE: <URL of the ticket comment or merged pull request that proves it>` and nothing after it. Write this line only when the text of this order or a merged commit on `origin/main` proves that the work is done."

const DONE_LINE = /^DONE: (https:\/\/\S+)$/

/** The evidence URL of a result whose last line is `DONE: <url>`, else null. A `NEEDS_DECISION` last line is therefore no `DONE`. */
export const doneEvidenceOf = (resultText) => (typeof resultText === "string" ? DONE_LINE.exec(resultText.trimEnd().split("\n").at(-1))?.[1] ?? null : null)

/** The part of the order that belongs to one kind: what to do first and what to fix. */
const kindSection = ({ kind, pull, review, failure, partNumber, partTotal, replan, wait, base = "main" }) => {
  switch (kind) {
    case "build":
      return `Build the ticket. Rebase on \`origin/${base}\` before the first commit.\n\n${DONE_RULE}\n\n${PROOF_STEP}`
    case "build part":
      return `Build Part ${partNumber} of this ticket and no other part. Rebase on \`origin/${base}\` before the first commit. End the pull request title with "(Part ${partNumber} of ${partTotal})".\n\n${DONE_RULE}\n\n${PROOF_STEP}`
    case "fix":
      return `The pull request ${pull.number} has the head \`${pull.headSha}\`. Its latest review blocks the merge with the findings below.\n\n${findingList(review)}\n\n${FINDINGS_RULE} Fix every finding in one commit. Change no line that the findings do not need. Run the focused tests, the type check and the lint. Do not merge \`origin/main\`. Commit the fix and push nothing: the driver pushes it.`
    case "ci-fix":
      return `The pull request ${pull.number} has the head \`${pull.headSha}\`. These checks failed.\n\n${failure.baseMerge ? baseMergeSection(failure.baseMerge) : ""}${failure.checks.map((check) => checkSection(check)).join("\n\n")}\n\n${openFindingsSection(review)}${review?.blocking?.length > 0 ? CHECKS_AND_FINDINGS_RULE : CHECKS_RULE} Do not merge \`origin/main\`. Commit the fix and push nothing: the driver pushes it.`
    case "body-fix":
      if (failure.request) return `The pull request ${pull.number} has the head \`${pull.headSha}\`. The merge bar refuses its body.\n\n${failure.request}\n\nRead the body with \`gh pr view ${pull.number} --json body\`. Write the body again with \`gh pr edit --body-file\`. Keep every other line and the \`Tracks\` line. This order needs no commit and no push.`
      return `The pull request ${pull.number} has the head \`${pull.headSha}\`. Its body holds a closing line for the ticket, so the merge bar refuses it. Only the driver closes a ticket.\n\n${failure.lines.map((line) => `- \`${line}\``).join("\n")}\n\nRead the body with \`gh pr view ${pull.number} --json body\`. Write the body again with \`gh pr edit --body-file\`. Keep every other line and the \`Tracks\` line. Change each line above so that no close, fix or resolve word stands before the ticket reference: write the reference after a word such as \`for\` or in the \`Tracks\` line. Read the body again and check that no closing line is left. This order needs no commit and no push.`
    case "merge-forward":
      return `The pull request ${pull.number} has the head \`${pull.headSha}\`. It conflicts with \`origin/${base}\`${failure?.conflicts?.length > 0 ? ` in: ${failure.conflicts.join(", ")}` : ""}. Merge \`origin/${base}\` into the branch and resolve the conflicts. Run the focused checks. Commit the merge and push nothing: the driver pushes it.`
    case "apply-comment":
      if (pull === null) return `Every pull request of this ticket merged, and the ticket changed after the last launch: ${failure.changes.join(", ")}. The ticket above is current. Compare it with the code on \`origin/main\`, which is checked out. Add what the change asks for and remove what it withdraws. Never build the ticket again: change no line that the change does not need. When the code already meets the ticket, commit nothing and say so. Run the focused tests, the type check and the lint. End the pull request text with the line \`Remaining: none\`.`
      return `The pull request ${pull.number} has the head \`${pull.headSha}\`. The ticket changed after the last launch on this branch: ${failure.changes.join(", ")}. The ticket above is current. Compare it with the diff of the pull request. Add what the change asks for and remove what it withdraws. Change no line that the change does not need. When the pull request already meets the ticket, commit nothing and say so. Run the focused tests, the type check and the lint. Do not merge \`origin/main\`. Commit the change and push nothing: the driver pushes it.`
    case "find":
      if (wait) {
        const single = wait.runs.length === 1
        const runs = wait.runs.map((entry) => `- \`${entry.repoSlug}\` workflow \`${entry.workflow}\` run \`${entry.runId}\` (conclusion \`${entry.conclusion}\`, commit \`${entry.headSha}\`): ${entry.read}`).join("\n")
        return `The workflow ${single ? "run" : "runs"} that the \`Remaining:\` line waited on completed:\n\n${runs}\n\nRead the jobs of ${single ? "the run" : "each run"} with \`gh run view <run-id> --repo <repo> --json jobs\`, then the log with \`gh run view <run-id> --repo <repo> --log\`. A skipped job reports success, so a run conclusion does not show that a job ran. Commit nothing, push nothing and open no pull request. End your final message with one verdict line and nothing after it:\n\n- \`Measured: <value> on <where>\` on its own line when the ${single ? "run meets" : "runs meet"} every item above.\n- \`Failed: <what failed in the run>\` on its own line when a run that ran the named job failed or did not meet an item above.\n- \`Pending: <what is still missing>\` on its own line when no run meets an item yet and no run proves that it fails: the named job did not run, or the measure needs more runs than exist.\n- \`Unmeetable: <reason>\` on its own line when no job of the named workflow can meet an item above, so no later run can meet it, for example no job runs the named check. Decide this from the workflow file on the default branch (\`gh api repos/<repo>/contents/.github/workflows/<workflow>\`), not from the runs: a job that these runs only skipped is \`Pending\`.`
      }
      return `Read only the slice that the part names. Your final message is the area list, then the findings table with one row per finding as \`path:line | class | fix\`, and nothing after the table. Commit nothing, push nothing and open no pull request.`
    case "replan": {
      const listed = (numbers) => (numbers.length === 0 ? "none" : numbers.join(", "))
      const merged = listed(replan.mergedParts)
      const open = listed(replan.openParts ?? [])
      const source = replan.stuckPull ? `the branch \`${replan.stuckBranch}\` (\`pull/${replan.stuckPull}/head\`)` : `the branch \`${replan.stuckBranch}\``
      const cause = replan.cause ?? (replan.overCap?.length > 0
        ? `The pull request${replan.stuckPull ? ` #${replan.stuckPull}` : ""} on ${source} is over the size cap (${replan.overCap.join(", ")}). Split its work into parts under the cap unless the whole ticket fits in one pull request at or under ${MAX_CHANGED_LINES} changed lines and ${MAX_CHANGED_FILES} files.`
        : `The plan on the branch \`${replan.stuckBranch}\` used its launches and still fails.`)
      return `${cause} The earlier launches are below. Merged parts: ${merged}. Total of the part set in force: ${replan.currentTotal}. Highest total of any part set on the ticket: ${replan.highestTotal}. Open parts: ${open}.\n\nRead only. Commit nothing, push nothing and open no pull request. Choose how the work goes on. End your final message with exactly one answer and nothing after it.\n\n- \`Plan: fresh\` on its own line, then a short note for the next worker. The same scope goes on a new branch from \`origin/main\`.\n- \`Plan: split\` on its own line, then the full new part set. Each part starts with \`## Part n of m: <title>\`. Number the parts 1 to m, and make m higher than ${replan.highestTotal}. Write the merged parts and the open parts with their number and title, and add the new, smaller parts after them. An open part whose work moves to new parts keeps its number and title and gets the line \`Replaced by Part <n>[, Part <m>]\` that names each new part, and never the words "ships no pull request" alone. Each new part is about ${TARGET_CHANGED_LINES} changed lines and never more than ${MAX_CHANGED_LINES} lines or ${MAX_CHANGED_FILES} files, counted by \`tools/lib/diff-size.mjs\`, with one behaviour each. Write a \`Paths:\` line on every part that can run beside another, and name ${source} as the source. Write the line \`Needs: Part <n>[, Part <m>]\` on every part that waits for another part. Under the heading of a part whose work merged on a branch with no part number, write the line \`Merged in #<pull request number>\`. Each part ships one pull request. Write a step of the owner or of his own Claude session as an \`owner:\` or \`owner-work:\` item on the Remaining line of the last part, never as a part. Write an eval run on staging as a \`proof:\` item on that line, never as a part. A \`Plan: fresh\` note never asks the next build to end with no commit. ${CLOSE_RULE}`
    }
    default:
      throw new Error(`unknown order kind: ${kind}`)
  }
}

const fenced = (text) => {
  const longest = Math.max(0, ...[...text.matchAll(/`+/g)].map((match) => match[0].length))
  const fence = "`".repeat(Math.max(3, longest + 1))
  return `${fence}\n${text}\n${fence}`
}

const byteTail = (text, limit) => {
  const buffer = Buffer.from(text)
  return buffer.length <= limit ? text : buffer.subarray(buffer.length - limit).toString()
}

/** One earlier launch: what ran, how it ended, and what stayed open at its head. */
const launchSection = (launch, lineLimit = LOG_LINES_PER_CHECK) => {
  const ended = launch.exitCode === null || launch.exitCode === undefined ? "unknown" : String(launch.exitCode)
  const killed = launch.killReason ? `, killed: ${launch.killReason}` : ""
  const heads = launch.headBefore ? `${launch.headBefore} to ${launch.headAfter ?? "unknown"}` : "unknown"
  const findings = (launch.blocking ?? []).map((entry) => `- ${entry.path === null ? "the review body" : `${entry.path}:${entry.line}`}: ${trimmed(entry.body).split("\n").join(" ")}`)
  const checks = (launch.checks ?? []).map((entry) => checkSection(entry, lineLimit).replace(/^###/, "####"))
  const parts = [
    `### ${launch.kind} on ${launch.model}, started ${launch.at ?? "at an unknown time"}`,
    `Exit: ${ended}${killed}. Head: ${heads}.`,
    ...(findings.length === 0 ? [] : [`Open BLOCKING findings at the head:\n\n${findings.join("\n")}`]),
    ...(checks.length === 0 ? [] : [`Failing checks at the head:\n\n${checks.join("\n\n")}`]),
    ...(launch.result ? [`The end of the worker result:\n\n${fenced(byteTail(launch.result, RESULT_TAIL_BYTES))}`] : []),
  ]
  return parts.join("\n\n")
}

/** The failure history of the launches of a plan, newest first, under the size limit. A launch that no longer fits drops, the oldest first. */
const earlierLaunchesSection = (history) => {
  if (history.length === 0) return ""
  const sections = history.map((launch) => launchSection(launch))
  const size = (list) => Buffer.byteLength(list.join("\n\n"))
  while (sections.length > 1 && size(sections) > EARLIER_LAUNCHES_LIMIT_BYTES) sections.pop()
  // One launch is left here. When it is still over the limit, drop its oldest check-log lines and render it again, so every fence closes and the result tail stays.
  let lineLimit = LOG_LINES_PER_CHECK
  while (size(sections) > EARLIER_LAUNCHES_LIMIT_BYTES && lineLimit > 0) sections[0] = launchSection(history[0], --lineLimit)
  return `\n\n## Earlier launches\n\n${sections.join("\n\n")}\n\nThe launches above failed. Find why before you change code.`
}

/** A fix, ci-fix, body-fix, merge-forward or apply-comment order works on the open pull request and opens none. An apply-comment order with no pull request runs after the last merge: it builds on `origin/main` and opens its own. */
const pushesToOpenPull = (kind, pull = null) => (kind === "apply-comment" ? pull !== null : ["fix", "ci-fix", "body-fix", "merge-forward"].includes(kind))

/**
 * The file in the git directory of the worktree that holds the ticket body for a class step. The worker token cannot read the ticket
 * repository, so the driver writes the body to this file before the launch and writes the edited file to the ticket after the run.
 */
export const TICKET_FILE = "orbit-ticket.md"

/** The one file write outside the worktree that a class step adds to the brief. */
const CLASS_STEP_WRITE = ` The edit of \`${TICKET_FILE}\` of the first step is also allowed.`

const BUG_STEP_HINT = "Name the code that holds the class, or write `none: <reason>`."
const BEST_STEP_HINT = "Write `## Best approach` with one or more `Precedent:` lines (a real product, what it uses for this exact problem, an `https://` link to a primary source, or `Precedent: none: <the searches>`), one `Measure:` line (what, the target value, where on the real target, or `Measure: none: <reason>`) and one `Rejected:` line for each losing candidate. Write `## Every place` with a `Search:` line and each hit with its path, in scope or with a reason. For repeated or high-volume work, write `Cost: <unit of work>: <calls or renders per hour at today's size> and <at ten times that size>: <the limit it must stay under>`, and a `Measure:` line with the measured number, never `none`."

const OTHER_STEP_HINT = "Change only the body lines that each refusal names, so that the check accepts the ticket. Read the code for each real path and invent none."

/** The first step of an order for a ticket that the check refuses for a missing line. `problems` are the refusals that the driver read. */
const classStepSection = (problems) => {
  const bug = problems.some((problem) => problem.includes("`Class:") || problem.includes("`## Permanent fix`"))
  const best = problems.some((problem) => /`## (?:Best approach|Every place)`|`Precedent:`|`Cost:`|`Measure: none`/.test(problem))
  const other = problems.some((problem) => /^(?:The `## Permanent fix` section names no path|The class ".*" repeats|The acceptance criterion )/.test(problem))
  const hints = [bug ? BUG_STEP_HINT : null, best ? BEST_STEP_HINT : null, other ? OTHER_STEP_HINT : null].filter((hint) => hint !== null).join(" ")
  const missing = problems.map((problem) => `- ${problem}`).join("\n")
  return `The ticket check refuses this ticket for a missing line:\n${missing}\n\nBefore any code, read the ticket and the code, then write every missing line into \`${TICKET_FILE}\` in your git directory (\`git rev-parse --absolute-git-dir\`). The file holds the ticket body. Keep every other line. After your run, the driver checks the file and writes it to the ticket. ${hints}\n\n`
}

/**
 * The end rule of every order that commits, a first order and a resumed one. A session that resumes may hold a first order from before
 * a change of this rule, so a resumed order repeats it. `worker-gh-hook.mjs` denies a push and a wait on CI. A `body-fix` order
 * holds it with no commit to make, and every order on an open pull request holds it, so it names no pull request that must open.
 */
export const END_RULE = "Commit every file change and end your run. The driver pushes any new commit, opens a pull request for a pushed branch that has none, watches CI, and sends a `ci-fix` order on a red check. A label change starts no `PR Metadata` run: change the label first, then change the body with `gh pr edit --body-file`. Never run `git push` or `gh pr create`. Never wait for, poll or watch a check, and never run a local test suite again after your last commit. Never end with `NEEDS_DECISION` for a pull request body or label."

/** What an order that commits on an open pull request adds. The driver opens a pull request from the worker's text but never rewrites the body of an open one. */
export const OPEN_BODY_RULE = "When a commit changes what the body of the pull request says, write the new body with `gh pr edit --body-file`. The driver never writes your changes into the body of an open pull request."

/** What a part order adds to the size rule. `partRest` of `tools/drive.mjs` reads the line, so the driver builds the rest. */
const PART_REST_RULE = 'If you stop at the size cap, end the pull request text with the line "Part remaining: <what is left of this part>". Write that line only when work of this part is left.'

/** How a ticket closes: after a merged `Remaining: none` (`closeFinishedTickets`) or a met `wait:` item of a merged one (the wait close), both in `tools/drive.mjs`. A build that commits nothing leaves the ticket open and gets launched again, unless the driver accepts its `DONE:` line (`closeDoneTicket`). An `apply-comment` order on main is another exception: its clean run with no commit records `applied`, and the driver then closes the ticket, so that order never gets this rule. */
export const CLOSE_RULE = "The driver closes a ticket after a merged pull request says `Remaining: none`, or after the `wait:` item of a merged one is met. A run that commits nothing opens no pull request, and the ticket stays open, unless a build run ends with a `DONE:` line that the driver accepts."

/** The delivery rules. A find order has no delivery, so it does not get them. */
const deliverySection = ({ ticket, kind, classStep, pull }) => {
  const repository = ticket.repository
  const pushes = pushesToOpenPull(kind, pull)
  const pullRequest = kind === "body-fix"
    ? "Change only the body of the open pull request. Push no commit and open no other pull request."
    : pushes
    ? `Commit the fix on the branch of the open pull request. Push nothing and open no pull request: the driver pushes the commits. ${OPEN_BODY_RULE}`
    : `Push nothing and open no pull request: the driver pushes the branch and opens a non-draft pull request. Write the pull request text to \`orbit-pull.md\` in your git directory (\`git rev-parse --absolute-git-dir\`). The first line is the title. An optional line \`Labels: <label>, <label>\` may follow it. The rest is the body. The body holds \`Tracks ${repository}#${ticket.number}\` \`## Assumptions\`, \`## Manual steps\`, \`## Test evidence\` and a \`Remaining:\` line. The line says \`Remaining: none\`, or lists the parts that stay open, separated by semicolons. An item holds no semicolon: join the parts of one step with commas. Write each build item before the owner items, because a plain item after an owner item is a defect of the line. Start an item with \`owner:\` only for a step that needs the owner's hands, as section 6 of \`.claude/skills/questions/SKILL.md\` lists them. Start an item with \`owner-work:\` for a step that the owner's own Claude session runs, such as an emulator check. Start an item with \`proof:\` for an eval run or the suggest-setup probe on staging, which the driver runs after the merge, and name the run and its pass bar. Start an item that waits on another ticket with \`blocked by #<n>\`. Start an item that waits on a release or a scheduled run with \`wait: <repo> <workflow>: <what to read>\`. Write a technical step that stays open as a plain item.${kind === "apply-comment" ? "" : ` ${CLOSE_RULE}`}`
  const parity = `The \`## Parity\` line of a \`parity:exempt\` pull request names one of these terms: ${parityExemptTerms.join(", ")}.`
  const writes = `Write to GitHub only on the pull request of your own branch, with \`gh pr edit\` (only \`--body-file\`, \`--add-label\`, \`--remove-label\`) and \`gh pr comment\` (only \`--body\`, \`--body-file\`). Start the Bash call with that command, from your working tree, with no \`-R\`.${classStep ? CLASS_STEP_WRITE : ""}`
  return `**Delivery.** ${kind === "body-fix" ? "" : "Commit after each coherent piece. "}${pullRequest} ${parity} The title and body pass the dash ban: write no em dash and no en dash. Add no attribution line (\`Co-Authored-By\`, \`Generated with\`) to a commit or a pull request body. Delete tracked files with \`git rm\` and other files with Node \`rmSync\`, never \`rm\`. Stage named paths only. Never merge the pull request and never force-push. ${writes}\n\n**Size.** ${SIZE_LINE}${kind === "build part" ? ` ${PART_REST_RULE}` : ""}\n\n**End.** ${END_RULE}`
}

/** The words of the brief that name a tool of one runner. Antigravity loads no `.claude` skill and has no Grep tool. */
const RUNNER_WORDS = Object.freeze({
  claude: Object.freeze({
    copy: "Write copy with `/humanizer`. Then approve it with `/second-opinion`, run with the same `--settings` and environment as this session, inside your own turn.",
    search: "Search with the Grep tool.",
    approval: " Run no command that Claude Code holds for an approval.",
  }),
  gemini: Object.freeze({
    copy: "Write copy with the rules in `~/.claude/skills/humanizer/SKILL.md`. Read that file first.",
    search: "Search with `rg`.",
    approval: "",
  }),
})

/** The generic brief. It names no ticket, feature or screen: the ticket is the order, in the owner's words. */
export const renderBrief = ({ kind, place, ticket, runner = "claude", classStep = false, wait = false, pull = null }) => {
  if (!ORDER_KINDS.includes(kind)) throw new Error(`unknown order kind: ${kind}`)
  if (!Object.hasOwn(RUNNER_WORDS, runner)) throw new Error(`unknown runner: ${runner}`)
  const words = RUNNER_WORDS[runner]
  const reads = kind === "find" || kind === "replan"
  const pushes = pushesToOpenPull(kind, pull)
  const brief = `## Brief

**Place.** Repository \`${place.repoKey}\` at \`${place.repoPath}\`. Working tree \`${place.worktree}\`. Branch \`${place.branch}\` is checked out. Base branch \`${place.base}\`. Work in this repository only, and create no other branch.

**Order.** The ticket above is the order, in the owner's words. The section "This order" says which part of it you do now.

**Checks.** Judge each check by its exit code.
- Start Vitest with \`--run\` and a file name.
- The type check and the lint of each changed workspace.
${reads ? "" : "- Spend at most 25 minutes on verification. Report each command with its exit code.\n"}- Open no browser. Start no dev server. Run no production CLI.
- Never write a deployment barrier: \`.github/migration-contracts.json\` and \`.github/migration-locks.json\`.

**Decisions.** Nobody answers a question. Decide every choice with the recommended option. ${reads ? "Never wait on a prompt." : `Write the choice and its evidence in the ${kind === "body-fix" ? "final message" : pushes ? "commit message" : "pull request body"}. Never wait on a prompt. End with the line \`NEEDS_DECISION: <question>\` only for money, a change of model or effort, a change to a standing owner order, or an irreversible act in production.`}

**Copy.** ${words.copy}

${reads ? `**Delivery.** This is a read-only order. Change no file, make no commit and write nothing to GitHub.${classStep ? CLASS_STEP_WRITE : ""}` : deliverySection({ ticket, kind, classStep, pull })}

**Commands.** Keep each shell command plain. Never put \`$(\`, a backtick, \`eval\` or a variable in a path or a redirect. ${words.search} Write a longer check as a \`.mjs\` file in the system temporary directory and run it with \`node\`.${words.approval}

**Report.** ${kind === "replan" || wait ? "Your final message is the answer of \"This order\", with nothing after it." : reads ? "Your final message is the area list and the findings table of \"This order\", with nothing after the table." : `Your final message is at most 12 lines: the verdict, the commit SHAs, each test command with its pass count${pushes ? "" : ", and the path of \`orbit-pull.md\`"}.`}
`
  if (Buffer.byteLength(brief) > BRIEF_LIMIT_BYTES) throw new Error(`the brief is ${Buffer.byteLength(brief)} bytes, over the ${BRIEF_LIMIT_BYTES} byte limit`)
  return brief
}

const assertFixInputs = ({ kind, pull, review, failure }) => {
  if ((kind === "fix" && (pull === null || !(review?.blocking?.length > 0))) || (kind === "ci-fix" && (pull === null || !(failure?.checks?.length > 0))) || (kind === "body-fix" && (pull === null || !(failure?.lines?.length > 0 || failure?.request))) || (kind === "merge-forward" && pull === null) || (kind === "apply-comment" && !(failure?.changes?.length > 0))) {
    throw new Error(`a ${kind} order needs its pull request and what it fixes`)
  }
}

/**
 * The order text for a worker that resumes its own session. The session already holds the ticket, the parts and the brief,
 * so the text holds only the new findings. The first order and its brief still hold. One delivery rule changes: the worker commits
 * to the branch of the open pull request, and the driver pushes. Every other rule of the brief holds.
 */
export const renderResumeOrder = ({ kind, pull, review = null, failure = null, base = "main" }) => {
  if (kind !== "fix" && kind !== "ci-fix" && kind !== "body-fix" && kind !== "merge-forward") throw new Error(`a ${kind} order does not resume a session`)
  assertFixInputs({ kind, pull, review, failure })
  const delivery = kind === "body-fix" ? "One delivery rule changes: change only the body of the open pull request, push no commit and open no other pull request. Write the choice and its evidence in the final message." : `One delivery rule changes: commit the fix on the branch of the open pull request, push nothing and open no pull request. Write the choice and its evidence in the commit message. ${OPEN_BODY_RULE}`
  return `## This order (${kind}, resumed)\n\n${kindSection({ kind, pull, review, failure, base })}\n\nYour first order and its brief still hold. ${delivery}\n\n**End.** ${END_RULE}\n`
}

/**
 * The order text for one worker. It holds the ticket body, the owner's part comments (the full comment of the
 * part it builds and the first line of each other part), the note sections of `noteSections`, the `findings` comments of an apply part, the work of its kind, and the brief.
 * `comments` is every comment of the ticket. A note of the driver never reaches the worker, so a later part does not read an earlier launch again.
 * `classStep` lists the problems that the ticket check refused and a build clears. A non-empty list puts the first step that writes the missing lines first in the section "This order".
 */
export const renderOrder = ({ kind, ticket, comments = [], findings = [], pull = null, review = null, failure = null, history = [], place, partNumber = null, replan = null, wait = null, runner = "claude", classStep = false }) => {
  if (!ORDER_KINDS.includes(kind)) throw new Error(`unknown order kind: ${kind}`)
  if (kind === "replan" && !(typeof replan?.stuckBranch === "string" && Array.isArray(replan.mergedParts) && Number.isInteger(replan.currentTotal) && Number.isInteger(replan.highestTotal))) throw new Error("a replan order needs its stuck branch, its merged parts and its part totals")
  const usesPart = kind === "build part" || (kind === "find" && wait === null)
  if (usesPart && !Number.isInteger(partNumber)) throw new Error(`a ${kind} order needs the number of its part`)
  assertFixInputs({ kind, pull, review, failure })
  if (usesPart && !ownerParts(comments).some((comment) => partOf(comment).number === partNumber)) {
    throw new Error(`the ticket has no comment for part ${partNumber}`)
  }
  const parts = kind === "build" || (kind === "find" && wait !== null) ? "" : kind === "replan" ? wholePartSection(comments) : partSection(comments, partNumber)
  const steps = Array.isArray(classStep) ? classStep : []
  const partTotal = kind === "build part" ? partOf(ownerParts(comments).findLast((comment) => partOf(comment).number === partNumber)).total : null
  return `# ${ticket.title}\n\n${trimmed(ticket.body)}${parts}${noteSections(comments)}${findingsSection(findings)}\n\n---\n\n## This order (${kind})\n\n${steps.length > 0 ? classStepSection(steps) : ""}${kindSection({ kind, pull, review, failure, partNumber, partTotal, replan, wait, base: place.base })}${earlierLaunchesSection(history)}\n\n${renderBrief({ kind, place, ticket, runner, classStep: steps.length > 0, wait: wait !== null, pull })}`
}
