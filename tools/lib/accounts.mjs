import { readFileSync } from "node:fs"
import { homedir } from "node:os"
import { join, resolve } from "node:path"

/**
 * The driver account table: the `## Driver accounts` table of the vault note `2 Areas/Current setup.md`.
 * One row is one account with its own runner, worker cap, pace and active window. The module only reads
 * and checks the table. Precedent: Jenkins gives each node its own executor count
 * (https://www.jenkins.io/doc/book/managing/nodes/) and the LiteLLM Router keeps one list of deployments,
 * each with its own limits (https://docs.litellm.ai/docs/routing).
 */

export const ACCOUNT_SECTION = "Driver accounts"
export const ACCOUNT_COLUMNS = ["Name", "Account", "Runner", "Home", "Workers", "Pace", "Model", "From", "Until", "Reviewer"]
export const RUNNERS = ["claude", "codex", "gemini"]

const NAME = /^[a-z0-9]+(-[a-z0-9]+)*$/
const WORKERS = /^\d+$/
const PACE = /^\d+(\.\d+)?$/
const WINDOW = /^(\d{4})-(\d{2})-(\d{2}) (\d{2}):(\d{2})$/
const BRT_OFFSET_HOURS = 3
const MIN_PACE = 0.01
const MAX_PACE = 1

/** The path of the note, under the owner's home. */
export const accountTablePath = (home = homedir()) => join(home, "Developer", "brain", "2 Areas", "Current setup.md")

/** The epoch milliseconds of `YYYY-MM-DD HH:MM` read as BRT (UTC-03:00), or null when the text is no real minute of the calendar. */
export const parseBrt = (text) => {
  const match = WINDOW.exec(text)
  if (match === null) return null
  const [year, month, day, hour, minute] = match.slice(1).map(Number)
  const at = Date.UTC(year, month - 1, day, hour + BRT_OFFSET_HOURS, minute)
  const back = new Date(at - BRT_OFFSET_HOURS * 3_600_000)
  const real = back.getUTCFullYear() === year && back.getUTCMonth() === month - 1 && back.getUTCDate() === day && back.getUTCHours() === hour && back.getUTCMinutes() === minute
  return real ? at : null
}

const isSeparator = (line) => /^\|?\s*:?-+:?\s*(\|\s*:?-+:?\s*)*\|?$/.test(line)

/** The cells of one table line: split on a pipe that no backslash escapes, trimmed, one pair of code ticks removed. */
const cellsOf = (line) => {
  const inner = line.trim().replace(/^\|/, "").replace(/\|$/, "")
  return inner.split(/(?<!\\)\|/).map((cell) => cell.trim().replace(/^`([^`]*)`$/, "$1").replace(/\\\|/g, "|"))
}

/** The table lines of the section: `{ line, text }` for each line from the section heading to the next heading, `null` when the heading is missing. */
const sectionLines = (text) => {
  const lines = text.split(/\r?\n/)
  const start = lines.findIndex((line) => /^##\s+/.test(line) && line.replace(/^##\s+/, "").trim() === ACCOUNT_SECTION)
  if (start < 0) return null
  const rest = lines.slice(start + 1)
  const stop = rest.findIndex((line) => /^#{1,6}\s/.test(line))
  const body = stop < 0 ? rest : rest.slice(0, stop)
  return body.map((value, index) => ({ line: start + 2 + index, text: value })).filter(({ text: value }) => value.trim().startsWith("|"))
}

const expandHome = (value, home) => (value === "~" ? home : value.startsWith("~/") ? join(home, value.slice(2)) : value)

/** The record of one row, or the first rule that it breaks. */
const checkRow = (cells, home) => {
  const [name, account, runner, homeCell, workersCell, paceCell, model, fromCell, untilCell, reviewerCell] = cells
  if (!NAME.test(name)) return { reason: `Name ${JSON.stringify(name)} is not a short kebab-case name` }
  if (account === "") return { reason: "Account is empty" }
  if (!RUNNERS.includes(runner)) return { reason: `Runner ${JSON.stringify(runner)} is not one of ${RUNNERS.join(", ")}` }
  if (homeCell === "") return { reason: "Home is empty" }
  const directory = resolve(expandHome(homeCell, home))
  if (runner === "gemini" && directory !== join(home, ".gemini")) return { reason: `Home ${JSON.stringify(homeCell)} must be ~/.gemini for a gemini row` }
  if (!WORKERS.test(workersCell)) return { reason: `Workers ${JSON.stringify(workersCell)} is not an integer from 0` }
  const pace = paceCell === "off" ? "off" : PACE.test(paceCell) ? Number(paceCell) : Number.NaN
  if (pace !== "off" && !(pace >= MIN_PACE && pace <= MAX_PACE)) return { reason: `Pace ${JSON.stringify(paceCell)} is not a fraction from 0.01 to 1.00 or off` }
  const workers = Number(workersCell)
  if (runner === "gemini" && workers > 0 && model === "") return { reason: "A gemini row with Workers above 0 needs a Model: the code has no default Gemini model" }
  const from = fromCell === "" ? null : parseBrt(fromCell)
  if (fromCell !== "" && from === null) return { reason: `From ${JSON.stringify(fromCell)} is not YYYY-MM-DD HH:MM` }
  const until = untilCell === "" ? null : parseBrt(untilCell)
  if (untilCell !== "" && until === null) return { reason: `Until ${JSON.stringify(untilCell)} is not YYYY-MM-DD HH:MM` }
  if (from !== null && until !== null && from > until) return { reason: "From is after Until" }
  if (!["", "yes", "no"].includes(reviewerCell)) return { reason: `Reviewer ${JSON.stringify(reviewerCell)} is not yes or empty` }
  return { record: { name, account, runner, home: directory, workers, pace, model: model === "" ? null : model, from, until, reviewer: reviewerCell === "yes" } }
}

/** How many rows with all ten cells hold each key. A null key counts for nobody. Every row counts, whether or not it breaks another rule. */
const countKeys = (checked, key) => {
  const count = new Map()
  for (const { cells } of checked) if (cells !== null && key(cells) !== null) count.set(key(cells), (count.get(key(cells)) ?? 0) + 1)
  return count
}

/**
 * Parses the text of the note. Returns `{ status, rows, errors }`.
 * `status` is `ok`, `missing` (no section or no table in it) or `unreadable` (a header that is not the ten columns in order).
 * `rows` holds one record for each good row, in table order. `errors` holds `{ line, name, reason }` for each refused row.
 * A row that breaks a rule stops only that row. A name or a reviewer that two rows claim stops each of those rows.
 */
export const parseAccountTable = (text, { home = homedir() } = {}) => {
  const lines = sectionLines(text)
  if (lines === null) return { status: "missing", rows: [], errors: [{ line: null, name: null, reason: `The note has no "## ${ACCOUNT_SECTION}" section` }] }
  const table = lines.filter(({ text: value }) => !isSeparator(value.trim()))
  if (table.length === 0) return { status: "missing", rows: [], errors: [{ line: null, name: null, reason: `The "## ${ACCOUNT_SECTION}" section has no table` }] }
  const [head, ...body] = table
  const header = cellsOf(head.text)
  if (header.length !== ACCOUNT_COLUMNS.length || header.some((cell, index) => cell.toLowerCase() !== ACCOUNT_COLUMNS[index].toLowerCase())) {
    return { status: "unreadable", rows: [], errors: [{ line: head.line, name: null, reason: `The header is not ${ACCOUNT_COLUMNS.join(" | ")}` }] }
  }
  const checked = body.map(({ line, text: value }) => {
    const cells = cellsOf(value)
    if (cells.length !== ACCOUNT_COLUMNS.length) return { line, cells: null, name: cells[0] || null, reason: `The row has ${cells.length} cells, not ${ACCOUNT_COLUMNS.length}` }
    const result = checkRow(cells, home)
    return result.record ? { line, cells, record: result.record } : { line, cells, name: cells[0] || null, reason: result.reason }
  })
  const names = countKeys(checked, (cells) => cells[0])
  const reviewers = countKeys(checked, (cells) => (cells[9] === "yes" ? "yes" : null))
  const refuse = (entry) => {
    if (!entry.record) return entry
    const { name } = entry.record
    if (names.get(entry.cells[0]) > 1) return { line: entry.line, name, reason: `Name ${name} is used by more than one row` }
    if (reviewers.get(entry.cells[9]) > 1) return { line: entry.line, name, reason: `Reviewer is yes on more than one row (${name})` }
    return entry
  }
  const result = checked.map(refuse)
  return {
    status: "ok",
    rows: result.filter((entry) => entry.record).map((entry) => entry.record),
    errors: result.filter((entry) => !entry.record).map(({ line, name, reason }) => ({ line, name, reason })),
  }
}

/** Reads the note. A file that cannot be read is `missing`, with the cause in the one error. */
export const readAccountTable = ({ file = accountTablePath(), home = homedir() } = {}) => {
  let text
  try {
    text = readFileSync(file, "utf8")
  } catch (error) {
    return { status: "missing", rows: [], errors: [{ line: null, name: null, reason: `The note ${file} cannot be read: ${error.code ?? error.message}` }] }
  }
  return parseAccountTable(text, { home })
}
