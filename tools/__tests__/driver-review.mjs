import {
  GATE_REVIEW_MODEL,
  GATE_REVIEW_PROMPT,
  JUDGE_MODEL,
  JUDGE_PROMPT,
  judgePrompt,
  evaluateGateVerdict,
  extractModelJson,
  formatOwnerQuestion,
  gateBlockingFindings,
  gateReviewArguments,
  gateReviewComment,
  gateReviewInput,
  judgeArguments,
  judgeDecisionLine,
  judgeDecisionNote,
  judgeInput,
  judgeRequest,
  GATE_JUDGE_LINE,
  LOCK_JUDGE_LINE,
  LOCK_JUDGE_PROMPT,
  lockBlockingFindings,
  lockJudgeInput,
  lockReviewComment,
  parseGateReview,
  parseGateReviewComment,
  parseJudgeVerdict,
  parseLockReviewComment,
  parseLockVerdict,
  parseOwnerQuestion,
} from "../lib/driver-review.mjs"
import { T, same } from "./_harness.mjs"

const N = "lib/driver-review.mjs"
const HEAD = "a".repeat(40)

const judgeCases = () => {
  const args = judgeArguments({ directories: ["/r/ui", "/r/brain"] })
  same(`${N}: judgeArguments runs print mode on Opus with read-only tools, no MCP server and no saved session`, [
    args[0],
    args[args.indexOf("--model") + 1],
    args[args.indexOf("--tools") + 1],
    args.includes("--strict-mcp-config"),
    args[args.indexOf("--setting-sources") + 1],
    args.includes("--no-session-persistence"),
    args[args.indexOf("--output-format") + 1],
    args[args.indexOf("--system-prompt") + 1],
  ], ["-p", JUDGE_MODEL, "Read,Grep,Glob,WebSearch,WebFetch", true, "", true, "json", judgePrompt()])
  const rules = { allowed: [{ id: "sign-in", step: "Sign in to an account." }, { id: "payment", step: "Make a payment." }] }
  const prompt = judgeArguments({ rules })[judgeArguments({ rules }).indexOf("--system-prompt") + 1]
  T(`${N}: the judge prompt lists the allowed steps of the vault file in step 0 and keeps no hand-written list`, prompt.includes("Sign in to an account; Make a payment") && !prompt.includes("{{OWNER_STEPS}}") && !JUDGE_PROMPT.includes("2FA"))
  T(`${N}: with no vault file the judge prompt names the file to read`, judgePrompt().includes("factory/owner-steps.json"))
  same(`${N}: judgeArguments passes each directory with --add-dir`, args.filter((item, index) => args[index - 1] === "--add-dir"), ["/r/ui", "/r/brain"])

  const envelope = JSON.stringify({
    type: "result",
    is_error: false,
    result: "```json\n{\"disposition\":\"answered\",\"answer\":\"Use 8px spacing\",\"source\":\"DESIGN.md:42\",\"nextStep\":\"Update row padding\"}\n```",
  })
  const answered = parseJudgeVerdict(envelope)
  same(`${N}: parseJudgeVerdict unwraps a claude json envelope and a fenced json block`, answered, {
    disposition: "answered",
    answer: "Use 8px spacing",
    source: "DESIGN.md:42",
    nextStep: "Update row padding",
  })
  same(`${N}: judgeDecisionNote writes disposition, decision, source and next step`, judgeDecisionNote(answered), [
    "Disposition: answered",
    "Decision: Use 8px spacing",
    "Source: DESIGN.md:42",
    "Next step: Update row padding",
  ].join("\n"))
  same(`${N}: judgeDecisionLine writes a single-line Owner decisions entry`, judgeDecisionLine(answered, "2026-11-30"), "- 2026-11-30: Answered by judge: Use 8px spacing (Source: DESIGN.md:42). Next step: Update row padding")

  const decided = parseJudgeVerdict({ disposition: "decided", answer: "Split into two pull requests", source: "tools/lib/diff-size.mjs:1" })
  same(`${N}: parseJudgeVerdict supplies a default nextStep for decided items`, decided?.nextStep, "Apply this decision and continue the ticket.")

  const owner = parseJudgeVerdict(JSON.stringify({
    disposition: "owner",
    category: "money",
    question: "Raise the monthly plan price?",
    recommendation: "Nao, keep the current monthly price.",
    reason: "Pricing changes user spend and conversion.",
    step: true,
  }))
  same(`${N}: parseJudgeVerdict keeps recommendation and reason and restricts step=true to account items`, owner, {
    disposition: "owner",
    category: "money",
    question: "Raise the monthly plan price?",
    recommendation: "Nao, keep the current monthly price.",
    reason: "Pricing changes user spend and conversion.",
    step: false,
  })
  const accountStep = parseJudgeVerdict({
    disposition: "owner",
    category: "account",
    question: "Sign in to Apple Developer and accept the updated agreement.",
    recommendation: "Accept the agreement in App Store Connect.",
    reason: "Only the account holder can accept legal agreements.",
    step: true,
  })
  same(`${N}: an account item with step=true keeps step=true`, accountStep?.step, true)

  const formatted = formatOwnerQuestion(owner)
  same(`${N}: parseOwnerQuestion round-trips question, category, recommendation and reason`, parseOwnerQuestion(formatted), {
    question: "Raise the monthly plan price?",
    category: "money",
    recommendation: "Nao, keep the current monthly price.",
    reason: "Pricing changes user spend and conversion.",
  })
  same(`${N}: parseOwnerQuestion also reads (Recommended) from numbered options`, parseOwnerQuestion("Approve widget layout?\n\nOptions:\n1. (Recommended) Compact card\n2. Tall card"), {
    question: "Approve widget layout?",
    category: null,
    recommendation: "Compact card",
    reason: null,
  })

  for (const invalid of [
    null,
    "",
    "not json",
    JSON.stringify({ is_error: true, result: "{\"disposition\":\"answered\",\"answer\":\"a\",\"source\":\"b\"}" }),
    { disposition: "answered", answer: "Use x", source: "" },
    { disposition: "owner", category: "engineering", question: "q", recommendation: "r", reason: "w" },
    { disposition: "owner", category: "product", question: "q", recommendation: "", reason: "w" },
  ]) same(`${N}: invalid judge output ${JSON.stringify(invalid)} returns null`, parseJudgeVerdict(invalid), null)

  const input = judgeInput({
    ticket: { number: 7, title: "Title", labels: ["repo:ui"], body: "Body text", comments: [{ createdAt: "2026-11-30T00:00:00Z", kind: "needs-owner", body: "Need answer" }] },
    pull: { number: 8, headRef: "fix/ticket-7", headSha: HEAD, files: ["tools/drive.mjs"], body: "Tracks ticket" },
    report: { at: "2026-11-30T00:00:00Z", question: "Which retry window?", reason: "raw" },
  })
  T(`${N}: judgeInput includes ticket, pull request files and held report`, input.includes("Ticket #7: Title") && input.includes("Pull request files: tools/drive.mjs") && input.includes("Which retry window?"))
  const lockInput = judgeInput({ ticket: { number: 7, title: "Title", labels: ["repo:ui"], body: "Body", comments: [] }, report: { at: "2026-11-30T00:00:00Z", question: "Name it?", reason: "raw" }, lock: true })
  T(`${N}: judgeInput asks a lock verdict owner for a Name: or Drop: answer, and a plain report for neither`, lockInput.includes(LOCK_JUDGE_LINE) && lockInput.includes("starts `Name:`") && !input.includes(LOCK_JUDGE_LINE) && !input.includes(GATE_JUDGE_LINE))
  // The real judge wrapper builds its request here, so a lock report must reach the model with the lock line.
  const request = judgeRequest({ ticket: { number: 7, title: "Title", labels: [], body: "Body", comments: [] }, report: { at: "2026-11-30T00:00:00Z", question: "Name it?", reason: "raw" }, lock: true }, { directories: [], rules: null })
  T(`${N}: judgeRequest carries the lock line of a lock report to the judge stdin, and the gate line of a gate report`, request.input.includes(LOCK_JUDGE_LINE) && !request.input.includes(GATE_JUDGE_LINE) && judgeRequest({ ticket: { number: 7, title: "T", labels: [], body: "B", comments: [] }, report: { reason: "r" }, gate: true }, {}).input.includes(GATE_JUDGE_LINE))
  same(`${N}: extractModelJson extracts a brace block from surrounding text`, extractModelJson("Note:\n{\"a\":1}\nDone."), { a: 1 })
}

const gateReviewCases = () => {
  const args = gateReviewArguments({ directories: ["/r/wt"] })
  same(`${N}: gateReviewArguments runs print mode on Opus with Read,Grep,Glob only and no session persistence`, [
    args[0],
    args[args.indexOf("--model") + 1],
    args[args.indexOf("--tools") + 1],
    args.includes("--no-session-persistence"),
    args[args.indexOf("--system-prompt") + 1],
  ], ["-p", GATE_REVIEW_MODEL, "Read,Grep,Glob", true, GATE_REVIEW_PROMPT])

  T(`${N}: GATE_REVIEW_PROMPT says that the worktree holds the merge with the base tip and that the diff shows only the change of the pull request`, GATE_REVIEW_PROMPT.includes("holds the merge of the pull request head with the current tip of its base branch") && GATE_REVIEW_PROMPT.includes("The diff shows only the change of the pull request"))

  const pass = parseGateReview(JSON.stringify({ verdict: "pass", summary: "Driver tests pass and no safety rule gets weaker." }))
  same(`${N}: parseGateReview parses pass`, pass, { verdict: "pass", summary: "Driver tests pass and no safety rule gets weaker." })
  const forcedRework = evaluateGateVerdict(pass, { ok: false, summary: "node tools/test-tools.mjs failed (exit 1)", output: "TypeError at line 9" })
  same(`${N}: evaluateGateVerdict overrides pass to rework when driver tests fail`, [forcedRework?.verdict, forcedRework?.findings.length], ["rework", 1])

  const owner = parseGateReview({
    verdict: "owner",
    area: "merge-bar",
    summary: "Skips required status checks when a label is set.",
    recommendation: "Nao, keep every required check mandatory.",
    reason: "Weakening required status checks lets broken code land on main.",
  })
  same(`${N}: evaluateGateVerdict preserves owner even when tests also failed`, evaluateGateVerdict(owner, { ok: false, summary: "failed", output: "err" }), owner)

  const rework = parseGateReview({ verdict: "rework", summary: "Mock missing in tick test.", findings: ["tools/drive.mjs:42: handle undefined status"] })
  same(`${N}: gateBlockingFindings prefixes BLOCKING: for fix orders`, gateBlockingFindings(rework), [{ path: null, line: null, body: "BLOCKING: tools/drive.mjs:42: handle undefined status" }])

  for (const sample of [pass, rework, owner]) {
    const body = gateReviewComment({ head: HEAD, review: sample })
    const parsed = parseGateReviewComment(body)
    same(`${N}: gateReviewComment round-trips ${sample.verdict}`, [parsed?.head, parsed?.verdict, parsed?.summary], [HEAD, sample.verdict, sample.summary])
  }
  for (const bad of [null, "", "plain text", "{\"head\":123,\"verdict\":\"pass\"}", "{\"head\":\"abc\",\"verdict\":\"unknown\"}"]) {
    same(`${N}: parseGateReviewComment rejects ${JSON.stringify(bad)}`, parseGateReviewComment(bad), null)
  }
  for (const bad of [
    { verdict: "pass", summary: "" },
    { verdict: "rework", summary: "x", findings: [] },
    { verdict: "owner", area: "unknown", summary: "s", recommendation: "r", reason: "w" },
  ]) same(`${N}: parseGateReview rejects ${JSON.stringify(bad)}`, parseGateReview(bad), null)

  const input = gateReviewInput({
    item: "ui#8",
    pull: { headRef: "fix/ticket-7", headSha: HEAD, baseSha: "b".repeat(40), title: "Fix driver", files: ["tools/drive.mjs"], body: "Body" },
    ticket: { number: 7, title: "Driver bug", body: "Details" },
    lockedPaths: ["tools/drive.mjs"],
    diff: "+const ok = true",
    testResult: { ok: true, output: "ORBIT TOOLS GATE OK" },
  })
  T(`${N}: gateReviewInput carries locked paths, test output and whole diff`, input.includes("Locked gate paths: tools/drive.mjs") && input.includes("ORBIT TOOLS GATE OK") && input.includes("+const ok = true"))
  const fixedInput = gateReviewInput({ item: "ui#1", pull: { headRef: "b", headSha: "h", baseSha: "m" }, diff: "", testResult: { ok: true, output: "" }, findings: [{ path: "a.mjs", line: 3, body: "BLOCKING: x" }] })
  T(`${N}: gateReviewInput lists the BLOCKING findings that the fix must settle`, fixedInput.includes("- a.mjs:3: BLOCKING: x"))
}

const lockJudgeCases = () => {
  const unnamed = ["apps/mobile/__tests__/support/profile-row-geometry.ts"]
  const name = { verdict: "name", paths: unnamed, reason: "It is the measurer of the named test.", source: "Part 1 step 5" }
  same(`${N}: a name verdict that lists every unnamed path and widens nothing is valid`, parseLockVerdict(JSON.stringify(name), { unnamed, widening: [] }), { verdict: "name", paths: unnamed, reason: name.reason, source: name.source })
  same(`${N}: a name verdict that misses an unnamed path or adds another is invalid`, [parseLockVerdict(JSON.stringify({ ...name, paths: [] }), { unnamed, widening: [] }), parseLockVerdict(JSON.stringify({ ...name, paths: [...unnamed, "x/y.ts"] }), { unnamed, widening: [] })], [null, null])
  same(`${N}: a name verdict with no source is invalid`, parseLockVerdict(JSON.stringify({ ...name, source: "" }), { unnamed, widening: [] }), null)
  const widened = parseLockVerdict(JSON.stringify(name), { unnamed, widening: unnamed })
  same(`${N}: a name verdict for a path of a new kind becomes an owner verdict`, [widened.verdict, widened.paths, widened.question.includes(unnamed[0]), widened.recommendation.startsWith("Nao")], ["owner", unnamed, true, true])
  const drop = { verdict: "drop", paths: unnamed, instruction: "Restore the file from origin/main.", reason: "The ticket does not ask for it." }
  same(`${N}: a drop verdict stays a drop when the path widens the label`, parseLockVerdict(JSON.stringify(drop), { unnamed, widening: unnamed })?.verdict, "drop")
  same(`${N}: a drop verdict needs an instruction and every unnamed path`, [parseLockVerdict(JSON.stringify({ ...drop, instruction: "" }), { unnamed, widening: [] }), parseLockVerdict(JSON.stringify({ ...drop, paths: [] }), { unnamed, widening: [] })], [null, null])
  const owner = { verdict: "owner", question: "Name it?", recommendation: "Nao", reason: "A new kind." }
  same(`${N}: an owner verdict is valid only when a path widens the label`, [parseLockVerdict(JSON.stringify(owner), { unnamed, widening: [] }), parseLockVerdict(JSON.stringify(owner), { unnamed, widening: unnamed })?.paths], [null, unnamed])
  same(`${N}: a verdict of another kind, or no JSON, is invalid`, [parseLockVerdict(JSON.stringify({ verdict: "merge", paths: unnamed }), { unnamed, widening: [] }), parseLockVerdict("no json", { unnamed, widening: [] })], [null, null])
  const review = { head: "a".repeat(40), review: drop }
  const body = lockReviewComment(review)
  same(`${N}: a lock review comment parses back to its head, verdict and paths`, [parseLockReviewComment(body)?.head, parseLockReviewComment(body)?.verdict, parseLockReviewComment(body)?.paths], ["a".repeat(40), "drop", unnamed])
  same(`${N}: a lock review comment with no JSON line, an unknown verdict or no paths is no record`, [parseLockReviewComment("text"), parseLockReviewComment(JSON.stringify({ head: "a", verdict: "pass", paths: [] })), parseLockReviewComment(JSON.stringify({ head: "a", verdict: "name" }))], [null, null, null])
  same(`${N}: a drop verdict becomes one BLOCKING finding that names the paths and the instruction`, lockBlockingFindings(drop).map((entry) => entry.body.startsWith(`BLOCKING: Remove the change to ${unnamed[0]} from this pull request. Restore the file from origin/main.`)), [true])
  T(`${N}: the lock judge prompt keeps the lock rule and never lets the judge loosen it`, LOCK_JUDGE_PROMPT.includes("You never loosen this rule") && LOCK_JUDGE_PROMPT.includes("Dropping is always safe") && LOCK_JUDGE_PROMPT.includes("The code decides which paths are a new kind"))
  const input = lockJudgeInput({ ticket: { number: 7, title: "T", body: "B", labels: ["Bug"], comments: [] }, pull: { number: 9, headRef: "fix/t", headSha: "a".repeat(40), body: "PB" }, unnamed, fixSection: "- `a.ts`", namedKinds: ["check"], diff: "+x", otherFiles: ["a.ts"] })
  T(`${N}: lockJudgeInput carries the ticket, the section, the kinds, the unnamed paths and the diff`, input.includes("Permanent fix section:\n- `a.ts`") && input.includes("Kinds of locked path that the section names: check") && input.includes(`Unnamed locked paths: ${unnamed[0]}`) && input.includes("Diff of the unnamed paths:\n+x"))
}

const ownerDecisionsCases = () => {
  const decisions = "## Owner decisions\n- 2026-12-01: First decision.\n- 2026-12-02: LAST-DECISION-LINE.\n"
  const atEnd = `## Problem\n${"x".repeat(12000)}\n\n${decisions}`
  const inMiddle = `## Problem\n${"x".repeat(9000)}\n\n${decisions}\n## Scope\n${"y".repeat(3000)}`
  const pull = { number: 9, headRef: "fix/t", headSha: HEAD, baseSha: "b".repeat(40), body: "PB" }
  for (const [place, body] of [["at the end", atEnd], ["before a later section", inMiddle]]) {
    const ticket = { number: 7, title: "T", body, labels: [], comments: [] }
    const inputs = {
      judgeInput: judgeInput({ ticket, report: { question: "q" } }),
      lockJudgeInput: lockJudgeInput({ ticket, pull, unnamed: ["a.ts"], fixSection: null, namedKinds: [], diff: "", otherFiles: [] }),
      gateReviewInput: gateReviewInput({ item: "ui#9", pull, ticket, diff: "", testResult: { ok: true, output: "" } }),
    }
    for (const [name, input] of Object.entries(inputs)) {
      T(`${N}: ${name} keeps the whole Owner decisions section of a long body with the section ${place}, and cuts the other text`, input.includes(decisions.trim()) && input.includes("Ticket body cut here") && !input.includes("x".repeat(9000)))
    }
  }
  const short = gateReviewInput({ item: "ui#9", pull, ticket: { number: 7, title: "T", body: `Short.\n\n${decisions}` }, diff: "", testResult: { ok: true, output: "" } })
  T(`${N}: a body within the limit reaches the gate review whole, with no cut line`, short.includes(`Short.\n\n${decisions.trim()}`) && !short.includes("Ticket body cut here"))
}

export const cases = async () => {
  judgeCases()
  gateReviewCases()
  lockJudgeCases()
  ownerDecisionsCases()
}
