import { LOCK_OPTIONS, QUESTION_OPTIONS, STEP_OPTIONS, answerOf, lockOf, optionsOf, parseLockQuestion, questionEntry, questionId, reportOf, withOwnerDecision } from "../lib/hq-record.mjs"
import { T, same } from "./_harness.mjs"

const UNIT = "lib/hq-record.mjs"
const RECORDED_2416 = "ui#2770 cannot merge: it changes tools/__tests__/_drive-tick.mjs, tools/__tests__/order.mjs, tools/drive.mjs, tools/lib/order.mjs (needs the `gate` label).\n<!-- orbit-drive-key:94a9539649966538 -->"

export const cases = () => {
  same(`${UNIT}: LOCK_OPTIONS offers Sim and Não with decide.mjs ids`, LOCK_OPTIONS, [{ label: "Sim", decision: "yes" }, { label: "Não", decision: "no" }])
  same(`${UNIT}: STEP_OPTIONS offers Feito`, STEP_OPTIONS, [{ label: "Feito", decision: "done" }])

  const gate = reportOf(RECORDED_2416, "2026-11-30T22:25:16Z")
  same(`${UNIT}: the recorded gate lock report parses its repository, pull request, label, paths and key, with or without the key trailer`, [gate.hash, gate.lock, lockOf(RECORDED_2416), optionsOf(gate)], [
    "94a9539649966538",
    { repoKey: "ui", pull: 2770, item: "ui#2770", labels: ["gate"], paths: ["tools/__tests__/_drive-tick.mjs, tools/__tests__/order.mjs, tools/drive.mjs, tools/lib/order.mjs"] },
    { repoKey: "ui", pull: 2770, item: "ui#2770", labels: ["gate"], paths: ["tools/__tests__/_drive-tick.mjs, tools/__tests__/order.mjs, tools/drive.mjs, tools/lib/order.mjs"] },
    LOCK_OPTIONS,
  ])
  T(`${UNIT}: the lock question names the label, the pull request and each locked path`, ["`gate`", "ui#2770", "tools/__tests__/_drive-tick.mjs", "tools/__tests__/order.mjs", "tools/drive.mjs", "tools/lib/order.mjs"].every((part) => gate.question?.includes(part)), gate.question ?? "")

  const both = reportOf("ui#30 cannot merge: it changes eslint-rules/x.cjs (needs the `design-system` label, and on a Bug ticket the `## Permanent fix` section must name each path); tools/drive.mjs (needs the `gate` label).", "t1")
  same(`${UNIT}: a pull request that misses both owner labels names both labels and both path sets`, [both.lock, both.question, optionsOf(both)], [
    { repoKey: "ui", pull: 30, item: "ui#30", labels: ["design-system", "gate"], paths: ["eslint-rules/x.cjs", "tools/drive.mjs"] },
    "Add the `design-system` and `gate` labels to open ui#30 (eslint-rules/x.cjs, tools/drive.mjs)?",
    LOCK_OPTIONS,
  ])
  same(`${UNIT}: parseLockQuestion parses single-label, multi-label and route-group lock questions and rejects other questions`, [
    parseLockQuestion(gate.question),
    parseLockQuestion(both.question),
    parseLockQuestion("Add the `design-system` label to open ui#31 (apps/web/app/(app)/page.tsx)?"),
    parseLockQuestion("Add the `design-system` labels to open ui#31 (apps/web/a.tsx)?"),
    parseLockQuestion("Add the `design-system` and `gate` label to open ui#31 (apps/web/a.tsx)?"),
    parseLockQuestion("Should we add the `design-system` label?"),
    parseLockQuestion(null),
  ], [
    { repoKey: "ui", pull: 2770, item: "ui#2770", labels: ["gate"], pathsText: "tools/__tests__/_drive-tick.mjs, tools/__tests__/order.mjs, tools/drive.mjs, tools/lib/order.mjs" },
    { repoKey: "ui", pull: 30, item: "ui#30", labels: ["design-system", "gate"], pathsText: "eslint-rules/x.cjs, tools/drive.mjs" },
    { repoKey: "ui", pull: 31, item: "ui#31", labels: ["design-system"], pathsText: "apps/web/app/(app)/page.tsx" },
    null,
    null,
    null,
    null,
  ])

  for (const label of ["design-system", "gate", "flag:approved"]) {
    const locked = reportOf(`ui#31 cannot merge: it changes apps/web/a.tsx (needs the \`${label}\` label).`, "t1")
    same(`${UNIT}: a lock for the ${label} label names it, asks the owner and offers Sim and Não`, [locked.lock?.labels, locked.question, optionsOf(locked)], [
      [label],
      `Add the \`${label}\` label to open ui#31 (apps/web/a.tsx)?`,
      LOCK_OPTIONS,
    ])
  }

  for (const [label, body] of [
    ["a hands-on owner step", "No build can meet the Remaining line of the last merged pull request: Remaining: owner: pay the Apple Developer fee (only owner items are left)"],
    ["an HTTP 403 push failure", "The worker push failed with HTTP 403 on fix/ticket-7"],
    ["a permanent-fix failure", "ui#30 cannot merge: the bar fails on permanent-fix-unchanged. The `## Permanent fix` section names tools/a.mjs, and none of them changed in this pull request or on main after the ticket was created."],
    ["an unnamed Bug lock path", "ui#30 cannot merge: it changes eslint-rules/x.cjs (on a Bug ticket with `design-system`, the `## Permanent fix` section must name each path)."],
  ]) {
    const step = reportOf(body, "t1")
    same(`${UNIT}: ${label} stays a step with Feito`, [step.lock, step.question, optionsOf(step)], [null, null, STEP_OPTIONS])
  }

  const workerQuestion = reportOf("chore/ticket-8: NEEDS_DECISION: Raise the price?", "t1")
  const queuedQuestion = reportOf("Approve the widget?\n\nRecommended: Sim", "t1", "owner-question")
  same(`${UNIT}: worker and /questions questions keep Sim, Muda and Não and no lock`, [
    [workerQuestion.lock, workerQuestion.question, optionsOf(workerQuestion)],
    [queuedQuestion.lock, optionsOf(queuedQuestion)],
    lockOf(null),
  ], [[null, "Raise the price?", QUESTION_OPTIONS], [null, QUESTION_OPTIONS], null])

  const id = questionId(2416, gate.hash, gate.at)
  const entry = questionEntry({ id, title: "Title", lines: ["🎯 a", "💡 b", "⚠️ c"], text: gate.question, options: optionsOf(gate) })
  same(`${UNIT}: a lock request entry carries Sim and Não and resolves yes and no answers`, [
    entry.options,
    answerOf([entry, { kind: "decision", profile: "orbit", id, decision: "yes" }], id),
    withOwnerDecision("Body.", "- 2026-11-30: Decided in Ecliptic: yes. Question: x"),
  ], [LOCK_OPTIONS, { decision: "yes", note: null }, "Body.\n\n## Owner decisions\n- 2026-11-30: Decided in Ecliptic: yes. Question: x\n"])
}
