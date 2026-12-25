/**
 * The Orbit mailbox (contact@useorbit.org) for the hourly intake of the factory (`factory/intake.mjs`): it reads new mail and
 * saves reply drafts. It never sends: the client has no send operation, so a reply always waits in Drafts for the owner.
 * Restored from `tools/orbit-mail.mjs` and `tools/lib/auto-work-google.mjs` at 3d70e9ed6^ (orbit-habits/orbit-tickets#2236).
 *
 * Fields: https://gmail.googleapis.com/$discovery/rest?version=v1 (revision 20261214, read 2026-12-23):
 * users.messages.list (q, includeSpamTrash, maxResults, pageToken; messages[].id, nextPageToken), users.messages.get with
 * format=full (id, threadId, internalDate, snippet, payload.headers, payload.parts, body.data, body.attachmentId, body.size),
 * users.messages.attachments.get, users.drafts.list (q) and users.drafts.create ({ message: { threadId, raw } }).
 */
import { spawnSync } from "node:child_process"

export const MAILBOX = "contact@useorbit.org"
export const GMAIL_SCOPES = ["https://www.googleapis.com/auth/gmail.readonly", "https://www.googleapis.com/auth/gmail.compose"]
const KEYCHAIN_SERVICE = "org.useorbit.auto-work.gmail"

export const readGmailCredential = (execute = spawnSync) => {
  const result = execute("/usr/bin/security", ["find-generic-password", "-a", MAILBOX, "-s", KEYCHAIN_SERVICE, "-w"], { encoding: "utf8" })
  if (result.status !== 0) throw new Error(`the Gmail grant of ${MAILBOX} is not in the Keychain (service ${KEYCHAIN_SERVICE}); authorize it with tools/authorize-orbit-mail.mjs of 3d70e9ed6^`)
  try {
    const credential = JSON.parse(Buffer.from(result.stdout.trim(), "base64").toString("utf8"))
    if (![credential.client_id, credential.client_secret, credential.refresh_token].every((value) => typeof value === "string" && value)) throw new Error()
    return credential
  } catch { throw new Error("Invalid Gmail Keychain credential") }
}

export const storeGmailCredential = (credential, execute = spawnSync) => {
  const encoded = Buffer.from(JSON.stringify(credential)).toString("base64")
  const result = execute("/usr/bin/security", ["-i"], { encoding: "utf8",
    input: `add-generic-password -U -a ${MAILBOX} -s ${KEYCHAIN_SERVICE} -w ${encoded}\n` })
  if (result.status !== 0) throw new Error("Could not store Gmail credential in Keychain")
  const confirmed = readGmailCredential(execute)
  if (["client_id", "client_secret", "refresh_token"].some((key) => confirmed[key] !== credential[key])) throw new Error("Keychain write was not confirmed")
}

export const googleToken = async (parameters, request = fetch) => {
  const response = await request("https://oauth2.googleapis.com/token", { method: "POST",
    headers: { "Content-Type": "application/x-www-form-urlencoded" }, body: new URLSearchParams(parameters),
    signal: AbortSignal.timeout(30_000) })
  if (!response.ok) throw new Error(`Google token exchange failed (HTTP ${response.status}); reauthorize if revoked`)
  let token
  try { token = await response.json() } catch { throw new Error("Google token response is not valid JSON") }
  if (typeof token.access_token !== "string" || !token.access_token) throw new Error("Google token response has no access token")
  if (token.refresh_token !== undefined && (typeof token.refresh_token !== "string" || !token.refresh_token)) throw new Error("Google token response has an invalid refresh token")
  return token
}

/**
 * Gmail quota units per method and the per-user budget, from
 * https://developers.google.com/workspace/gmail/api/reference/quota (messages.get costs 60 with format full).
 */
const QUOTA_UNITS = Object.freeze({ profile: 1, list: 5, read: 60, readAttachment: 20, listDrafts: 5, createDraft: 10 })
const UNITS_PER_MINUTE = 6_000
const QUOTA_WINDOW_MILLISECONDS = 60_000
/**
 * Rate-limit reasons and the exponential backoff from one second, from
 * https://developers.google.com/workspace/gmail/api/guides/handle-errors.
 */
const RATE_LIMIT_REASONS = new Set(["rateLimitExceeded", "userRateLimitExceeded"])
const MAXIMUM_ATTEMPTS = 7
const systemPacing = Object.freeze({ now: () => Date.now(), sleep: (milliseconds) => new Promise((resolve) => setTimeout(resolve, milliseconds)), random: Math.random })

/** Spends quota units inside a sliding minute, so sequential reads stay under the per-user budget. */
const quotaPacer = ({ now, sleep }) => {
  const spent = []
  return async (units) => {
    for (;;) {
      while (spent.length && now() - spent[0].at >= QUOTA_WINDOW_MILLISECONDS) spent.shift()
      if (spent.reduce((total, entry) => total + entry.units, 0) + units <= UNITS_PER_MINUTE) break
      await sleep(spent[0].at + QUOTA_WINDOW_MILLISECONDS - now())
    }
    spent.push({ at: now(), units })
  }
}

const errorReason = async (response) => {
  try { return (await response.json()).error?.errors?.find((entry) => typeof entry?.reason === "string")?.reason ?? "" } catch { return "" }
}

/** Reads and drafts only: no path of this client sends a message. */
export const gmailClient = (accessToken, request = fetch, pacing = systemPacing) => {
  const spend = quotaPacer(pacing)
  const call = async (operation, method, path, parameters = {}, body) => {
    const allowed = method === "GET" && /^(profile|messages|messages\/[^/?]+(?:\/attachments\/[^/?]+)?|drafts)$/.test(path) || method === "POST" && path === "drafts"
    if (!allowed) throw new Error("Gmail operation is outside the intake client")
    const url = new URL(`https://gmail.googleapis.com/gmail/v1/users/${MAILBOX}/${path}`)
    url.search = new URLSearchParams(parameters).toString()
    for (let attempt = 1; ; attempt++) {
      await spend(QUOTA_UNITS[operation])
      const response = await request(url, { method, headers: { Authorization: `Bearer ${accessToken}`, "Content-Type": "application/json" },
        ...(body ? { body: JSON.stringify(body) } : {}), signal: AbortSignal.timeout(30_000) })
      if (response.ok) return response.json()
      const reason = response.status === 403 || response.status === 429 ? await errorReason(response) : ""
      const failure = `Gmail ${method} failed (HTTP ${response.status}${reason ? ` ${reason}` : ""})`
      if (response.status !== 429 && !(response.status === 403 && RATE_LIMIT_REASONS.has(reason))) throw new Error(failure)
      if (attempt >= MAXIMUM_ATTEMPTS) throw new Error(`${failure} after ${attempt} attempts`)
      await pacing.sleep(2 ** (attempt - 1) * 1_000 + Math.floor(pacing.random() * 1_000))
    }
  }
  return Object.freeze({
    profile: () => call("profile", "GET", "profile"),
    list: (parameters) => call("list", "GET", "messages", parameters),
    read: (id) => call("read", "GET", `messages/${encodeURIComponent(id)}`, { format: "full" }),
    readAttachment: (messageId, attachmentId) => call("readAttachment", "GET", `messages/${encodeURIComponent(messageId)}/attachments/${encodeURIComponent(attachmentId)}`),
    listDrafts: (parameters) => call("listDrafts", "GET", "drafts", parameters),
    createDraft: (message) => call("createDraft", "POST", "drafts", {}, { message }),
  })
}

export const authenticatedGmail = async ({ read = readGmailCredential, store = storeGmailCredential, request = fetch } = {}) => {
  const credential = read()
  const token = await googleToken({ client_id: credential.client_id, client_secret: credential.client_secret,
    refresh_token: credential.refresh_token, grant_type: "refresh_token" }, request)
  const client = gmailClient(token.access_token, request)
  if ((await client.profile()).emailAddress?.toLowerCase() !== MAILBOX) throw new Error("OAuth account must be the Orbit mailbox")
  if (token.refresh_token && token.refresh_token !== credential.refresh_token) store({ ...credential, refresh_token: token.refresh_token })
  return client
}

export const mailHeader = (message, name) => message.payload?.headers?.find((header) => header.name.toLowerCase() === name.toLowerCase())?.value ?? ""
const cleanHeader = (value) => value.replace(/[\r\n]+[ \t]+/g, " ")
/** The Message-ID of the one reply draft of a message, so a draft that an interrupted tick saved is found again and never doubled. */
const replyMarker = (id) => `<auto-work.${Buffer.from(id).toString("hex")}@useorbit.org>`

const messageBodies = async (client, messageId, part) => {
  const contents = { bodies: [], bodiesComplete: true }
  if (part?.mimeType?.startsWith("text/")) {
    const attachmentId = part.body?.attachmentId
    const identity = { mimeType: part.mimeType, ...(attachmentId ? { attachmentId } : {}) }
    try {
      const body = attachmentId ? await client.readAttachment(messageId, attachmentId) : part.body
      if (typeof body?.data !== "string" || !/^[A-Za-z0-9_-]*={0,2}$/.test(body.data)) throw new Error("Unreadable text body")
      const decoded = Buffer.from(body.data, "base64url")
      if (attachmentId && (!Number.isInteger(body.size) || body.size !== decoded.length)) throw new Error("Incomplete attachment body")
      contents.bodies.push({ ...identity, text: decoded.toString("utf8") })
    } catch {
      contents.bodiesComplete = false
      contents.bodies.push({ ...identity, unreadable: true })
    }
  }
  for (const child of part?.parts ?? []) {
    const nested = await messageBodies(client, messageId, child)
    contents.bodies.push(...nested.bodies)
    contents.bodiesComplete &&= nested.bodiesComplete
  }
  return contents
}

/** Received mail in every label, spam and trash too, so a person's mail that Gmail misfiled still reaches the intake. */
const receivedSince = (since) => ({ q: `-in:sent -in:drafts after:${Math.floor(since / 1000)}`, includeSpamTrash: "true", maxResults: "500" })

/**
 * Every message received after `since` (epoch milliseconds) whose id is not in `seen`, read in full. The caller keeps only
 * the ids: the text, sender and subject live in Gmail and in memory for one tick.
 */
export const collectMail = async (client, { seen = new Set(), since }) => {
  const collected = []
  let pageToken
  do {
    const page = await client.list({ ...receivedSince(since), ...(pageToken ? { pageToken } : {}) })
    for (const entry of page.messages ?? []) {
      if (typeof entry.id !== "string") throw new Error("Invalid Gmail message identity")
      if (seen.has(entry.id)) continue
      const message = await client.read(entry.id)
      if (message.id !== entry.id || typeof message.threadId !== "string") throw new Error("Invalid Gmail message identity")
      const { bodies, bodiesComplete } = await messageBodies(client, message.id, message.payload)
      collected.push({ id: message.id, threadId: message.threadId, internalDate: message.internalDate, from: mailHeader(message, "From"),
        replyTo: mailHeader(message, "Reply-To") || mailHeader(message, "From"), subject: mailHeader(message, "Subject"),
        messageId: mailHeader(message, "Message-ID"), references: mailHeader(message, "References"), bodies, bodiesComplete, snippet: message.snippet })
    }
    pageToken = page.nextPageToken
  } while (pageToken)
  return collected
}

const replyMessage = (item, text) => {
  if (typeof text !== "string" || !text.trim()) throw new Error("Reply text is required")
  const headers = { From: MAILBOX, To: cleanHeader(item.replyTo), Subject: `=?UTF-8?B?${Buffer.from(/^re:/i.test(item.subject) ? item.subject : `Re: ${item.subject}`).toString("base64")}?=`,
    "Message-ID": replyMarker(item.id), "In-Reply-To": cleanHeader(item.messageId), References: cleanHeader(`${item.references} ${item.messageId}`.trim()),
    "MIME-Version": "1.0", "Content-Type": "text/plain; charset=UTF-8", "Content-Transfer-Encoding": "base64" }
  if (Object.values(headers).some((value) => /[\r\n]/.test(value))) throw new Error("Invalid reply header")
  const body = Buffer.from(text).toString("base64").match(/.{1,76}/g).join("\r\n")
  return { threadId: item.threadId, raw: Buffer.from(Object.entries(headers).map(([name, value]) => `${name}: ${value}`).join("\r\n") + "\r\n\r\n" + body).toString("base64url") }
}

/** Saves the reply to one collected message as a Gmail draft in its thread, once. Returns the draft id and whether it is new. */
export const draftReply = async (client, item, text) => {
  const message = replyMessage(item, text)
  const existing = await client.listDrafts({ q: `rfc822msgid:${replyMarker(item.id).slice(1, -1)}`, maxResults: "1" })
  const found = existing.drafts?.[0]?.id
  if (found) return { draftId: found, created: false }
  const draft = await client.createDraft(message)
  if (typeof draft?.id !== "string" || !draft.id) throw new Error("Gmail did not return a draft id")
  return { draftId: draft.id, created: true }
}
