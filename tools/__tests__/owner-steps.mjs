import { T, check, ownerStepsEnv, same, stage } from "./_harness.mjs"

import { addedLines, allowedLine, outsideSteps, ownerStepArguments, ownerStepProblems, ownerStepPrompt, ownerStepRefusal, ownerStepSchema, readOwnerSteps } from "../lib/owner-steps.mjs"

const N = "lib/owner-steps.mjs"
const RULES = { allowed: [{ id: "password-or-code", step: "Type a password or a code." }, { id: "payment", step: "Make a payment." }], judge: { model: "stand-in", timeoutSeconds: 20, prompt: ["Judge the TEXT.", "{{ALLOWED}}"] } }
const answer = (steps) => async () => JSON.stringify({ structured_output: { steps } })

export const cases = async () => {
  same(`${N}: the schema lets a step carry an allowed id or other`, ownerStepSchema(RULES).properties.steps.items.properties.category.enum, ["password-or-code", "payment", "other"])
  const prompt = ownerStepPrompt(RULES, "the text")
  T(`${N}: the prompt lists each allowed step and ends with the text`, prompt.includes("- payment: Make a payment.") && prompt.endsWith("TEXT:\n<<<\nthe text\n>>>") && !prompt.includes("{{ALLOWED}}"))
  same(`${N}: the allowed line joins the steps for a prompt`, allowedLine(RULES), "Type a password or a code; Make a payment")
  const args = ownerStepArguments(RULES, "the text")
  same(`${N}: the call has no tool, no MCP server, no setting file, no saved session and a schema`, [args[0], args[args.indexOf("--tools") + 1], args.includes("--strict-mcp-config"), args[args.indexOf("--setting-sources") + 1], args.includes("--no-session-persistence"), args.includes("--json-schema")], ["-p", "", true, "", true, true])

  same(`${N}: the code decides: only a category outside the allowed ids is a problem`, outsideSteps({ steps: [{ quote: "rejects the build", category: "other" }, { quote: "type the code", category: "password-or-code" }, { quote: "made up", category: "made-up" }, { quote: " ", category: "other" }] }, RULES), ["rejects the build", "made up"])
  same(`${N}: an answer with no steps has no problem`, [outsideSteps({}, RULES), outsideSteps(null, RULES)], [[], []])

  same(`${N}: a text with a robot step gives that step back`, await ownerStepProblems("The owner rejects the build in the console.", { rules: RULES, run: answer([{ quote: "The owner rejects the build", category: "other" }]) }), ["The owner rejects the build"])
  same(`${N}: a text with an allowed step gives no problem`, await ownerStepProblems("Type the code that arrives by SMS.", { rules: RULES, run: answer([{ quote: "Type the code", category: "password-or-code" }]) }), [])
  same(`${N}: a check that cannot run finds nothing: no file, no answer, bad JSON, a short text`, [
    await ownerStepProblems("The owner rejects the build in the console.", { rules: null }),
    await ownerStepProblems("The owner rejects the build in the console.", { rules: RULES, run: async () => null }),
    await ownerStepProblems("The owner rejects the build in the console.", { rules: RULES, run: async () => "not json" }),
    await ownerStepProblems("ok", { rules: RULES, run: async () => { throw new Error("never called") } }),
  ], [[], [], [], []])

  const file = stage("owner-steps/rules.json", JSON.stringify(RULES))
  same(`${N}: the data file is read, and a missing file or a file with no list is null`, [readOwnerSteps(file)?.allowed.length, readOwnerSteps("/nonexistent/owner-steps.json"), readOwnerSteps(stage("owner-steps/empty.json", "{}"))], [2, null, null])
  T(`${N}: the refusal names each step`, ownerStepRefusal(["step one", "step two"]).endsWith("- step one\n- step two"))
  same(`${N}: a write is judged for the lines that it adds`, addedLines("keep\nold line", "keep\nnew line\n\nold line"), "new line")

  const env = ownerStepsEnv("owner-steps/cli")
  const robot = stage("owner-steps/robot.md", "The owner rejects the build in the store console.\n")
  const allowed = stage("owner-steps/allowed.md", "Type the SMS code when the robot asks.\n")
  check("check-owner-steps.mjs", "exits 1 and names a step outside the list", ["--file", robot], { status: 1, stderr: /- The owner rejects the build in the store console\./ }, { env })
  check("check-owner-steps.mjs", "exits 0 for an allowed step", ["--file", allowed], { status: 0, stderr: /^$/ }, { env })
  check("check-owner-steps.mjs", "reads stdin with --file -", ["--file", "-"], { status: 1 }, { env, input: "The owner rejects the build in the store console.\n" })
  check("check-owner-steps.mjs", "exits 0 when the vault file is missing, because the check cannot run", ["--file", robot], { status: 0 })
  check("check-owner-steps.mjs", "refuses a missing --file", [], { status: 2, stderr: /usage: check-owner-steps\.mjs/ })
}
