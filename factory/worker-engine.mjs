import { mkdirSync, renameSync, writeFileSync } from "node:fs"
import { dirname, join } from "node:path"
import { emitKeypressEvents } from "node:readline"
import { ROOT, config, readJson } from "./shared.mjs"

const FILE = join(ROOT, "state", "worker-engine.json")
const ENGINES = { codex: "Codex", claude: "Claude" }
const locale = process.env.LC_ALL || process.env.LC_MESSAGES || process.env.LANG || ""
const copy = /^pt(?:[_.-]|$)/i.test(locale)
  ? {
      engine: "Motor dos agentes",
      keys: "Use as setas para escolher, Enter para salvar e Esc para cancelar.",
      canceled: "Seleção cancelada.",
      invalid: "Escolha codex ou claude com --engine.",
      invalidFile: "Seleção inválida. Use --engine codex ou --engine claude para corrigir.",
      missing: (engine) => `Nenhuma conta de ${engine} em config.json.`,
    }
  : {
      engine: "Worker engine",
      keys: "Use the arrow keys to choose, Enter to save, and Esc to cancel.",
      canceled: "Selection canceled.",
      invalid: "Choose codex or claude with --engine.",
      invalidFile: "Invalid selection. Use --engine codex or --engine claude to fix it.",
      missing: (engine) => `No ${engine} account in config.json.`,
    }

function workerEngine() {
  let engine
  try {
    engine = readJson(FILE, "codex")
  } catch (error) {
    if (error instanceof SyntaxError) throw new Error(copy.invalidFile, { cause: error })
    throw error
  }
  if (typeof engine !== "string" || !Object.hasOwn(ENGINES, engine)) throw new Error(copy.invalidFile)
  return engine
}

export function workerConfig() {
  const current = config()
  const engine = workerEngine()
  const accounts = current.accounts.filter((account) => account.engine === engine)
  if (accounts.length === 0) throw new Error(copy.missing(ENGINES[engine]))
  return { ...current, accounts }
}

export const workerEngineStatus = (engine = workerEngine()) => `${copy.engine}: ${ENGINES[engine]}`

async function chooseEngine(engine) {
  const { stdin, stdout } = process
  const render = () => {
    if (stdout.isTTY) {
      stdout.cursorTo(0)
      stdout.clearLine(0)
    }
    stdout.write(`${Object.entries(ENGINES).map(([value, label]) => (value === engine ? `[${label}]` : label)).join("   ")}${stdout.isTTY ? "" : "\n"}`)
  }
  console.log(copy.keys)
  render()
  emitKeypressEvents(stdin)
  const raw = stdin.isRaw
  stdin.setRawMode?.(true)
  let keypress
  let end
  try {
    return await new Promise((done) => {
      end = () => done(null)
      keypress = (_, key) => {
        if (key.name === "escape" || (key.ctrl && key.name === "c")) end()
        if (key.name === "return" || key.name === "enter") done(engine)
        if (key.name === "left" || key.name === "right") {
          engine = key.name === "left" ? "codex" : "claude"
          render()
        }
      }
      stdin.on("keypress", keypress)
      stdin.once("end", end)
      stdin.resume()
    })
  } finally {
    stdin.off("keypress", keypress)
    stdin.off("end", end)
    stdin.setRawMode?.(raw)
    stdin.pause()
    if (stdout.isTTY) stdout.write("\n")
  }
}

export async function setWorkerEngine(args) {
  if (args.length > 1 || (args.length === 1 && !Object.hasOwn(ENGINES, args[0]))) throw new Error(copy.invalid)
  const engine = args[0] ?? await chooseEngine(workerEngine())
  if (engine === null) {
    console.log(copy.canceled)
    return
  }
  if (!config().accounts.some((account) => account.engine === engine)) throw new Error(copy.missing(ENGINES[engine]))
  mkdirSync(dirname(FILE), { recursive: true })
  const temporary = `${FILE}.${process.pid}.new`
  writeFileSync(temporary, `${JSON.stringify(engine)}\n`)
  renameSync(temporary, FILE)
  console.log(workerEngineStatus(engine))
}
