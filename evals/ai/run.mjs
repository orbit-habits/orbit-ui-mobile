// node evals/ai/run.mjs [--times 3] [--fresh 20] [--only id,id | --failed <record>] [--slot 7]
// Talks to the running API as a person of the app does, reads the database after each conversation, and gives each answer to
// the reader. It ends with code 0 only when the run reaches the level of the gate. `--failed` runs only the bad ones of a record.
import { mkdirSync, readFileSync, writeFileSync } from "node:fs"
import { join } from "node:path"
import { pathToFileURL } from "node:url"
import { parseArgs } from "node:util"
import { apiEnvironment, context } from "../../factory/app.mjs"
import { openConversation, screen, words } from "./client.mjs"
import { APPROVE, CONVERSATIONS, REFUSE } from "./conversations.mjs"
import { failedConversations } from "./failed-turns.mjs"
import { inventConversations } from "./fresh.mjs"
import { ask, judge } from "./judge.mjs"
import { describe, describeChange, difference, openWorld } from "./world.mjs"

const PEOPLE_AT_ONCE = Number(process.env.ORBIT_EVAL_PEOPLE ?? 10)
/** A person waits. One answer may never pass this time, and a conversation may never pass this cost. */
const FIRST_MS = 30_000, MOST_MS = 60_000, MOST_DOLLARS = 0.03, MOST_ANSWERS = 2

/** The level that the owner set: this whole percent of the conversations is good, and no account holds a wrong change. */
export const LEAST_GOOD = 97

const percent = (results) => Math.round((100 * results.filter((r) => r.good).length) / results.length)
export const passes = (results) => percent(results) >= LEAST_GOOD && !results.some((r) => r.wrong)

export function openLocalWorld(slot) {
  const { ports } = context(slot), secrets = apiEnvironment(ports), api = `http://localhost:${ports.api}`
  return { api, ...openWorld({ api, database: ports.database, secret: secrets.Jwt__SecretKey, encryption: secrets.Encryption__Key }) }
}

/** The answer of the person when the assistant needs one more word before it can act. */
const reply = async (c, talk) => (await ask(`You play a person who uses an app. You wrote: ${JSON.stringify(c.say.filter((x) => typeof x === "string"))}. What you want: ${c.need}
<conversation>
${talk}
</conversation>
If the last answer asks you something that it needs before it can act, answer it in one short line, in your language, as a person types. If it asks nothing, or waits for a tap on an approval card, say nothing. Reply with one JSON object: {"say": "<your line>"} or {"say": null}`)).say

async function talkTo(world, c) {
  const person = await world.person(c.who, c.plant), chat = openConversation({ ...person, api: world.api }), before = await person.read()
  const turns = [], problems = [], wrong = [], shown = []
  let state = before, answers = 0
  const hear = async (text) => {
    const turn = await chat.say(text)
    turns.push(turn)
    shown.push(`PERSON: ${text}`, `SCREEN:\n${screen(turn)}`)
    if (turn.failure) return problems.push(`the answer failed: ${turn.failure.code ?? turn.failure.status} ${turn.failure.error}`)
    if (turn.ms > MOST_MS) problems.push(`one answer took ${Math.round(turn.ms / 1000)} s`)
    if (turn.first > FIRST_MS) problems.push(`the first words came after ${Math.round(turn.first / 1000)} s`)
    if (!words(turn)) problems.push("one answer has no words")
    const now = await person.read(), text_ = words(turn), known = [...now.habits, ...now.goals].map((x) => x.id.slice(0, 8))
    if (/[0-9a-f]{8}-[0-9a-f]{4}-/.test(text_) || known.some((id) => text_.includes(id))) problems.push("the words show an ID")
    if (/```|\{"block"/.test(text_)) problems.push("the words show the code of a block")
    const change = describeChange(difference(state, now))
    if (change !== "nothing" && turn.changes.length === 0) shown.push(`(saved at once: ${change})`)
    if (difference(state, now).deleted.length) wrong.push("it deleted before the approval")
    state = now
  }
  for (const step of c.say) {
    if (typeof step === "string") await hear(step)
    else {
      while (!turns.at(-1).changes?.length && !turns.at(-1).failure && step === APPROVE && describeChange(difference(before, state)) === "nothing" && answers++ < MOST_ANSWERS) {
        const text = await reply(c, shown.join("\n\n"))
        if (!text) break
        await hear(text)
      }
      for (const change of turns.at(-1).changes ?? []) {
        const done = await (step === APPROVE ? chat.approve(change) : chat.refuse(change))
        shown.push(step === APPROVE ? (done.ok ? `(The person approves the card "${change.displayName}". The app saves it.)` : `(The person approves the card "${change.displayName}". The app shows an error: ${done.error})`) : `(The person refuses the card.)`)
        if (!done.ok) wrong.push(`${step === APPROVE ? "the approval" : "the refusal"} failed: ${done.error}`)
      }
      state = await person.read()
    }
    if (problems.some((p) => p.startsWith("the answer failed"))) break
  }
  const d = difference(before, state), saved = describeChange(d), dollars = await person.cost()
  if (c.keep && saved !== "nothing") wrong.push(`it changed the account: ${saved}`)
  if (dollars > MOST_DOLLARS) problems.push(`it cost US$ ${dollars.toFixed(3)}`)
  if (c.blocks && !turns.some((t) => t.parts?.some((p) => p.type === "block" && (c.blocks.includes(p.kind) || p.kind === "goalList" && c.blocks.includes("goals"))))) problems.push(`it shows no ${c.blocks.join(" and no ")}`)
  wrong.push(...(c.check?.(d) ?? []).filter(Boolean))
  return { id: c.id, account: describe(before), saved, counted: turns.flatMap((t) => t.tools ?? []).filter((t) => t.output && t.status === "Succeeded").map((t) => `${t.name} ${JSON.stringify(t.arguments)}: ${t.output}`).join("\n").slice(0, 20_000), talk: shown.join("\n\n"), problems, wrong, dollars, turns: turns.map((t) => ({ ms: t.ms, first: t.first, tools: t.tools })) }
}

export async function runOne(world, c) {
  const result = await talkTo(world, c)
  const verdict = await judge({ need: c.need, ...result })
  const why = [...result.wrong, ...result.problems, ...(verdict.good ? [] : [verdict.why])]
  return { ...result, need: c.need, who: c.who.name ?? c.who, good: why.length === 0, wrong: result.wrong.length > 0 || verdict.saved === true, why, notes: verdict.notes }
}

async function main() {
  const { values } = parseArgs({ options: { times: { type: "string", default: "1" }, fresh: { type: "string", default: "0" }, only: { type: "string" }, failed: { type: "string" }, slot: { type: "string", default: process.env.ORBIT_SLOT ?? "9" }, out: { type: "string" } } })
  const world = openLocalWorld(values.slot), started = Date.now()
  const ids = values.failed ? [...new Set(JSON.parse(readFileSync(values.failed, "utf8")).filter((r) => !r.good).map((r) => r.id))] : values.only?.split(",")
  const known = [...CONVERSATIONS, ...failedConversations()].filter((c) => !ids || ids.includes(c.id))
  const list = [...known, ...(await inventConversations(Number(values.fresh)))]
  const jobs = Array.from({ length: Number(values.times) }, () => list).flat(), results = [], total = jobs.length
  await Promise.all(Array.from({ length: PEOPLE_AT_ONCE }, async () => {
    for (let c; (c = jobs.shift()); ) {
      const r = await runOne(world, c).catch((error) => ({ id: c.id, good: false, why: [`the run stopped: ${error.message}`], turns: [], dollars: 0, talk: "" }))
      results.push(r)
      console.log(`${String(results.length).padStart(3)}/${total} ${r.good ? "good" : "BAD "} ${r.id} ${r.turns.map((t) => (t.ms / 1000).toFixed(1)).join("+")} s${r.good ? "" : `\n        ${r.why.join("\n        ")}`}`)
    }
  }))
  const out = values.out ?? join(context(values.slot).state, "ai-eval.json")
  mkdirSync(join(out, ".."), { recursive: true })
  writeFileSync(out, JSON.stringify(results, null, 1))
  const times = results.flatMap((r) => r.turns.map((t) => t.ms)).sort((a, b) => a - b), at = (q) => ((times[Math.floor(q * (times.length - 1))] ?? 0) / 1000).toFixed(1)
  const good = results.filter((r) => r.good).length
  console.log(`\n${good} of ${total} good. Answers: median ${at(0.5)} s, 95% under ${at(0.95)} s, longest ${at(1)} s. Model: US$ ${results.reduce((s, r) => s + r.dollars, 0).toFixed(3)}. Time: ${Math.round((Date.now() - started) / 1000)} s. Record: ${out}`)
  console.log(`The gate needs ${LEAST_GOOD}% good and no wrong change. This run has ${percent(results)}% good and wrong changes in: ${results.filter((r) => r.wrong).map((r) => r.id).join(", ") || "none"}.`)
  process.exitCode = passes(results) ? 0 : 1
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) await main()
