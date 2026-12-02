import { spawnSync } from "node:child_process"
import { existsSync, mkdirSync, readFileSync, readdirSync, writeFileSync } from "node:fs"
import { join } from "node:path"

import { codexHooksJson, codexEnvironment } from "../lib/codex-runner.mjs"
import { geminiInvocation, workerSettings } from "../lib/worker.mjs"
import { afterPushDenial } from "../lib/worker-gh-hook.mjs"
import { agyDecision } from "../lib/worker-agy-hook.mjs"
import { T, root, same, toolPath } from "./_harness.mjs"

const OWN = { worktree: "/work/tree", branch: "fix/ticket-5" }
const REASON = "the driver watches CI and sends an order for a red check. You pushed already, so end your run now and run no local test, no build and no wait loop"

/** The commands that a worker may not run after its push: a test run, a build, `tsc` over the project and a wait loop. */
const REFUSED = [
  "npx vitest related --run src/a.ts",
  "cd apps/web && npx vitest related --run",
  "npx vitest run > /tmp/p4-gate.log 2>&1 &",
  "npm --prefix apps/mobile exec -- vitest --run __tests__/components/ui/chip.test.tsx",
  "cd apps/mobile && npx vitest --run chip.test.tsx",
  "vitest",
  "FORCE_COLOR=1 node_modules/.bin/vitest --run",
  "node node_modules/vitest/vitest.mjs --run",
  "npx jest --ci",
  "npx playwright test",
  "npx -y playwright test --project chromium",
  "npm test",
  "npm test -w apps/web",
  "npm run test",
  "npm run test:unit -w apps/web",
  "npm --prefix apps/web run test:e2e",
  "npm run-script test",
  "turbo run test",
  "npx turbo run test --filter=web",
  "turbo test",
  "npm run build",
  "npm run build -w apps/web",
  "turbo run build",
  "npx tsc --noEmit",
  "npx tsc -p apps/web/tsconfig.json --noEmit",
  "tsc -b",
  "until rg -q \"^exit=\" /tmp/p4-gate.log; do sleep 15; done",
  "while ! test -f /tmp/done; do sleep 5; done",
  "while true; do sleep 30; done",
  "for i in 1 2 3 4; do sleep 60; done",
  "git status && npx vitest related --run",
]

/** The commands that stay open after the push: git, the pull request reads, a look at a file, a single type check of one file and a lint. */
const KEPT = [
  "git status",
  "git push origin HEAD",
  "git log --oneline -3",
  "gh pr checks 2>&1 | head -20",
  "gh pr view 50 --json body",
  "gh pr edit --body-file body.md",
  "rg -q \"^exit=\" /tmp/p4-gate.log",
  "cat /tmp/p4-gate.log",
  "rg \"vitest\" apps/web/package.json",
  "git commit -m \"run npm test and vitest in CI\"",
  "echo \"npm run build\"",
  "npm run lint -w apps/web",
  "npm run type-check -w apps/web",
  "npx tsc --noEmit apps/web/src/a.ts",
  "node tools/check-dashes.mjs --files a.mjs",
  "sleep 5",
  "ls apps/web",
]

/** The state folder of one test and a seam that reads `origin/<branch>` from a list of values, one for each read. */
const stage = (name, reads) => {
  const stateDir = join(root, "push-hook", name)
  const values = [...reads]
  return { stateDir, read: { remote: () => (values.length > 1 ? values.shift() : values[0]) } }
}

const call = (stage, command, run = "run-1") => afterPushDenial({ command, own: OWN, run, stateDir: stage.stateDir, read: stage.read })

const policyCases = () => {
  const open = stage("before-push", [null])
  for (const command of [...REFUSED, ...KEPT]) same(`lib/worker-gh-hook.mjs: before the first push ${JSON.stringify(command)} runs`, call(open, command), null)

  const moved = stage("after-push", [null, "aaa"])
  same("lib/worker-gh-hook.mjs: the call with the git push runs, and a test run before the push result is read still runs", [call(moved, "git push -u origin HEAD"), existsSync(join(moved.stateDir, "logs", "run-1.push.json"))], [null, true])
  for (const command of REFUSED) same(`lib/worker-gh-hook.mjs: after the push ${JSON.stringify(command)} is refused with the CI reason`, call(moved, command), REASON)
  for (const command of KEPT) same(`lib/worker-gh-hook.mjs: after the push ${JSON.stringify(command)} runs`, call(moved, command), null)
  same("lib/worker-gh-hook.mjs: the record names the push and the pending read is gone", JSON.parse(readFileSync(join(moved.stateDir, "logs", "run-1.push.json"), "utf8")), { pushed: true, pending: null })

  const rejected = stage("rejected-push", ["bbb"])
  same("lib/worker-gh-hook.mjs: a push that moved no ref (a rejected push, a dry run or nothing new) leaves the tests open", [call(rejected, "git push origin HEAD"), call(rejected, "npx vitest related --run"), call(rejected, "npm test")], [null, null, null])
  const retried = stage("retried-push", ["bbb", "bbb", "bbb", "ccc"])
  same("lib/worker-gh-hook.mjs: a later push that moves the ref closes them", [call(retried, "git push"), call(retried, "git status"), call(retried, "git push"), call(retried, "git status"), call(retried, "npm test")], [null, null, null, null, REASON])

  for (const command of ["git -C /work/tree push origin HEAD", "git -c push.default=current push", "cd apps && git push --force-with-lease=x", "git commit -m x && git push"]) {
    const case_ = stage(`verb-${command.length}`, [null, "ddd"])
    call(case_, command)
    same(`lib/worker-gh-hook.mjs: ${JSON.stringify(command)} counts as a push`, call(case_, "npm test"), REASON)
  }
  for (const command of ["git pull --rebase", "git stash push", "rg 'git push' tools", "echo git push", "git fetch origin fix/ticket-5"]) {
    const case_ = stage(`no-verb-${command.length}`, [null, "eee"])
    call(case_, command)
    same(`lib/worker-gh-hook.mjs: ${JSON.stringify(command)} is no push`, call(case_, "npm test"), null)
  }
}

const runCases = () => {
  const first = stage("runs", [null, "fff"])
  call(first, "git push")
  same("lib/worker-gh-hook.mjs: the run that pushed refuses a test run", call(first, "npm test"), REASON)
  same("lib/worker-gh-hook.mjs: a resumed session starts a new run in the same state folder and tests before its own push", call({ ...first, read: { remote: () => "fff" } }, "npx vitest related --run", "run-2"), null)
  same("lib/worker-gh-hook.mjs: each run writes its own record in the logs folder of the state folder", readdirSync(join(first.stateDir, "logs")).sort(), ["run-1.push.json"])
  same("lib/worker-gh-hook.mjs: a call with no run, no state folder or no branch of its own is not judged", [
    afterPushDenial({ command: "npm test", own: OWN, run: null, stateDir: first.stateDir }),
    afterPushDenial({ command: "npm test", own: OWN, run: "run-1", stateDir: "" }),
    afterPushDenial({ command: "npm test", own: null, run: "run-1", stateDir: first.stateDir }),
  ], [null, null, null])
}

/** A clone of a bare remote on the worker branch, so the hook reads the real `refs/remotes/origin/<branch>` that a real push moves. */
const stageRepository = (name) => {
  const base = join(root, "push-hook", name)
  const remote = join(base, "remote.git")
  const worktree = join(base, "tree")
  mkdirSync(base, { recursive: true })
  const git = (cwd, ...args) => spawnSync("git", ["-c", "user.email=c@o.test", "-c", "user.name=C", "-c", "commit.gpgsign=false", "-c", "core.hooksPath=/dev/null", ...args], { cwd, encoding: "utf8" })
  git(base, "init", "-q", "--bare", "--initial-branch=main", remote)
  git(base, "clone", "-q", remote, worktree)
  writeFileSync(join(worktree, "a.txt"), "a\n")
  git(worktree, "add", "-A")
  git(worktree, "commit", "-q", "-m", "base")
  git(worktree, "push", "-q", "origin", "HEAD:main")
  git(worktree, "switch", "-q", "-c", OWN.branch)
  return { base, worktree, git: (...args) => git(worktree, ...args), stateDir: join(base, "state") }
}

/** Runs each worker hook as its runner does, against a real push: the Claude settings, the Codex hooks file and the Gemini adapter. */
const runnerCases = () => {
  const env = { PATH: process.env.PATH }
  const hookInput = (worktree, command) => JSON.stringify({ session_id: "s", cwd: worktree, hook_event_name: "PreToolUse", tool_name: "Bash", tool_input: { command } })
  const shells = {
    claude: ({ worktree, stateDir }) => {
      const settings = workerSettings({ hotPath: "/home/driver/hot.md", skillNames: [], own: { worktree, branch: OWN.branch }, gate: { run: "run-1", head: "abc", state: stateDir } })
      return (command) => spawnSync("sh", ["-c", settings.hooks.PreToolUse[0].hooks[0].command], { cwd: worktree, env, input: hookInput(worktree, command), encoding: "utf8" })
    },
    codex: ({ worktree, stateDir }) => {
      const hooks = JSON.parse(codexHooksJson({ hookPath: toolPath("lib/worker-gh-hook.mjs"), sizeHookPath: toolPath("lib/worker-size-hook.mjs"), gateHookPath: toolPath("lib/worker-gate-hook.mjs"), blockLogPath: join(stateDir, "..", "blocks.log") })).hooks
      const environment = { ...env, ...codexEnvironment({}, "/codex-home", { worktree, branch: OWN.branch }, { run: "run-1", head: "abc", state: stateDir }) }
      return (command) => spawnSync("sh", ["-c", hooks.PreToolUse[0].hooks[0].command], { cwd: root, env: environment, input: hookInput(worktree, command), encoding: "utf8" })
    },
    gemini: ({ worktree, stateDir }) => {
      const environment = { ORBIT_WORKER_AGY: "1", ORBIT_WORKER_WORKTREE: worktree, ORBIT_WORKER_BRANCH: OWN.branch, ORBIT_WORKER_RUN: "run-1", ORBIT_WORKER_STATE: stateDir }
      const checks = { gh: () => null, push: (options) => afterPushDenial(options), size: () => null, record: () => null, gate: () => null }
      return (command) => {
        const decision = agyDecision({ event: "PreToolUse", input: { conversationId: "c1", cwd: worktree, toolCall: { name: "run_command", args: { CommandLine: command } } }, environment, checks })
        return { status: decision.decision === "deny" ? 2 : 0, stderr: decision.reason ?? "" }
      }
    },
  }
  for (const [runner, shell] of Object.entries(shells)) {
    const repo = stageRepository(runner)
    const hook = shell(repo)
    same(`lib/worker-gh-hook.mjs: the ${runner} hook lets a test run and a wait loop run before the push`, [hook("npx vitest related --run").status, hook("until test -f /tmp/x; do sleep 5; done").status], [0, 0])
    same(`lib/worker-gh-hook.mjs: the ${runner} hook lets the push call run, and keeps the tests open while the push has not moved origin`, [hook("git push -u origin HEAD").status, hook("npm test").status], [0, 0])
    hook("git push -u origin HEAD")
    repo.git("push", "-q", "-u", "origin", OWN.branch)
    const refused = hook("npm test")
    T(`lib/worker-gh-hook.mjs: the ${runner} hook refuses a test run after the push and says that the driver watches CI`, refused.status === 2 && /Blocked: the driver watches CI/.test(refused.stderr) && /end your run now/.test(refused.stderr), `${refused.status} ${refused.stderr}`)
    same(`lib/worker-gh-hook.mjs: the ${runner} hook refuses a wait loop after the push`, hook("until rg -q \"^exit=\" /tmp/p4-gate.log; do sleep 15; done").status, 2)
    same(`lib/worker-gh-hook.mjs: the ${runner} hook lets git and the pull request reads run after the push`, [hook("git status").status, hook("gh pr checks").status], [0, 0])
    same(`lib/worker-gh-hook.mjs: the ${runner} hook writes its record in the logs folder of the state folder`, readdirSync(join(repo.stateDir, "logs")), ["run-1.push.json"])
  }
}

const environmentCases = () => {
  const gate = { run: "run-1", head: "abc", state: "/driver/state" }
  const gemini = geminiInvocation({ home: "/home/x", parentEnvironment: {}, token: "t", own: OWN, gate, model: "gemini-4-carbon-medium" }).environment
  same("lib/worker.mjs: a Gemini launch names the driver state folder, beside its run and its head", [gemini.ORBIT_WORKER_RUN, gemini.ORBIT_WORKER_HEAD, gemini.ORBIT_WORKER_STATE], ["run-1", "abc", "/driver/state"])
  same("lib/worker.mjs: a Gemini launch with no state names none", "ORBIT_WORKER_STATE" in geminiInvocation({ home: "/home/x", parentEnvironment: {}, token: "t", own: OWN, gate: { run: "run-1", head: "abc" }, model: "m" }).environment, false)
  same("lib/codex-runner.mjs: a Codex launch names the driver state folder", codexEnvironment({}, "/codex-home", OWN, gate).ORBIT_WORKER_STATE, "/driver/state")
  const claude = workerSettings({ hotPath: "/hot.md", skillNames: [], own: OWN, gate }).hooks.PreToolUse[0].hooks[0].command
  T("lib/worker.mjs: the Claude hook of a launch carries its run and the state folder, and a hook with no gate carries neither", claude.includes("--run 'run-1' --state-dir '/driver/state'") && !workerSettings({ hotPath: "/hot.md", skillNames: [], own: OWN }).hooks.PreToolUse[0].hooks[0].command.includes("--run"))
}

export const cases = async () => {
  environmentCases()
  policyCases()
  runCases()
  runnerCases()
}
