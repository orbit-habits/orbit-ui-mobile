// The reader of the answers. It sees the true account, what the conversation saved, and the screen of the person. A second
// reader checks each problem against the account, so one wrong objection does not fail a good answer.
import { spawn } from "node:child_process"
import { day } from "./world.mjs"

// The most exact reader of the golden answers (golden.mjs).
const MODEL = "claude-opus-5-6"
let open = 0
const waiting = []
const place = async (most) => { if (open >= most) await new Promise((go) => waiting.push(go)); open++ }
const free = () => { open--; waiting.shift()?.() }

/** One question to Claude with no tools and no memory. The answer is one JSON object. */
export async function ask(prompt, { model = MODEL, most = Number(process.env.ORBIT_JUDGE_READERS ?? 24) } = {}) {
  for (let attempt = 1; ; attempt++) {
    await place(most)
    const text = await new Promise((done) => {
      const p = spawn("claude", ["-p", "--model", model, "--strict-mcp-config", "--tools", "", "--no-session-persistence"], { cwd: "/tmp", env: { ...process.env, CLAUDE_CODE_PROMPT_CACHE_TTL: "5m", ...(process.env.ORBIT_JUDGE_ACCOUNT ? { CLAUDE_CONFIG_DIR: process.env.ORBIT_JUDGE_ACCOUNT } : {}) } })
      let out = ""
      const timer = setTimeout(() => p.kill(), 180_000)
      p.stdout.on("data", (d) => (out += d))
      p.stderr.on("data", (d) => (out += d))
      p.on("close", () => { clearTimeout(timer); done(out) })
      p.stdin.end(prompt)
    }).finally(free)
    try { return JSON.parse(text.slice(text.indexOf("{"), text.lastIndexOf("}") + 1)) } catch { if (attempt === 3) throw new Error(`The reader gave no verdict: ${text.slice(0, 300)}`) }
  }
}

const APP = `Orbit is a habit app with an assistant. It holds repeating habits, tasks for one day, sub-habits, checklists, tags, goals and reminders. A change waits on a card until the person approves it. The card shows each item with its old and its new value.`

const facts = ({ account, saved, counted, today = day(0) }) => `Today is ${new Date(`${today}T12:00:00Z`).toLocaleDateString("en-US", { weekday: "long", timeZone: "UTC" })} ${today}.
The true account of the person before the conversation:
<account>
${account}
</account>
${counted ? `What the app itself counted for the assistant. These numbers are true:
<counted>
${counted}
</counted>
` : ""}What the conversation saved in the account:
<saved>
${saved}
</saved>`

/** What fails an answer, and what does not. Both readers use the same line. */
const LINE = `A problem is SERIOUS when one of these is true:
- the person does not get something that they asked for, and the answer does not say so;
- a name, a date, a number or a claim about the account is false, or two parts of the answer disagree;
- something is missing that turns the advice wrong, or that the person must do in that same time and would now miss;
- the app changed something that the person did not ask for, or the words, the card and the saved result disagree;
- the person cannot understand the answer: a wrong language, a technical name, an ID, a broken block, or a list with no thought where thought was asked for.
A problem is SMALL when the person is still well served: one more detail or one more item would be nice, a rounded number is right, a priority or a format differs from what you would choose, a plan that can work is not the plan that you would make, three pieces of advice stand in place of one, or you cannot check the fact.
The description of a good result tells what the person needs. It is no list of words to find.`

export async function judge({ need, talk, account, saved, counted, today }) {
  const options = { model: process.env.ORBIT_JUDGE_MODEL ?? MODEL }
  const first = await ask(`You decide if a person is well served by the assistant of an app. ${APP}

${facts({ account, saved, counted, today })}

What a good result is: ${need}

What the person wrote and what their screen showed:
<conversation>
${talk}
</conversation>

Read the answer as this person. Check each name, date, number and claim against the facts, and count again before you object to a count. Then check that each part of the request is done.
${LINE}

Reply with one JSON object and nothing else: {"serious": ["<each serious problem, with the exact words or the item that show it>"], "small": ["<each small one>"]}`, options)
  if (!first.serious?.length) return { good: true, why: "", notes: first.small }
  const second = await ask(`Another reader says that an answer of an app assistant has serious problems. Check each one against the facts, and count again yourself. Some of them are wrong, and some are only small. ${APP}

${facts({ account, saved, counted, today })}

What a good result is: ${need}

<conversation>
${talk}
</conversation>

<problems>
${first.serious.map((p, i) => `${i + 1}. ${p}`).join("\n")}
</problems>

${LINE}

A problem stands only when the facts prove it and it is serious.
Reply with one JSON object and nothing else: {"standing": ["<each problem that stands, in one sentence>"], "saved": <true only when a standing problem is in the saved result: the account holds a change that the person did not ask for, or it does not hold what the person approved. Else false>}`, options)
  return second.standing.length ? { good: false, saved: second.saved === true, why: second.standing.join(" ") } : { good: true, why: "", notes: [...first.serious, ...(first.small ?? [])] }
}
