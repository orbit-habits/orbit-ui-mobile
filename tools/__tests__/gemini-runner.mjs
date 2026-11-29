import { readFileSync, writeFileSync } from "node:fs"
import { join } from "node:path"

import { geminiAccountOf, geminiCommand, geminiEnvironment, geminiFinalResult, geminiHomeDirectory, geminiLogEvent, geminiLogFinalResult, geminiOrder, geminiQuotaGroup, geminiResultText, geminiSessionId, geminiUsageReading, isGeminiUsageLimit } from "../lib/gemini-runner.mjs"
import { root, same, toolPath } from "./_harness.mjs"

const fixture = (name) => readFileSync(toolPath(`__tests__/fixtures/${name}`), "utf8")
const RUN = fixture("gemini-run.jsonl")
const USAGE = fixture("gemini-usage.txt")
const CONVERSATION = "6d711845-1f09-4a64-92e8-cdbe4f725112"
const result = (fields) => `${JSON.stringify({ event: "result", result: { conversation_id: "c1", ...fields } })}\n`
const LIMIT = "RESOURCE_EXHAUSTED: Quota exhausted for Gemini models"
const flags = (verdict) => [verdict.usageLimitReached, verdict.authenticationFailed, verdict.error]

const parseCases = () => {
  const done = geminiFinalResult(RUN)
  same("lib/gemini-runner.mjs: a real SUCCESS log has no failure, and its response and conversation id are read", [flags(done), done.needsDecision, geminiResultText(RUN), geminiSessionId(RUN)], [[false, false, null], null, "banana\n", CONVERSATION])
  same("lib/gemini-runner.mjs: NEEDS_DECISION on the last line of the response is a decision", geminiFinalResult(result({ status: "SUCCESS", response: "Unclear.\nNEEDS_DECISION: Pay for a seat?\n" })).needsDecision, "Pay for a seat?")
  same("lib/gemini-runner.mjs: an ERROR with a quota text is a usage limit and keeps the text", flags(geminiFinalResult(result({ status: "ERROR", error: LIMIT }))), [true, false, LIMIT])
  same("lib/gemini-runner.mjs: the quota texts match, and a model capacity error or other text does not", ["Quota exhausted", "You are out of credits.", "429 Too Many Requests", "503 MODEL_CAPACITY_EXHAUSTED", "model not found", null].map(isGeminiUsageLimit), [true, true, true, false, false, false])
  same("lib/gemini-runner.mjs: a not-logged-in ERROR is a sign-in failure, and an INTERRUPTED status is a plain failure", [result({ status: "ERROR", error: "You are not logged into Antigravity." }), result({ status: "INTERRUPTED" })].map((text) => flags(geminiFinalResult(text))), [[false, true, "You are not logged into Antigravity."], [false, false, "INTERRUPTED"]])
  same("lib/gemini-runner.mjs: a log with no result event has no failure and no text", [geminiFinalResult("{\"event\":\"init\"}\n").error, geminiResultText("")], [null, ""])
}

const readingCases = () => {
  same("lib/gemini-runner.mjs: the weekly line of the Gemini group of a real /usage output is 1 minus the remaining share", geminiUsageReading(USAGE, "Gemini Models"), { utilization: 0.03, resetsAt: 1796569726, status: "allowed" })
  same("lib/gemini-runner.mjs: a model that is no Gemini slug reads the Claude and GPT group, and an unknown group gives null", [geminiUsageReading(USAGE, geminiQuotaGroup("claude-opus-5-5"))?.utilization, geminiQuotaGroup("gemini-3.8-flash-medium"), geminiUsageReading(USAGE, "Other")], [0.08, "Gemini Models", null])
  same("lib/gemini-runner.mjs: 0% remaining is rejected, and a broken line gives no reading", [geminiUsageReading("Gemini Models\tWeekly Limit Remaining\t0%\t2026-12-06T15:08:46Z\n", "Gemini Models")?.status, geminiUsageReading("Gemini Models\tWeekly Limit Remaining\tx\tnow\n", "Gemini Models")], ["rejected", null])
  same("lib/gemini-runner.mjs: the account is the last applyAuthResult line, and a log with none gives null", [geminiAccountOf("I1 a.go:1] applyAuthResult: email=old@example.test, authMethod=consumer, quotaProject=\nI2 a.go:1] applyAuthResult: email=worker@example.test, authMethod=consumer, quotaProject=\n"), geminiAccountOf("nothing\n")], [{ orgId: "consumer", email: "worker@example.test", subscriptionType: null }, null])
  const log = join(root, "gemini-run.log")
  writeFileSync(log, RUN)
  same("lib/gemini-runner.mjs: a log file gives its conversation id with no reading, and its final result", [geminiLogEvent(log), geminiLogFinalResult(log).error], [{ sessionId: CONVERSATION, utilization: null, resetsAt: null, status: null }, null])
}

const commandCases = () => {
  const { executable, args } = geminiCommand({ model: "m-1" })
  same("lib/gemini-runner.mjs: the command reads stream-json on stdin, keeps AI credits off for the run and holds no order", [executable, args.slice(0, 5), args.slice(-2), args.includes("-p")], ["agy", ["--input-format", "stream-json", "--output-format", "stream-json", "--model"], ["--settings", "{\"useG1Credits\":false}"], false])
  same("lib/gemini-runner.mjs: the order is one user event on one line", [JSON.parse(geminiOrder("do it\nnow")), geminiOrder("a\nb").split("\n").length], [{ event: "user", message: { content: "do it\nnow" } }, 2])
  same("lib/gemini-runner.mjs: the environment drops the Claude and driver variables and the keys, and keeps the rest", geminiEnvironment({ PATH: "/bin", CLAUDE_CONFIG_DIR: "/c", ORBIT_WORKER_RUN: "r", GEMINI_API_KEY: "k", GOOGLE_API_KEY: "k", GH_TOKEN: "t" }), { PATH: "/bin", GH_TOKEN: "t" })
  same("lib/gemini-runner.mjs: the home is ~/.gemini", geminiHomeDirectory("/home/x"), "/home/x/.gemini")
}

export const cases = () => {
  parseCases()
  readingCases()
  commandCases()
}
