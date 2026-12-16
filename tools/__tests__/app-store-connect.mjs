import { generateKeyPairSync, verify } from "node:crypto"
import { readFileSync } from "node:fs"
import { isDeepStrictEqual } from "node:util"
import { apiClient, appStoreToken } from "../lib/app-store-connect.mjs"
import { T } from "./_harness.mjs"

// Schemas copied from Apple's published OpenAPI specification; the fixture `provenance` key names the source.
const apple = JSON.parse(readFileSync(new URL("./fixtures/app-store-connect-testflight-schemas.json", import.meta.url), "utf8"))

/** Returns the violations of a JSON value against a schema of the fixture. A reference outside the fixture is not checked. */
const violations = (schema, value, at = "$") => {
  const node = schema?.$ref ? (apple.schemas[schema.$ref.split("/").pop()] ?? {}) : schema
  if (node.enum && !node.enum.includes(value)) return [`${at}: not in the enum`]
  if (node.type === "array") return Array.isArray(value) ? value.flatMap((item, index) => violations(node.items, item, `${at}[${index}]`)) : [`${at}: not an array`]
  if (node.type === "string") return typeof value === "string" ? [] : [`${at}: not a string`]
  if (node.type !== "object") return []
  if (value === null || typeof value !== "object" || Array.isArray(value)) return [`${at}: not an object`]
  return [
    ...Object.keys(value).filter((key) => !Object.hasOwn(node.properties ?? {}, key)).map((key) => `${at}.${key}: not in the schema`),
    ...(node.required ?? []).filter((key) => !Object.hasOwn(value, key)).map((key) => `${at}.${key}: required`),
    ...Object.entries(node.properties ?? {}).filter(([key]) => Object.hasOwn(value, key)).flatMap(([key, child]) => violations(child, value[key], `${at}.${key}`)),
  ]
}

const rejects = async (promise) => { try { await promise; return null } catch (error) { return error.message } }

/** A fake App Store Connect that records every call and answers with `respond`. */
const recording = (respond) => {
  const calls = []
  const request = async (url, options) => {
    calls.push({ ...options, url: new URL(url) })
    return respond(new URL(url), options)
  }
  return { calls, request }
}

/** A fake that answers each call with the next status of the list, and the wait recorder that stands in for the timer. */
const scripted = (statuses, success) => {
  const waits = []
  const api = recording(() => {
    const status = statuses[api.calls.length - 1]
    return status < 300 ? Response.json(success, { status }) : Response.json({ errors: [{ status: String(status), code: "UNEXPECTED_ERROR", title: "An unexpected error occurred." }] }, { status })
  })
  return { ...api, waits, wait: async (milliseconds) => { waits.push(milliseconds) } }
}

const RETRY_WAITS = "1000,4000,16000"

export const cases = async () => {
  const { privateKey, publicKey } = generateKeyPairSync("ec", { namedCurve: "prime256v1" })
  const [header, claims, signature] = appStoreToken({ keyId: "key", issuerId: "issuer", privateKey }).split(".")
  T("app store: JWT header matches the team-key contract", JSON.stringify(JSON.parse(Buffer.from(header, "base64url"))) === JSON.stringify({ alg: "ES256", kid: "key", typ: "JWT" }))
  T("app store: ES256 signature uses the required JWT encoding", verify("SHA256", Buffer.from(`${header}.${claims}`),
    { key: publicKey, dsaEncoding: "ieee-p1363" }, Buffer.from(signature, "base64url")))
  const payload = JSON.parse(Buffer.from(claims, "base64url"))
  T("app store: JWT is short-lived and scoped to App Store Connect", payload.iss === "issuer" && Number.isInteger(payload.iat) &&
    Math.abs(payload.iat - Date.now() / 1000) < 5 && payload.aud === "appstoreconnect-v1" && payload.exp - payload.iat === 600 &&
    Object.keys(payload).sort().join(",") === "aud,exp,iat,iss")
  const differentHeader = Buffer.from(JSON.stringify({ alg: "ES256", kid: "other", typ: "JWT" })).toString("base64url")
  T("app store: the key identifier is authenticated by the signature", !verify("SHA256", Buffer.from(`${differentHeader}.${claims}`),
    { key: publicKey, dsaEncoding: "ieee-p1363" }, Buffer.from(signature, "base64url")))
  let refused = false
  try { appStoreToken({ keyId: "key", issuerId: "", privateKey }) } catch { refused = true }
  T("app store: a missing credential refuses to sign", refused)

  const paged = recording((url) => Response.json({
    data: [{ type: "betaGroups", id: url.searchParams.get("cursor") ?? "first" }],
    links: { self: String(url), ...(url.searchParams.has("cursor") ? {} : { next: "/v1/betaGroups?cursor=second&limit=2" }) },
  }))
  const resources = await apiClient(() => "token", paged.request).getAll("/v1/betaGroups", { limit: "2" })
  T("app store connect: every page is read to the end with GET, the query and a request deadline", resources.map(({ id }) => id).join() === "first,second" &&
    paged.calls.length === 2 && paged.calls[0].url.href === "https://api.appstoreconnect.apple.com/v1/betaGroups?limit=2" &&
    paged.calls.every((call) => call.method === "GET" && call.signal instanceof AbortSignal && !Object.hasOwn(call.headers, "Content-Type")))

  for (const [label, next] of [
    ["a pagination link to another host", "https://example.org/v1/betaGroups"],
    ["a pagination link to another path", "https://api.appstoreconnect.apple.com/v1/apps"],
    ["a pagination link already read", "/v1/betaGroups"],
  ]) {
    const api = recording((url) => Response.json({ data: [], links: { self: String(url), next } }))
    const message = await rejects(apiClient(() => "token", api.request).getAll("/v1/betaGroups"))
    T(`app store connect: ${label} is refused before any request`, message === "Invalid App Store Connect pagination link" &&
      api.calls.map((call) => call.url.host).join() === "api.appstoreconnect.apple.com")
  }

  // Apple's spec answers POST /v1/betaTesters with 201 and a BetaTesterResponse. The request body and this answer must agree with it.
  const createRequest = { data: { type: "betaTesters", attributes: { email: "person@example.test" }, relationships: { betaGroups: { data: [{ type: "betaGroups", id: "group-1" }] } } } }
  const createdTester = { data: { type: "betaTesters", id: "tester-1", attributes: { email: "person@example.test", inviteType: "EMAIL", state: "INVITED" } }, links: { self: "https://api.appstoreconnect.apple.com/v1/betaTesters/tester-1" } }
  const created = recording(() => Response.json(createdTester, { status: 201 }))
  const answer = await apiClient(() => "token", created.request).post("/v1/betaTesters", createRequest)
  const [createCall] = created.calls
  T("app store connect: a POST sends the body as JSON with its content type and returns the parsed answer", isDeepStrictEqual(answer, createdTester) &&
    created.calls.length === 1 && createCall.method === "POST" && createCall.url.href === "https://api.appstoreconnect.apple.com/v1/betaTesters" &&
    createCall.headers["Content-Type"] === "application/json" && createCall.body === JSON.stringify(createRequest))

  T("app store connect: the create request and its answer match Apple's schemas", violations({ $ref: "#/components/schemas/BetaTesterCreateRequest" }, createRequest).length === 0 &&
    violations({ $ref: "#/components/schemas/BetaTesterResponse" }, createdTester).length === 0)

  let tokens = 0
  const signed = recording((url, options) => (options.method === "POST" ? Response.json(createdTester, { status: 201 }) : Response.json({ data: [], links: { self: String(url) } })))
  const client = apiClient(() => `token-${++tokens}`, signed.request)
  await client.getAll("/v1/betaGroups")
  await client.post("/v1/betaTesters", createRequest)
  T("app store connect: each request signs its own token", tokens === 2 && signed.calls.map((call) => call.headers.Authorization).join() === "Bearer token-1,Bearer token-2")

  const denied = await rejects(apiClient(() => "token", async () => new Response("{}", { status: 403 })).getAll("/v1/betaGroups"))
  T("app store connect: an HTTP failure names the method, the path and the status", denied === "App Store Connect GET /v1/betaGroups failed (HTTP 403)")
  const detailed = await rejects(apiClient(() => "token", async () => Response.json({ errors: [{ id: "e1", status: "409", code: "STATE_ERROR", title: "The request cannot be fulfilled because of the state of another resource.", detail: "Tester(s) cannot be assigned: person@example.test" }] }, { status: 409 })).post("/v1/betaTesters", {}))
  T("app store connect: a failure adds the first error's code and title and never the detail", detailed === 'App Store Connect POST /v1/betaTesters failed (HTTP 409): STATE_ERROR "The request cannot be fulfilled because of the state of another resource."')
  const addressed = await rejects(apiClient(() => "token", async () => Response.json({ errors: [{ status: "409", code: "ENTITY_ERROR", title: "Tester person@example.test exists", detail: "x" }] }, { status: 409 })).post("/v1/betaTesters", {}))
  T("app store connect: an e-mail address inside an error title is replaced", addressed === 'App Store Connect POST /v1/betaTesters failed (HTTP 409): ENTITY_ERROR "Tester [address] exists"')
  const notJson = await rejects(apiClient(() => "token", async () => new Response("<html>bad gateway</html>", { status: 502 }), async () => {}).getAll("/v1/betaGroups"))
  T("app store connect: a failure with a body that is not an error document keeps the short message", notJson === "App Store Connect GET /v1/betaGroups failed (HTTP 502)")
  const shapeless = await rejects(apiClient(() => "token", async () => Response.json({ errors: [] })).getAll("/v1/betaGroups"))
  T("app store connect: a page without a data array is refused", shapeless === "Invalid App Store Connect response for /v1/betaGroups")

  const emptyPage = { data: [{ type: "betaTesters", id: "tester-1" }], links: { self: "https://api.appstoreconnect.apple.com/v1/betaGroups/group-1/betaTesters" } }
  let retryTokens = 0
  const recovered = scripted([500, 200], emptyPage)
  const recoveredTesters = await apiClient(() => `token-${++retryTokens}`, recovered.request, recovered.wait).getAll("/v1/betaGroups/group-1/betaTesters")
  T("app store connect: a GET that gets a 500 and then a 200 passes after one wait, with a new token and deadline on each attempt", recoveredTesters.map(({ id }) => id).join() === "tester-1" &&
    recovered.calls.length === 2 && recovered.waits.join() === "1000" && recovered.calls.map((call) => call.headers.Authorization).join() === "Bearer token-1,Bearer token-2" &&
    recovered.calls[0].signal !== recovered.calls[1].signal)

  for (const status of [500, 429]) {
    const down = scripted([status, status, status, status, status], emptyPage)
    const message = await rejects(apiClient(() => "token", down.request, down.wait).getAll("/v1/betaGroups/group-1/betaTesters"))
    T(`app store connect: a GET that gets a ${status} on each attempt stops at the attempt limit with the unchanged message`,
      message === `App Store Connect GET /v1/betaGroups/group-1/betaTesters failed (HTTP ${status}): UNEXPECTED_ERROR "An unexpected error occurred."` &&
      down.calls.length === 4 && down.waits.join() === RETRY_WAITS, `${down.calls.length} calls, waits ${down.waits.join()}, message ${message}`)
  }

  for (const [label, call] of [["GET", (client) => client.getAll("/v1/betaGroups")], ["POST", (client) => client.post("/v1/betaTesters", createRequest)]]) {
    const refused = scripted([400, 200], emptyPage)
    const message = await rejects(call(apiClient(() => "token", refused.request, refused.wait)))
    T(`app store connect: a ${label} that gets a 400 fails on the first attempt`, message?.includes("failed (HTTP 400)") === true && refused.calls.length === 1 && refused.waits.length === 0,
      `${refused.calls.length} calls, message ${message}`)
  }

  const secondPage = recording((url) => {
    if (url.searchParams.has("cursor") && secondPage.calls.length === 2) return new Response("{}", { status: 503 })
    return Response.json({ data: [{ type: "betaGroups", id: url.searchParams.get("cursor") ?? "first" }], links: { self: String(url), ...(url.searchParams.has("cursor") ? {} : { next: "/v1/betaGroups?cursor=second" }) } })
  })
  const bothPages = await apiClient(() => "token", secondPage.request, async () => {}).getAll("/v1/betaGroups")
  T("app store connect: a 503 on a later page repeats that page only", bothPages.map(({ id }) => id).join() === "first,second" &&
    secondPage.calls.map((call) => call.url.search).join() === ",?cursor=second,?cursor=second")

  // The API reference documents no repeat-safe POST after a server error: the first POST can have created the resource.
  // A 429 is different: "the API rejects requests with an HTTP 429 response" (Identifying Rate Limits).
  for (const status of [500]) {
    const uncertain = scripted([status, 201], createdTester)
    const message = await rejects(apiClient(() => "token", uncertain.request, uncertain.wait).post("/v1/betaTesters", createRequest))
    T(`app store connect: a POST that gets a ${status} has one attempt, because the first request can have created the record`,
      message === `App Store Connect POST /v1/betaTesters failed (HTTP ${status}): UNEXPECTED_ERROR "An unexpected error occurred."` && uncertain.calls.length === 1 && uncertain.waits.length === 0,
      `${uncertain.calls.length} calls, message ${message}`)
  }
  // Node's fetch throws a TypeError "fetch failed" with a system error cause when the connection fails before an answer.
  const offline = () => Object.assign(new TypeError("fetch failed"), { cause: Object.assign(new Error("connect ECONNRESET"), { code: "ECONNRESET" }) })
  const timeout = () => new DOMException("The operation was aborted due to timeout", "TimeoutError")
  /** A fake whose first `failures` calls throw `thrown()`, and the wait recorder that stands in for the timer. */
  const throwing = (failures, success, thrown = offline) => {
    const waits = []
    const api = recording(() => { if (api.calls.length <= failures) throw thrown(); return Response.json(success, { status: 200 }) })
    return { ...api, waits, wait: async (milliseconds) => { waits.push(milliseconds) } }
  }
  const reconnected = throwing(2, emptyPage)
  const reconnectedTesters = await apiClient(() => "token", reconnected.request, reconnected.wait).getAll("/v1/betaGroups/group-1/betaTesters")
  T("app store connect: a GET whose connection fails twice and then answers 200 passes after two waits", reconnectedTesters.map(({ id }) => id).join() === "tester-1" &&
    reconnected.calls.length === 3 && reconnected.waits.join() === "1000,4000", `${reconnected.calls.length} calls, waits ${reconnected.waits.join()}`)
  const unreachable = throwing(Infinity, emptyPage)
  const unreachableMessage = await rejects(apiClient(() => "token", unreachable.request, unreachable.wait).getAll("/v1/builds"))
  T("app store connect: a GET whose connection fails on each attempt stops at the attempt limit and names the method, path and cause",
    unreachableMessage === "App Store Connect GET /v1/builds failed: fetch failed (ECONNRESET)" && unreachable.calls.length === 4 && unreachable.waits.join() === RETRY_WAITS,
    `${unreachable.calls.length} calls, waits ${unreachable.waits.join()}, message ${unreachableMessage}`)
  const slow = throwing(1, emptyPage, timeout)
  const slowTesters = await apiClient(() => "token", slow.request, slow.wait).getAll("/v1/betaGroups/group-1/betaTesters")
  T("app store connect: a GET that passes the request deadline gets the next attempt", slowTesters.map(({ id }) => id).join() === "tester-1" && slow.waits.join() === "1000")
  const lostPost = throwing(1, createdTester)
  const lostPostMessage = await rejects(apiClient(() => "token", lostPost.request, lostPost.wait).post("/v1/betaTesters", createRequest))
  T("app store connect: a POST whose request throws has one attempt, because the request can have arrived",
    lostPostMessage === "App Store Connect POST /v1/betaTesters failed: fetch failed (ECONNRESET)" && lostPost.calls.length === 1 && lostPost.waits.length === 0,
    `${lostPost.calls.length} calls, message ${lostPostMessage}`)
  const stalled = (status) => new Response(new ReadableStream({ start: (controller) => controller.error(timeout()) }), { status })
  for (const status of [200, 503]) {
    const cut = recording(() => (cut.calls.length === 1 ? stalled(status) : Response.json(emptyPage)))
    const message = await rejects(apiClient(() => "token", cut.request, async () => {}).getAll("/v1/builds"))
    T(`app store connect: a GET whose ${status} answer stalls after the headers gets the next attempt`, message === null && cut.calls.length === 2,
      `${cut.calls.length} calls, message ${message}`)
  }
  const cutPost = recording(() => stalled(201))
  const cutPostMessage = await rejects(apiClient(() => "token", cutPost.request, async () => {}).post("/v1/betaTesters", createRequest))
  T("app store connect: a POST whose answer stalls after the headers has one attempt and names the method and path",
    cutPostMessage === "App Store Connect POST /v1/betaTesters failed: The operation was aborted due to timeout" && cutPost.calls.length === 1,
    `${cutPost.calls.length} calls, message ${cutPostMessage}`)
  const garbled = await rejects(apiClient(() => "token", async () => new Response("person@example.test", { status: 201 })).post("/v1/betaTesters", createRequest))
  T("app store connect: an unreadable answer never prints an e-mail address", garbled?.startsWith("App Store Connect POST /v1/betaTesters failed: ") === true &&
    garbled.includes("[address]") && !garbled.includes("person@"), `message ${garbled}`)
  const limited = scripted([429, 201], createdTester)
  const limitedAnswer = await apiClient(() => "token", limited.request, limited.wait).post("/v1/betaTesters", createRequest)
  T("app store connect: a POST that Apple refused with a 429 is sent again with the same body", isDeepStrictEqual(limitedAnswer, createdTester) && limited.waits.join() === "1000" &&
    limited.calls.length === 2 && limited.calls.every((call) => call.method === "POST" && call.body === JSON.stringify(createRequest)))
  const alwaysLimited = scripted([429, 429, 429, 429, 429], createdTester)
  const limitedMessage = await rejects(apiClient(() => "token", alwaysLimited.request, alwaysLimited.wait).post("/v1/betaTesters", createRequest))
  T("app store connect: a POST that gets a 429 on each attempt stops at the attempt limit", limitedMessage?.includes("POST /v1/betaTesters failed (HTTP 429)") === true &&
    alwaysLimited.calls.length === 4 && alwaysLimited.waits.join() === RETRY_WAITS)
}
