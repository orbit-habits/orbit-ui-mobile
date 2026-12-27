import assert from "node:assert/strict"
import { execFileSync } from "node:child_process"
import { existsSync, mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs"
import { tmpdir } from "node:os"
import { dirname, join } from "node:path"
import { after, test } from "node:test"

// orbit-habits/orbit-tickets#2379: once a day the factory sweeps main of each repository and files one ticket for each one with a hit,
// so a cleanup starts with no order of the owner. The repositories are real git clones with an origin, as the clones of the factory are.
const scratch = mkdtempSync(join(tmpdir(), "daily-sweep-"))
process.env.ORBIT_FACTORY_ROOT = join(scratch, "factory")
const { dailySweep } = await import("./daily-sweep.mjs")
after(() => rmSync(scratch, { recursive: true, force: true }))

// The name is cut in two, so this file holds no retired name of its own.
const RETIRED = "Supa" + "base"
const DAY = 86_400_000
const git = (cwd, ...args) => execFileSync("git", ["-c", "user.name=Orbit", "-c", "user.email=factory@useorbit.org", ...args], { cwd, encoding: "utf8" })

/** The clone of a repository whose main holds these files. */
function clone(name, files) {
  const origin = join(scratch, "origins", name)
  mkdirSync(origin, { recursive: true })
  git(origin, "init", "-q", "--initial-branch=main")
  for (const [path, text] of Object.entries(files)) {
    mkdirSync(dirname(join(origin, path)), { recursive: true })
    writeFileSync(join(origin, path), text)
  }
  git(origin, "add", "-A")
  git(origin, "commit", "-q", "-m", "start")
  const source = join(scratch, "clones", name)
  mkdirSync(dirname(source), { recursive: true })
  git(dirname(source), "clone", "-q", origin, source)
  return source
}

const app = {
  "package.json": JSON.stringify({ name: "fixture", private: true, type: "module", main: "index.mjs" }),
  "index.mjs": 'import { greet } from "./greet.mjs"\nconsole.log(greet("Orbit"))\n',
  "greet.mjs": "export const greet = (name) => `Hello, ${name}`\n",
}
const repositories = [
  { name: "planted", repository: "orbit-habits/planted", source: clone("planted", { ...app, "lonely.mjs": "export const lonely = 1\n", "notes.md": `# Notes\n\nThe rows came from ${RETIRED}.\n` }) },
  { name: "clean", repository: "orbit-habits/clean", source: clone("clean", { ...app, "notes.md": "# Notes\n\nThe rows live in orbit-api.\n" }) },
]

test("the daily sweep files one ticket for the repository with a planted hit and none for the clean one, once a day", async () => {
  const filed = []
  const lines = []
  const run = (now) => dailySweep({
    now,
    root: join(scratch, "factory"),
    repositories,
    install: () => {},
    tell: (line) => lines.push(line),
    file: async (ticket) => {
      filed.push(ticket)
      return `https://github.com/orbit-habits/orbit-tickets/issues/${filed.length}`
    },
  })

  const now = Date.parse("2026-12-27T12:00:00Z")
  const line = await run(now)
  assert.equal(filed.length, 1, line)
  const [ticket] = filed
  assert.equal(ticket.title, "Remove what the daily sweep found on main of orbit-habits/planted")
  assert.match(ticket.body, /`lonely\.mjs:1`/)
  assert.match(ticket.body, new RegExp(`\`notes\\.md:3\` ${RETIRED}`))
  assert.match(ticket.body, /## What `knip --fix` changes\n\n- `lonely\.mjs`/)
  assert.match(ticket.body, /\n\nFiled by: driver$/)
  assert.equal(line, "daily sweep hits: planted 2 (https://github.com/orbit-habits/orbit-tickets/issues/1), clean 0")
  assert.deepEqual(lines, [line])

  // The fix ran on a throwaway checkout: the clone keeps its files and no checkout stays behind.
  assert.ok(existsSync(join(repositories[0].source, "lonely.mjs")))
  assert.ok(!existsSync(join(scratch, "factory", "sweep", "planted")))

  assert.equal(await run(now + DAY - 1), null)
  assert.equal(filed.length, 1)
  await run(now + DAY)
  assert.equal(filed.length, 2)
})
