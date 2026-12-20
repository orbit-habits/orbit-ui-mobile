import { execFile } from "node:child_process"
import { appendFileSync, existsSync, mkdirSync, readFileSync } from "node:fs"
import { homedir } from "node:os"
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

export async function sh(program, args, options = {}) {
  const { stdout } = await exec(program, args, { encoding: "utf8", maxBuffer: 1 << 28, ...options })
  return stdout.trim()
}
export const gh = (args) => sh("gh", args)
export const ghJson = async (args) => JSON.parse((await gh(args)) || "null")
export const git = (cwd, ...args) => sh("git", args, { cwd })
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
