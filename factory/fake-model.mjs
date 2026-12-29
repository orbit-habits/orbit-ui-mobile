#!/usr/bin/env node
/**
 * The model of a local API. The factory API has no AI key, so a flow that opens a chat preview needs an answer that
 * does not change. This server speaks the part of the OpenAI Responses API that Orbit calls. It calls the tools of
 * `Chat/Loop/tools.json` with the short IDs of the account text, and it writes the blocks that `Chat/Loop/AnswerText.cs` reads.
 *
 * - "Organize today's tasks" and "Organize minhas tarefas de hoje" call bulk_create_habits: the money tasks go into the group "Money" or "Dinheiro" of the account, and the others into one new group. A task about the dentist stays alone.
 * - "I was away for a few days" and "Fiquei uns dias fora" call bulk_update_habits: each late task goes to tomorrow.
 * - "Change <habit> to <weekdays>", alone or with "with the description <text>" or "at <HH:mm> until <date>", and "Rename <habit> to <title>" call update_habit.
 * - "Rename a habit that is gone" calls bulk_update_habits on a habit that the account does not hold, which the server refuses: the failed turn of the failed turn record.
 * - "Ask me a choice" writes one question with options, and "Ask me a form" writes two.
 * - "Show my streak" and "Mostre minha sequência" call get_gamification_overview for the streak block, with a chart of twelve weeks after the read. "Show my achievements" and "Mostre minhas conquistas" read the achievements and the streak without the profile, the gamification block.
 * - json_object requests answer a "Musculacao" setup read with fixed weekdays at 07:30 and a "Daily facts (JSON):" sheet with the daily summary and the open step that it names.
 * - A message that holds "Plan my week" gets a provider error, the failed turn of chat-failed-turn.spec.ts.
 * - A message that holds "Take your time" gets its answer after 8 seconds, a reply that is still streaming when another device sends.
 * - Anything else gets one short text answer.
 *
 * Orbit code runs as in production: tools, previews and the database are real. With ORBIT_AI_KEY set, the factory does not start it and the API talks to the real provider.
 */
import { createServer } from "node:http"
import { fileURLToPath } from "node:url"

const WEEKDAYS = ["Monday", "Tuesday", "Wednesday", "Thursday", "Friday", "Saturday", "Sunday"]
const usage = { input_tokens: 1, output_tokens: 1, total_tokens: 2, input_tokens_details: { cached_tokens: 0 }, output_tokens_details: { reasoning_tokens: 0 } }

const textOf = (message) => (typeof message.content === "string" ? message.content : (message.content ?? []).map((part) => part.text ?? "").join(""))

/** The last message of the person, without the end point. */
function asked(input) {
  const user = input.filter((item) => item.type === "message").findLast((item) => item.role === "user")
  return user ? textOf(user).trim().replace(/\.$/, "") : ""
}

/** The short ID of a habit in the account text, "[1a2b3c4d] 🚶 Walk | every day | ...". A later line replaces an older one. */
function habitId(input, title) {
  const account = input.filter((item) => item.type === "message" && item.role === "system").map(textOf).join("\n")
  const name = title.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")
  return [...account.matchAll(new RegExp(`^ *\\[([0-9a-f]{8})\\] (?:\\p{Extended_Pictographic}\\S* )?${name}(?: \\||$)`, "gmu"))].at(-1)?.[1] ?? null
}

/** The bulk_create_habits arguments that fill the money group of the account and make one new group, for the Organize tasks button. */
export function organizedTasks(input) {
  const text = asked(input)
  const pt = /^Organize minhas tarefas de hoje\b/i.test(text)
  if (!pt && !/^Organize today's tasks\b/i.test(text)) return null
  const account = input.filter((item) => item.type === "message" && item.role === "system").map(textOf).join("\n")
  const dueDate = /^# The account on \S+ (\d{4}-\d{2}-\d{2})/m.exec(account)?.[1]
  const sections = [...account.matchAll(/## Open one-time tasks by date[^\n]*\n([\s\S]*?)(?=\n\n#|\n## |$)/g)].map(([, body]) => body)
  const byBucket = new Map()
  for (const section of sections) {
    let bucket = null
    for (const line of section.split("\n")) {
      if (/^(?:overdue|today)\b/i.test(line)) {
        bucket = line.split(":", 1)[0]
        byBucket.set(bucket, [])
      } else if (/^\S/.test(line)) {
        bucket = null
      } else if (bucket && /^  \[([0-9a-f]{8})\] /u.test(line) && !line.includes("| see the items")) {
        const match = /^  \[([0-9a-f]{8})\] (?:\p{Extended_Pictographic}\S* )?([^|\n]+?)(?: \||$)/u.exec(line)
        if (match) byBucket.get(bucket).push({ id: match[1], title: match[2].trim() })
      }
    }
  }
  const tasks = [...byBucket.values()].flat().filter((task) => !/dentist/i.test(task.title))
  if (!dueDate || tasks.length < 2) return null
  const money = (title) => /bill|rent|bank|money|tax|luz|aluguel|banco|conta|extrato/i.test(title)
  const first = tasks.filter((task) => money(task.title))
  const second = tasks.filter((task) => !money(task.title))
  const groups = first.length > 0 && second.length > 0
    ? [
        [pt ? "Dinheiro" : "Money", "💰", first],
        [pt ? "Casa" : "Home", "🏠", second],
      ]
    : [
        [pt ? "Bloco 1" : "Group 1", "📋", tasks.slice(0, Math.ceil(tasks.length / 2))],
        [pt ? "Bloco 2" : "Group 2", "🏠", tasks.slice(Math.ceil(tasks.length / 2))],
      ]
  return {
    habits: groups.map(([title, emoji, list]) => ({
      title,
      ...(habitId(input, title) ? { habit_id: habitId(input, title) } : { emoji, frequency_unit: "OneTime", due_date: dueDate }),
      sub_habits: list.map((task) => ({ habit_id: task.id, title: task.title, emoji })),
    })),
  }
}

/** The open one-time tasks of the account under one heading of its text, such as "overdue". */
function openTasks(input, bucket) {
  const account = input.filter((item) => item.type === "message" && item.role === "system").map(textOf).join("\n")
  const section = [...account.matchAll(/## Open one-time tasks by date[^\n]*\n([\s\S]*?)(?=\n\n#|\n## |$)/g)].at(-1)?.[1] ?? ""
  const ids = []
  let open = false
  for (const line of section.split("\n")) {
    if (/^\S/.test(line)) open = line.toLowerCase().startsWith(bucket)
    else if (open) ids.push(/^  \[([0-9a-f]{8})\] /u.exec(line)?.[1])
  }
  return ids.filter(Boolean)
}

/** The bulk_update_habits arguments that move each late task to tomorrow, for the button of the return page, or null. */
export function returnPlan(input) {
  if (!/^(?:I was away for a few days|Fiquei uns dias fora)\b/i.test(asked(input))) return null
  const account = input.filter((item) => item.type === "message" && item.role === "system").map(textOf).join("\n")
  const today = /^# The account on \S+ (\d{4}-\d{2}-\d{2})/m.exec(account)?.[1]
  const late = openTasks(input, "overdue")
  if (!today || late.length === 0) return null
  return { filter: { habit_ids: late }, updates: { due_date: new Date(Date.parse(`${today}T12:00:00Z`) + 86_400_000).toISOString().slice(0, 10) } }
}

/** The update_habit arguments for "Change Walk to Tuesdays and Thursdays with the description Around the park", "... at 09:00 until 2027-01-31", only "Change Walk to Tuesdays and Thursdays" (days alone, no frequency) or "Rename Walk to Morning walk", or null. */
export function proposal(input) {
  const renamed = /^Rename (.+?) to (.+)$/.exec(asked(input))
  if (renamed) {
    const id = habitId(input, renamed[1])
    return id && { habit_id: id, title: renamed[2] }
  }
  const changed = /^Change (.+?) to (.+?)(?: with the description (.+)| at (\d{2}:\d{2}) until (\d{4}-\d{2}-\d{2}))?$/.exec(asked(input))
  if (!changed) return null
  const [, title, when, description, dueTime, endDate] = changed
  const days = WEEKDAYS.filter((day) => when.includes(day))
  const id = habitId(input, title)
  if (!id || days.length === 0) return null
  if (!description && !dueTime) return { habit_id: id, days }
  return { habit_id: id, frequency_unit: "Day", frequency_quantity: 1, is_flexible: false, days, ...(description ? { description } : { due_time: dueTime, end_date: endDate }) }
}

/** The JSON object of a request with text.format json_object: the daily summary gets its sentence and the open step that it names from the fact sheet, a schedule read for "Musculacao" proposes fixed weekdays and 07:30, and any other client gets an empty object. */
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
    ? portuguese ? `Hoje, lembre-se de ${step.title}.` : `Remember today: ${step.title}.`
    : portuguese ? "Por hoje, não há mais nada na sua lista." : "There is nothing left on your list for today."
  return { summary, stepIds: step ? [step.id] : [] }
}

/** True when the last user message holds "Plan my week", also as the question of a card that it answers: the flows of a failed turn need a provider that is down. */
export const failsTurn = (input) => /Plan my week/i.test(asked(input))

/** A short ID that no account text holds. The server refuses a change on a record that the account does not hold. */
const GONE_HABIT = "00000bad"

/** The bulk_update_habits arguments of a change that names no stored habit, for "Rename a habit that is gone", or null. */
export const refusal = (input) => (/^Rename a habit that is gone$/i.test(asked(input)) ? { filter: { habit_ids: [GONE_HABIT] }, updates: { due_time: "07:00" } } : null)

const KIND = { prompt: "What do you want to build?", options: ["Routine", "Goal"], multiple: false }
const QUESTIONS = {
  "ask me a choice": [KIND],
  "ask me a form": [KIND, { prompt: "Do you want a reminder?", options: ["Yes", "No"], multiple: false }],
}

/** The answer with a question block for "Ask me a choice" or "Ask me a form", or null. The words come before the block. */
export function question(input) {
  const questions = QUESTIONS[asked(input).toLowerCase()]
  return questions ? `Tell me a little more.\n\n\`\`\`orbit\n${JSON.stringify({ block: "question", questions })}\n\`\`\`` : null
}

const GAMIFICATION_READS = [
  [/^(?:Show my streak|Mostre minha sequência)$/i, { include_achievements: false }],
  [/^(?:Show my achievements|Mostre minhas conquistas)$/i, { include_profile: false }],
]

/** The get_gamification_overview arguments of "Show my streak" or "Show my achievements", or null. */
export const gamificationRead = (input) => GAMIFICATION_READS.find(([pattern]) => pattern.test(asked(input)))?.[1] ?? null

const CHART = { block: "chart", kind: "bar", title: "Logs a week", unit: "", points: Array.from({ length: 12 }, (_, index) => ({ label: `W${index + 1}`, value: (index * 3) % 7 + 1 })) }
const orbitBlock = (value) => `\`\`\`orbit\n${JSON.stringify(value)}\n\`\`\``

/** The words after the gamification read: the card that the result names, and a chart after the streak. */
export function gamificationWords(input) {
  const card = { block: "card", id: "card1" }
  if (/^(?:Show my streak|Mostre minha sequência)$/i.test(asked(input))) return `Here is your streak.\n\n${orbitBlock(card)}\n\n${orbitBlock(CHART)}`
  return `Here are your achievements.\n\n${orbitBlock(card)}`
}

/** The one tool call of a request, or null. A round that holds the result of the call gets the answer in words. */
function toolCall({ input = [], tools = [] }) {
  if (input.some((item) => item.type === "function_call_output")) return null
  const calls = [["bulk_create_habits", organizedTasks(input)], ["update_habit", proposal(input)], ["bulk_update_habits", refusal(input) ?? returnPlan(input)], ["get_gamification_overview", gamificationRead(input)]]
  const [name, set] = calls.find(([, found]) => found) ?? []
  return tools.some((tool) => tool.name === name) ? { name, arguments: JSON.stringify(set) } : null
}

function words(request) {
  const input = request.input ?? []
  if (request.text?.format?.type === "json_object") return JSON.stringify(jsonAnswer(request))
  const waits = input.some((item) => item.type === "function_call_output" && JSON.stringify(item.output).includes("waits_for_approval"))
  if (waits && /^Organize minhas tarefas de hoje\b/i.test(asked(input))) return "Suas tarefas de hoje viram 3 itens."
  if (waits && /^Organize today's tasks\b/i.test(asked(input))) return "Your tasks of today become 3 items."
  if (waits && /^Fiquei uns dias fora\b/i.test(asked(input))) return "Suas tarefas atrasadas vão para amanhã."
  if (waits && /^I was away for a few days\b/i.test(asked(input))) return "Your late tasks move to tomorrow."
  const read = input.some((item) => item.type === "function_call_output")
  if (read && gamificationRead(input)) return gamificationWords(input)
  return waits ? "The habit changes when you approve it." : question(input) ?? "Tell me what to change."
}

const event = (name, data) => `event: ${name}\ndata: ${JSON.stringify({ type: name, ...data })}\n\n`

function answer(request) {
  const call = toolCall(request)
  const id = `resp_${Date.now()}`
  const item = call
    ? { type: "function_call", id: "fc_1", call_id: "call_1", ...call, status: "completed" }
    : { type: "message", id: "msg_1", role: "assistant", status: "completed", content: [{ type: "output_text", text: words(request), annotations: [] }] }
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
      const send = () => request.stream ? res.writeHead(200, { "content-type": "text/event-stream" }).end(stream(reply)) : json(reply.response)
      if (/Take your time/i.test(asked(request.input ?? []))) return void setTimeout(send, 8_000)
      send()
    })
  }).listen(port)
}

if (process.argv[1] && fileURLToPath(import.meta.url) === process.argv[1]) serve(Number(process.argv[2]))
