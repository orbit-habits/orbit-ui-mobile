import assert from "node:assert/strict"
import { test } from "node:test"
import { ACCOUNTS } from "../evals/ai/accounts.mjs"
import { APPROVE, CONVERSATIONS, REFUSE } from "../evals/ai/conversations.mjs"

test("each conversation of the AI evaluation has one name, a known person, a message and what a good answer gives", () => {
  assert.equal(new Set(CONVERSATIONS.map((c) => c.id)).size, CONVERSATIONS.length)
  for (const c of CONVERSATIONS) {
    assert.ok(ACCOUNTS[c.who], c.id)
    assert.ok(typeof c.say[0] === "string" && c.say.every((step) => typeof step === "string" || step === APPROVE || step === REFUSE), c.id)
    assert.ok(c.need, c.id)
  }
})

test("no message names a tool of the assistant", () => {
  for (const c of CONVERSATIONS) for (const step of c.say) if (typeof step === "string") assert.doesNotMatch(step, /\b[a-z]+_[a-z_]+\b/, c.id)
})
