import { execFile, spawnSync } from "node:child_process"
import { appendFileSync, copyFileSync, existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs"
import { homedir, tmpdir } from "node:os"
import { dirname, join } from "node:path"
import { fileURLToPath } from "node:url"
import { promisify } from "node:util"

export const HERE = dirname(fileURLToPath(import.meta.url))
export const ROOT = process.env.ORBIT_FACTORY_ROOT ?? join(homedir(), "Developer", "orbit-factory")
export const TICKETS = "orbit-habits/orbit-tickets"
export const REPOSITORIES = {
  ui: "orbit-habits/orbit-ui-mobile",
  api: "orbit-habits/orbit-api",
  landing: "orbit-habits/orbit-landing-page",
}
export const TEST_PATH = /(^|\/)(__tests__|tests|e2e|\.maestro)\/|\.(test|spec)\./

export function config(root = process.env.FACTORY_STATE_ROOT || join(homedir(), ".factory")) {
  const settings = JSON.parse(readFileSync(join(HERE, "config.json"), "utf8"))
  const { provider } = readJson(join(root, "ai-provider.json"), { provider: "codex" })
  if (provider === "claude") settings.accounts = settings.claudeAccounts
  else if (provider !== "codex") throw new Error("Invalid AI provider")
  else if (readJson(join(root, "codex-budget.json"))?.conserveUntil > Date.now()) settings.models.codex[0].model = settings.economyModel
  return settings
}
export const readJson = (file, missing = null) => (existsSync(file) ? JSON.parse(readFileSync(file, "utf8")) : missing)
export const sleep = (ms) => new Promise((done) => setTimeout(done, ms))
export const exec = promisify(execFile)

/** The words of an error that a lost network gives. The request never arrived, so the same call is safe again. */
export const OFFLINE = /ENOTFOUND|EAI_AGAIN|ENETDOWN|ENETUNREACH|could not resolve host|error connecting to|check your internet|network is unreachable|no route to host/i

/** Returns when the network answers. */
export async function online() {
  for (let told = false; ; told = true) {
    try {
      await fetch("https://github.com", { method: "HEAD", signal: AbortSignal.timeout(10_000) })
      if (told) say("the network is back")
      return
    } catch {
      if (!told) say("the network is gone, so the factory waits")
      await sleep(15_000)
    }
  }
}

/** GitHub refused the call before it did anything, or the call never arrived. Every call is safe again. */
const NOT_DONE = new RegExp(`${OFFLINE.source}|dial tcp|TLS handshake timeout|API rate limit exceeded|secondary rate limit`, "i")
/** The answer got lost, so only a call that reads is safe again. */
const NO_ANSWER = /HTTP 5\d\d|operation timed out|i\/o timeout|connection reset|unexpected EOF|Something went wrong while executing your query/i
const reads = (program, [noun, verb, ...rest]) => {
  if (program !== "gh") return false
  if (noun !== "api") return ["view", "list"].includes(verb)
  return verb === "graphql" ? !rest.some((part) => part.startsWith("query=mutation")) : !rest.some((part) => /^(-X|-f|-F|--method|--field|--raw-field|--input)$/.test(part))
}

export const isAgain = (program, args, text = "") => NOT_DONE.test(text) || (reads(program, args) && NO_ANSWER.test(text))

const RETRY_MS = Number(process.env.ORBIT_RETRY_MS ?? 5000)

/** A call that did not reach GitHub waits for it, longer each time and at most five minutes. The log tells the cause and the time of the next try. */
export async function sh(program, args, options = {}) {
  for (let tries = 0; ; tries += 1) {
    try {
      const { stdout } = await exec(program, args, { encoding: "utf8", maxBuffer: 1 << 28, ...options })
      return stdout.trim()
    } catch (error) {
      if (!isAgain(program, args, error.stderr)) throw error
      const wait = Math.min(RETRY_MS * 2 ** tries, 300_000)
      say(`GitHub does not answer (${error.stderr.trim().split("\n").at(-1).slice(0, 120)}). The next try is at ${brasilia(Date.now() + wait)}`)
      await sleep(wait)
    }
  }
}
export const gh = (args) => sh("gh", args)
export const ghJson = async (args) => JSON.parse((await gh(args)) || "null")
export const git = (cwd, ...args) => sh("git", args, { cwd })

// Only fetch is safe to repeat after a lost response. A write may already have reached GitHub.
export const retryFetch = error => /cannot lock ref|unable to update local ref|\.lock|operation timed out|connection reset|recv failure|unexpected eof|http (?:502|503|504)\b/i.test(error.stderr ?? "")

/** Reads the newest `main`. Two checkouts of one repository share its refs, so a fetch at the same time as another one tries again. */
export async function fetchMain(cwd) {
  for (let tries = 0; ; tries += 1) {
    try {
      return await git(cwd, "fetch", "-q", "origin", "main")
    } catch (error) {
      if (tries === 5 || !retryFetch(error)) throw error
      await sleep(1000 * (1 + Math.random() * 3))
    }
  }
}
export const brasilia = (time) => new Date(time).toLocaleString("sv-SE", { timeZone: "America/Sao_Paulo" })

export function say(text) {
  const line = `${brasilia(Date.now())} ${text}`
  console.log(line)
  mkdirSync(join(ROOT, "logs"), { recursive: true })
  appendFileSync(join(ROOT, "logs", "factory.log"), `${line}\n`)
}

/** Files a Bug ticket once. An open ticket with the same title is the same problem. */
export async function fileBug(title, body, labels = []) {
  const known = await ghJson(["issue", "list", "-R", TICKETS, "--state", "open", "--search", `in:title "${title.replace(/"/g, "")}"`, "--json", "title,url"])
  const same = known.find((ticket) => ticket.title === title)
  if (same) return same.url
  return await gh(["issue", "create", "-R", TICKETS, "--title", title, "--body", body, ...["Bug", ...labels].flatMap((label) => ["--label", label])])
}

/** One name for the exact files of a run folder, committed or not. The same files always give the same name. */
export function filesKey(folder) {
  const draft = mkdtempSync(join(tmpdir(), "orbit-files-"))
  try {
    const trees = Object.keys(REPOSITORIES).map((name) => {
      const cwd = join(folder, name)
      const index = join(draft, name)
      const run = (...args) => {
        const result = spawnSync("git", args, { cwd, encoding: "utf8", env: { ...process.env, GIT_INDEX_FILE: index } })
        if (result.status !== 0) throw new Error(`git ${args.join(" ")}: ${result.stderr}`)
        return result.stdout.trim()
      }
      copyFileSync(join(run("rev-parse", "--path-format=absolute", "--git-dir"), "index"), index)
      run("add", "-A")
      return run("write-tree")
    })
    return trees.join(" ")
  } finally {
    rmSync(draft, { recursive: true, force: true })
  }
}

const passesOf = (folder) => readJson(join(folder, "passes.json"), {})

/** The check and the proof write their pass here, so the factory runs neither again on the same files. */
export function savePass(folder, step) {
  if (existsSync(join(folder, "work.json"))) writeFileSync(join(folder, "passes.json"), JSON.stringify({ ...passesOf(folder), [step]: filesKey(folder) }))
}
export const hasPass = (folder, step) => passesOf(folder)[step] === filesKey(folder)
