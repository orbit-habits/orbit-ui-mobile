/**
 * The driver's way to the owner: the HQ record that Ecliptic reads (`record.mjs` of the brain repository, the writer that the HQ
 * routines use). A notice is a `notice` line of the thread `orbit`. A question is a `request` line, which Ecliptic shows as a
 * decision with buttons. The owner's answer comes back as a `decision` line of the same profile and id. Nothing here talks to Telegram.
 */

import { createHash } from "node:crypto"
import { join } from "node:path"
import { pathToFileURL } from "node:url"

export const HQ_THREAD = "orbit"
const TITLE_WORDS = 8
const LINE_WORDS = 12
const EMOJI_LINES = ["🎯", "💡", "⚠️"]
/** The same marks without the variation selector, so a line that lost it still reads. */
const BARE = (mark) => mark.replace("️", "")

/** The decisions that a question offers. The ids are the ones that `decide.mjs` accepts: 2 to 12 lowercase letters. */
export const QUESTION_OPTIONS = Object.freeze([{ label: "Sim", decision: "yes" }, { label: "Muda", decision: "change" }, { label: "Não", decision: "no" }])
export const STEP_OPTIONS = Object.freeze([{ label: "Feito", decision: "done" }])

/** The first `count` words of a text, on one line. */
export const firstWords = (text, count) => String(text ?? "").split(/\s+/).filter(Boolean).slice(0, count).join(" ")

const wordCount = (text) => String(text ?? "").split(/\s+/).filter(Boolean).length

const hashOf = (text, length) => createHash("sha256").update(text).digest("hex").slice(0, length)

/** The id of a question: the ticket and a hash of its report hash and the time of the report, so a report that comes back is a new decision. */
export const questionId = (ticketNumber, hash, at) => `t${ticketNumber}-${hashOf(`${hash}\n${at}`, 10)}`

const KEY_LINE = /\n?<!-- orbit-drive-key:([0-9a-f]{16}) -->\s*$/
const NEEDS_DECISION = /NEEDS_DECISION:\s*([\s\S]+)$/

/**
 * The report that a `needs-owner` comment holds. `body` is the text after the marker line and `at` the time of the comment.
 * `question` is the free-text question of a worker, or null for a step that needs the owner's hands. `hash` names the report.
 */
export const reportOf = (body, at) => {
  const reason = body.replace(KEY_LINE, "").trim()
  return { reason, question: NEEDS_DECISION.exec(reason)?.[1].trim() ?? null, hash: KEY_LINE.exec(body)?.[1] ?? hashOf(body, 16), at }
}

/**
 * The `notice` line of a text. The title is its first line, cut to 8 words and marked with an ellipsis. A first line that is longer stays whole in `text`.
 */
export const noticeEntry = (text) => {
  const [first, ...rest] = String(text).trim().split("\n")
  const whole = wordCount(first) > TITLE_WORDS
  const title = whole ? `${firstWords(first, TITLE_WORDS)}…` : first
  const body = whole ? text.trim() : rest.join("\n").trim()
  return { kind: "notice", who: "machine", via: "machine", thread: HQ_THREAD, profile: HQ_THREAD, title, ...(body === "" ? {} : { text: body }) }
}

/** The `request` line of a question: a title, 3 emoji lines in `context`, the full text behind the fold in `text`, and the buttons. */
export const questionEntry = ({ id, title, lines, text, options }) => ({
  kind: "request", who: "machine", via: "machine", thread: HQ_THREAD, profile: HQ_THREAD, id, title, context: lines.join("\n"), text, options: options.map((option) => ({ ...option })),
})

/** The `decision` line that closes a question that the owner settled outside Ecliptic, so Ecliptic stops listing it. */
export const closeEntry = ({ id, decision, note }) => ({ kind: "decision", thread: HQ_THREAD, profile: HQ_THREAD, id, decision, note, via: "ecliptic" })

/** The newest decision of the owner for a question id, `{ decision, note }`, or null while the question is open. */
export const answerOf = (entries, id) => {
  const line = entries.findLast((entry) => entry.kind === "decision" && entry.profile === HQ_THREAD && entry.id === id)
  return line === undefined ? null : { decision: String(line.decision ?? ""), note: typeof line.note === "string" && line.note.trim() !== "" ? line.note.trim() : null }
}

/**
 * The title and the 3 lines of a model answer, or null. The answer is the title (up to 8 words, with or without the label
 * `Título:`) and then one line each for 🎯, 💡 and ⚠️ with up to 12 words after the emoji. Any other shape is null, so the frame
 * of the driver goes out.
 */
export const parseQuestion = (answer) => {
  if (typeof answer !== "string") return null
  const lines = answer.split("\n").map((line) => line.trim()).filter(Boolean)
  const title = (lines[0] ?? "").replace(/^T[ií]tulo:\s*/i, "").trim()
  if (title === "" || EMOJI_LINES.some((mark) => title.startsWith(BARE(mark))) || wordCount(title) > TITLE_WORDS || lines.length !== 1 + EMOJI_LINES.length) return null
  const bodies = []
  for (const [index, mark] of EMOJI_LINES.entries()) {
    const line = lines[index + 1]
    if (!line.startsWith(BARE(mark))) return null
    const body = line.slice(BARE(mark).length).replace(/^️/, "").trim()
    if (body === "" || wordCount(body) > LINE_WORDS) return null
    bodies.push(`${mark} ${body}`)
  }
  return { title, lines: bodies }
}

/**
 * The words of a question, in Portuguese. `rewrite` takes the source text and gives the answer of the model. A missing or failed
 * rewrite, or an answer of the wrong shape, gives `frame`: the facts of the driver, cut to the same limits.
 */
export const toQuestion = async (source, { rewrite, frame }) => {
  if (typeof rewrite === "function") {
    try {
      const parsed = parseQuestion(await rewrite(source))
      if (parsed !== null) return parsed
    } catch {
      // The frame of the driver goes out.
    }
  }
  return frame
}

/** The ticket body with `line` added under `## Owner decisions`, which is created at the end when the body has none. */
export const withOwnerDecision = (body, line) => {
  if (body.includes(line)) return body
  const heading = /^## Owner decisions[ \t]*$/m.exec(body)
  if (heading === null) return `${body.trimEnd()}\n\n## Owner decisions\n${line}\n`
  const after = heading.index + heading[0].length
  const next = /^## /m.exec(body.slice(after))
  const end = next === null ? body.length : after + next.index
  return `${body.slice(0, end).trimEnd()}\n${line}\n${end < body.length ? `\n${body.slice(end)}` : ""}`
}

/** The record module of the brain repository, loaded on first use. A failed load is tried again on the next call. */
export const recordSeams = ({ home, load = (file) => import(pathToFileURL(file).href) }) => {
  const file = join(home, "Developer", "brain", "scripts", "automations", "record.mjs")
  let loaded = null
  const module = () => (loaded ??= load(file).catch((error) => { loaded = null; throw error }))
  return { write: async (entry) => (await module()).record(entry), read: async () => (await module()).readRecord() }
}
