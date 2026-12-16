import { spawnSync } from "node:child_process"
import { existsSync, mkdirSync, readFileSync, rmSync, writeFileSync } from "node:fs"
import { dirname, join } from "node:path"

import { workerSettings } from "../lib/worker.mjs"
import { argumentOf, blockOutput, denyOutput, isTestPath, postReason, preDenial } from "../lib/worker-size-hook.mjs"
import { T, root, same, toolPath } from "./_harness.mjs"

const HOOK = toolPath("lib/worker-size-hook.mjs")
const lines = (count, text = "line") => Array.from({ length: count }, (_, index) => `${text} ${index}\n`).join("")

/** A worktree on a branch of `origin/main`, with one committed file, and the helpers that write to it and run the hook. */
const worktree = (name) => {
  const directory = join(root, "size-hook", name)
  mkdirSync(directory, { recursive: true })
  const git = (...args) => {
    const result = spawnSync("git", ["-c", "user.email=gate@orbit.test", "-c", "user.name=Orbit Gate", "-c", "commit.gpgsign=false", "-c", "core.hooksPath=/dev/null", ...args], { cwd: directory, encoding: "utf8" })
    if (result.status !== 0) throw new Error(`fixture git ${args.join(" ")} failed: ${result.stderr}`)
    return result.stdout
  }
  const write = (path, body) => {
    mkdirSync(dirname(join(directory, path)), { recursive: true })
    writeFileSync(join(directory, path), body)
  }
  git("init", "-q", "--initial-branch=main")
  write("kept.ts", "export const kept = 1\n")
  git("add", "-A")
  git("commit", "-q", "-m", "base")
  git("update-ref", "refs/remotes/origin/main", "HEAD")
  git("switch", "-q", "-c", "work")
  const run = (event, input) => spawnSync(process.execPath, [HOOK, event], { cwd: directory, encoding: "utf8", input: JSON.stringify({ cwd: directory, ...input }) })
  const pre = (tool_name, tool_input) => run("pre", { hook_event_name: "PreToolUse", tool_name, tool_input })
  const post = (tool_name, tool_input = {}) => run("post", { hook_event_name: "PostToolUse", tool_name, tool_input, tool_response: {} })
  return { directory, git, write, run, pre, post }
}

/** The deny reason of a PreToolUse run, or null when the hook let the call run. */
const denied = (result) => {
  if (result.status !== 0) return `exit ${result.status}: ${result.stderr}`
  if (result.stdout === "") return null
  const { hookSpecificOutput } = JSON.parse(result.stdout)
  return hookSpecificOutput.hookEventName === "PreToolUse" && hookSpecificOutput.permissionDecision === "deny" ? hookSpecificOutput.permissionDecisionReason : `unexpected ${result.stdout}`
}

const capText = (count, files) =>
  `The diff is at ${count} lines and ${files} files. The cap is 400 lines and 30 files. Commit the finished work and end the run. Name the rest in the pull request text with the line "Part remaining: <what is left>" for a part, or in the Remaining line for a ticket with no parts.`

const blockText = (count, files, ...added) =>
  `The diff is at ${count} lines and ${files} files. Undo the change to ${added.join(", ")}. Change only files that are already in the diff. A new module ships with its test: cut lines from the module until both fit under 400 lines, and name the rest in the Remaining line.`

const softCases = () => {
  const { directory, write, pre } = worktree("soft")
  write("a.ts", lines(299))
  T("worker-size-hook: at 299 lines a Write of a new file is allowed", denied(pre("Write", { file_path: join(directory, "new.ts"), content: "x" })) === null)
  write("a.ts", lines(300))
  same("worker-size-hook: at 300 lines an Edit of a new file is denied with the cap text", denied(pre("Edit", { file_path: join(directory, "new.ts"), old_string: "a", new_string: "b" })), capText(300, 1))
  same("worker-size-hook: at 300 lines a Write of a new file in a new folder is denied", denied(pre("Write", { file_path: join(directory, "deep/new/folder.ts"), content: "x" })), capText(300, 1))
  T("worker-size-hook: at 300 lines an Edit of a file that the diff holds is allowed", denied(pre("Edit", { file_path: join(directory, "a.ts"), old_string: "a", new_string: "b" })) === null)
  T("worker-size-hook: at 300 lines an Edit of a committed file that the diff does not hold is denied", denied(pre("Edit", { file_path: join(directory, "kept.ts"), old_string: "a", new_string: "b" })) !== null)
  T("worker-size-hook: at 300 lines a Write outside the worktree is allowed", denied(pre("Write", { file_path: join(root, "size-hook", "outside.mjs"), content: "x" })) === null)
  T("worker-size-hook: at 300 lines a Bash call is allowed", denied(pre("Bash", { command: "echo x > b.ts" })) === null)
  T("worker-size-hook: an Edit with a relative path resolves from the call directory", denied(pre("Edit", { file_path: "a.ts", old_string: "a", new_string: "b" })) === null)
}

const fileCapCases = () => {
  const { directory, write, pre } = worktree("files")
  for (let index = 0; index < 29; index++) write(`f${index}.ts`, "x\n")
  T("worker-size-hook: at 29 files a new file is allowed", denied(pre("Write", { file_path: join(directory, "new.ts"), content: "x" })) === null)
  write("f29.ts", "x\n")
  same("worker-size-hook: at 30 files a new file is denied", denied(pre("Write", { file_path: join(directory, "new.ts"), content: "x" })), capText(30, 30))
  T("worker-size-hook: at 30 files a file that the diff holds is allowed", denied(pre("Edit", { file_path: join(directory, "f3.ts"), old_string: "x", new_string: "y" })) === null)
}

const hardCapCases = () => {
  const { directory, write, pre } = worktree("hard")
  write("a.ts", lines(399))
  T("worker-size-hook: at 399 lines an Edit of a file in the diff is allowed", denied(pre("Edit", { file_path: join(directory, "a.ts"), old_string: "a", new_string: "b" })) === null)
  write("a.ts", lines(400))
  same("worker-size-hook: at 400 lines an Edit of a file in the diff is denied", denied(pre("Edit", { file_path: join(directory, "a.ts"), old_string: "a", new_string: "b" })), capText(400, 1))
  same("worker-size-hook: a new test file at 400 lines is denied", denied(pre("Write", { file_path: join(directory, "a.test.ts"), content: "x" })), capText(400, 1))
  T("worker-size-hook: at 400 lines a Write outside the worktree is allowed, so the pull request text can be written", denied(pre("Write", { file_path: join(root, "size-hook", "body.md"), content: "x" })) === null)
  T("worker-size-hook: at 400 lines a Write of a body file inside the worktree is denied", denied(pre("Write", { file_path: join(directory, "body.md"), content: "x" })) !== null)
  const bash = (command) => denied(pre("Bash", { command }))
  for (const command of [
    "npx vitest --run a.test.ts",
    "CI=1 npx vitest --run a.test.ts 2>&1",
    "npx --no-install tsc --noEmit",
    "npx eslint apps/web/a.ts",
    "npm run type-check",
    "npm run lint",
    "node tools/lint-changed.mjs --workspace apps/web",
    "node ./tools/lint-changed.mjs",
    "node tools/check-dashes.mjs --files a.ts",
    "git status",
    "git add a.ts && git commit -m \"a > b\"",
    "git -C /work log --oneline",
    "git diff --stat 2>&1",
    "git push -u origin work",
    "git -C . push",
    "git status; git push",
    "gh pr create --fill",
    "gh pr create --title t --body-file /tmp/body.md --label parity:exempt",
    "gh pr edit --body-file /tmp/body.md",
    "gh pr edit 50 --add-label parity:exempt",
    "gh pr comment --body-file /tmp/note.md",
    "gh pr checks 2>&1",
    "gh pr view 50 --json body",
    "npx tsc --noEmit 2>/dev/null && git status",
  ]) T(`worker-size-hook: at 400 lines ${JSON.stringify(command)} is allowed`, bash(command) === null, String(bash(command)))
  for (const command of [
    "echo x > a.ts",
    "echo x >> a.ts",
    "git log > a.ts",
    "git status && echo x > a.ts",
    "gh pr create --fill > body.md",
    "gh pr merge 50",
    "gh run download 1",
    "gh issue edit 9 --body x",
    "gh api repos/o/r/pulls",
    "gh pr checkout 50",
    "npm install left-pad",
    "npx prettier --write a.ts",
    "npx -c 'echo x > a.ts'",
    "node tools/drive.mjs",
    "node ../check-evil.mjs",
    "cat a.ts | tee b.ts",
    "npx vitest --run a.test.ts | tail -20",
    "rm a.ts",
    "git status && sed -i s/a/b/ a.ts",
    "git status $(touch c.ts)",
    "",
  ]) same(`worker-size-hook: at 400 lines ${JSON.stringify(command)} is denied with the cap text`, bash(command), capText(400, 1))
  same("worker-size-hook: at 400 lines a Monitor call follows the Bash rule", [denied(pre("Monitor", { command: "git status" })), denied(pre("Monitor", { command: "echo x > a" }))], [null, capText(400, 1)])
}

/**
 * A merge-forward: a branch with `big` lines of its own and a conflict with `origin/main` in `conflict.ts`. The merge stops with
 * one unmerged path, as the merge of api#1121 did.
 */
const mergingWorktree = (name, big, { shared = "one\n", main = "main\n", work = "work\n" } = {}) => {
  const fixture = worktree(name)
  const { git, write } = fixture
  write("conflict.ts", shared)
  git("add", "-A")
  git("commit", "-q", "-m", "shared")
  git("switch", "-q", "-c", "side")
  write("conflict.ts", main)
  git("commit", "-q", "-am", "main side")
  git("update-ref", "refs/remotes/origin/main", "HEAD")
  git("switch", "-q", "work")
  write("conflict.ts", work)
  write("big.ts", lines(big))
  git("add", "-A")
  git("commit", "-q", "-m", "work side")
  try {
    git("merge", "--no-commit", "origin/main")
  } catch {
    // The merge stops on the conflict. That is the state under test.
  }
  return { ...fixture, unmerged: git("diff", "--name-only", "--diff-filter=U").trim() }
}

const growthText = (count, files) =>
  `The diff is at ${count} lines and ${files} files. During a merge, a write may not add changed lines. Resolve each conflict with the lines of either side or both sides and remove its markers in one edit.`

const mergeCases = () => {
  const { directory, git, pre, unmerged } = mergingWorktree("merge-hard", 450)
  const edit = (name, old_string = "a", new_string = "b") => denied(pre("Edit", { file_path: join(directory, name), old_string, new_string }))
  const conflicted = readFileSync(join(directory, "conflict.ts"), "utf8")
  same("worker-size-hook: the fixture merge holds one unmerged path", unmerged, "conflict.ts")
  T("worker-size-hook: over the hard cap, during a merge, an Edit that resolves an unmerged path with the lines of both sides is allowed", edit("conflict.ts", conflicted, "work\nmain\n") === null, String(edit("conflict.ts", conflicted, "work\nmain\n")))
  T("worker-size-hook: over the hard cap, during a merge, an Edit with a relative unmerged path is allowed", denied(pre("Edit", { file_path: "conflict.ts", old_string: conflicted, new_string: "main\n" })) === null)
  T("worker-size-hook: over the hard cap, during a merge, a Write that resolves an unmerged path is allowed", denied(pre("Write", { file_path: join(directory, "conflict.ts"), content: "work\nmain\n" })) === null)
  same("worker-size-hook: over the hard cap, during a merge, an Edit of an unmerged path that adds changed lines is denied", edit("conflict.ts", conflicted, `work\nmain\n${lines(4)}`), growthText(450 + 4, 2))
  same("worker-size-hook: over the hard cap, during a merge, a Write of an unmerged path that adds changed lines is denied", denied(pre("Write", { file_path: join(directory, "conflict.ts"), content: lines(9) })), growthText(454, 2))
  T("worker-size-hook: over the hard cap, during a merge, an Edit of an unmerged path with no text to measure is denied", String(denied(pre("Edit", { file_path: join(directory, "conflict.ts") }))).startsWith("The diff is at 454 lines and 2 files. The cap is"))
  const reason = edit("big.ts")
  T("worker-size-hook: over the hard cap, during a merge, an Edit of a path of the diff that is not unmerged is denied", reason !== null && reason.startsWith("The diff is at "), String(reason))
  T("worker-size-hook: the cap text of a denied call during a merge names the unmerged paths", String(reason).endsWith(" During the merge, an Edit or a Write that adds no changed lines can still resolve these unmerged paths: conflict.ts."), String(reason))
  T("worker-size-hook: over the hard cap, during a merge, a Write of a new path is denied", denied(pre("Write", { file_path: join(directory, "new.ts"), content: "x" })) !== null)
  T("worker-size-hook: over the hard cap, during a merge, an Edit of a committed path that the diff does not hold is denied", edit("kept.ts") !== null)
  T("worker-size-hook: during a merge a Bash call that writes a file is still denied", denied(pre("Bash", { command: "echo x > conflict.ts" })) !== null)
  git("add", "conflict.ts")
  T("worker-size-hook: after the worker stages the resolved path the Edit of it is denied again", edit("conflict.ts") !== null)
  git("merge", "--abort")
  const other = git("diff", "--name-only", "--diff-filter=U").trim()
  T("worker-size-hook: over the hard cap, with no merge in progress, an Edit of the former unmerged path is denied", other === "" && edit("conflict.ts") !== null)

  const soft = mergingWorktree("merge-soft", 320)
  const softEdit = (name, old_string, new_string) => denied(soft.pre("Edit", { file_path: join(soft.directory, name), old_string, new_string }))
  T("worker-size-hook: over the soft cap, during a merge, a Write of a new path is denied", denied(soft.pre("Write", { file_path: join(soft.directory, "new.ts"), content: "x" })) !== null)
  T("worker-size-hook: over the soft cap, during a merge, an Edit of a path of the diff that adds no changed lines is allowed", softEdit("big.ts", "line 0\n", "") === null)
  same("worker-size-hook: over the soft cap, during a merge, an Edit of a path of the diff that adds changed lines is denied", softEdit("big.ts", "line 0\n", "line 0\nmore\n"), growthText(324, 2))
  T("worker-size-hook: over the soft cap, during a merge, an Edit that resolves an unmerged path is allowed", softEdit("conflict.ts", readFileSync(join(soft.directory, "conflict.ts"), "utf8"), "work\nmain\n") === null)

  const small = mergingWorktree("merge-small", 10)
  const smallEdit = denied(small.pre("Edit", { file_path: join(small.directory, "big.ts"), old_string: "line 0\n", new_string: "line 0\nmore\n" }))
  same("worker-size-hook: under the soft cap, during a merge, an Edit that adds changed lines is denied", smallEdit, growthText(14, 2))
  T("worker-size-hook: under the soft cap, during a merge, an Edit with no text to measure runs and the post hook measures it", denied(small.pre("Edit", { file_path: join(small.directory, "big.ts") })) === null)
  T("worker-size-hook: the first post call of a merge blocks nothing", small.post("Read").stdout === "")
  small.write("big.ts", lines(12))
  same("worker-size-hook: a call that adds changed lines during a merge gets a block", JSON.parse(small.post("Bash", { command: "node make.mjs" }).stdout || "{}").reason, "The diff grew from 14 to 16 lines during the merge. Undo the lines that the call added. During a merge, a write may not add changed lines.")
  T("worker-size-hook: the next call during the merge blocks again until the worker undoes the lines", String(JSON.parse(small.post("Read").stdout || "{}").reason).startsWith("The diff grew from 14 to 16 lines"))
  small.write("big.ts", lines(10))
  T("worker-size-hook: after the worker undoes the lines the call is not blocked", small.post("Bash", { command: "node undo.mjs" }).stdout === "")
  small.write("conflict.ts", "work\nmain\n")
  T("worker-size-hook: a resolution that removes changed lines blocks nothing", small.post("Edit").stdout === "")
  small.git("merge", "--abort")
  small.post("Bash", { command: "git merge --abort" })
  try {
    small.git("merge", "--no-commit", "origin/main")
  } catch {
    // The merge stops on the conflict again.
  }
  T("worker-size-hook: the merge command that brings the conflict markers blocks nothing", small.post("Bash", { command: "git merge origin/main" }).stdout === "")
  small.write("package-lock.json", lines(50))
  T("worker-size-hook: generated files add zero lines during a merge", small.post("Bash", { command: "npm install" }).stdout === "")

  const ours = mergingWorktree("merge-ours", 450, { shared: "a\nx\nb\n", main: "a\nt1\nt2\nt3\nt4\nt5\nb\n", work: "a\no1\nb\n" })
  const oursConflicted = readFileSync(join(ours.directory, "conflict.ts"), "utf8")
  ours.post("Read")
  T("worker-size-hook: during a merge, an Edit that resolves a multi-line main conflict to the branch side is allowed", denied(ours.pre("Edit", { file_path: join(ours.directory, "conflict.ts"), old_string: oursConflicted, new_string: "a\no1\nb\n" })) === null)
  T("worker-size-hook: during a merge, a Write that resolves a multi-line main conflict to the branch side is allowed", denied(ours.pre("Write", { file_path: join(ours.directory, "conflict.ts"), content: "a\no1\nb\n" })) === null)
  ours.write("conflict.ts", "a\no1\nb\n")
  T("worker-size-hook: the post hook allows a Write resolution to the branch side", ours.post("Write").stdout === "")
  ours.git("merge", "--abort")
  ours.post("Bash", { command: "git merge --abort" })
  try {
    ours.git("merge", "--no-commit", "origin/main")
  } catch {
    // The merge stops on the conflict again.
  }
  ours.post("Bash", { command: "git merge origin/main" })
  T("worker-size-hook: git checkout --ours passes the pre hook at the hard cap", denied(ours.pre("Bash", { command: "git checkout --ours -- conflict.ts" })) === null)
  ours.git("checkout", "--ours", "--", "conflict.ts")
  T("worker-size-hook: the post hook allows git checkout --ours when main had 4 or more lines", ours.post("Bash", { command: "git checkout --ours -- conflict.ts" }).stdout === "")
  same("worker-size-hook: after a branch-side resolution, an Edit that adds a new line is still denied", denied(ours.pre("Edit", { file_path: join(ours.directory, "conflict.ts"), old_string: "a\no1\nb\n", new_string: "a\no1\nextra\nb\n" })), growthText(456, 2))
  ours.write("conflict.ts", "a\no1\nextra\nb\n")
  same("worker-size-hook: after a branch-side resolution, the post hook still blocks a new line", JSON.parse(ours.post("Bash", { command: "node make.mjs" }).stdout || "{}").reason, "The diff grew from 451 to 452 lines during the merge. Undo the lines that the call added. During a merge, a write may not add changed lines.")
}

const postCases = () => {
  const { directory, write, git, post } = worktree("post")
  const record = () => JSON.parse(readFileSync(join(directory, git("rev-parse", "--git-dir").trim(), "orbit-size.json"), "utf8"))
  write("a.ts", lines(5))
  const first = post("Read", { file_path: "a.ts" })
  T("worker-size-hook: the first post call writes the count and blocks nothing", first.status === 0 && first.stdout === "", `${first.status} ${first.stdout}`)
  const before = record()
  same("worker-size-hook: the record holds the count, the head and the time", [before.lines, before.files, before.head === git("rev-parse", "HEAD").trim(), Number.isNaN(Date.parse(before.at))], [5, 1, true, false])
  write("b.ts", lines(100))
  const small = post("Bash", { command: "node make.mjs" })
  T("worker-size-hook: a new file under the soft cap blocks nothing", small.status === 0 && small.stdout === "", small.stdout)
  write("a.ts", lines(150))
  T("worker-size-hook: a change to a file of the diff at 250 lines blocks nothing", post("Edit").stdout === "")
  write("c.ts", lines(60))
  const blocked = post("Bash", { command: "node make.mjs" })
  same("worker-size-hook: a Bash call that adds a new file at 310 lines gets a block that names the file", [blocked.status, blocked.stdout === "" ? null : JSON.parse(blocked.stdout)], [0, blockOutput(blockText(310, 3, "c.ts"))])
  same("worker-size-hook: the next call blocks again until the worker undoes the file", JSON.parse(post("Read").stdout).reason.includes("c.ts"), true)
  rmSync(join(directory, "c.ts"))
  const undone = post("Bash", { command: "node rm.mjs" })
  T("worker-size-hook: after the worker removes the file the call is not blocked", undone.status === 0 && undone.stdout === "", undone.stdout)
  same("worker-size-hook: the record holds the new count", [record().lines, record().files], [250, 2])

  const files = worktree("post-files")
  for (let index = 0; index < 29; index++) files.write(`f${index}.ts`, "x\n")
  files.post("Read")
  files.write("f29.ts", "x\n")
  const thirtieth = files.post("Bash", { command: "node make.mjs" })
  same("worker-size-hook: a new file at 30 files gets a block", JSON.parse(thirtieth.stdout).reason, blockText(30, 30, "f29.ts"))
}

/** A path that leaves the diff for a call and comes back is not new scope: a stash and its pop, or a checkout of another commit and back. */
const returnCases = () => {
  const { directory, write, git, pre, post } = worktree("return")
  write("kept.ts", lines(10))
  write("a.ts", lines(5))
  post("Edit")
  write("a.ts", lines(290))
  git("add", "a.ts")
  git("commit", "-q", "-m", "work")
  T("worker-size-hook: a commit that brings a held file to 301 lines blocks nothing", post("Bash", { command: "git commit" }).stdout === "")
  git("stash", "push", "-q", "-m", "size-hook-return")
  T("worker-size-hook: a stash at 301 lines blocks nothing", post("Bash", { command: "git stash" }).stdout === "")
  git("stash", "pop", "-q")
  const popped = post("Bash", { command: "git stash pop" })
  T("worker-size-hook: a stash pop that brings back a held file at 301 lines blocks nothing", popped.status === 0 && popped.stdout === "", popped.stdout)
  T("worker-size-hook: the next call after the stash pop blocks nothing", post("Read").stdout === "")
  git("commit", "-q", "-am", "kept")
  git("checkout", "-q", "origin/main")
  T("worker-size-hook: a checkout of the base commit blocks nothing", post("Bash", { command: "git checkout origin/main" }).stdout === "")
  git("checkout", "-q", "work")
  const back = post("Bash", { command: "git checkout work" })
  T("worker-size-hook: a checkout back to the branch at 301 lines blocks nothing", back.status === 0 && back.stdout === "", back.stdout)
  write("a.ts", lines(300))
  post("Edit")
  git("checkout", "origin/main", "--", "kept.ts")
  T("worker-size-hook: a restore of a held file to the base blocks nothing", post("Bash", { command: "git checkout origin/main -- kept.ts" }).stdout === "")
  T("worker-size-hook: at 300 lines an Edit of a held file that the restore took out of the diff is allowed", denied(pre("Edit", { file_path: join(directory, "kept.ts"), old_string: "a", new_string: "b" })) === null)
  same("worker-size-hook: at 300 lines a Write of a path that the worktree never held is still denied", denied(pre("Write", { file_path: join(directory, "new.ts"), content: "x" })), capText(300, 1))
  write("new.ts", lines(5))
  same("worker-size-hook: a path that the worktree never held still gets a block after the return", JSON.parse(post("Write").stdout || "{}").reason, blockText(305, 2, "new.ts"))
}

const testPathCases = () => {
  const { directory, write, git, pre, post } = worktree("test-paths")
  const record = () => JSON.parse(readFileSync(join(directory, git("rev-parse", "--git-dir").trim(), "orbit-size.json"), "utf8"))
  write("kept.ts", lines(7))
  write("big.ts", lines(280))
  post("Write")
  write("big.ts", lines(380))
  post("Edit")
  same("worker-size-hook: a new test file at 388 lines is allowed", denied(pre("Write", { file_path: join(directory, "big.test.ts"), content: lines(10) })), null)
  same("worker-size-hook: a new non-test file at 388 lines is denied", denied(pre("Write", { file_path: join(directory, "other.ts"), content: "x\n" })), capText(388, 2))
  write("big.ts", lines(370))
  post("Edit")
  write("big.test.ts", lines(10))
  const testPost = post("Bash", { command: "node make-test.mjs" })
  same("worker-size-hook: the post hook after a Bash call that creates big.test.ts at 388 lines prints nothing", [testPost.status, testPost.stdout, record().paths.includes("big.test.ts")], [0, "", true])
  write("over.test.ts", lines(12))
  same("worker-size-hook: the post hook blocks a new test file that brings the diff to 400 lines", JSON.parse(post("Bash", { command: "node make-over.mjs" }).stdout || "{}").reason, blockText(400, 4, "over.test.ts"))
  rmSync(join(directory, "over.test.ts"))
  post("Bash", { command: "node rm-over.mjs" })

  const shrink = worktree("test-shrink")
  shrink.write("module.ts", lines(290))
  shrink.post("Write")
  shrink.write("other.ts", lines(20))
  const shrinkPost = shrink.post("Bash", { command: "node make.mjs" })
  same("worker-size-hook: a new non-test file at 310 lines gets the block with the shrink text", [shrinkPost.status, shrinkPost.stdout === "" ? null : JSON.parse(shrinkPost.stdout)], [0, blockOutput(blockText(310, 2, "other.ts"))])

  const cap = worktree("test-file-cap")
  cap.write("f0.ts", lines(250))
  for (let index = 1; index < 28; index++) cap.write(`f${index}.ts`, "x\n")
  cap.post("Write")
  cap.write("f0.ts", lines(277))
  cap.post("Edit")
  cap.write("f28.test.ts", "x\n")
  same("worker-size-hook: at 29 files and 305 lines the post hook allows a new test file", cap.post("Bash", { command: "node make-test.mjs" }).stdout, "")
  same("worker-size-hook: at 29 files and 305 lines the pre hook allows a new test file", denied(cap.pre("Write", { file_path: join(cap.directory, "f29.test.ts"), content: "x\n" })), null)
  same("worker-size-hook: at 29 files and 305 lines the pre hook still denies a new non-test file", denied(cap.pre("Write", { file_path: join(cap.directory, "extra.ts"), content: "x\n" })), capText(305, 29))
  cap.write("f29.test.ts", "x\n")
  same("worker-size-hook: a new test file at 30 files is blocked", JSON.parse(cap.post("Bash", { command: "node make-30.mjs" }).stdout || "{}").reason, blockText(306, 30, "f29.test.ts"))
  same("worker-size-hook: at 30 files a Write of a new test file is denied", denied(cap.pre("Write", { file_path: join(cap.directory, "f30.test.ts"), content: "x\n" })), capText(306, 30))

  for (const path of [
    "__tests__/unit.ts",
    "apps/web/__tests__/hooks/use-router-seed.ts",
    "tools/__tests__/worker-size-hook.mjs",
    "tests/Orbit.Api.Tests/HabitsControllerTests.cs",
    "x.spec.tsx",
    "XTests.cs",
    "a.test.ts",
    "a.test.tsx",
    "a.test.js",
    "a.test.jsx",
    "a.test.mjs",
    "a.test.cjs",
    "a.spec.ts",
    "a.spec.js",
    "a.spec.jsx",
    "a.spec.mjs",
    "a.spec.cjs",
  ]) same(`worker-size-hook: isTestPath matches ${path}`, isTestPath(path), true)
  for (const path of [
    "tests-helper.ts",
    "latest.ts",
    "apps/web/components/contest.tsx",
    "a.test.json",
    "src/Orbit.Domain/HabitTest.cs",
  ]) same(`worker-size-hook: isTestPath rejects ${path}`, isTestPath(path), false)
}

/** An EF Core migration, a model snapshot and an OpenAPI document are written by a tool in the api repository, so they count 0. */
const generatedCases = () => {
  const { directory, write, pre, post } = worktree("generated")
  const migrations = "src/Orbit.Infrastructure/Migrations"
  write("src/Orbit.Domain/Entity.cs", lines(12))
  post("Read")
  write(`${migrations}/20261112193505_AddX.Designer.cs`, lines(3600))
  write(`${migrations}/20261112193505_AddX.cs`, lines(74))
  write(`${migrations}/OrbitDbContextModelSnapshot.cs`, lines(3600))
  write("src/Orbit.Api/openapi_v2-r2.json", lines(900))
  const result = post("Bash", { command: "dotnet ef migrations add AddX" })
  T("worker-size-hook: new migration, snapshot and OpenAPI files of 8,000 lines block nothing", result.status === 0 && result.stdout === "", result.stdout)
  T("worker-size-hook: an Edit of a file in the diff is allowed beside the generated files", denied(pre("Edit", { file_path: join(directory, "src/Orbit.Domain/Entity.cs"), old_string: "a", new_string: "b" })) === null)
  T("worker-size-hook: a new hand-written file beside the generated files is allowed under the soft cap", denied(pre("Write", { file_path: join(directory, "src/Orbit.Domain/New.cs"), content: "x" })) === null)
  write("src/Orbit.Domain/Big.cs", lines(300))
  same("worker-size-hook: hand-written lines beside the generated files still count", denied(pre("Write", { file_path: join(directory, "src/Orbit.Domain/New.cs"), content: "x" })), capText(386, 3))
}

const entryCases = () => {
  const { directory, pre, post, run } = worktree("entry")
  const broken = run("pre", { cwd: join(root, "size-hook"), tool_name: "Bash", tool_input: { command: "git status" } })
  T("worker-size-hook: a call that cannot be measured exits 2 and says why", broken.status === 2 && /^Blocked: the size hook could not measure this call\./.test(broken.stderr), `${broken.status} ${broken.stderr}`)
  const wrong = spawnSync(process.execPath, [HOOK, "between"], { cwd: directory, encoding: "utf8", input: "{}" })
  same("worker-size-hook: an unknown event exits 2", wrong.status, 2)
  T("worker-size-hook: input that is not JSON exits 2", spawnSync(process.execPath, [HOOK, "pre"], { cwd: directory, encoding: "utf8", input: "not json" }).status === 2)
  T("worker-size-hook: a clean worktree lets every tool run", denied(pre("Write", { file_path: join(directory, "x.ts"), content: "x" })) === null && post("Read").stdout === "")
  same("worker-size-hook: the deny output is the PreToolUse form of claude 2.1.332", denyOutput("why"), { hookSpecificOutput: { hookEventName: "PreToolUse", permissionDecision: "deny", permissionDecisionReason: "why" } })
  same("worker-size-hook: preDenial ignores a tool that it does not check", preDenial({ tool_name: "Read", cwd: directory, tool_input: { file_path: "a" } }, { lines: 900, files: 90, top: directory, paths: [] }), null)
  const counted = { lines: 50, files: 1, top: directory, paths: ["kept.ts"], additions: 5, merge: "abc" }
  same("worker-size-hook: during a merge, the post hook compares additions and never lines", postReason(counted, ["kept.ts"], { merge: "abc", mergeLines: 5 }), null)
  const { additions, ...noAdditions } = counted
  same("worker-size-hook: a count with no additions field never falls back to lines", postReason(noAdditions, ["kept.ts"], { merge: "abc", mergeLines: 10 }), null)
  same("worker-size-hook: argumentOf reads a value, and a missing flag, a missing value and an empty value give null", [argumentOf(["--run", "r1"], "--run"), argumentOf([], "--run"), argumentOf(["--run"], "--run"), argumentOf(["--run", ""], "--run")], ["r1", null, null, null])
}

const settingsCases = () => {
  const { directory, write } = worktree("settings")
  const settings = workerSettings({ hotPath: "/home/driver/hot.md", skillNames: [] })
  const [github, size] = settings.hooks.PreToolUse
  same("worker-size-hook: the GitHub hook stays first and the size hook runs before Edit, Write, Bash and Monitor", [github.matcher, size.matcher], ["Bash|Monitor", "Edit|Write|Bash|Monitor"])
  same("worker-size-hook: the size hook runs after every tool", settings.hooks.PostToolUse.map((entry) => entry.matcher), ["*"])
  const commands = [size.hooks[0].command, settings.hooks.PostToolUse[0].hooks[0].command]
  T("worker-size-hook: each size hook command blocks when it cannot run", commands.every((command) => command.endsWith(" || exit 2")) && commands[0].includes(" pre ") && commands[1].includes(" post "), commands.join(" | "))
  write("a.ts", lines(400))
  const input = JSON.stringify({ hook_event_name: "PreToolUse", cwd: directory, tool_name: "Write", tool_input: { file_path: join(directory, "b.ts"), content: "x" } })
  const result = spawnSync("sh", ["-c", commands[0]], { cwd: directory, encoding: "utf8", input })
  same("worker-size-hook: the rendered pre command denies in a shell, as the CLI runs it", [result.status, denied(result)], [0, capText(400, 1)])
  const missing = spawnSync("sh", ["-c", commands[0].replace("worker-size-hook.mjs", "no-such-hook.mjs")], { cwd: directory, encoding: "utf8", input })
  same("worker-size-hook: a size hook that cannot start blocks the call", missing.status, 2)
  T("worker-size-hook: a record file name stays inside the git directory", !existsSync(join(directory, "orbit-size.json")))
}

/**
 * A branch that the driver stacked on another branch counts only its own lines. The case runs on a real bare origin the way
 * production does: the parent squash merges and its branch leaves the origin, and the driver's fetches name their refs and never prune.
 */
const stackedCases = () => {
  const { directory, git, write, pre } = worktree("stacked")
  const origin = join(root, "size-hook", "stacked-origin.git")
  const commit = (message) => (git("add", "-A"), git("commit", "-q", "-m", message))
  git("init", "-q", "--bare", origin)
  git("remote", "add", "origin", origin)
  git("push", "-q", "origin", "main:main")
  write("parent.ts", lines(350))
  commit("parent")
  git("push", "-q", "origin", "work:parent")
  git("fetch", "-q", "origin", "parent", "main")
  git("config", "branch.work.orbitBase", "parent")
  write("own.ts", lines(50))
  T("worker-size-hook: a stacked branch counts the lines above its base branch, so a new file is allowed", denied(pre("Write", { file_path: join(directory, "new.ts"), content: "x" })) === null)
  commit("own")
  // The parent squash merges and its branch is deleted, and main takes 450 more lines.
  git("switch", "-q", "main")
  write("parent.ts", lines(350))
  commit("squash of the parent")
  write("later.ts", lines(450))
  commit("later work on main")
  git("push", "-q", "origin", "main:main")
  git("--git-dir", origin, "update-ref", "-d", "refs/heads/parent")
  git("switch", "-q", "work")
  git("fetch", "-q", "origin", "main")
  git("merge", "-q", "--no-edit", "origin/main")
  T("worker-size-hook: a fetch of named refs leaves the ref of a merged parent in the clone", git("rev-parse", "--verify", "--quiet", "refs/remotes/origin/parent").trim() !== "")
  // The driver writes the base of the open pull request at every launch: main after the retarget.
  git("config", "--unset", "branch.work.orbitBase")
  T("worker-size-hook: a retargeted child counts its own lines against main and not the lines that main brought in", denied(pre("Write", { file_path: join(directory, "new.ts"), content: "x" })) === null)
}

export const cases = async () => {
  stackedCases()
  softCases()
  fileCapCases()
  hardCapCases()
  mergeCases()
  postCases()
  testPathCases()
  returnCases()
  generatedCases()
  entryCases()
  settingsCases()
}
