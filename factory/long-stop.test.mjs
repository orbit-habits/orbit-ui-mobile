import assert from "node:assert/strict"
import { execFileSync } from "node:child_process"
import { createHash } from "node:crypto"
import { chmodSync, existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs"
import { tmpdir } from "node:os"
import { join } from "node:path"
import { after, test } from "node:test"

/**
 * A ticket stood still for hours and only a person saw it: a run that waited for one command, a browser tool that was not there,
 * GitHub with no answer, and an agent that left with no result. Each test here makes one of these happen in a whole ticket, from the
 * checkouts to the merge, with a `codex`, a `gh` and an `aws` that are scripts. The factory must end the ticket alone and tell it in its log.
 */
const root = mkdtempSync(join(tmpdir(), "long-stop-"))
const before = { ...process.env }
after(() => {
  process.env = before
  rmSync(root, { recursive: true, force: true })
})
const at = (...parts) => join(root, ...parts)
const program = (name, text) => {
  writeFileSync(at("bin", name), text)
  chmodSync(at("bin", name), 0o755)
}

for (const folder of ["bin", "factory/state", "home/Developer", "settings", "codex"]) mkdirSync(at(folder), { recursive: true })
Object.assign(process.env, {
  HOME: at("home"),
  PATH: `${at("bin")}:${process.env.PATH}`,
  ORBIT_FACTORY_ROOT: at("factory"),
  FACTORY_STATE_ROOT: at("settings"),
  ORBIT_STALL_MINUTES: "0.05",
  ORBIT_RETRY_MS: "50",
  DELIVERY_PHONES: "",
  GIT_CONFIG_GLOBAL: at("home", ".gitconfig"),
})
writeFileSync(at("home", ".gitconfig"), "[user]\n\tname = t\n\temail = t@example.com\n[init]\n\tdefaultBranch = main\n")
for (const name of ["orbit-ui-mobile", "orbit-api", "orbit-landing-page"]) {
  const git = (...args) => execFileSync("git", args, { cwd: at("home", "Developer"), stdio: "ignore" })
  git("init", "-q", "--bare", at(`${name}.git`))
  git("clone", "-q", at(`${name}.git`), name)
  writeFileSync(at("home", "Developer", name, "README.md"), `${name}\n`)
  git("-C", name, "add", "-A")
  git("-C", name, "commit", "-q", "-m", "first")
  git("-C", name, "push", "-q", "origin", "HEAD:main")
}
// The checkouts have no lock file, so their packages are ready.
const key = createHash("sha256").update(process.version).digest("hex").slice(0, 16)
mkdirSync(at("factory", "packages", key), { recursive: true })
writeFileSync(at("factory", "packages", key, "owners.json"), "[]")
program("aws", "#!/bin/sh\nexit 1\n")
// The app of a place and the proof belong to the running factory, so no real one starts here.
program("node", `#!/bin/sh\ncase "$1" in *app.mjs|*proof.mjs) exit 0 ;; esac\nexec "${process.execPath}" "$@"\n`)
program(
  "gh",
  `#!/bin/sh
left=$(cat "${at("down")}" 2>/dev/null || echo 0)
if [ "$left" -gt 0 ]; then
  echo $((left - 1)) > "${at("down")}"
  echo 'Post "https://api.github.com/graphql": dial tcp 192.0.2.1:443: connect: operation timed out' >&2
  exit 1
fi
case "$1 $2" in
  "issue view") echo '{"comments":[]}' ;;
  "issue list"|"pr list") echo '[]' ;;
  "pr create") echo https://github.com/orbit-habits/orbit-ui-mobile/pull/7 ;;
  "api graphql") echo '{"data":{"repository":{"pullRequest":{"state":"MERGED","mergeable":"UNKNOWN","mergeStateStatus":"UNKNOWN","headRefOid":"1","autoMergeRequest":null,"commits":{"nodes":[]}}}}}' ;;
esac
`,
)

const event = (value) => `echo '${JSON.stringify(value)}'`
const command = (type, text, exit) => event({ type: `item.${type}`, item: { id: "i", type: "command_execution", command: text, aggregated_output: exit ? "Error: login-code-field is not visible" : "", exit_code: exit ?? null } })
const result = (value) => `printf '%s' '${JSON.stringify(value)}' > result.json`
const ends = event({ type: "turn.completed" })
const WORKS = [
  "echo changed > ui/change.txt",
  result({ status: "done", title: "A person can do it", summary: "changed", proof: "the flow", risk: "none", flows: [], found: [] }),
  ends,
].join("\n")

/** Delivers one ticket. The first runs of the agent do `first`, one after the other, and each run after them does the work. */
async function deliverWith(number, first) {
  const runs = first.map((text, index) => `${index + 1})\n${text}\n;;`).join("\n")
  program(
    "codex",
    `#!/bin/sh
cat > /dev/null
n=$(($(cat "${at(`runs-${number}`)}" 2>/dev/null || echo 0) + 1))
echo $n > "${at(`runs-${number}`)}"
echo "$*" >> "${at(`calls-${number}`)}"
${event({ type: "thread.started", thread_id: "s" }).replace('"s"', `"s'$n'"`)}
case $n in
${runs}
*)
${WORKS}
;;
esac
`,
  )
  const { deliver, poolOf } = await import("./run.mjs")
  const settings = {
    accounts: [{ name: "codex", engine: "codex", home: at("codex"), agents: 1 }],
    models: { codex: [{ model: "first", effort: "high" }, { model: "stronger", effort: "high" }] },
  }
  const outcome = await deliver({ number, title: "A ticket", body: "Do it", labels: [] }, 8, poolOf(() => settings, () => {}, async () => Promise.reject(new Error("no account"))))
  const log = readFileSync(at("factory", "logs", "factory.log"), "utf8").split("\n").filter((line) => line.includes(`#${number} `) || line.includes("GitHub"))
  assert.equal(outcome, "done")
  assert.equal(existsSync(at("factory", "runs", String(number))), false)
  return { log: log.join("\n"), calls: readFileSync(at(`calls-${number}`), "utf8").trim().split("\n") }
}

test("a missing browser tool does not hold a ticket: the stronger model goes on in the same files", async () => {
  const missing = `${result({ status: "incomplete", summary: "The required isolated Playwright MCP is not available." })}\n${ends}`
  const { log } = await deliverWith(1, [missing, missing])
  assert.match(log, /#1 attempt 1 failed: The required isolated Playwright MCP is not available\. The stronger model goes on/)
  assert.match(log, /#1 merged ui#7/)
})

test("GitHub with no answer makes the ticket wait, and the log tells the cause and the time of the next try", async () => {
  writeFileSync(at("down"), "3")
  const { log } = await deliverWith(2, [])
  assert.equal(log.match(/GitHub does not answer \(.*operation timed out\)\. The next try is at \d{4}-\d\d-\d\d \d\d:\d\d:\d\d/g).length, 3)
  assert.match(log, /#2 merged ui#7/)
})

test("a run with no new tool call stops, and a new session goes on in the same files", async () => {
  const { log, calls } = await deliverWith(3, [`echo half > ui/half.txt\n${command("started", "npx vitest run")}\nsleep 60`])
  assert.match(log, /#3 build stopped: no new tool call for 0\.05 minutes\. It starts in a new session on the stronger model/)
  assert.ok(!calls[1].includes("resume"))
  assert.match(log, /#3 merged ui#7/)
})

test("the same failed check three times stops the run, and a search that finds nothing does not", async () => {
  const circle = [1, 2, 3].map(() => `${command("started", "rg nothing")}\n${command("completed", "rg nothing", 1)}`)
  const check = [1, 2, 3].map(() => `${command("started", "node ui/factory/app.mjs flow android a.yaml")}\n${command("completed", "node ui/factory/app.mjs flow android a.yaml", 1)}`)
  const { log } = await deliverWith(4, [[...circle, ...check, "sleep 60"].join("\n")])
  assert.match(log, /#4 build stopped: the same failure 3 times: Error: login-code-field is not visible\. It starts in a new session/)
  assert.match(log, /#4 merged ui#7/)
})

test("an agent that leaves two times with no result gives its files to the stronger model", async () => {
  const { log } = await deliverWith(5, [ends, ends])
  assert.match(log, /#5 build ended its turn with no result, and it goes on in the same session/)
  assert.match(log, /#5 attempt 1 failed: .*The stronger model goes on in the same files/)
  assert.match(log, /#5 merged ui#7/)
})

test("a saved week that is full does not hold the queue when the account has room now", async () => {
  const { poolOf } = await import("./run.mjs")
  const settings = { accounts: [{ name: "codex-old", engine: "codex", home: at("codex"), agents: 1, dayLine: true }], models: { codex: [{ model: "m" }] } }
  const resetsAt = Date.now() + 6.9 * 86_400_000
  const said = []
  const pool = poolOf(() => settings, (text) => said.push(text), async () => ({ used: 0.02, resetsAt }))
  pool.read(settings.accounts[0], { used: 0.31, resetsAt: resetsAt - 86_400_000 })
  assert.equal((await pool.take()).name, "codex-old")
  assert.match(said.join(), /codex-old live week: 2% used/)
})

test("a flow that ends inside one long command moves the work", async () => {
  const { flowAt } = await import("./run.mjs")
  assert.equal(flowAt(8), 0)
  mkdirSync(at("factory", "state", "slot-8", "flows", "android", "sign-in"), { recursive: true })
  assert.ok(Date.now() - flowAt(8) < 60_000)
})

test("a call that GitHub did not take goes again, and a write that may have arrived does not", async () => {
  const { isAgain } = await import("./shared.mjs")
  assert.equal(isAgain("gh", ["issue", "comment", "1"], "dial tcp 192.0.2.1:443: connect: operation timed out"), true)
  assert.equal(isAgain("gh", ["issue", "comment", "1"], "HTTP 502: Bad Gateway"), false)
  assert.equal(isAgain("gh", ["issue", "view", "1"], "HTTP 502: Bad Gateway"), true)
  assert.equal(isAgain("gh", ["api", "graphql", "-f", "query=query($a:Int!){a}"], "HTTP 504"), true)
  assert.equal(isAgain("gh", ["api", "repos/a/b/issues", "-f", "title=x"], "HTTP 504"), false)
  assert.equal(isAgain("git", ["push"], "remote: Permission denied"), false)
})
