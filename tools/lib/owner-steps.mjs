/**
 * The owner-step check. A robot gives the owner only the steps that the vault file lists (`factory/owner-steps.json`): the
 * list, the rule and the judge prompt live in that one file, and every robot place reads it. One short `claude -p` call
 * returns each step that a text gives the owner, with a category. The code decides: a step with the category `other` is
 * outside the list. When the file or the model cannot answer, the check finds nothing, so it never blocks a write.
 */

import { readFileSync } from "node:fs"
import { homedir } from "node:os"
import { join } from "node:path"

import { runBounded } from "./bounded-process.mjs"

export const OWNER_STEPS_FILE = () => process.env.OWNER_STEPS_FILE || join(homedir(), "Developer", "brain", "factory", "owner-steps.json")
const CLAUDE_BIN = () => process.env.OWNER_STEPS_CLAUDE_BIN || "claude"
const MIN_CHARS = 12

/** The data file, or null when it cannot be read or holds no list. */
export const readOwnerSteps = (file = OWNER_STEPS_FILE()) => {
  try {
    const rules = JSON.parse(readFileSync(file, "utf8"))
    return Array.isArray(rules.allowed) && rules.allowed.length > 0 && Array.isArray(rules.judge?.prompt) ? rules : null
  } catch {
    return null
  }
}

/** The allowed list as one sentence, for a prompt that asks whether a step needs the owner's hands. */
export const allowedLine = (rules) => rules.allowed.map((entry) => entry.step.replace(/\.$/, "")).join("; ")

/** The JSON schema of the answer: each step has its quote and one category, an allowed id or `other`. */
export const ownerStepSchema = (rules) => ({
  type: "object",
  properties: {
    steps: { type: "array", items: { type: "object", properties: { quote: { type: "string" }, category: { type: "string", enum: [...rules.allowed.map((entry) => entry.id), "other"] } }, required: ["quote", "category"] } },
  },
  required: ["steps"],
})

/** The judge prompt: the lines of the data file with the allowed list in place of {{ALLOWED}}, then the text. */
export const ownerStepPrompt = (rules, text) => {
  const allowed = `The categories are:\n${rules.allowed.map((entry) => `- ${entry.id}: ${entry.step}`).join("\n")}`
  return `${rules.judge.prompt.join("\n").replace("{{ALLOWED}}", allowed)}\n\nTEXT:\n<<<\n${text}\n>>>`
}

/** The arguments of the judge call: no tool, no MCP server, no setting file, no saved session, and a schema for the answer. */
export const ownerStepArguments = (rules, text) => [
  "-p", "--model", rules.judge.model, "--tools", "", "--strict-mcp-config", "--setting-sources", "", "--no-session-persistence",
  "--output-format", "json", "--json-schema", JSON.stringify(ownerStepSchema(rules)), ownerStepPrompt(rules, text),
]

/** The steps of a model answer that fall outside the list, as quotes. */
export const outsideSteps = (answer, rules) => {
  const ids = new Set(rules.allowed.map((entry) => entry.id))
  const steps = Array.isArray(answer?.steps) ? answer.steps : []
  return steps.filter((step) => typeof step?.quote === "string" && step.quote.trim() !== "" && !ids.has(step.category)).map((step) => step.quote.trim().slice(0, 200))
}

/** The default `run`: the claude CLI in a folder that holds no project file. Resolves the stdout, or null. */
const runClaude = async (args, { cwd, timeoutMs }) => {
  const result = await runBounded(CLAUDE_BIN(), args, { cwd, timeoutMs, env: { ...process.env, BRAIN_SESSION_CAPTURE: "1", CLAUDE_CODE_PROMPT_CACHE_TTL: "5m" } })
  return result.status === 0 && result.stdout ? result.stdout : null
}

/**
 * The steps that `text` gives the owner outside the allowed list, as quotes. An empty list means the text is clean, or the
 * file or the model could not answer. `run(args, { cwd, timeoutMs })` gives the stdout of the claude CLI, or null.
 */
export const ownerStepProblems = async (text, { rules = readOwnerSteps(), run = runClaude, cwd = homedir() } = {}) => {
  const body = String(text ?? "").trim()
  if (rules === null || body.length < MIN_CHARS) return []
  const stdout = await run(ownerStepArguments(rules, body), { cwd, timeoutMs: (rules.judge.timeoutSeconds ?? 60) * 1000 })
  if (!stdout) return []
  try {
    return outsideSteps(JSON.parse(stdout).structured_output, rules)
  } catch {
    return []
  }
}

/** The refusal message for the quotes of `ownerStepProblems`. */
export const ownerStepRefusal = (quotes) =>
  `A robot gives the owner only a password or a code, a sign-in, a payment, a check on his own phone, his yes to the exact text of a message or a publication, and a choice that is his (money, people, scope). Write each step below as the step of a robot (who does it and what it does), or as an owner-work step of his own Claude session:\n- ${quotes.join("\n- ")}`

/** The lines of `after` that `before` does not hold, so a write is judged only for what it adds. */
export const addedLines = (before, after) => {
  const old = new Set(String(before ?? "").split("\n").map((line) => line.trim()))
  return String(after ?? "").split("\n").filter((line) => line.trim() !== "" && !old.has(line.trim())).join("\n")
}
