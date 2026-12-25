// node evals/ai/golden.mjs [--times 2]
// Checks the readers before they check the assistant. `golden.json` holds real answers that a person verified against the
// account, line by line. The readers must pass each one, and must refuse each copy that has one planted defect.
import { readFileSync } from "node:fs"
import { parseArgs } from "node:util"
import { judge } from "./judge.mjs"

const { values } = parseArgs({ options: { times: { type: "string", default: "1" } } })
const { accounts, answers } = JSON.parse(readFileSync(new URL("golden.json", import.meta.url), "utf8"))

/** A copy of a good answer with one defect. Each `[from, to]` must be in the answer. */
const spoil = (answer, changes) => changes.reduce((talk, [from, to]) => {
  if (!talk.includes(from)) throw new Error(`${answer.id}: the text is not in the answer: ${from}`)
  return talk.replace(from, () => to)
}, answer.talk)

const cases = answers.flatMap((a) => [
  { name: a.id, good: true, talk: a.talk, a },
  ...a.defects.map((d) => ({ name: `${a.id}: ${d.name}`, good: false, talk: d.answer ? `${a.talk.slice(0, a.talk.indexOf("SCREEN:\n") + 8)}${d.answer}` : spoil(a, d.changes), a })),
])
const jobs = Array.from({ length: Number(values.times) }, () => cases).flat()
let wrong = 0
await Promise.all(jobs.map(async ({ name, good, talk, a }) => {
  const verdict = await judge({ need: a.need, talk, account: accounts[a.who], saved: a.saved, counted: a.counted, today: a.today })
  if (verdict.good === good) return
  wrong++
  console.log(`WRONG ${good ? "refused a good answer" : "passed a defect"}: ${name}${good ? `\n      ${verdict.why}` : ""}`)
}))
console.log(`The readers are right on ${jobs.length - wrong} of ${jobs.length}: ${jobs.filter((j) => j.good).length} good answers and ${jobs.filter((j) => !j.good).length} defects.`)
process.exitCode = wrong ? 1 : 0
