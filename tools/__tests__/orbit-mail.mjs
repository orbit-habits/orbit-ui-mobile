import { readFileSync } from "node:fs"
import { collectMail, draftReply, gmailClient } from "../orbit-mail.mjs"
import { T, same } from "./_harness.mjs"

const SINCE = Date.parse("2026-11-21T07:10:32Z")
const message = (id, text = "Oi", headers = []) => ({ id, threadId: `t-${id}`, internalDate: "1766491200000", snippet: text,
  payload: { mimeType: "multipart/alternative", headers: [{ name: "From", value: "Pessoa <person@example.org>" }, { name: "Subject", value: "Uma dúvida" },
    { name: "Message-ID", value: `<${id}@example.org>` }, ...headers],
  parts: [{ mimeType: "text/plain", body: { size: Buffer.byteLength(text), data: Buffer.from(text).toString("base64url") } }] } })
const rejects = async (promise) => { try { await promise; return null } catch (error) { return error.message } }

export const cases = async () => {
  const calls = []
  let drafts = []
  const request = async (address, options) => {
    const url = new URL(address)
    calls.push({ url, options })
    if (url.pathname.endsWith("/messages")) {
      return url.searchParams.has("pageToken")
        ? Response.json({ messages: [{ id: "m2", threadId: "t-m2" }], resultSizeEstimate: 1 })
        : Response.json({ messages: [{ id: "m1", threadId: "t-m1" }, { id: "m0", threadId: "t-m0" }], nextPageToken: "page-2", resultSizeEstimate: 3 })
    }
    if (url.pathname.endsWith("/drafts")) {
      if (options.method === "POST") { drafts = [{ id: "draft-1", message: { id: "dm1", threadId: "t-m1" } }]; return Response.json(drafts[0]) }
      return Response.json(drafts.length ? { drafts } : {})
    }
    return Response.json(message(url.pathname.split("/").at(-1)))
  }
  const client = gmailClient("access", request)
  const items = await collectMail(client, { seen: new Set(["m0"]), since: SINCE })
  same("mail: every page is read and a seen id is not read again", items.map((item) => item.id), ["m1", "m2"])
  T("mail: a message gives its text, headers and thread", items[0].bodies[0].text === "Oi" && items[0].subject === "Uma dúvida" &&
    items[0].from === "Pessoa <person@example.org>" && items[0].threadId === "t-m1" && items[0].bodiesComplete === true)
  T("mail: the listing covers every received label after the start time", calls.filter(({ url }) => url.pathname.endsWith("/messages")).every(({ url }) =>
    url.searchParams.get("includeSpamTrash") === "true" && url.searchParams.get("q") === `-in:sent -in:drafts after:${SINCE / 1000}`))
  T("mail: no seen message is read", !calls.some(({ url }) => url.pathname.endsWith("/messages/m0")))

  const draft = await draftReply(client, items[0], "Olá, vamos ver isso.")
  const posted = calls.filter(({ options }) => options.method === "POST")
  const sent = JSON.parse(posted[0].options.body).message
  const mime = Buffer.from(sent.raw, "base64url").toString("utf8")
  T("mail: a reply draft keeps the thread, the headers and the text", draft.draftId === "draft-1" && draft.created && sent.threadId === "t-m1" &&
    mime.includes("In-Reply-To: <m1@example.org>") && mime.includes("To: Pessoa <person@example.org>") &&
    mime.includes(`Subject: =?UTF-8?B?${Buffer.from("Re: Uma dúvida").toString("base64")}?=`) &&
    Buffer.from(mime.split("\r\n\r\n")[1], "base64").toString("utf8") === "Olá, vamos ver isso.")
  const again = await draftReply(client, items[0], "Olá")
  T("mail: the draft of a message is made once, found again by its Message-ID", !again.created && again.draftId === "draft-1" &&
    calls.filter(({ options }) => options.method === "POST").length === 1 &&
    calls.filter(({ url }) => url.pathname.endsWith("/drafts")).every(({ url, options }) => options.method === "POST" || url.searchParams.get("q") === `rfc822msgid:auto-work.${Buffer.from("m1").toString("hex")}@useorbit.org`))
  T("mail: no request sends a message", calls.every(({ url }) => !/\/send$/.test(url.pathname)))
  T("mail: the client has no send operation", !Object.keys(client).some((name) => /send/i.test(name)))

  let unsafePost = false
  const injected = { ...items[1], replyTo: "person@example.org\r\nBcc: someone@example.org" }
  const refused = await rejects(draftReply({ listDrafts: async () => ({}), createDraft: async () => { unsafePost = true } }, injected, "Reply"))
  T("mail: an injected header is refused before a draft exists", refused === "Invalid reply header" && !unsafePost)

  const captured = JSON.parse(readFileSync(new URL("./fixtures/gmail-rate-limit-403.json", import.meta.url), "utf8"))
  const userLimit = structuredClone(captured)
  userLimit.error.errors[0].reason = "userRateLimitExceeded"
  const answers = { r1: [() => Response.json(captured, { status: 403 })], r2: [() => Response.json(userLimit, { status: 403 })],
    r3: [() => new Response("Too many requests: User-rate limit exceeded", { status: 429 })] }
  const reads = []
  let clock = 0
  const waits = []
  const pacing = { now: () => clock, sleep: async (milliseconds) => { waits.push(milliseconds); clock += milliseconds }, random: () => 0.5 }
  const limited = gmailClient("access", async (address) => {
    const url = new URL(address)
    if (url.pathname.endsWith("/messages")) return Response.json({ messages: ["r1", "r2", "r3"].map((id) => ({ id, threadId: `t-${id}` })) })
    const id = url.pathname.split("/").at(-1)
    reads.push(id)
    return answers[id]?.shift()?.() ?? Response.json(message(id))
  }, pacing)
  const limitedItems = await collectMail(limited, { since: SINCE })
  T("mail: a per-minute Gmail rate limit is retried instead of failing the intake", limitedItems.length === 3 && limitedItems.every((item) => item.bodies[0]?.text === "Oi"))
  T("mail: each rate-limited read is retried once after its backoff", reads.join(",") === "r1,r1,r2,r2,r3,r3" &&
    waits.length === 3 && waits.every((milliseconds) => milliseconds >= 1_000 && milliseconds < 2_000))

  let forbiddenReads = 0
  const forbiddenWaits = []
  const forbidden = gmailClient("access", async (address) => {
    if (new URL(address).pathname.endsWith("/messages")) return Response.json({ messages: [{ id: "f1", threadId: "t-f1" }] })
    forbiddenReads++
    return Response.json({ error: { code: 403, message: "Request had insufficient authentication scopes.",
      errors: [{ domain: "global", reason: "insufficientPermissions", message: "Insufficient Permission" }] } }, { status: 403 })
  }, { now: () => 0, sleep: async (milliseconds) => { forbiddenWaits.push(milliseconds) }, random: () => 0.5 })
  T("mail: a 403 that is not a rate limit fails at once with its reason",
    (await rejects(collectMail(forbidden, { since: SINCE }))) === "Gmail GET failed (HTTP 403 insufficientPermissions)" && forbiddenReads === 1 && forbiddenWaits.length === 0)

  for (const variant of ["unavailable", "malformed", "truncated"]) {
    const external = gmailClient("access", async (address) => {
      const url = new URL(address)
      if (url.pathname.endsWith("/messages")) return Response.json({ messages: [{ id: "a1", threadId: "t-a1" }] })
      if (url.pathname.endsWith("/attachments/external-part")) {
        if (variant === "unavailable") return new Response("{}", { status: 500 })
        return Response.json(variant === "malformed" ? { size: 3, data: "*not base64*" } : { size: 99, data: Buffer.from("Oi").toString("base64url") })
      }
      return Response.json({ id: "a1", threadId: "t-a1", payload: { mimeType: "text/plain", headers: [], body: { size: 99, attachmentId: "external-part" } } })
    })
    const [item] = await collectMail(external, { since: SINCE })
    T(`mail: an ${variant} external text part marks the message incomplete`, item.bodiesComplete === false && item.bodies[0].unreadable === true)
  }
}
