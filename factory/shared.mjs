import { execFile, spawnSync } from "node:child_process"
import { appendFileSync, copyFileSync, existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs"
import { createServer } from "node:net"
import { homedir, tmpdir } from "node:os"
import { dirname, join } from "node:path"
import { fileURLToPath } from "node:url"
import { promisify } from "node:util"

export const HERE = dirname(fileURLToPath(import.meta.url))
export const ROOT = process.env.ORBIT_FACTORY_ROOT ?? join(homedir(), "Developer", "orbit-factory")
export const TICKETS = "thomasluizon/orbit-tickets"
export const REPOSITORIES = {
  ui: "orbit-habits/orbit-ui-mobile",
  api: "orbit-habits/orbit-api",
  landing: "orbit-habits/orbit-landing-page",
}
export const TEST_PATH = /(^|\/)(__tests__|tests|e2e|\.maestro)\/|\.(test|spec)\./

export const config = () => JSON.parse(readFileSync(join(HERE, "config.json"), "utf8"))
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

export async function sh(program, args, options = {}) {
  for (let tries = 0; ; tries += 1) {
    try {
      const { stdout } = await exec(program, args, { encoding: "utf8", maxBuffer: 1 << 28, ...options })
      return stdout.trim()
    } catch (error) {
      if (tries === 20 || !OFFLINE.test(error.stderr ?? "")) throw error
      await sleep(5000)
      await online()
    }
  }
}
export const gh = (args) => sh("gh", args)
export const ghJson = async (args) => JSON.parse((await gh(args)) || "null")
export const git = (cwd, ...args) => sh("git", args, { cwd })

/** Reads the newest `main`. Two checkouts of one repository share its refs, so a fetch at the same time as another one tries again. */
export async function fetchMain(cwd) {
  for (let tries = 0; ; tries += 1) {
    try {
      return await git(cwd, "fetch", "-q", "origin", "main")
    } catch (error) {
      if (tries === 5 || !/cannot lock ref|unable to update local ref|\.lock/i.test(error.stderr ?? "")) throw error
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

/** Shows a notice on the Mac of the owner. The text goes in as an argument, so no word of a ticket can run as a script. */
export const notice = (title, text) =>
  exec("osascript", ["-e", "on run argv", "-e", "display notification (item 2 of argv) with title (item 1 of argv)", "-e", "end run", title, text.slice(0, 240)]).catch((error) => say(`no notice on the Mac: ${error.message.slice(0, 120)}`))

/** Files a Bug ticket once. An open ticket with the same title is the same problem. */
export async function fileBug(title, body, labels = []) {
  const known = await ghJson(["issue", "list", "-R", TICKETS, "--state", "open", "--search", `in:title "${title.replace(/"/g, "")}"`, "--json", "title,url"])
  const same = known.find((ticket) => ticket.title === title)
  if (same) return same.url
  return await gh(["issue", "create", "-R", TICKETS, "--title", title, "--body", body, ...["Bug", ...labels].flatMap((label) => ["--label", label])])
}

/** The ports that stand for the places of heavy work on this computer. */
export const HEAVY_PORTS = [5190, 5191]

/** Takes a port and holds it. The system frees the port when the program ends in any way, so a place never stays taken. */
const hold = (port) =>
  new Promise((done, fail) => {
    const server = createServer()
    server.once("error", (error) => (error.code === "EADDRINUSE" ? done(null) : fail(error)))
    server.listen(port, "127.0.0.1", () => done(server))
  })

/** Runs `work` when a place is free. The complete suites of each agent at the same time fill the memory, and then each one takes several times as long. */
export async function inTurn(work, { ports = HEAVY_PORTS, tell = console.log } = {}) {
  for (let told = false; ; told = true) {
    for (const port of ports) {
      const place = await hold(port)
      if (!place) continue
      try {
        return await work()
      } finally {
        await new Promise((done) => place.close(done))
      }
    }
    if (!told) tell("waits for the checks of other agents to end")
    await sleep(1000)
  }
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
