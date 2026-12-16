import { readFileSync } from "node:fs"

import { CODE_WORKER_DENY, HARNESS_REVIEW_SKILLS, WORKER_DENIED_TOOLS, WORKER_DENY, WORKER_SKILLS_OFF, finalResult, readWorkerToken, workerCommand, workerSettings } from "../lib/worker.mjs"
import { T, same } from "./_harness.mjs"

const WORKER_FIXTURE = JSON.parse(readFileSync(new URL("../__fixtures__/drive-worker.json", import.meta.url), "utf8"))
const HOME = "/home/driver"

// The result line that the CLI writes for a refused prompt, as captured from a worker log, with the home path replaced and the quoted order cut.
const REFUSAL = 'UserPromptSubmit operation blocked by hook:\n[/opt/homebrew/opt/node@24/bin/node "<home>/Developer/thomas-brain/scripts/hooks/token-meter.mjs"]: This account used 16.0% of the week. The line of day 1/7 is 14.3%, so this work does not start now.'
const NEXT_DAY = "\nThe next day of the window starts at 2026-12-05 12:00 (America/Sao_Paulo)."
const QUOTED = "\n\nOriginal prompt: # A killed harness review starts again on the next tick, not after 24 hours\n"
const refusedLine = (result) => JSON.stringify({ is_error: false, num_turns: 0, subtype: "success", result, type: "result" })

const refusalCases = () => {
  const untilOf = (result) => finalResult(refusedLine(result)).refusedStart?.until
  same("lib/worker.mjs: the real refused log is a refused start with the refusal and its end, and no usage limit", finalResult(refusedLine(`${REFUSAL}${NEXT_DAY}${QUOTED}`)), { usageLimitReached: false, authenticationFailed: false, error: null, needsDecision: null, done: null, refusedStart: { message: `${REFUSAL}${NEXT_DAY}`, until: Date.parse("2026-12-05T15:00:00Z") } })
  same("lib/worker.mjs: a refusal with no next day line has no end, even when the quoted order holds such a line", untilOf(`${REFUSAL}${QUOTED}${NEXT_DAY}`), null)
  same("lib/worker.mjs: the end follows the daylight time of the zone", ["2026-07-01", "2026-01-01"].map((day) => untilOf(`${REFUSAL}\nThe next day of the window starts at ${day} 12:00 (America/New_York).`)), [Date.parse("2026-07-01T16:00:00Z"), Date.parse("2026-01-01T17:00:00Z")])
  same("lib/worker.mjs: a zone that the runtime does not know gives no end", untilOf(`${REFUSAL}\nThe next day of the window starts at 2026-12-05 12:00 (Nowhere/City).`), null)
  T("lib/worker.mjs: a result that only quotes the refusal is no refused start", finalResult(refusedLine(`Done. The log said: ${REFUSAL}`)).refusedStart === undefined)
}

const doneCases = () => {
  const URL_OF_PROOF = "https://github.com/o/r/issues/7#issuecomment-1"
  const read = (result, fields = {}) => {
    const { done, needsDecision } = finalResult(JSON.stringify({ type: "result", is_error: false, result, ...fields }))
    return [done, needsDecision]
  }
  same("lib/worker.mjs: a last line DONE with an https URL gives the evidence URL", read(`The work is merged.\nDONE: ${URL_OF_PROOF}\n`), [URL_OF_PROOF, null])
  same("lib/worker.mjs: a DONE line with no https URL gives no evidence", ["DONE: the work is merged", "DONE: http://github.com/o/r/pull/1", "DONE:", `DONE: ${URL_OF_PROOF} and more`].map((line) => read(line)[0]), [null, null, null, null])
  same("lib/worker.mjs: a DONE line that is not last gives no evidence", read(`DONE: ${URL_OF_PROOF}\nOne more thing.`), [null, null])
  same("lib/worker.mjs: a NEEDS_DECISION last line wins over an earlier DONE line", read(`DONE: ${URL_OF_PROOF}\nNEEDS_DECISION: Raise the price?`), [null, "Raise the price?"])
  same("lib/worker.mjs: a failed result gives no evidence", read(`DONE: ${URL_OF_PROOF}`, { is_error: true }), [null, null])
}

/** The token read of one repository owner against a fake Keychain, with the items that it asked for. */
const tokenOf = async (items) => {
  const asked = []
  const run = async (program, args) => { asked.push(args[2]); return items[args[2]] ? { status: 0, stdout: `${items[args[2]]}\n` } : { status: 44, stdout: "" } }
  return [await readWorkerToken({ owner: "thomasluizon", run }), asked]
}

const tokenCases = async () => {
  const plain = "orbit-worker-github-token"
  const owned = "orbit-worker-github-token-thomasluizon"
  same("lib/worker.mjs: the Keychain item of the repository owner wins over the plain item", await tokenOf({ [plain]: "plain-token", [owned]: "owner-token" }), ["owner-token", [owned]])
  same("lib/worker.mjs: a missing item of the owner falls back to the plain item", await tokenOf({ [plain]: "plain-token" }), ["plain-token", [owned, plain]])
  same("lib/worker.mjs: with both items missing the token is null", await tokenOf({}), [null, [owned, plain]])
  const refused = await readWorkerToken({ run: async () => ({ status: 0, stdout: "plain-token" }) }).then(() => "read", (error) => error.message)
  T("lib/worker.mjs: a token read that names no owner is refused", /needs the owner/.test(refused))
}

/** The token read, the settings, the command and the skill keep lists of a worker. The invocation and launch cases stay in drive.mjs. */
export const cases = async () => {
  await tokenCases()
  refusalCases()
  doneCases()
  const settings = workerSettings({ hotPath: `${HOME}/Developer/brain/hot.md`, skillNames: ["brain", "humanizer", "pdf"] })
  same("lib/worker.mjs: the settings JSON holds exactly the keys the order names", Object.keys(settings), ["claudeMdExcludes", "autoMemoryEnabled", "outputStyle", "skillOverrides", "permissions", "hooks"])
  same("lib/worker.mjs: the hot file is excluded from loading", settings.claudeMdExcludes, [`${HOME}/Developer/brain/hot.md`])
  same("lib/worker.mjs: auto memory is off and the output style is the default", [settings.autoMemoryEnabled, settings.outputStyle], [false, "default"])
  const ownerSkillsOff = Object.fromEntries(WORKER_SKILLS_OFF.map((name) => [name, "off"]))
  same("lib/worker.mjs: every skill is off except humanizer, and the skills a worker never uses are off by name", settings.skillOverrides, { brain: "off", pdf: "off", ...ownerSkillsOff })
  T("lib/worker.mjs: no owner skill loads in a worker", ["driver", "questions", "morning", "over-limit"].every((name) => settings.skillOverrides[name] === "off"))
  T("lib/worker.mjs: a skill that a worker uses is not turned off by name", !WORKER_SKILLS_OFF.some((name) => ["humanizer", "second-opinion"].includes(name)))
  same("lib/worker.mjs: the deny list is the one the order names", settings.permissions.deny, [
    "Edit(**/.github/migration-contracts.json)", "Write(**/.github/migration-contracts.json)", "Edit(**/.github/migration-locks.json)", "Write(**/.github/migration-locks.json)",
    "Bash(render *)", "Bash(terraform *)", "Bash(aws *)", "Bash(stripe *)", "Bash(gh workflow *)", "Bash(gh secret *)", "Bash(gh pr merge*)", "Bash(gh api *merge*)",
    "Bash(gh api * -X *)", "Bash(gh api -X *)", "Bash(gh api * --method *)", "Bash(gh api --method *)", "Bash(gh auth *)", "Bash(env -u GH_TOKEN *)", "Bash(unset GH_TOKEN*)", "Bash(*GH_TOKEN=*)", "Bash(security *)",
    "Bash(git push*)", "Bash(gh pr create*)", "Bash(gh pr close*)", "Bash(gh issue close*)", "Bash(gh issue comment*)", "Bash(gh issue edit*)",
    "Read(**/CODING_STANDARDS.md)",
  ])
  T("lib/worker.mjs: a code worker denies git push and gh pr create, and a worker that is no code worker keeps both", settings.permissions.deny.includes("Bash(git push*)") && settings.permissions.deny.includes("Bash(gh pr create*)") && !workerSettings({ hotPath: "/hot.md", skillNames: [], codeWorker: false }).permissions.deny.some((rule) => /git push|pr create/.test(rule)))
  T("lib/worker.mjs: a code worker denies the read of CODING_STANDARDS.md, and a worker that is no code worker can read it", settings.permissions.deny.includes("Read(**/CODING_STANDARDS.md)") && !workerSettings({ hotPath: "/hot.md", skillNames: [], codeWorker: false }).permissions.deny.includes("Read(**/CODING_STANDARDS.md)"))
  const editor = workerSettings({ hotPath: "/hot.md", skillNames: [], own: { worktree: "/w", branch: "fix/x", standards: true } }).permissions.deny
  T("lib/worker.mjs: a code worker whose ticket names CODING_STANDARDS.md loses that one deny rule and keeps each other rule", !editor.includes("Read(**/CODING_STANDARDS.md)") && editor.length === settings.permissions.deny.length - 1 && editor.every((rule) => settings.permissions.deny.includes(rule)))
  T("lib/worker.mjs: no deny rule refuses the edit or the comment of a pull request", !settings.permissions.deny.some((rule) => /gh pr (edit|comment)/.test(rule)))
  T("lib/worker.mjs: the deny list of the settings is a copy, so a caller cannot change the constant", settings.permissions.deny !== WORKER_DENY && Object.isFrozen(WORKER_DENY) && Object.isFrozen(CODE_WORKER_DENY))
  T("lib/worker.mjs: a code worker with no branch gets the hook with no target", !settings.hooks.PreToolUse[0].hooks[0].command.includes("--branch"))
  const schema = WORKER_FIXTURE.skillOverridesSchema
  const allowedValues = JSON.parse(/U\((\[[^\]]*\])\)/.exec(schema.schema)[1])
  T("lib/worker.mjs: every skillOverrides value that the worker writes is one the installed CLI accepts", Object.values(settings.skillOverrides).every((value) => allowedValues.includes(value)))
  T("lib/worker.mjs: the installed CLI reads claudeMdExcludes as a list of paths and autoMemoryEnabled as a boolean", /C\(n\(\)\)/.test(schema.claudeMdExcludes) && /absolute paths/.test(schema.claudeMdExcludes) && /O\(\)/.test(schema.autoMemoryEnabled))
  const json = JSON.stringify(settings)
  const command = workerCommand(json)
  same("lib/worker.mjs: the command is the one the order names, with the settings last", [command.executable, command.args], ["claude", [
    "-p", "--model", "claude-sonnet-5-5", "--effort", "high", "--output-format", "stream-json", "--verbose", "--strict-mcp-config", "--permission-mode", "bypassPermissions",
    "--disallowed-tools", ...WORKER_DENIED_TOOLS, "--settings", json,
  ]])
  T("lib/worker.mjs: the denied tools keep Task and AskUserQuestion and add the tools a worker never calls", ["Task", "AskUserQuestion", "CronCreate", "DesignSync", "PushNotification", "RemoteTrigger", "ScheduleWakeup", "Workflow"].every((name) => command.args.includes(name)) && Object.isFrozen(WORKER_DENIED_TOOLS))
  T("lib/worker.mjs: no tool of the denied list is a tool that a worker needs", !["Bash", "Read", "Edit", "Write", "Skill", "ToolSearch"].some((name) => WORKER_DENIED_TOOLS.includes(name)))
  const run = WORKER_FIXTURE.workerCommandRun
  same("lib/worker.mjs: the real run of this command started with the permission mode and output style the command names", [run.init.permissionMode, run.init.output_style], [command.args[command.args.indexOf("--permission-mode") + 1], settings.outputStyle])
  T("lib/worker.mjs: the command names no prompt, so the order goes in on stdin", !command.args.some((argument) => argument.includes("the order")) && command.args.at(-2) === "--settings")
  same("lib/worker.mjs: HARNESS_REVIEW_SKILLS holds g-best-implementation, humanizer and ticket", [...HARNESS_REVIEW_SKILLS], ["g-best-implementation", "humanizer", "ticket"])
  same("lib/worker.mjs: workerSettings with keepSkills HARNESS_REVIEW_SKILLS turns off pdf and not g-best-implementation", workerSettings({ hotPath: "/hot.md", skillNames: ["pdf", "g-best-implementation", "humanizer", "ticket"], keepSkills: HARNESS_REVIEW_SKILLS, codeWorker: false }).skillOverrides, { pdf: "off", ...Object.fromEntries(WORKER_SKILLS_OFF.filter((name) => name !== "ticket").map((name) => [name, "off"])) })
}
