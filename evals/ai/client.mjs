// One conversation, as the apps hold it: the same client context, the same history, the same stream reader and the same
// approval calls. It uses the shared code of the apps, so a change of a client reaches the evaluation.
import { randomUUID } from "node:crypto"
import { readFileSync } from "node:fs"
import { tsImport } from "tsx/esm/api"
import { createTranslator } from "use-intl/core"
import { ZONE, day } from "./world.mjs"

const shared = (path) => tsImport(`../../packages/shared/src/${path}`, import.meta.url)
const [{ buildChatClientContext }, { buildRecentChatHistory }, { sendChatStreamTurn }, { getChatTurnFailure }, { buildChatFinalMessageFields }, { API }, { renderPendingOperationCard }, { buildPendingOperationCardLabels }, { getAgentOperationCopyKeys }] = await Promise.all(
  ["chat/client-context.ts", "utils/chat-history.ts", "chat/send-stream-turn.ts", "chat/stream-turn.ts", "chat/final-message.ts", "api/endpoints.ts", "chat/pending-operation-card-view.ts", "chat/pending-operation-card.ts", "utils/agent-pending-operation.ts"].map(shared))

export function openConversation({ api, token, language, clock24 }) {
  const messages = [], context = buildChatClientContext({ platform: "web", locale: language, uses24HourClock: clock24, conversationId: randomUUID(), dismissedOfferKeys: [] })
  const headers = { authorization: `Bearer ${token}`, "api-version": "2.0", "X-Orbit-Time-Zone": ZONE }
  const post = async (path, body) => {
    const answer = await fetch(api + path, { method: "POST", headers: { ...headers, "content-type": "application/json" }, body: JSON.stringify(body ?? {}) })
    const text = await answer.text()
    return { ok: answer.ok, status: answer.status, body: text ? JSON.parse(text) : null }
  }

  /** Sends one message. The answer holds what the person sees, the time to the first words and the time to the end. */
  async function say(content) {
    messages.push({ id: randomUUID(), role: "user", content })
    const form = new FormData(), started = Date.now(), frames = [], live = []
    form.append("message", content)
    form.append("history", JSON.stringify(buildRecentChatHistory(messages)))
    form.append("clientContext", JSON.stringify(context))
    let first = null
    const outcome = await sendChatStreamTurn({
      turn: { key: randomUUID(), payload: form }, isCancelled: () => false,
      callbacks: { onDelta: () => { first ??= Date.now() - started }, onPart: (part) => live.push(part), onReset: () => { live.length = 0 }, onStep: () => {} },
      open: async (turn) => {
        const answer = await fetch(api + API.chat.stream, { method: "POST", body: turn.payload, headers: { ...headers, "Idempotency-Key": turn.key, "X-Orbit-Eval-Trace": "1", "X-Orbit-Request-Id": randomUUID() }, signal: AbortSignal.timeout(240_000) })
        if (!answer.ok) { const body = await answer.json().catch(() => null); return { kind: "httpError", status: answer.status, error: body?.error ?? "", code: body?.code ?? body?.errorCode ?? null } }
        const decoder = new TextDecoder()
        return { kind: "stream", chunks: (async function* () { for await (const bytes of answer.body) { const text = decoder.decode(bytes, { stream: true }); frames.push(text); yield text } })() }
      },
    })
    const ms = Date.now() - started
    if (outcome.kind !== "final") {
      const { status, error, code, cause } = getChatTurnFailure(outcome, "The answer ended too soon.")
      return { say: content, ms, first, failure: { status, error: [error, code, cause && JSON.stringify(cause).slice(0, 600)].filter(Boolean).join(" ") } }
    }
    const response = outcome.response, trace = frames.join("").split("\n").findLast((line) => line.startsWith("data:") && line.includes('"evalTrace"'))
    messages.push({ id: randomUUID(), role: "ai", timestamp: new Date(), ...buildChatFinalMessageFields(response, []) })
    return { say: content, language, clock24, ms, first, parts: messages.at(-1).parts, changes: response.pendingOperations ?? [], next: response.followUps ?? [], tools: names(trace), live }
  }

  /** Presses the button that approves one change. */
  async function approve(change) {
    const confirmed = await post(`${API.ai.pendingOperationConfirm(change.id)}?clientContext=${encodeURIComponent(JSON.stringify(context))}`)
    if (!confirmed.ok) return { ok: false, error: JSON.stringify(confirmed.body).slice(0, 400) }
    const saved = await post(API.ai.pendingOperationExecute(change.id), { confirmationToken: confirmed.body.confirmationToken, clientContext: context })
    const operation = saved.body?.operation
    return { ok: saved.ok && operation?.status === "Succeeded", error: saved.ok && operation?.status === "Succeeded" ? null : outcome(operation, saved.body, language), result: operation?.payload ?? null }
  }
  const refuse = async (change) => {
    const answer = await post(API.ai.pendingOperationRevise(change.id), { previewFingerprint: change.previewFingerprint, items: [], clientContext: context })
    return { ok: answer.ok && answer.body?.cancelled === true, error: answer.ok ? null : JSON.stringify(answer.body).slice(0, 400) }
  }
  return { say, approve, refuse }
}

/** The calls of the model and what the app answered. */
function names(line) {
  try { const event = JSON.parse(line.slice(5)); return (event.evalTrace ?? event.response.evalTrace).toolCalls.map((call) => ({ name: call.name, arguments: call.arguments, status: call.status, output: call.result?.payload ? JSON.stringify(call.result.payload) : call.result?.error ?? undefined })) } catch { return [] }
}

const texts = {}
const translator = (language) => createTranslator({ locale: language, messages: (texts[language] ??= JSON.parse(readFileSync(new URL(`../../packages/shared/src/i18n/${language}.json`, import.meta.url), "utf8"))) })
/** The words that the app shows for a change that was not saved. */
function outcome(operation, body, language) {
  if (!operation) return JSON.stringify(body).slice(0, 400)
  const t = translator(language), { titleKey, statusKey } = getAgentOperationCopyKeys(operation)
  return `${t(titleKey)}. ${t(statusKey)} (code ${operation.errorCode ?? operation.policyReason})`
}

/** The card of a waiting change, with the code and the texts of the apps, as plain text. */
const nothing = () => null
function card(operation, { language, clock24 }) {
  const t = translator(language)
  const time = (value) => new Date(`2000-01-01T${value}Z`).toLocaleTimeString(language, { timeZone: "UTC", hour: "numeric", minute: "2-digit", hour12: !clock24 })
  const frame = ({ title, items, confirmNote }) => [`[CARD THAT WAITS FOR APPROVAL: ${title}]`, ...items.map((x) => `${x.groupHeading ? `${x.groupHeading}\n` : ""}${"  ".repeat(x.depth ?? 0)}- ${x.icon ? `${x.icon} ` : ""}${x.label}${x.meta ? `: ${x.meta}` : ""}${x.irreversible ? " (delete)" : ""}`), items.some((x) => x.irreversible) && confirmNote].filter(Boolean).join("\n")
  const render = new Proxy({}, { get: (_, name) => name === "blockFrame" ? frame : name === "notice" ? (text) => text : name === "fragment" ? (...parts) => parts.filter(Boolean).join("\n") : nothing })
  return renderPendingOperationCard({ pendingOperation: operation, onVerifyStepUp: nothing, render, labels: buildPendingOperationCardLabels(operation, t, time, language, day(0)), card: { status: null, busy: false, confirmOpen: false, dismissed: false } })
}
const block = (part) => {
  const b = part.block
  if (part.kind === "habitList") return `[LIST OF ITEMS]\n${b.items.map((x) => `- ${x.emoji ?? ""} ${x.title} (${x.status})`).join("\n")}`
  if (part.kind === "goalList") return `[LIST OF GOALS]\n${b.items.map((x) => `- ${x.title}: ${x.current} of ${x.target} ${x.unit}${x.deadline ? `, until ${x.deadline}` : ""}`).join("\n")}`
  if (part.kind === "chart") return `[CHART ${b.kind}: ${b.title}${b.unit ? ` (${b.unit})` : ""}]\n${b.points.map((x) => `${x.label}: ${x.value}`).join("\n")}`
  if (part.kind === "question") return `[QUESTIONS THAT THE PERSON CAN TAP]\n${b.questions.map((q) => `${q.prompt}\n${(q.options ?? []).map((o) => `  ( ) ${o.label}`).join("\n")}`).join("\n")}`
  return `[CARD ${part.kind}] ${JSON.stringify(b).slice(0, 2500)}`
}
/** What the screen of the person shows after one message. */
export function screen(turn) {
  if (turn.failure) return `(an error: ${turn.failure.error})`
  const changes = turn.changes.map((change) => card(change, turn))
  return [...turn.parts.map((part) => part.type === "text" ? part.text : block(part)), ...changes, ...(turn.next.length ? [`[BUTTONS WITH A NEXT MESSAGE] ${turn.next.map((x) => typeof x === "string" ? x : x.label ?? x.question).join(" | ")}`] : [])].join("\n\n") || "(nothing)"
}
/** The words of one answer, without its blocks. */
export const words = (turn) => (turn.parts ?? []).filter((part) => part.type === "text").map((part) => part.text).join("\n\n").trim()
