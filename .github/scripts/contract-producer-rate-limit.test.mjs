import assert from "node:assert/strict"
import { execFileSync, spawn } from "node:child_process"
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs"
import { createServer } from "node:https"
import { tmpdir } from "node:os"
import { dirname, join, resolve } from "node:path"
import { fileURLToPath } from "node:url"
import test from "node:test"

const root = resolve(dirname(fileURLToPath(import.meta.url)), "../..")
const shared = join(root, "packages/shared/scripts")
const fixtures = join(shared, "__fixtures__")

/**
 * The Guards job reads the pinned API from raw.githubusercontent.com, which answers 429 when the runners ask too often
 * (orbit-habits/orbit-tickets#3093). curl reads `connect-to` from `$CURL_HOME/.curlrc`, so the real fetch reaches this local
 * stand-in of GitHub with no change to the code under test. The same stand-in answers for api.github.com, the second source of
 * the pinned API when raw.githubusercontent.com is down (orbit-habits/orbit-tickets#3099).
 */
async function fakeGitHub(answer, answerApi = (url, response) => response.writeHead(500).end("unexpected")) {
  const scratch = mkdtempSync(join(tmpdir(), "contract-producer-"))
  execFileSync("openssl", ["req", "-x509", "-newkey", "rsa:2048", "-nodes", "-days", "1", "-subj", "/CN=raw.githubusercontent.com",
    "-keyout", join(scratch, "key.pem"), "-out", join(scratch, "cert.pem")], { stdio: "ignore" })
  const requests = []
  const hosts = []
  const server = createServer({ key: readFileSync(join(scratch, "key.pem")), cert: readFileSync(join(scratch, "cert.pem")) }, (request, response) => {
    if (request.headers.host === "api.github.com") {
      hosts.push({ url: request.url, accept: request.headers.accept, authorization: request.headers.authorization })
      answerApi(request.url, response)
      return
    }
    requests.push(request.url)
    answer(request.url, requests.filter((url) => url === request.url).length, response)
  })
  await new Promise((done) => server.listen(0, "127.0.0.1", done))
  const port = server.address().port
  writeFileSync(join(scratch, ".curlrc"),
    `connect-to = "raw.githubusercontent.com:443:127.0.0.1:${port}"\nconnect-to = "api.github.com:443:127.0.0.1:${port}"\ninsecure\n`)
  return { scratch, requests, api: hosts, close: () => { server.close(); rmSync(scratch, { recursive: true, force: true }) } }
}

/** Resolves the committed contract pin the way `generate-contract.mjs --check` does, in a child so the blocking curl leaves this server free. */
function resolvePinnedContract(curlHome, extra = {}) {
  const script = `import { readContract, resolveContract } from ${JSON.stringify(join(shared, "contract-source.mjs"))}
process.stdout.write(resolveContract(readContract()).info.title)`
  const env = { ...process.env, CURL_HOME: curlHome }
  for (const name of ["GITHUB_TOKEN", "https_proxy", "HTTPS_PROXY", "all_proxy", "ALL_PROXY", "NODE_TEST_CONTEXT"]) delete env[name]
  Object.assign(env, extra)
  return new Promise((done) => {
    const child = spawn(process.execPath, ["--input-type=module", "-e", script], { env })
    let stdout = ""
    let stderr = ""
    child.stdout.on("data", (chunk) => (stdout += chunk))
    child.stderr.on("data", (chunk) => (stderr += chunk))
    child.on("close", (code) => done({ code, stdout, stderr }))
  })
}

const fixtureFor = (url) => join(fixtures, url.endsWith("/OpenApi/artifacts.json") ? "artifacts.json" : url.split("/").pop())

test("the pinned API is read after GitHub answers 429 Too Many Requests", async () => {
  const github = await fakeGitHub((url, attempt, response) => {
    if (attempt === 1) {
      response.writeHead(429, { "Retry-After": "1" }).end("rate limited")
      return
    }
    response.writeHead(200, { "Content-Type": "application/json" }).end(readFileSync(fixtureFor(url)))
  })
  try {
    const result = await resolvePinnedContract(github.scratch)
    assert.equal(result.code, 0, result.stderr)
    assert.equal(result.stdout, "Orbit.Api | v1-r2")
    assert.ok(github.requests.every((url) => url.startsWith("/thomasluizon/orbit-api/")), github.requests.join("\n"))
  } finally {
    github.close()
  }
})

test("a missing API document still fails at once instead of being retried", async () => {
  const github = await fakeGitHub((url, attempt, response) => response.writeHead(404).end("missing"))
  try {
    const result = await resolvePinnedContract(github.scratch)
    assert.notEqual(result.code, 0)
    assert.match(result.stderr, /404/)
    assert.equal(github.requests.length, 1)
  } finally {
    github.close()
  }
})

test("the pinned API is read from the GitHub API when raw.githubusercontent.com answers 503 on each attempt", async () => {
  const github = await fakeGitHub(
    (url, attempt, response) => response.writeHead(503, { "Retry-After": "1" }).end("unavailable"),
    (url, response) => {
      const path = new URL(url, "https://api.github.com").pathname
      response.writeHead(200, { "Content-Type": "application/json" }).end(readFileSync(fixtureFor(path)))
    },
  )
  try {
    const result = await resolvePinnedContract(github.scratch, { GITHUB_TOKEN: "token-of-the-run" })
    assert.equal(result.code, 0, result.stderr)
    assert.equal(result.stdout, "Orbit.Api | v1-r2")
    assert.doesNotMatch(result.stderr, /token-of-the-run/)
    assert.deepEqual(github.api.map(({ url }) => url.split("?")[0]), [
      "/repos/orbit-habits/orbit-api/contents/src/Orbit.Api/OpenApi/artifacts.json",
      "/repos/orbit-habits/orbit-api/contents/src/Orbit.Api/openapi_v1-r2.json",
    ])
    const commit = readFileSync(join(root, "packages/shared/src/types/__generated__/api.spec.commit"), "utf8").trim()
    assert.ok(github.api.every(({ url, accept, authorization }) => url.endsWith(`?ref=${commit}`) && accept === "application/vnd.github.raw+json" &&
      authorization === "Bearer token-of-the-run"),
      JSON.stringify(github.api))
    assert.equal(new Set(github.requests).size, 1, "a second file goes straight to the GitHub API once the raw host is down")
  } finally {
    github.close()
  }
})
