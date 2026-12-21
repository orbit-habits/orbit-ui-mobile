import assert from "node:assert/strict"
import { createHash, randomBytes } from "node:crypto"
import { spawnSync } from "node:child_process"
import { existsSync } from "node:fs"
import { dirname, join } from "node:path"
import { before, test } from "node:test"
import { fileURLToPath } from "node:url"
import { context, TEST_CODE } from "./app.mjs"

// Signs in to the real Orbit MCP server as an MCP client does: each client with its own callback.
const here = dirname(fileURLToPath(import.meta.url))
const { ports, api: apiCheckout } = context()
const api = `http://localhost:${ports.api}`
const EMAIL = "web0@orbit.test"
const CIMD_CLIENT = "https://antigravity.google/oauth/client-metadata.json"
const CIMD_CALLBACK = "https://antigravity.google/oauth-callback"

// CI runs every factory test with only the ui checkout. The proof of the ticket runs this file where the API checkout and .NET are.
const missing = !existsSync(join(apiCheckout, "src", "Orbit.Api")) ? "the API checkout is not next to this one"
  : spawnSync("dotnet", ["--version"]).error ? "dotnet is not installed, so the API cannot start" : false

before(() => {
  if (missing) return
  const up = spawnSync("node", [join(here, "app.mjs"), "up", "web"], { encoding: "utf8" })
  assert.equal(up.status, 0, up.stdout + up.stderr)
})

/** The auth limit of the API is 10 requests a minute for each address: wait the Retry-After of a 429 and ask again. */
const patient = async (request) => {
  for (let attempt = 0; ; attempt++) {
    const response = await request()
    if (response.status !== 429 || attempt === 3) return response
    await new Promise((resolve) => setTimeout(resolve, Number(response.headers.get("retry-after") ?? 10) * 1000 + 250))
  }
}

const base64Url = (buffer) => buffer.toString("base64url")
const pkce = () => {
  const verifier = base64Url(randomBytes(32))
  return { verifier, challenge: base64Url(createHash("sha256").update(verifier).digest()) }
}

const cookieOf = (response) => response.headers.getSetCookie().map((line) => line.split(";")[0]).join("; ")

const authorize = (clientId, redirectUri, challenge, state) =>
  patient(() => fetch(`${api}/oauth/authorize?${new URLSearchParams({
    response_type: "code", client_id: clientId, redirect_uri: redirectUri,
    code_challenge: challenge, code_challenge_method: "S256", state,
  })}`, { redirect: "manual" }))

const postJson = (path, body, cookie = "") =>
  patient(() => fetch(api + path, { method: "POST", headers: { "content-type": "application/json", cookie }, body: JSON.stringify(body), redirect: "manual" }))

/** Signs in with the test account and returns the consent ticket page address and the browser cookie. */
async function signIn(clientId, redirectUri, challenge, state) {
  const page = await authorize(clientId, redirectUri, challenge, state)
  assert.equal(page.status, 200, "the sign-in page opens")
  const cookie = cookieOf(page)
  assert.equal((await postJson("/oauth/send-code", { email: EMAIL })).status, 200)
  const verified = await postJson("/oauth/verify-code", {
    email: EMAIL, code: TEST_CODE, state, codeChallenge: challenge, redirectUri, clientId,
  }, cookie)
  assert.equal(verified.status, 200, await verified.clone().text())
  const { redirectUrl } = await verified.json()
  return { cookie, consent: api + redirectUrl }
}

const consentPost = (cookie, ticket, fields) =>
  patient(() => fetch(`${api}/oauth/consent${fields.cancel ? "/cancel" : ""}`, {
    method: "POST",
    headers: { "content-type": "application/x-www-form-urlencoded", cookie },
    body: new URLSearchParams({ ticket, ...(fields.cancel ? {} : { access: "requested" }) }),
    redirect: "manual",
  }))

/** Grants consent, reads the 302 without following it, and exchanges the code for a token that lists the MCP tools. */
async function grantAndCallMcp({ clientId, redirectUri, verifier, state, cookie, consent }) {
  const page = await patient(() => fetch(consent, { headers: { cookie } }))
  assert.equal(page.status, 200)
  const html = await page.text()
  const ticket = new URL(consent).searchParams.get("ticket")
  const granted = await consentPost(cookie, ticket, {})
  assert.equal(granted.status, 302)
  const location = new URL(granted.headers.get("location"))
  assert.equal(`${location.origin}${location.pathname}`.replace(/\/$/, ""), new URL(redirectUri).origin + new URL(redirectUri).pathname)
  assert.equal(location.searchParams.get("state"), state)
  const token = await patient(() => fetch(`${api}/oauth/token`, {
    method: "POST",
    headers: { "content-type": "application/x-www-form-urlencoded" },
    body: new URLSearchParams({
      grant_type: "authorization_code", code: location.searchParams.get("code"), code_verifier: verifier,
      redirect_uri: redirectUri, client_id: clientId,
    }),
  }))
  assert.equal(token.status, 200, await token.clone().text())
  const { access_token } = await token.json()
  const headers = { "content-type": "application/json", accept: "application/json, text/event-stream", authorization: `Bearer ${access_token}` }
  const initialized = await fetch(`${api}/mcp`, {
    method: "POST",
    headers,
    body: JSON.stringify({
      jsonrpc: "2.0", id: 0, method: "initialize",
      params: { protocolVersion: "2025-06-18", capabilities: {}, clientInfo: { name: "oauth-flow", version: "1" } },
    }),
  })
  assert.equal(initialized.status, 200, await initialized.clone().text())
  const session = initialized.headers.get("mcp-session-id")
  const tools = await fetch(`${api}/mcp`, {
    method: "POST",
    headers: { ...headers, ...(session ? { "mcp-session-id": session } : {}) },
    body: JSON.stringify({ jsonrpc: "2.0", id: 1, method: "tools/list", params: {} }),
  })
  assert.equal(tools.status, 200, await tools.clone().text())
  assert.match(await tools.text(), /"tools"/)
  return { html }
}

test("a client whose metadata document lists an https callback signs in with that callback", { skip: missing }, async () => {
  const { verifier, challenge } = pkce()
  const state = base64Url(randomBytes(12))
  const { cookie, consent } = await signIn(CIMD_CLIENT, CIMD_CALLBACK, challenge, state)
  const { html } = await grantAndCallMcp({ clientId: CIMD_CLIENT, redirectUri: CIMD_CALLBACK, verifier, state, cookie, consent })
  assert.match(html, /Google Antigravity/)
  assert.match(html, /antigravity\.google/)
  assert.doesNotMatch(html, /oauth-local-callback/)
})

test("a client that registers a loopback callback signs in with another port, and the page warns", { skip: missing }, async () => {
  const registered = await postJson("/oauth/register", { client_name: "Local CLI", redirect_uris: ["http://127.0.0.1:53111/callback"], token_endpoint_auth_method: "none" })
  assert.equal(registered.status, 201)
  const { client_id } = await registered.json()
  const redirectUri = "http://127.0.0.1:61022/callback"
  const { verifier, challenge } = pkce()
  const state = base64Url(randomBytes(12))
  const { cookie, consent } = await signIn(client_id, redirectUri, challenge, state)
  const { html } = await grantAndCallMcp({ clientId: client_id, redirectUri, verifier, state, cookie, consent })
  assert.match(html, /Local CLI/)
  assert.match(html, /oauth-local-callback/)
})

test("a client that registers a private-use scheme callback signs in with it", { skip: missing }, async () => {
  const redirectUri = "com.example.editor:/oauth2/callback"
  const registered = await postJson("/oauth/register", { client_name: "Desktop editor", redirect_uris: [redirectUri], token_endpoint_auth_method: "none" })
  assert.equal(registered.status, 201)
  const { client_id } = await registered.json()
  const { verifier, challenge } = pkce()
  const state = base64Url(randomBytes(12))
  const { cookie, consent } = await signIn(client_id, redirectUri, challenge, state)
  const { html } = await grantAndCallMcp({ clientId: client_id, redirectUri, verifier, state, cookie, consent })
  assert.match(html, /oauth-local-callback/)
})

test("a redirect_uri that the client did not register gets the error page and no redirect", { skip: missing }, async () => {
  const { challenge } = pkce()
  const document = await authorize(CIMD_CLIENT, "https://evil.example/cb", challenge, "x")
  assert.equal(document.status, 400)
  assert.equal(document.headers.get("location"), null)
  const registered = await postJson("/oauth/register", { client_name: "Local CLI", redirect_uris: ["http://127.0.0.1:53111/callback"] })
  const { client_id } = await registered.json()
  for (const other of ["http://127.0.0.1:53111/other", "http://localhost:53111/callback", "https://evil.example/cb"]) {
    const response = await authorize(client_id, other, challenge, "x")
    assert.equal(response.status, 400, other)
    assert.equal(response.headers.get("location"), null, other)
  }
})

test("registration refuses http on a public host and javascript:", { skip: missing }, async () => {
  for (const uri of ["http://evil.example/cb", "javascript:alert(1)", "data:text/html,x", "file:///etc/passwd"]) {
    const response = await postJson("/oauth/register", { client_name: "Bad", redirect_uris: [uri] })
    assert.equal(response.status, 400, uri)
    assert.equal((await response.json()).error, "invalid_redirect_uri", uri)
  }
})

test("the Claude connector registers its https callback and signs in as before", { skip: missing }, async () => {
  const redirectUri = "https://claude.ai/api/mcp/auth_callback"
  const registered = await postJson("/oauth/register", { client_name: "Claude", redirect_uris: [redirectUri], token_endpoint_auth_method: "none" })
  assert.equal(registered.status, 201)
  const { client_id } = await registered.json()
  const { verifier, challenge } = pkce()
  const state = base64Url(randomBytes(12))
  const { cookie, consent } = await signIn(client_id, redirectUri, challenge, state)
  const { html } = await grantAndCallMcp({ clientId: client_id, redirectUri, verifier, state, cookie, consent })
  assert.match(html, /claude\.ai/)
  assert.doesNotMatch(html, /oauth-local-callback/)
})
