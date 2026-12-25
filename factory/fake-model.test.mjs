import assert from "node:assert/strict"
import { after, before, test } from "node:test"
import { serve } from "./fake-model.mjs"

let server
let url
before(async () => {
  server = serve(0)
  await new Promise((resolve) => server.once("listening", resolve))
  url = `http://localhost:${server.address().port}/v1/responses`
})
after(() => server.close())

/** The account text as `AccountPicture.cs` writes it, then what the server tells before the new message. */
const ACCOUNT = `# The account on Tue 2026-12-22
Time zone: UTC. Language of the app: en.

## Items, in the order of the app.
[1a2b3c4d] Walk | every day | planned today, not done | no record
[2b3c4d5e] 🏋️ Habit 1 | every day | next on Wed 2026-12-23 | no record
  [3c4d5e6f] Habit 10 | task with no date

## Goals
No goal yet.`
const TOOLS = [{ type: "function", name: "update_habit" }, { type: "function", name: "bulk_update_habits" }]

const post = async (body) => {
  const response = await fetch(url, { method: "POST", body: JSON.stringify({ model: "m", ...body }) })
  return { status: response.status, body: await response.json() }
}
const message = (role, content) => ({ type: "message", role, content })
const ask = (text, { account = ACCOUNT, results = [] } = {}) => post({
  tools: TOOLS,
  input: [message("system", "You are Orbit."), message("system", account), message("system", "# Now\nIt is Tuesday."), message("user", text), ...results],
})
const result = (output) => [{ type: "function_call", call_id: "call_1", name: "update_habit", arguments: "{}" }, { type: "function_call_output", call_id: "call_1", output: JSON.stringify(output) }]
const textOf = ({ body }) => body.output[0].content[0].text
const callOf = ({ body }) => ({ name: body.output[0].name, set: JSON.parse(body.output[0].arguments) })
const blocksOf = (text) => [...text.matchAll(/^```orbit\n(.*?)\n```$/gms)].map((match) => JSON.parse(match[1]))

test("a plain message gets a short text", async () => {
  const reply = await ask("Hello")
  assert.equal(reply.status, 200)
  assert.equal(textOf(reply), "Tell me what to change.")
})

test("a change with weekdays alone sends the short ID and only the days", async () => {
  assert.deepEqual(callOf(await ask("Change Walk to Tuesdays and Thursdays")), { name: "update_habit", set: { habit_id: "1a2b3c4d", days: ["Tuesday", "Thursday"] } })
})

test("a change finds a habit with an icon, and never one whose name only starts the same", async () => {
  assert.equal(callOf(await ask("Change Habit 1 to Mondays")).set.habit_id, "2b3c4d5e")
  assert.equal(callOf(await ask("Rename Habit 10 to Morning walk")).set.habit_id, "3c4d5e6f")
})

test("a habit that came later in the conversation is the one that changes", async () => {
  const account = `${ACCOUNT}\n\n# What changed in the account\n## Items\nNo longer here: [1a2b3c4d] Walk \n[4d5e6f70] Walk | every day | no record`
  assert.equal(callOf(await ask("Rename Walk to Run", { account })).set.habit_id, "4d5e6f70")
})

test("a change with a description, or with a time and an end date, sends each of them", async () => {
  const schedule = { habit_id: "1a2b3c4d", frequency_unit: "Day", frequency_quantity: 1, is_flexible: false, days: ["Tuesday"] }
  assert.deepEqual(callOf(await ask("Change Walk to Tuesdays with the description Around the park.")).set, { ...schedule, description: "Around the park" })
  assert.deepEqual(callOf(await ask("Change Walk to Tuesdays at 09:00 until 2027-01-31")).set, { ...schedule, due_time: "09:00", end_date: "2027-01-31" })
})

test("a rename sends the new title", async () => {
  assert.deepEqual(callOf(await ask("Rename Walk to Morning walk")).set, { habit_id: "1a2b3c4d", title: "Morning walk" })
})

test("a habit that the account does not hold gets words and no call", async () => {
  assert.equal(textOf(await ask("Rename Swim to Run")), "Tell me what to change.")
})

test("the round after a call gets words: the change waits, or the server refused it", async () => {
  assert.equal(textOf(await ask("Rename Walk to Run", { results: result({ status: "waits_for_approval" }) })), "The habit changes when you approve it.")
  assert.equal(textOf(await ask("Rename a habit that is gone", { results: result({ error: "No matching habits found." }) })), "Tell me what to change.")
})

test("Rename a habit that is gone makes a change on a habit that no account holds", async () => {
  const { name, set } = callOf(await ask("Rename a habit that is gone"))
  assert.equal(name, "bulk_update_habits")
  assert.equal(set.filter.habit_ids.length, 1)
  assert.ok(!ACCOUNT.includes(set.filter.habit_ids[0]))
  assert.equal(Object.keys(set.updates).length, 1)
})

test("Ask me a choice writes words and one question, and Ask me a form writes two", async () => {
  const choice = textOf(await ask("Ask me a choice"))
  assert.match(choice, /^\w/, "words come before the block")
  assert.deepEqual(blocksOf(choice).map(({ block, questions }) => [block, questions.map(({ options }) => options)]), [["question", [["Routine", "Goal"]]]])
  assert.deepEqual(blocksOf(textOf(await ask("Ask me a form")))[0].questions.map(({ options }) => options), [["Routine", "Goal"], ["Yes", "No"]])
})

test("the answer of a question gets words and no second question", async () => {
  assert.equal(textOf(await ask("What do you want to build?\nRoutine")), "Tell me what to change.")
})

test("Plan my week fails the turn as a provider that is down", async () => {
  assert.equal((await ask("Plan my week")).status, 500)
})

test("a card answer to a question that holds Plan my week fails the turn", async () => {
  assert.equal((await ask("Plan my week: when do you want to walk?\nMorning")).status, 500)
})

const askJson = (user) => post({ text: { format: { type: "json_object" } }, input: [message("system", "You are Orbit."), message("user", user)] })

test("the daily summary request gets JSON with one sentence and the id of the next step", async () => {
  const facts = { profileLanguage: "English", nextStep: { id: "7b7f6f3e-0000-4000-8000-000000000001", title: "Walk" } }
  const answer = JSON.parse(textOf(await askJson(`Daily facts (JSON):\n${JSON.stringify(facts)}`)))
  assert.equal(answer.nextStepHabitId, facts.nextStep.id)
  assert.match(answer.summary, /Walk\.$/)
})

test("the daily summary of a day without a next step closes the day in the language of the profile", async () => {
  const answer = JSON.parse(textOf(await askJson(`Daily facts (JSON):\n${JSON.stringify({ profileLanguage: "Brazilian Portuguese", nextStep: null })}`)))
  assert.equal(answer.nextStepHabitId, null)
  assert.match(answer.summary, /^Por hoje/)
})

test("any other JSON request gets a JSON object, never plain text", async () => {
  assert.deepEqual(JSON.parse(textOf(await askJson("Hello"))), {})
})
