/**
 * The driver's way to the owner: the HQ record that Ecliptic reads (`record.mjs` of the brain repository, the writer that the HQ
 * routines use). A notice is a `notice` line of the thread `orbit`. A question is a `request` line, which Ecliptic shows as a
 * decision with buttons. The owner's answer comes back as a `decision` line of the same profile and id. Nothing here talks to Telegram.
 */

import { createHash } from "node:crypto"
import { join } from "node:path"
import { pathToFileURL } from "node:url"

export const HQ_THREAD = "orbit"
export const QUESTIONS_ROUTINE = "com.thomas.orbit-questions"
const TITLE_WORDS = 8
const LINE_WORDS = 12
const EMOJI_LINES = ["🎯", "💡", "⚠️"]
/** The same marks without the variation selector, so a line that lost it still reads. */
const BARE = (mark) => mark.replace("️", "")

/** The decisions that a question offers. The ids are the ones that `decide.mjs` accepts: 2 to 12 lowercase letters. */
export const QUESTION_OPTIONS = Object.freeze([{ label: "Sim", decision: "yes" }, { label: "Muda", decision: "change" }, { label: "Não", decision: "no" }])
export const LOCK_OPTIONS = Object.freeze([{ label: "Sim", decision: "yes" }, { label: "Não", decision: "no" }])
export const STEP_OPTIONS = Object.freeze([{ label: "Feito", decision: "done" }])

/** The first `count` words of a text, on one line. */
export const firstWords = (text, count) => String(text ?? "").split(/\s+/).filter(Boolean).slice(0, count).join(" ")

const wordCount = (text) => String(text ?? "").split(/\s+/).filter(Boolean).length

const hashOf = (text, length) => createHash("sha256").update(text).digest("hex").slice(0, length)

/** The id of a question: the ticket and a hash of its report hash and the time of the report, so a report that comes back is a new decision. */
export const questionId = (ticketNumber, hash, at) => `t${ticketNumber}-${hashOf(`${hash}\n${at}`, 10)}`

const KEY_LINE = /\n?<!-- orbit-drive-key:([0-9a-f]{16}) -->\s*$/
const NEEDS_DECISION = /NEEDS_DECISION:\s*([\s\S]+)$/
const LOCK_HEAD = /^([a-z]+)#(\d+) cannot merge: it changes (.+)\.$/s
const LOCK_CLAUSE = /^(.+?)\s*\(needs the `([a-z:-]+)` label[^)]*\)$/s

/**
 * The pull request, labels and locked paths that a lock `needs-owner` reason names, or null for any other report.
 * Only a missing-label clause (`needs the \`<label>\` label`) is a lock question; an unnamed-path clause stays a step.
 */
export const lockOf = (reason) => {
  const head = LOCK_HEAD.exec(String(reason ?? "").replace(KEY_LINE, "").trim())
  if (head === null) return null
  const [, repoKey, number, detail] = head
  const clauses = detail.split("; ").map((part) => LOCK_CLAUSE.exec(part)).filter(Boolean)
  if (clauses.length === 0) return null
  const labels = [...new Set(clauses.map((match) => match[2]))]
  const paths = clauses.map((match) => match[1].trim())
  return { repoKey, pull: Number(number), item: `${repoKey}#${number}`, labels, paths }
}

const LOCK_QUESTION = /^Add the (`[a-z:-]+`(?: and `[a-z:-]+`)*) (label|labels) to open ([a-z]+)#(\d+) \(([^\n]*\S[^\n]*)\)\?$/

const lockQuestion = ({ item, labels, paths }) => {
  const names = labels.map((label) => `\`${label}\``).join(" and ")
  return `Add the ${names} ${labels.length === 1 ? "label" : "labels"} to open ${item} (${paths.join(", ")})?`
}

/** The repository, pull request, labels and paths text of a `lockQuestion` string, or null for any other question. */
export const parseLockQuestion = (question) => {
  const match = LOCK_QUESTION.exec(String(question ?? "").trim())
  if (match === null) return null
  const [, rawNames, noun, repoKey, number, pathsText] = match
  const labels = rawNames.split(" and ").map((name) => name.slice(1, -1))
  if ((labels.length === 1 ? "label" : "labels") !== noun) return null
  return { repoKey, pull: Number(number), item: `${repoKey}#${number}`, labels: [...new Set(labels)], pathsText }
}

/** The Ecliptic buttons of a report: `Sim` and `Não` for a lock report, `Feito` for a hands-on step, else `Sim`, `Muda` and `Não`. */
export const optionsOf = (report) => (report.lock ? LOCK_OPTIONS : report.question === null ? STEP_OPTIONS : QUESTION_OPTIONS)

/**
 * The report that a `needs-owner` or `owner-question` comment holds. `body` is the text after the marker line and `at` the time of
 * the comment. `question` is the free-text question of a worker, `/questions` or a lock report, or null for a step that needs the owner's hands.
 */
export const reportOf = (body, at, kind = "needs-owner") => {
  const reason = body.replace(KEY_LINE, "").trim()
  const lock = kind === "needs-owner" && !NEEDS_DECISION.test(reason) ? lockOf(reason) : null
  const question = kind === "owner-question"
    ? (reason || null)
    : (NEEDS_DECISION.exec(reason)?.[1].trim() ?? (lock === null ? null : lockQuestion(lock)))
  return { reason, question, lock, hash: KEY_LINE.exec(body)?.[1] ?? hashOf(body, 16), at }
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

const cleanLine = (text) => String(text ?? "").replace(/^<!--[\s\S]*?-->\s*/, "").replace(/\s+/g, " ").trim()

/** Reads the session, cost, final text and API error state from the stream-json log of a `/questions` run. */
export const parseQuestionsLog = (logText) => {
  let session = null
  let costUsd = null
  let text = ""
  let isError = false
  let apiError = null
  let hasResult = false
  for (const raw of String(logText ?? "").split("\n")) {
    const line = raw.trim()
    if (!line.startsWith("{")) continue
    let event
    try { event = JSON.parse(line) } catch { continue }
    if (typeof event.session_id === "string" && event.session_id !== "") session = event.session_id
    if (event.is_api_error_message === true && typeof event.api_error === "string") apiError = event.api_error
    if (event.type !== "result") continue
    hasResult = true
    isError = event.is_error === true
    if (typeof event.api_error === "string" && event.api_error !== "") apiError = event.api_error
    if (typeof event.total_cost_usd === "number" && Number.isFinite(event.total_cost_usd)) costUsd = event.total_cost_usd
    if (typeof event.result === "string") text = event.result.trim()
  }
  return { session, costUsd, text, isError, apiError, hasResult }
}

const REPORT_SECTION = /^(?:#+\s*|\*\*)(Answered\s*\/\s*decided|Queued for the owner|Asked[^*\n]*|Changes in this run)/i
const TAGGED_BULLET = /^[-*]\s+\*\*([^*]+?),\s*(answered|decided|queued for (?:the owner|you)|asked)\.?[*]*\s*(.*)$/i
const PLAIN_BULLET = /^[-*]\s+(.+)$/
const ITEM_NUMBER = /(?:ticket\x23|\x23)(\d+)\b/i

const reportBulletsOf = (text) => {
  const items = []
  let section = null
  for (const raw of String(text ?? "").split("\n")) {
    const line = raw.trim()
    const heading = REPORT_SECTION.exec(line)
    if (heading !== null) {
      section = /queued|asked/i.test(heading[1]) ? "waiting" : /answered/i.test(heading[1]) ? "answered" : "tagged"
      continue
    }
    if (/^(?:#+\s+|\*\*[A-Z])/.test(line)) { section = null; continue }
    const tagged = TAGGED_BULLET.exec(line)
    if (tagged !== null) {
      const bucket = /queued|asked/i.test(tagged[2]) ? "waiting" : "answered"
      const number = Number(ITEM_NUMBER.exec(tagged[1])?.[1] ?? 0) || null
      items.push({ bucket, number, title: cleanLine(tagged[1]), detail: cleanLine(tagged[3]) })
      continue
    }
    if (section === "answered" || section === "waiting") {
      const bullet = PLAIN_BULLET.exec(line)
      if (bullet === null) continue
      const body = cleanLine(bullet[1].replace(/\*\*/g, ""))
      const number = Number(ITEM_NUMBER.exec(body)?.[1] ?? 0) || null
      const [head, ...rest] = body.split(/:\s+/)
      items.push({ bucket: section, number, title: head, detail: rest.join(": ") })
    }
  }
  return items
}

/**
 * Builds the `questions.json` end record and the Rotinas `runResult` payload from the log, exit state and ticket diff of a
 * `/questions` run: what it answered, what it sent to the owner, and what failed.
 */
export const questionsRunSummary = ({ startedAt, endedAt, exit = null, logText = "", before = [], after = null, owner = null, linkOf = () => null }) => {
  const log = parseQuestionsLog(logText)
  const session = exit?.sessionId ?? log.session ?? null
  const costUsd = log.costUsd
  const error = exit?.killReason
    ? String(exit.killReason)
    : exit?.spawnError
      ? String(exit.spawnError)
      : exit?.signal
        ? `signal ${exit.signal}`
        : exit?.result?.refusedStart
          ? (exit.result.error || "a hook refused the start")
          : log.isError
        ? (log.text || log.apiError || "API error")
        : exit?.result?.usageLimitReached
          ? (exit.result.error || log.text || "usage limit reached")
          : exit?.result?.authenticationFailed
            ? (exit.result.error || log.text || "authentication failed")
            : exit?.result?.error
              ? String(exit.result.error)
              : exit !== null && exit.exitCode !== 0 && exit.exitCode !== null
                ? `exit ${exit.exitCode}`
                : exit === null && !log.hasResult
                  ? "ended without a result record"
                  : null
  const answered = []
  const sentToOwner = []
  const did = []
  const seen = new Set()
  const addDid = (bucket, number, title, detail) => {
    const label = title.slice(0, 140)
    if (bucket === "answered") answered.push(label)
    else sentToOwner.push(label)
    const link = number === null ? null : linkOf(number)
    did.push({ kind: bucket, title: label, ...(detail ? { detail: detail.slice(0, 300) } : {}), status: bucket === "answered" ? "ok" : "wait", ...(link ? { link } : {}) })
  }
  if (error === null && Array.isArray(after)) {
    for (const item of before) {
      const current = after.find((entry) => entry.number === item.number)
      const comments = current?.comments ?? []
      const answers = comments.filter((entry) => entry.kind === "owner-answer" && (owner === null || entry.author === owner))
      const answerAt = Math.max(0, ...answers.map((entry) => Date.parse(entry.createdAt)).filter(Number.isFinite))
      const questions = comments.filter((entry) => entry.kind === "owner-question")
      const questionAt = Math.max(0, ...questions.map((entry) => Date.parse(entry.createdAt)).filter(Number.isFinite))
      const label = `ticket#${item.number}: ${item.title}`
      if (!current || !current.labels?.includes("needs:owner") || answerAt > (item.answerAt ?? 0)) {
        seen.add(item.number)
        addDid("answered", item.number, label, cleanLine(answers.at(-1)?.body ?? ""))
      } else if (questionAt > (item.questionAt ?? 0)) {
        seen.add(item.number)
        addDid("waiting", item.number, label, cleanLine(questions.at(-1)?.body ?? ""))
      }
    }
  }
  if (error === null && log.text !== "") {
    for (const entry of reportBulletsOf(log.text)) {
      if (entry.number !== null && seen.has(entry.number)) continue
      if (entry.number !== null) seen.add(entry.number)
      addDid(entry.bucket, entry.number, entry.title, entry.detail)
    }
  }
  const failed = error === null ? [] : [error]
  if (error !== null) did.push({ kind: "other", title: firstWords(error, 16) || "Questions run failed", detail: error.slice(0, 300), status: "problem" })
  const outcome = error !== null ? "error" : did.length > 0 || log.text !== "" ? "sent" : "nothing"
  const fallback = [answered.length > 0 ? `Answered: ${answered.join("; ")}` : "", sentToOwner.length > 0 ? `Sent to owner: ${sentToOwner.join("; ")}` : "", error !== null ? `Failed: ${error}` : ""].filter(Boolean).join("\n")
  const text = log.text || fallback
  return {
    state: { startedAt, endedAt, exitCode: exit?.exitCode ?? (log.hasResult ? 0 : null), outcome, error, session, costUsd, answered, sentToOwner, failed },
    runResult: { routine: QUESTIONS_ROUTINE, startedAt, at: endedAt, session, costUsd, outcome, text, did },
  }
}

/** The record and run-result modules of the brain repository, loaded on first use. A failed load is tried again on the next call. */
export const recordSeams = ({ home, load = (file) => import(pathToFileURL(file).href) }) => {
  const file = join(home, "Developer", "brain", "scripts", "automations", "record.mjs")
  const resultFile = join(home, "Developer", "brain", "scripts", "automations", "run-result.mjs")
  let loaded = null
  let loadedResult = null
  const module = () => (loaded ??= load(file).catch((error) => { loaded = null; throw error }))
  const resultModule = () => (loadedResult ??= load(resultFile).catch((error) => { loadedResult = null; throw error }))
  return {
    write: async (entry) => (await module()).record(entry),
    read: async () => (await module()).readRecord(),
    writeRunResult: async (entry) => (await resultModule()).writeResult({ routine: QUESTIONS_ROUTINE, ...entry }),
  }
}
