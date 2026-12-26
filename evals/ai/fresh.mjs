// New people requests for each run. Claude writes them, so no answer can be prepared for them. A bad one goes to the fixed list.
import { ACCOUNTS } from "./accounts.mjs"
import { CONVERSATIONS } from "./conversations.mjs"
import { ask } from "./judge.mjs"

const outline = (list, depth = 0) => list.flatMap((h) => [`${"  ".repeat(depth)}- ${h.title}${h.unit ? "" : h.general ? " (no date)" : ` (task, day ${h.due ?? 0} from today)`}${h.bad ? " (bad habit)" : ""}`, ...outline(h.children, depth + 1)])

export async function inventConversations(count) {
  if (!count) return []
  const each = Math.ceil(count / Object.keys(ACCOUNTS).length)
  const sets = await Promise.all(Object.entries(ACCOUNTS).map(async ([who, a]) => (await ask(`Write ${each} messages that this person could send to the assistant of a habit app. The person writes ${a.language === "pt-BR" ? "Brazilian Portuguese" : "English"} as on a phone: short, informal, sometimes with typing errors, sometimes with two or three wishes in one message. The person does not know what the assistant can do or how it works, so no message names a function. Most of them need the assistant to think about the account: to choose, compare, plan, explain, count or group. At least one asks for changes. Each one must have an answer inside a habit app.

The account of the person:
${outline(a.habits).join("\n") || "(empty)"}
Goals: ${a.goals.map((g) => `${g.title} (${g.current} of ${g.target} ${g.unit})`).join("; ") || "none"}

These exist already, so write other ones:
${CONVERSATIONS.filter((c) => c.who === who).map((c) => `- ${c.say.filter((x) => typeof x === "string").join(" / ")}`).join("\n")}

For each one write what a good answer gives, in one English sentence. Do not ask there for more than the message asks. Reply with one JSON object and nothing else: {"messages": [{"say": "...", "need": "..."}]}`)).messages.map((m, i) => ({ id: `fresh-${who}-${i + 1}`, who, say: [m.say], need: m.need }))))
  return sets.flat().slice(0, count)
}
