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

const ask = async (text, instructions) => {
  const response = await fetch(url, {
    method: "POST",
    body: JSON.stringify({ model: "m", input: [{ type: "message", role: "system", content: instructions }, { type: "message", role: "user", content: text }] }),
  })
  return { status: response.status, body: await response.json() }
}
const textOf = ({ body }) => body.output[0].content[0].text

test("a plain message gets the JSON answer that a composition client requires", async () => {
  const reply = await ask("Hello", "For this composition client, a tool-free final reply must be a JSON object with kind=answer.")
  assert.equal(reply.status, 200)
  const answer = JSON.parse(textOf(reply))
  assert.equal(answer.kind, "answer")
  assert.ok(answer.aiMessage.length > 0)
})

test("a plain message gets a short text when no JSON answer is required", async () => {
  assert.equal(textOf(await ask("Hello", "You are Orbit.")), "Tell me what to change.")
})

test("Plan my week fails the turn as a provider that is down", async () => {
  assert.equal((await ask("Plan my week", "You are Orbit.")).status, 500)
})

test("a card answer to a question that holds Plan my week fails the turn", async () => {
  assert.equal((await ask("Plan my week: when do you want to walk?\nMorning", "You are Orbit.")).status, 500)
})

const askJson = async (user, system = "You are Orbit.") => {
  const response = await fetch(url, {
    method: "POST",
    body: JSON.stringify({ model: "m", text: { format: { type: "json_object" } }, input: [{ type: "message", role: "system", content: system }, { type: "message", role: "user", content: user }] }),
  })
  return { status: response.status, body: await response.json() }
}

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
