import { readFileSync } from "node:fs"

import { CODE_WORKER_DENY, HARNESS_REVIEW_SKILLS, WORKER_DENIED_TOOLS, WORKER_DENY, WORKER_SKILLS_OFF, finalResult, refusedStartOf, workerCommand, workerSettings, zonedTimeMs } from "../lib/worker.mjs"
import { T, same } from "./_harness.mjs"

const WORKER_FIXTURE = JSON.parse(readFileSync(new URL("../__fixtures__/drive-worker.json", import.meta.url), "utf8"))
const HOME = "/home/driver"

/** The settings, the command and the skill keep lists of a worker. The invocation and launch cases stay in drive.mjs. */
export const cases = () => {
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
  ])
  T("lib/worker.mjs: a code worker denies git push and gh pr create, and a worker that is no code worker keeps both", settings.permissions.deny.includes("Bash(git push*)") && settings.permissions.deny.includes("Bash(gh pr create*)") && !workerSettings({ hotPath: "/hot.md", skillNames: [], codeWorker: false }).permissions.deny.some((rule) => /git push|pr create/.test(rule)))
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
  const refusal = finalResult(WORKER_FIXTURE.tokenMeterRefusal.resultLine)
  same("lib/worker.mjs: the real token meter refusal is a refused start until 12:00 in Sao Paulo, and no limit, error or question", [refusal.refusedStart?.until, refusal.usageLimitReached, refusal.error, refusal.needsDecision], [Date.parse("2026-12-05T15:00:00Z"), false, null, null])
  T("lib/worker.mjs: the message of a refused start is the hook text without the refused order", refusal.refusedStart.message.endsWith("(America/Sao_Paulo).") && !refusal.refusedStart.message.includes("Original prompt"), refusal.refusedStart.message)
  same("lib/worker.mjs: a refusal with no next day line holds no time", refusedStartOf("UserPromptSubmit operation blocked by hook:\n[node token-meter.mjs]: this work does not start now."), { message: "UserPromptSubmit operation blocked by hook:\n[node token-meter.mjs]: this work does not start now.", until: null })
  same("lib/worker.mjs: a refusal reads only its own next day line, never one in the refused order", refusedStartOf("UserPromptSubmit operation blocked by hook:\nno line\n\nOriginal prompt: The next day of the window starts at 2026-12-05 12:00 (UTC)."), { message: "UserPromptSubmit operation blocked by hook:\nno line", until: null })
  same("lib/worker.mjs: a normal result is no refused start", finalResult(JSON.stringify({ type: "result", is_error: false, num_turns: 9, result: "Done." })).refusedStart, null)
  same("lib/worker.mjs: the zone offset comes from Intl, so New York gives -5 in January and -4 after its daylight change", [zonedTimeMs({ year: 2026, month: 1, day: 8, hour: 12, minute: 0 }, "America/New_York"), zonedTimeMs({ year: 2026, month: 3, day: 8, hour: 12, minute: 0 }, "America/New_York"), zonedTimeMs({ year: 2026, month: 1, day: 8, hour: 12, minute: 0 }, "No/Such_Zone")], [Date.parse("2026-01-08T17:00:00Z"), Date.parse("2026-03-08T16:00:00Z"), null])
  same("lib/worker.mjs: HARNESS_REVIEW_SKILLS holds g-best-implementation, humanizer and ticket", [...HARNESS_REVIEW_SKILLS], ["g-best-implementation", "humanizer", "ticket"])
  same("lib/worker.mjs: workerSettings with keepSkills HARNESS_REVIEW_SKILLS turns off pdf and not g-best-implementation", workerSettings({ hotPath: "/hot.md", skillNames: ["pdf", "g-best-implementation", "humanizer", "ticket"], keepSkills: HARNESS_REVIEW_SKILLS, codeWorker: false }).skillOverrides, { pdf: "off", ...Object.fromEntries(WORKER_SKILLS_OFF.filter((name) => name !== "ticket").map((name) => [name, "off"])) })
}
