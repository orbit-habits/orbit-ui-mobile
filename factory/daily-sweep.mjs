/**
 * Once each day the factory runs `tools/hygiene.mjs` on `main` of each repository, and files one ticket for each repository with
 * a hit, so a cleanup starts with no order of the owner. The ticket lists each hit as path:line, and what `knip --fix` would delete.
 * An open ticket of the same repository takes no second one. The log line of each run holds the hits of each repository, and
 * the target is 0. A failure writes one line to `factory.log` and stops no other work.
 */
import { spawnSync } from "node:child_process"
import { existsSync, mkdirSync, rmSync, writeFileSync } from "node:fs"
import { homedir } from "node:os"
import { basename, dirname, join } from "node:path"
import { hygiene, unusedHits } from "../tools/hygiene.mjs"
import { REPOSITORIES, ROOT, TICKETS, fetchMain, gh, ghJson, git, readJson, say } from "./shared.mjs"

const DAY = 86_400_000
/** GitHub refuses a body over 65536 characters. */
const BODY_LIMIT = 60_000

const stateOf = (root) => join(root, "state", "daily-sweep.json")
export const titleOf = (repository) => `Remove what the daily sweep found on main of ${repository}`

/** True when a day passed since the last run began. */
export const sweepDue = (now, last) => now - (last?.at ?? 0) >= DAY

/** The clones of the factory, the ones that `run.mjs` makes the checkouts of a ticket from. */
const clones = () => Object.entries(REPOSITORIES).map(([name, repository]) => ({ name, repository, source: join(homedir(), "Developer", basename(repository)) }))

/** The packages of a JavaScript repository, so Knip reads its configs. The scripts of the packages stay off: the sweep only reads. */
function installPackages(dir) {
  if (!existsSync(join(dir, "package-lock.json"))) return
  const result = spawnSync("npm", ["ci", "--ignore-scripts", "--prefer-offline", "--no-audit", "--fund=false"], { cwd: dir, encoding: "utf8", maxBuffer: 1 << 28 })
  if (result.status !== 0) throw new Error(`npm ci failed: ${(result.stderr || result.stdout).trim().slice(-500)}`)
}

/** Files one ticket, or gives the open ticket with the same title. */
async function fileTicket({ title, body, labels }) {
  const open = await ghJson(["issue", "list", "-R", TICKETS, "--state", "open", "--search", `in:title "${title.replace(/"/g, "")}"`, "--json", "title,url"])
  const same = open.find((ticket) => ticket.title === title)
  if (same) return same.url
  return await gh(["issue", "create", "-R", TICKETS, "--title", title, "--body", body, ...labels.flatMap((label) => ["--label", label])])
}

/** The body of the ticket of one repository: each hit as path:line, by check, and the files that `knip --fix` changes. */
export function bodyOf({ repository, commit, hits, fixed }) {
  const lines = [`The daily sweep of the factory ran \`node tools/hygiene.mjs\` on \`main\` of ${repository} at ${commit.slice(0, 12)}.`, ""]
  const checks = [...new Set(hits.map(({ check }) => check))]
  for (const check of checks) {
    lines.push(`## ${check[0].toUpperCase()}${check.slice(1)}`, "")
    for (const hit of hits.filter((item) => item.check === check)) lines.push(`- \`${hit.path}:${hit.line}\`${hit.detail ? ` ${hit.detail}` : ""}`)
    lines.push("")
  }
  if (fixed.length > 0) lines.push("## What `knip --fix` changes", "", ...fixed.map((file) => `- \`${file}\``), "")
  lines.push(
    "Delete what nothing reads, move a copied block into one shared place, and write the current name. A hit that has to stay gets its reason in `knip.jsonc`, `.jscpd.json` or `tools/retired-names.json` of orbit-ui-mobile. The pull request ends when `node tools/hygiene.mjs` prints no hit for this repository.",
  )
  let body = lines.join("\n")
  if (body.length > BODY_LIMIT) {
    const kept = body.slice(0, BODY_LIMIT).split("\n").slice(0, -1)
    body = `${kept.join("\n")}\n\n${hits.length} hits in all: run \`node tools/hygiene.mjs\` for the rest.`
  }
  return `${body}\n\nFiled by: driver`
}

/** The sweep of one repository on a throwaway checkout of its newest `main`. */
export async function sweepRepository({ name, repository, source }, { root = ROOT, install = installPackages, names } = {}) {
  const dir = join(root, "sweep", name)
  await fetchMain(source)
  rmSync(dir, { recursive: true, force: true })
  await git(source, "worktree", "prune")
  mkdirSync(dirname(dir), { recursive: true })
  await git(source, "worktree", "add", "-q", "--detach", dir, "origin/main")
  try {
    const commit = await git(dir, "rev-parse", "HEAD")
    install(dir)
    const hits = hygiene(dir, names ? { names } : {})
    let fixed = []
    if (existsSync(join(dir, "package.json")) && hits.some(({ check }) => check.startsWith("unused"))) {
      unusedHits(dir, { fix: true })
      fixed = (await git(dir, "diff", "--name-only", "HEAD")).split("\n").filter(Boolean)
    }
    return { name, repository, commit, hits, fixed }
  } finally {
    await git(source, "worktree", "remove", "--force", dir).catch(() => rmSync(dir, { recursive: true, force: true }))
  }
}

/** The labels that route a ticket to its repository, as `run.mjs` reads them. */
const labelsOf = (name) => (REPOSITORIES[name] ? [`repo:${name}`] : [])

/**
 * The daily step of the factory: it runs when a day passed since the last run, files one ticket for each repository with a hit,
 * and writes one line with the hits of each repository. It never throws, so the loop of the factory goes on.
 */
export async function dailySweep({ now = Date.now(), root = ROOT, tell = say, repositories = clones(), file = fileTicket, ...options } = {}) {
  try {
    if (!sweepDue(now, readJson(stateOf(root)))) return null
    mkdirSync(dirname(stateOf(root)), { recursive: true })
    writeFileSync(stateOf(root), JSON.stringify({ at: now }))
    const parts = []
    for (const target of repositories) {
      try {
        const result = await sweepRepository(target, { root, ...options })
        if (result.hits.length === 0) {
          parts.push(`${target.name} 0`)
          continue
        }
        const url = await file({ title: titleOf(target.repository), body: bodyOf(result), labels: labelsOf(target.name) })
        parts.push(`${target.name} ${result.hits.length} (${url})`)
      } catch (error) {
        parts.push(`${target.name} stopped: ${error.message.split("\n")[0].slice(0, 300)}`)
      }
    }
    const line = `daily sweep hits: ${parts.join(", ")}`
    tell(line)
    return line
  } catch (error) {
    const line = `daily sweep stopped: ${error.message.split("\n")[0].slice(0, 300)}`
    tell(line)
    return line
  }
}
