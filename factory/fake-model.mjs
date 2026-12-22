#!/usr/bin/env node
/**
 * The model of a local API. The factory API has no AI key, so a flow that opens a chat preview needs an answer that
 * does not change. This server speaks the part of the OpenAI Responses API that Orbit calls, and it knows one request:
 * "Change <habit> to <weekdays> with the description <text>" or "Change <habit> to <weekdays> at <HH:mm> until <date>" proposes an update_habit call, as the model does: daily with weekdays is Day, 1. Anything else gets one
 * short text answer, "Rename a habit that is gone" proposes a change on a habit that the account does not hold, which the server refuses (the failed turn of the failed turn record), "Ask me a choice" and "Ask me a form" make an ask call (the choice card and the question card of the chat), and "Plan my week" gets a provider error, the failed turn of chat-failed-turn.spec.ts. Orbit code runs as in production: tools, previews and the database are real.
 * With ORBIT_AI_KEY set, the factory does not start it and the API talks to the real provider.
 */
import { createServer } from "node:http"
import { fileURLToPath } from "node:url"

const WEEKDAYS = ["Monday", "Tuesday", "Wednesday", "Thursday", "Friday", "Saturday", "Sunday"]
const usage = { input_tokens: 1, output_tokens: 1, total_tokens: 2, input_tokens_details: { cached_tokens: 0 }, output_tokens_details: { reasoning_tokens: 0 } }

const textOf = (message) => (typeof message.content === "string" ? message.content : (message.content ?? []).map((part) => part.text ?? "").join(""))

/** The update_habit call for "Change Walk to Tuesdays and Thursdays with the description Around the park", "... at 09:00 until 2027-01-31" or only "Change Walk to Tuesdays and Thursdays" (days alone, no frequency) or "Rename Walk to Morning walk", or null. */
export function proposal(input) {
  const messages = input.filter((item) => item.type === "message")
  const user = messages.findLast((item) => item.role === "user")
  const renamed = /^Rename (.+?) to (.+?)\.?$/.exec(user ? textOf(user).trim() : "")
  const asked = /^Change (.+?) to (.+?)(?: with the description (.+)| at (\d{2}:\d{2}) until (\d{4}-\d{2}-\d{2}))?$/.exec(user ? textOf(user).trim() : "")
  if ((!asked && !renamed) || input.some((item) => item.type === "function_call_output")) return null
  const [, title, when, description, dueTime, endDate] = renamed ? [null, renamed[1], ""] : asked
  const days = WEEKDAYS.filter((day) => when.includes(day))
  const index = messages.filter((item) => item.role === "system").map(textOf).join("\n")
  const habit = new RegExp(`- "${title.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")}" \\| (\\S+)`).exec(index)
  if (habit && renamed) return { habit_id: habit[1], title: renamed[2] }
  if (!habit || days.length === 0) return null
  if (!description && !dueTime) return { habit_id: habit[1], days }
  const change = description ? { description: description.replace(/\.$/, "") } : { due_time: dueTime, end_date: endDate }
  return { habit_id: habit[1], frequency_unit: "Day", frequency_quantity: 1, is_flexible: false, days, ...change }
}

/** A composition client asks for a tool-free reply as {"aiMessage", "kind":"answer"}, and a plain text is no answer for it. */
const asksForJsonAnswer = (request) => JSON.stringify(request).includes("kind=answer")

/** The JSON object of a request with text.format json_object: the daily summary gets its sentence and the id of the next step from the fact sheet, a schedule read for "Musculacao" proposes fixed weekdays and 07:30, and any other client gets an empty object. */
export function jsonAnswer(request) {
  const user = (request.input ?? []).filter((item) => item.type === "message").findLast((item) => item.role === "user")
  const prompt = user ? textOf(user).trim() : ""
  if (/^A user is creating a habit titled "Muscula(?:cao|ção)"\.\n[\s\S]*\bInfer the most sensible (?:schedule|setup)\b/.test(prompt)) {
    return { emoji: "💪", frequencyUnit: "Day", frequencyQuantity: 1, days: ["Monday", "Wednesday", "Friday"], dueTime: "07:30" }
  }
  const facts = /^Daily facts \(JSON\):\n([\s\S]*)$/.exec(prompt)
  if (!facts) return {}
  let sheet
  try {
    sheet = JSON.parse(facts[1])
  } catch {
    return {}
  }
  const portuguese = sheet.profileLanguage === "Brazilian Portuguese"
  const step = sheet.nextStep
  const summary = step
    ? portuguese ? `Quando estiver pronto, o próximo passo é ${step.title}.` : `When you are ready, your next step is ${step.title}.`
    : portuguese ? "Por hoje, não há mais nada na sua lista." : "There is nothing left on your list for today."
  return { summary, nextStepHabitId: step?.id ?? null }
}

/** True when the last user message holds "Plan my week", also as the question of a card that it answers: the flows of a failed turn need a provider that is down. */
export function failsTurn(input) {
  const user = input.filter((item) => item.type === "message").findLast((item) => item.role === "user")
  return /Plan my week/i.test(user ? textOf(user) : "")
}

/** The unknown habit that "Rename a habit that is gone" names. The server refuses a change on a record that the account does not hold. */
const GONE_HABIT = "00000000-0000-4000-8000-000000000bad"

/** The bulk_update_habits call of a change list that names no stored habit, for "Rename a habit that is gone", or null. */
export function refusal(input) {
  const user = input.filter((item) => item.type === "message").findLast((item) => item.role === "user")
  const asked = /^Rename a habit that is gone$/i.test(user ? textOf(user).trim().replace(/\.$/, "") : "")
  return asked ? { filter: { habit_ids: [GONE_HABIT] }, updates: { title: "Run" } } : null
}

const ASKS = {
  "ask me a choice": { form: "choice", missing_input: "preference", question: "What do you want to build?", options: [{ id: "routine", label: "Routine" }, { id: "goal", label: "Goal" }], allowFreeText: false },
  "ask me a form": {
    form: "question", missing_input: "habit_setup", title: "Your habit",
    questions: [
      { id: "kind", type: "singleChoice", prompt: "What do you want to build?", options: [{ id: "routine", label: "Routine" }, { id: "goal", label: "Goal" }] },
      { id: "reminder", type: "yesNo", prompt: "Do you want a reminder?" },
    ],
  },
}

/** The ask call for "Ask me a choice" or "Ask me a form", or null. */
export function asking(input) {
  const user = input.filter((item) => item.type === "message").findLast((item) => item.role === "user")
  const form = ASKS[(user ? textOf(user) : "").trim().toLowerCase().replace(/\.$/, "")]
  return form && !input.some((item) => item.type === "function_call_output") ? { input: form } : null
}

/** Every required field of the tool, null unless the proposal sets it. */
function callArguments(tool, set) {
  const values = Object.fromEntries(tool.parameters.required.map((name) => [name, null]))
  return { ...values, request_actions: ["edit"], orbit_write_complete: true, ...set }
}

const event = (name, data) => `event: ${name}\ndata: ${JSON.stringify({ type: name, ...data })}\n\n`

function answer(request) {
  const set = proposal(request.input ?? [])
  const tool = set && (request.tools ?? []).find((candidate) => candidate.name === "update_habit")
  const ask = !set && (request.tools ?? []).some((candidate) => candidate.name === "ask") ? asking(request.input ?? []) : null
  const refused = !set && !ask && (request.tools ?? []).find((candidate) => candidate.name === "bulk_update_habits") && refusal(request.input ?? [])
  const id = `resp_${Date.now()}`
  const text = "Tell me what to change."
  const json = request.text?.format?.type === "json_object" ? JSON.stringify(jsonAnswer(request)) : null
  const item = refused
    ? { type: "function_call", id: "fc_1", call_id: "call_1", name: "bulk_update_habits", arguments: JSON.stringify(callArguments(request.tools.find((candidate) => candidate.name === "bulk_update_habits"), refused)), status: "completed" }
    : ask
    ? { type: "function_call", id: "fc_1", call_id: "call_1", name: "ask", arguments: JSON.stringify(ask), status: "completed" }
    : tool
    ? { type: "function_call", id: "fc_1", call_id: "call_1", name: "update_habit", arguments: JSON.stringify(callArguments(tool, set)), status: "completed" }
    : { type: "message", id: "msg_1", role: "assistant", status: "completed", content: [{ type: "output_text", text: json ?? (asksForJsonAnswer(request) ? JSON.stringify({ aiMessage: text, kind: "answer" }) : text), annotations: [] }] }
  const response = { id, object: "response", created_at: 0, status: "completed", model: request.model, output: [item], usage, parallel_tool_calls: true, tools: [], tool_choice: "auto" }
  return { item, response }
}

function stream({ item, response }) {
  const pending = { ...item, status: "in_progress", ...(item.type === "function_call" ? { arguments: "" } : { content: [] }) }
  let sequence = 0
  const send = (name, data) => event(name, { sequence_number: sequence++, ...data })
  const body = [send("response.created", { response: { ...response, status: "in_progress", output: [] } }), send("response.output_item.added", { output_index: 0, item: pending })]
  if (item.type === "function_call") {
    body.push(send("response.function_call_arguments.delta", { item_id: item.id, output_index: 0, delta: item.arguments }))
    body.push(send("response.function_call_arguments.done", { item_id: item.id, output_index: 0, arguments: item.arguments }))
  } else {
    const part = item.content[0]
    body.push(send("response.content_part.added", { item_id: item.id, output_index: 0, content_index: 0, part: { ...part, text: "" } }))
    body.push(send("response.output_text.delta", { item_id: item.id, output_index: 0, content_index: 0, delta: part.text }))
    body.push(send("response.output_text.done", { item_id: item.id, output_index: 0, content_index: 0, text: part.text }))
    body.push(send("response.content_part.done", { item_id: item.id, output_index: 0, content_index: 0, part }))
  }
  body.push(send("response.output_item.done", { output_index: 0, item }), send("response.completed", { response }))
  return body.join("")
}

export function serve(port) {
  return createServer((req, res) => {
    let raw = ""
    req.on("data", (chunk) => (raw += chunk))
    req.on("end", () => {
      const json = (value) => res.writeHead(200, { "content-type": "application/json" }).end(JSON.stringify(value))
      if (req.url?.includes("/moderations")) return json({ id: "modr", model: "omni-moderation-latest", results: [{ flagged: false, categories: {}, category_scores: {} }] })
      if (!req.url?.includes("/responses")) return res.writeHead(404).end()
      const request = JSON.parse(raw || "{}")
      if (failsTurn(request.input ?? [])) return res.writeHead(500, { "content-type": "application/json" }).end(JSON.stringify({ error: { message: "The model is down.", type: "server_error" } }))
      const reply = answer(request)
      if (!request.stream) return json(reply.response)
      res.writeHead(200, { "content-type": "text/event-stream" }).end(stream(reply))
    })
  }).listen(port)
}

if (process.argv[1] && fileURLToPath(import.meta.url) === process.argv[1]) serve(Number(process.argv[2]))
