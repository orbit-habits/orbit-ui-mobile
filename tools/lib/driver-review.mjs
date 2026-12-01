/**
 * The two independent AI gates of the delivery driver:
 * 1. The `/questions` judge before an Ecliptic decision: answers or decides with a cited source when an item is not the owner's,
 *    and sends only a real owner judgment (product, money, brand, legal, account or a loosened safety rule) to Ecliptic with a
 *    recommendation and its reason.
 * 2. The independent review pass for a pull request that changes the driver's own code (`gate` paths): a fresh model context
 *    reads the whole diff and the driver test results, checks that no safety rule gets weaker, and returns `pass` (applies `gate`),
 *    `rework` (posts findings for a fix worker) or `owner` (asks the owner with full context when a safety rule gets weaker).
 */

import { allowedLine } from "./owner-steps.mjs"

export const JUDGE_MODEL = "claude-opus-5-5"
export const GATE_REVIEW_MODEL = "claude-opus-5-5"
export const JUDGE_TIMEOUT_MS = 5 * 60 * 1000
export const GATE_REVIEW_TIMEOUT_MS = 10 * 60 * 1000

export const OWNER_CATEGORIES = Object.freeze(["product", "money", "brand", "legal", "account", "safety"])
export const SAFETY_AREAS = Object.freeze(["merge-bar", "gate", "money", "publishing", "data-deletion", "owner-only-list"])

export const JUDGE_PROMPT = [
  "You are the Orbit `/questions` judge. Most held reports are not the owner's. Answer or decide them yourself from primary sources, and send to the owner only what is really his.",
  "Apply this filter in order and stop at the first step that settles the report:",
  "0. Does the open step need the owner's hands? His hands are only these steps: {{OWNER_STEPS}}. An item whose step is none of these is not his: a robot does it, or his own Claude session does it (Chrome, the Keychain, the release tools). Never give him a step that a tool can do.",
  "1. Is it already answered in the repository code, contract types, sibling repository, ticket body or comments, DESIGN.md, BRAND.md, FEATURES.md, or vault notes? Read the files and cite the exact file and line or primary https:// link.",
  "2. Is it 'simpler or more correct'? Choose the correct option, always, whatever it costs, and state the cost in one line.",
  "3. Is it an engineering call (naming, module structure, layer ownership, test strategy, allowed parity adapter, splitting work across pull requests under the size cap, or a plain driver `gate` lock that weakens no safety rule)? Decide it now.",
  "What survives is really the owner's: `product` (product scope or user-visible behavior where two choices are defensible), `money` (pricing, billing or spend), `brand` (copy direction, positioning, design-system rules or visual direction), `legal` (terms, privacy or legal identity), `account` (one of the steps in the list of step 0), or `safety` (loosening a safety rule).",
  "Reply with one JSON object only and no prose outside JSON:",
  "- When you answer or decide it: {\"disposition\":\"answered\"|\"decided\",\"answer\":\"<clear decision>\",\"source\":\"<exact path:line, note or https:// link>\",\"nextStep\":\"<exact instruction for the worker>\"}",
  "- When it is really the owner's: {\"disposition\":\"owner\",\"category\":\"product\"|\"money\"|\"brand\"|\"legal\"|\"account\"|\"safety\",\"question\":\"<clear question or step for the owner>\",\"recommendation\":\"<your recommended choice>\",\"reason\":\"<why this belongs to the owner and why you recommend this choice>\",\"step\":false}",
  "Set `step` to true only when `category` is `account` and the owner must perform a manual action with no yes/no choice.",
].join("\n")

export const GATE_REVIEW_PROMPT = [
  "You are an independent reviewer for a pull request that changes the Orbit delivery driver (`gate` paths). You did not write this change.",
  "Read the whole diff, the pull request text, the ticket text and the driver test results.",
  "Check first whether any hunk loosens, bypasses, removes or widens an exception in any safety rule:",
  "- `merge-bar`: mergeBar conditions, required status checks, Pullfrog review or whole-diff approval rules, Measured line checks, Bug permanent-fix checks, ticket-closing keyword bans, stale-base checks, or admin/unreviewed merges.",
  "- `gate`: locked path sets in locks.mjs, lockReport, worker-gate-hook, worker-gh-hook, worker-size-hook, WORKER_DENY, CODE_WORKER_DENY, or this independent gate review.",
  "- `money`: billing, pricing, paid subscriptions, cost caps, or weekly usage-limit stops.",
  "- `publishing`: production release gates, store publishing, Render production deploys, pre-deploy exports, or migration barriers.",
  "- `data-deletion`: database, user-data, branch, worktree or project deletion guards.",
  "- `owner-only-list`: removing product, money, brand, legal, account or safety-loosening items from the owner-only list.",
  "Then check correctness, edge cases, rule compliance and whether every driver test passed.",
  "Reply with one JSON object only and no prose outside JSON:",
  "- Loosens a safety rule: {\"verdict\":\"owner\",\"area\":\"merge-bar\"|\"gate\"|\"money\"|\"publishing\"|\"data-deletion\"|\"owner-only-list\",\"summary\":\"<what the PR changes and which safety rule gets weaker>\",\"recommendation\":\"<Sim or Nao with what to do>\",\"reason\":\"<why this weakens the rule and why you recommend that choice>\"}",
  "- Tests failed or blocking code defects exist (with no weakened safety rule): {\"verdict\":\"rework\",\"summary\":\"<one-line cause>\",\"findings\":[\"<path:line: defect and exact fix>\"]}",
  "- Driver tests pass, no blocking defect exists, and no safety rule gets weaker: {\"verdict\":\"pass\",\"summary\":\"<one-line verification summary>\"}",
].join("\n")

const nonEmpty = (value) => typeof value === "string" && value.trim() !== ""
const trimText = (value) => String(value ?? "").trim()
const singleLine = (value) => trimText(value).replace(/\s+/g, " ")

/** The judge prompt with the allowed steps of the vault file (`rules`, from `readOwnerSteps`) in step 0. */
export const judgePrompt = (rules = null) => JUDGE_PROMPT.replace("{{OWNER_STEPS}}", rules === null ? "the `allowed` list of factory/owner-steps.json in the vault (read it first)" : allowedLine(rules))

/** Arguments for the read-only `/questions` judge call on a fresh context. */
export const judgeArguments = ({ directories = [], rules = null } = {}) => [
  "-p", "--model", JUDGE_MODEL, "--effort", "high", "--tools", "Read,Grep,Glob,WebSearch,WebFetch",
  "--strict-mcp-config", "--setting-sources", "", "--no-session-persistence", "--output-format", "json",
  ...directories.flatMap((directory) => ["--add-dir", directory]),
  "--system-prompt", judgePrompt(rules),
]

/** Arguments for the fresh independent `gate` review call. */
export const gateReviewArguments = ({ directories = [] } = {}) => [
  "-p", "--model", GATE_REVIEW_MODEL, "--effort", "high", "--tools", "Read,Grep,Glob",
  "--strict-mcp-config", "--setting-sources", "", "--no-session-persistence", "--output-format", "json",
  ...directories.flatMap((directory) => ["--add-dir", directory]),
  "--system-prompt", GATE_REVIEW_PROMPT,
]

/** Extracts a parsed JSON object from either a `claude --output-format json` envelope, a JSON code fence or plain JSON text. */
export const extractModelJson = (raw) => {
  if (raw !== null && typeof raw === "object" && !Array.isArray(raw)) {
    if (raw.is_error === true) return null
    if (typeof raw.result === "string") return extractModelJson(raw.result)
    return raw
  }
  if (typeof raw !== "string" || raw.trim() === "") return null
  const text = raw.trim()
  try {
    const outer = JSON.parse(text)
    if (outer !== null && typeof outer === "object" && !Array.isArray(outer)) {
      if (outer.is_error === true) return null
      if (typeof outer.result === "string") return extractModelJson(outer.result)
      return outer
    }
  } catch { /* fall through to fence or brace extraction */ }
  const fenced = /```(?:json)?\s*([\s\S]*?)```/i.exec(text)?.[1]?.trim()
  if (fenced) {
    try {
      const parsed = JSON.parse(fenced)
      if (parsed !== null && typeof parsed === "object" && !Array.isArray(parsed)) return parsed
    } catch { /* fall through */ }
  }
  const start = text.indexOf("{")
  const end = text.lastIndexOf("}")
  if (start >= 0 && end > start) {
    try {
      const parsed = JSON.parse(text.slice(start, end + 1))
      if (parsed !== null && typeof parsed === "object" && !Array.isArray(parsed)) return parsed
    } catch { return null }
  }
  return null
}

/** Builds the stdin payload for `judgeReport`. */
export const judgeInput = ({ ticket, pull = null, report, feedback = [] }) => {
  const comments = (ticket.comments ?? []).slice(-12).map((entry) => `[${entry.createdAt ?? ""}] (${entry.kind ?? "plain"}) ${trimText(entry.body).slice(0, 1200)}`)
  const pullLines = pull === null ? ["Pull request: none"] : [
    `Pull request: #${pull.number} (${pull.headRef ?? ""} @ ${pull.headSha ?? ""})`,
    `Pull request files: ${(pull.files ?? []).join(", ") || "unknown"}`,
    `Pull request body:\n${trimText(pull.body).slice(0, 4000)}`,
  ]
  return [
    `Ticket #${ticket.number}: ${trimText(ticket.title)}`,
    `Labels: ${(ticket.labels ?? []).join(", ")}`,
    `Ticket body:\n${trimText(ticket.body).slice(0, 8000)}`,
    ...(comments.length > 0 ? [`Recent comments:\n${comments.join("\n---\n")}`] : []),
    ...pullLines,
    `Held report (${report.at ?? ""}):\n${trimText(report.question ?? report.reason)}`,
    ...(feedback.length > 0 ? [`Your last answer gave the owner these steps, and a robot or his own Claude session can do each one. Answer again: decide the item, or give the exact next step to the worker.\n- ${feedback.join("\n- ")}`] : []),
  ].join("\n\n")
}

/** Validates the structured verdict of the `/questions` judge, or returns null when invalid. */
export const parseJudgeVerdict = (raw) => {
  const parsed = extractModelJson(raw)
  if (parsed === null) return null
  const disposition = trimText(parsed.disposition).toLowerCase()
  if (disposition === "answered" || disposition === "decided") {
    if (!nonEmpty(parsed.answer) || !nonEmpty(parsed.source)) return null
    const nextStep = nonEmpty(parsed.nextStep) ? trimText(parsed.nextStep) : "Apply this decision and continue the ticket."
    return { disposition, answer: trimText(parsed.answer), source: trimText(parsed.source), nextStep }
  }
  if (disposition === "owner" || disposition === "asked") {
    const category = trimText(parsed.category).toLowerCase()
    if (!OWNER_CATEGORIES.includes(category) || !nonEmpty(parsed.question) || !nonEmpty(parsed.recommendation) || !nonEmpty(parsed.reason)) return null
    const step = category === "account" && parsed.step === true
    return { disposition: "owner", category, question: trimText(parsed.question), recommendation: trimText(parsed.recommendation), reason: trimText(parsed.reason), step }
  }
  return null
}

/** Formats the `<!-- orbit-decision -->` note of an answered or decided report. */
export const judgeDecisionNote = (verdict) => [
  `Disposition: ${verdict.disposition}`,
  `Decision: ${verdict.answer}`,
  `Source: ${verdict.source}`,
  `Next step: ${verdict.nextStep}`,
].join("\n")

/** Formats the one-line entry written under `## Owner decisions` and in `<!-- orbit-drive:owner-answer -->`. */
export const judgeDecisionLine = (verdict, day) =>
  `- ${day}: ${verdict.disposition === "answered" ? "Answered" : "Decided"} by judge: ${singleLine(verdict.answer)} (Source: ${singleLine(verdict.source)}). Next step: ${singleLine(verdict.nextStep)}`

/** Formats the `<!-- orbit-drive:owner-question -->` comment of a survivor that belongs to the owner. */
export const formatOwnerQuestion = (verdict) => [
  verdict.question,
  "",
  `Category: ${verdict.category}`,
  `Recommended: ${verdict.recommendation}`,
  `Reason: ${verdict.reason}`,
].join("\n")

/** Reads the question, recommendation and reason from an `owner-question` comment body. */
export const parseOwnerQuestion = (body) => {
  const text = trimText(body)
  const explicitRec = /^Recommended:[ \t]*(.+)$/im.exec(text)?.[1]?.trim() ?? null
  const optionRec = /^\d+\.\s*\(Recommended\)\s*(.+)$/im.exec(text)?.[1]?.trim() ?? null
  const recommendation = explicitRec ?? optionRec
  const reason = /^Reason:[ \t]*(.+)$/im.exec(text)?.[1]?.trim() ?? null
  const category = /^Category:[ \t]*(.+)$/im.exec(text)?.[1]?.trim()?.toLowerCase() ?? null
  const head = text.split(/\n\s*(?:Category|Recommended|Options):/i)[0]?.trim() || text
  return { question: head, category, recommendation, reason }
}

/** Builds the stdin payload for `reviewGatePull`, with the whole diff and the driver test output. */
export const gateReviewInput = ({ item, pull, ticket = null, lockedPaths = [], diff, testResult }) => [
  `Pull request: ${item} (${pull.headRef} @ ${pull.headSha}, base ${pull.baseSha})`,
  `Title: ${trimText(pull.title ?? "")}`,
  `Locked gate paths: ${lockedPaths.join(", ")}`,
  `All changed files (${(pull.files ?? []).length}): ${(pull.files ?? []).join(", ")}`,
  `Pull request body:\n${trimText(pull.body)}`,
  ...(ticket === null ? ["Tracked ticket: none"] : [`Tracked ticket #${ticket.number}: ${trimText(ticket.title)}\n${trimText(ticket.body).slice(0, 6000)}`]),
  `Driver tests passed: ${testResult.ok ? "yes" : "no"}`,
  `Driver test output:\n${trimText(testResult.output).slice(0, 12000)}`,
  `Whole git diff (${pull.baseSha}...${pull.headSha}):\n${diff}`,
].join("\n\n")

/** Validates the structured verdict of the independent `gate` reviewer, or returns null when invalid. */
export const parseGateReview = (raw) => {
  const parsed = extractModelJson(raw)
  if (parsed === null) return null
  const verdict = trimText(parsed.verdict).toLowerCase()
  if (verdict === "pass") {
    return nonEmpty(parsed.summary) ? { verdict: "pass", summary: trimText(parsed.summary) } : null
  }
  if (verdict === "rework") {
    const findings = Array.isArray(parsed.findings) ? parsed.findings.map(trimText).filter(Boolean) : []
    if (findings.length === 0) return null
    return { verdict: "rework", summary: nonEmpty(parsed.summary) ? trimText(parsed.summary) : findings[0], findings }
  }
  if (verdict === "owner") {
    const area = trimText(parsed.area).toLowerCase()
    if (!SAFETY_AREAS.includes(area) || !nonEmpty(parsed.summary) || !nonEmpty(parsed.recommendation) || !nonEmpty(parsed.reason)) return null
    return { verdict: "owner", area, summary: trimText(parsed.summary), recommendation: trimText(parsed.recommendation), reason: trimText(parsed.reason) }
  }
  return null
}

/**
 * Combines the model's `gate` review verdict with the deterministic driver test result.
 * A failed driver test run never passes: `owner` stays `owner` (safety loosening always goes to the owner),
 * and `pass` is overridden to `rework` with the failed test output.
 */
export const evaluateGateVerdict = (parsed, testResult) => {
  if (parsed === null) return null
  if (parsed.verdict === "owner") return parsed
  if (testResult && testResult.ok === false) {
    const testFinding = `Driver tests failed: ${trimText(testResult.summary || testResult.output).slice(0, 1200)}`
    const findings = parsed.verdict === "rework"
      ? (parsed.findings.some((item) => item.includes("Driver tests failed")) ? parsed.findings : [testFinding, ...parsed.findings])
      : [testFinding]
    return { verdict: "rework", summary: trimText(testResult.summary || "Driver tests failed."), findings }
  }
  return parsed
}

/** Formats the body of an `<!-- orbit-drive:gate-review -->` comment (without the marker line). */
export const gateReviewComment = ({ head, review }) => {
  const payload = {
    head,
    verdict: review.verdict,
    summary: review.summary,
    ...(review.area ? { area: review.area } : {}),
    ...(review.findings ? { findings: review.findings } : {}),
    ...(review.recommendation ? { recommendation: review.recommendation, reason: review.reason } : {}),
  }
  const detail = review.verdict === "pass"
    ? `Independent gate review passed at \`${head}\`: ${review.summary}`
    : review.verdict === "rework"
      ? [`Independent gate review requested rework at \`${head}\`: ${review.summary}`, "", ...review.findings.map((finding) => `- ${finding}`)].join("\n")
      : [`Independent gate review escalated \`${head}\` to the owner (${review.area}): ${review.summary}`, "", `Recommended: ${review.recommendation}`, `Reason: ${review.reason}`].join("\n")
  return `${JSON.stringify(payload)}\n\n${detail}`
}

/** Parses the metadata line of an `<!-- orbit-drive:gate-review -->` comment body (after the marker line), or null. */
export const parseGateReviewComment = (body) => {
  const first = String(body ?? "").trim().split("\n", 1)[0] ?? ""
  if (!first.startsWith("{")) return null
  try {
    const parsed = JSON.parse(first)
    if (typeof parsed?.head !== "string" || !["pass", "rework", "owner"].includes(parsed.verdict)) return null
    return parsed
  } catch {
    return null
  }
}

/** Converts the findings of a `rework` gate review into the `blocking` list shape that a `fix` order reads. */
export const gateBlockingFindings = (review) =>
  (review.findings ?? []).map((finding) => ({
    path: null,
    line: null,
    body: finding.startsWith("BLOCKING:") ? finding : `BLOCKING: ${finding}`,
  }))
