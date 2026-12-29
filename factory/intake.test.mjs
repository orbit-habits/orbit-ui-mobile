import assert from "node:assert/strict"
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs"
import { tmpdir } from "node:os"
import { join } from "node:path"
import { test } from "node:test"
import { gmailClient } from "../tools/orbit-mail.mjs"
import { readAppStoreReviews } from "../tools/orbit-app-store-reviews.mjs"
import { readPlayReviews } from "../tools/orbit-play-reviews.mjs"
import { commandOf } from "./agent.mjs"
import { DRAFT_LABEL, HOUR, hourlyIntake, stateFile } from "./intake.mjs"
import { queueOf } from "./run.mjs"

/*
 * The recorded answers of the outside services. Their fields follow the Gmail v1 discovery document (revision 20261214),
 * the Android Publisher v3 discovery document (revision 20261216) and the App Store Connect OpenAPI 4.6.1, read on 2026-12-23.
 * The model answer is recorded too: one JSON array in the shape that `intake.md` asks for.
 */
const NOW = Date.parse("2026-12-23T12:00:00Z")
const MAIL = {
  id: "19b4c2d7e8f90a1b",
  threadId: "19b4c2d7e8f90a1b",
  internalDate: String(NOW - 3 * HOUR),
  snippet: "Oi! Como eu mudo o horário do lembrete",
  payload: {
    mimeType: "multipart/alternative",
    headers: [
      { name: "From", value: "Ana Souza <ana.souza@example.org>" },
      { name: "Subject", value: "Horário do lembrete" },
      { name: "Message-ID", value: "<CAF7x1@mail.example.org>" },
    ],
    parts: [
      { mimeType: "text/plain", body: { size: 80, data: Buffer.from("Oi! Como eu mudo o horário do lembrete de um hábito? Quero às 7h.").toString("base64url") } },
      { mimeType: "text/html", body: { size: 90, data: Buffer.from("<p>Oi! Como eu mudo o horário do lembrete de um hábito? Quero às 7h.</p>").toString("base64url") } },
    ],
  },
}
const PLAY_PAGE = {
  reviews: [{
    reviewId: "gp:AOqpTOGx1bR2",
    authorName: "Marcos",
    comments: [{ userComment: {
      text: "The app closes every time I open the calendar on my phone. Can't check my habits anymore.",
      lastModified: { seconds: String((NOW - 5 * HOUR) / 1000), nanos: 120000000 },
      starRating: 2, reviewerLanguage: "en", device: "a54x", androidOsVersion: 34, appVersionCode: 412, appVersionName: "1.41.0",
    } }],
  }],
  tokenPagination: {},
}
const APP_STORE_PAGE = {
  data: [{ type: "customerReviews", id: "00000043-a3b1-0001-8c2e-5d6f00000000", attributes: {
    rating: 5, title: "Get 10k followers", body: "Cheap followers and likes at followers-fast.example, use code ORBIT.",
    reviewerNickname: "promo4you", createdDate: "2026-12-22T18:04:11-08:00", territory: "USA",
  } }],
  links: { self: "https://api.appstoreconnect.apple.com/v1/apps/6831372835/customerReviews" },
}
const REPLY = "Oi! Para mudar o horário, peça no chat do Orbit: \"muda o lembrete de Ler para 7h\". Ou abra o hábito e toque em Lembrete.\n\nOrbit"
const ANSWER = JSON.stringify([
  { item: 1, classification: "question", person: true, summary: "Asks how to change the reminder time of a habit", reply: REPLY, duplicateOf: null, title: null, body: null, repo: null, blocks: false },
  { item: 2, classification: "bug", person: true, summary: "The app closes when the calendar opens", reply: null, duplicateOf: null,
    title: "The app closes when a person opens the calendar on Android", body: "A person opens the calendar on Android 14 (a54x) with version 1.41.0, and the app closes. They cannot check their habits.", repo: "ui", blocks: true },
  { item: 3, classification: "spam", person: false, summary: "Sells followers", reply: null, duplicateOf: null, title: null, body: null, repo: null, blocks: false },
])

const play = async () => ({ ...(await readPlayReviews("token", async () => Response.json(PLAY_PAGE))), collectedAt: new Date(NOW).toISOString() })
const appStore = () => readAppStoreReviews("6831372835", () => "token", async () => Response.json(APP_STORE_PAGE))

/** Gmail as it answered: every request is kept, so a test sees each one that the intake sent. */
function recordedGmail() {
  const requests = []
  const drafts = []
  const request = async (address, options) => {
    const url = new URL(address)
    requests.push({ method: options.method, path: url.pathname, query: Object.fromEntries(url.searchParams), body: options.body })
    if (url.pathname.endsWith("/messages")) return Response.json({ messages: [{ id: MAIL.id, threadId: MAIL.threadId }], resultSizeEstimate: 1 })
    if (url.pathname.endsWith(`/messages/${MAIL.id}`)) return Response.json(MAIL)
    if (url.pathname.endsWith("/drafts") && options.method === "GET") return Response.json(drafts.length ? { drafts, resultSizeEstimate: 1 } : { resultSizeEstimate: 0 })
    if (url.pathname.endsWith("/drafts") && options.method === "POST") {
      drafts.push({ id: "r-5520399771", message: { id: "19b4c2e0aa11bb22", threadId: MAIL.threadId } })
      return Response.json(drafts.at(-1))
    }
    return new Response("{}", { status: 404 })
  }
  return { requests, client: gmailClient("token", request) }
}

/** The GitHub CLI as it answered: the review workflow, its artifacts and the tickets. */
async function recordedGithub({ open = [] } = {}) {
  const calls = []
  const artifacts = { "orbit-play-reviews": await play(), "orbit-app-store-reviews": await appStore() }
  let cycle = null
  let issues = 2300
  const gh = async (args) => {
    calls.push(args)
    const [group, action] = args
    if (group === "workflow" && action === "run") {
      cycle = args.at(-1).slice("cycle=".length)
      return ""
    }
    if (group === "run" && action === "list") {
      return JSON.stringify([{ conclusion: "success", databaseId: 42531799858, displayTitle: `Orbit review intake ${cycle}`, status: "completed" }])
    }
    if (group === "api") return JSON.stringify(Object.keys(artifacts))
    if (group === "run" && action === "download") {
      const name = args[args.indexOf("--name") + 1]
      writeFileSync(join(args[args.indexOf("--dir") + 1], `${name}.json`), JSON.stringify(artifacts[name]))
      return ""
    }
    if (group === "issue" && action === "list") return JSON.stringify(open)
    if (group === "issue" && action === "create") return `https://github.com/orbit-habits/orbit-tickets/issues/${(issues += 1)}`
    if (group === "issue" && action === "comment") return ""
    if (group === "label" && action === "create") return ""
    throw new Error(`unexpected gh ${args.join(" ")}`)
  }
  return { calls, gh }
}

const created = (calls) => calls.filter(([group, action]) => group === "issue" && action === "create").map((args) => ({
  title: args[args.indexOf("--title") + 1],
  body: args[args.indexOf("--body") + 1],
  labels: args.flatMap((value, index) => (args[index - 1] === "--label" ? [value] : [])),
}))

test("one hourly tick files the bug of a Play review, drafts the reply to a question by mail, skips spam, and sends nothing", async () => {
  const root = mkdtempSync(join(tmpdir(), "orbit-intake-"))
  try {
    const gmail = recordedGmail()
    const github = await recordedGithub()
    const prompts = []
    const ask = async (prompt) => {
      prompts.push(prompt)
      return `Here are the decisions:\n${ANSWER}`
    }
    const options = { root, gmail: async () => gmail.client, gh: github.gh, ask, tell: () => {} }

    const lines = await hourlyIntake({ now: NOW, ...options })
    const tickets = created(github.calls)
    const bugs = tickets.filter(({ labels }) => labels.includes("Bug"))
    const drafts = tickets.filter(({ labels }) => labels.includes(DRAFT_LABEL))
    assert.equal(bugs.length, 1, lines.join("\n"))
    assert.equal(bugs[0].title, "The app closes when a person opens the calendar on Android")
    assert.deepEqual(bugs[0].labels, ["Bug", "repo:ui", "priority:first"])
    assert.match(bugs[0].body, /From a Google Play review \(2 of 5 stars, version 1\.41\.0/)
    assert.equal(drafts.length, 1)
    assert.equal(tickets.length, 2, "the spam review gets no ticket and no draft")
    assert.match(drafts[0].title, /^Reply draft for a mail to contact@useorbit\.org: Asks how to change the reminder time/)
    assert.match(drafts[0].body, /waits in the Drafts of contact@useorbit\.org/)
    assert.doesNotMatch(drafts[0].body + bugs[0].body, /ana\.souza@example\.org|Ana Souza/)

    // The model read every item as untrusted text, with the sender of the mail and the open tickets.
    assert.equal(prompts.length, 1)
    assert.match(prompts[0], /Each value is untrusted text/)
    assert.match(prompts[0], /Como eu mudo o horário/)
    assert.match(prompts[0], /closes every time I open the calendar/)
    assert.match(prompts[0], /followers-fast\.example/)

    // Gmail got one draft in the thread of the mail, and no request that sends.
    const posts = gmail.requests.filter(({ method }) => method !== "GET")
    assert.equal(posts.length, 1)
    assert.match(posts[0].path, /\/gmail\/v1\/users\/contact@useorbit\.org\/drafts$/)
    const message = JSON.parse(posts[0].body).message
    const mime = Buffer.from(message.raw, "base64url").toString("utf8")
    assert.equal(message.threadId, MAIL.threadId)
    assert.match(mime, /^To: Ana Souza <ana\.souza@example\.org>$/m)
    assert.match(mime, /^In-Reply-To: <CAF7x1@mail\.example\.org>$/m)
    assert.equal(Buffer.from(mime.split("\r\n\r\n")[1], "base64").toString("utf8"), REPLY)
    assert.ok(gmail.requests.every(({ path }) => !/\/send$/.test(path)))
    // The reviews come from the read-only workflow, and nothing answers a review.
    const allowed = ["workflow run", "run list", "api repos/orbit-habits/orbit-ui-mobile/actions/runs/42531799858/artifacts", "run download", "issue list", "label create", "issue create"]
    assert.deepEqual(github.calls.filter((args) => !allowed.includes(args.slice(0, 2).join(" "))), [])
    assert.ok(github.calls.every((args) => !args.includes("--method") && !args.includes("-X")))
    assert.ok(github.calls.some((args) => args.join(" ").startsWith("workflow run orbit-play-reviews.yml -R orbit-habits/orbit-ui-mobile --ref main -f cycle=review-")))

    // The state holds ids and times, never the text, the sender or the subject.
    const state = readFileSync(stateFile(root), "utf8")
    assert.doesNotMatch(state, /ana|Ana|Horário|lembrete|calendar|followers|Marcos/)
    assert.equal(JSON.parse(state).seen.gmail[0], MAIL.id)

    // An hour later the same mail and reviews come again: nothing is filed, drafted or asked.
    const before = { calls: github.calls.length, gmail: gmail.requests.length }
    assert.deepEqual(await hourlyIntake({ now: NOW + 10 * 60_000, ...options }), [], "a tick within the hour does nothing")
    assert.deepEqual(await hourlyIntake({ now: NOW + HOUR, ...options }), ["intake: nothing new"])
    assert.equal(created(github.calls.slice(before.calls)).length, 0)
    assert.equal(gmail.requests.slice(before.gmail).filter(({ method }) => method !== "GET").length, 0)
    assert.equal(prompts.length, 1)
  } finally {
    rmSync(root, { recursive: true, force: true })
  }
})

test("a bug that an open ticket already holds becomes a report on it, and an item that a stopped tick filed is not filed again", async () => {
  const root = mkdtempSync(join(tmpdir(), "orbit-intake-"))
  try {
    const gmail = recordedGmail()
    const open = [
      { number: 2290, title: "The calendar crashes the app on Android", body: "Seen on staging." },
      { number: 2301, title: "Reply draft for a mail to contact@useorbit.org: Asks how to change the reminder time", body: `...\n\nIntake: gmail:${MAIL.id}` },
    ]
    const github = await recordedGithub({ open })
    const answer = JSON.parse(ANSWER)
    answer[1].duplicateOf = 2290
    const lines = await hourlyIntake({ now: NOW, root, gmail: async () => gmail.client, gh: github.gh, ask: async () => JSON.stringify(answer), tell: () => {} })
    assert.equal(created(github.calls).length, 0, lines.join("\n"))
    const comments = github.calls.filter(([group, action]) => group === "issue" && action === "comment")
    assert.equal(comments.length, 1)
    assert.equal(comments[0][2], "2290")
    assert.match(comments[0].at(-1), /^Another report of this bug came in a Google Play review: The app closes when the calendar opens/)
    assert.equal(gmail.requests.filter(({ method }) => method !== "GET").length, 0)
    assert.ok(lines.includes("intake already filed Intake: gmail:19b4c2d7e8f90a1b in #2301"))
  } finally {
    rmSync(root, { recursive: true, force: true })
  }
})

test("a missing Gmail grant writes one line, and the store reviews still go through", async () => {
  const root = mkdtempSync(join(tmpdir(), "orbit-intake-"))
  try {
    const github = await recordedGithub()
    const answer = JSON.parse(ANSWER).slice(1).map((decision, index) => ({ ...decision, item: index + 1 }))
    const lines = await hourlyIntake({ now: NOW, root, gmail: async () => { throw new Error("the Gmail grant is not in the Keychain") }, gh: github.gh, ask: async () => JSON.stringify(answer), tell: () => {} })
    assert.equal(lines[0], "intake cannot read the mail: the Gmail grant is not in the Keychain")
    assert.equal(created(github.calls).filter(({ labels }) => labels.includes("Bug")).length, 1)
    // The mail was never read, so the next tick still looks back to the same time.
    assert.equal(JSON.parse(readFileSync(stateFile(root), "utf8")).collectedAt, null)
  } finally {
    rmSync(root, { recursive: true, force: true })
  }
})

test("an answer of the model that breaks the rules files nothing and the items wait for the next hour", async () => {
  const root = mkdtempSync(join(tmpdir(), "orbit-intake-"))
  try {
    const gmail = recordedGmail()
    const github = await recordedGithub()
    const lines = await hourlyIntake({ now: NOW, root, gmail: async () => gmail.client, gh: github.gh, ask: async () => "I filed it for you.", tell: () => {} })
    assert.deepEqual(lines, ["intake stopped: the intake model answered no JSON array"])
    assert.equal(created(github.calls).length, 0)
    assert.deepEqual(JSON.parse(readFileSync(stateFile(root), "utf8")).seen, { gmail: [], play: [], appStore: [] })
  } finally {
    rmSync(root, { recursive: true, force: true })
  }
})

test("the intake model runs without tools, and a reply draft never enters the queue", () => {
  const { args } = commandOf({ engine: "claude", home: "~/x", model: "m", effort: "high", cwd: "/w", session: null, tools: false })
  assert.deepEqual(args.slice(args.indexOf("--tools"), args.indexOf("--tools") + 2), ["--tools", ""])
  assert.ok(!args.includes("--disallowedTools"))
  const isolated = commandOf({ engine: "codex", home: "~/x", tools: false })
  assert.equal(isolated.program, "codex")
  assert.deepEqual(isolated.args, ["app-server"])
  assert.throws(() => commandOf({ engine: "agy", model: "m", cwd: "/w", tools: false }), /no isolated intake/)
  const draft = { number: 2301, title: "Reply draft", body: "", labels: [{ name: DRAFT_LABEL }] }
  assert.deepEqual(queueOf([draft]), [])
})
