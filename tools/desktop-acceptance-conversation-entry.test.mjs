import assert from "node:assert/strict"
import { execFileSync, spawn } from "node:child_process"
import { cpSync, mkdtempSync, readFileSync, rmSync } from "node:fs"
import { createServer, request as httpRequest } from "node:http"
import { createRequire } from "node:module"
import { tmpdir } from "node:os"
import { dirname, join } from "node:path"
import test from "node:test"
import { fileURLToPath, pathToFileURL } from "node:url"
import { readFixtures } from "./desktop-bench/build.mjs"
import { startProxy } from "./desktop-bench/server.mjs"

const repository = join(dirname(fileURLToPath(import.meta.url)), "..")
const webDirectory = join(repository, "apps", "web")
const nextOutput = join(webDirectory, ".next")
const require = createRequire(join(webDirectory, "package.json"))
const { chromium } = require("@playwright/test")
const TALK_SELECTOR = "[data-shell-conversation-entry], .k-orbit-touch, .k-plus-talk"
const MOCK_URL = pathToFileURL(join(repository, "tools", "desktop-bench", "acceptance-mock.ts")).href
const HANDLER_URL = pathToFileURL(join(webDirectory, "test-support", "hermetic", "mock-api", "request-handler.ts")).href

async function freePorts(count) {
  const servers = await Promise.all(
    Array.from({ length: count }, async () => {
      const server = createServer()
      await new Promise((ready, reject) => server.once("error", reject).listen(0, "127.0.0.1", ready))
      return server
    }),
  )
  const ports = servers.map((server) => server.address().port)
  await Promise.all(servers.map((server) => new Promise((closed) => server.close(closed))))
  return ports
}

async function waitUntil(read, label, timeoutMs) {
  const deadline = Date.now() + timeoutMs
  while (Date.now() < deadline) {
    const value = await read()
    if (value) return value
    await new Promise((done) => setTimeout(done, 100))
  }
  throw new Error(`Timed out waiting for ${label}`)
}

function stopProcessGroup(child) {
  if (!child?.pid || child.exitCode !== null) return
  try {
    process.kill(-child.pid, "SIGKILL")
  } catch {
    // The child process group already exited before cleanup ran.
  }
}

async function exerciseOrbitCycle(page, proxy, label) {
  const orbitCount = proxy.events().filter((event) => event.kind === "orbit").length
  const closedCount = proxy.events().filter((event) => event.kind === "orbit-closed").length
  proxy.send("orbit")
  await waitUntil(
    () => proxy.read("orbit") && proxy.events().filter((event) => event.kind === "orbit")[orbitCount],
    `orbit probe report (${label})`,
    15_000,
  )
  await page.locator("[data-shell-conversation] [data-composer-input]").waitFor({ state: "visible", timeout: 5_000 })

  proxy.send("orbit-close")
  await waitUntil(
    () => proxy.read("orbit-closed") && proxy.events().filter((event) => event.kind === "orbit-closed")[closedCount],
    `orbit-closed probe report (${label})`,
    15_000,
  )
  assert.equal(await page.locator("[data-shell-conversation]").count(), 0)
}

test("the desktop acceptance probe reaches Hoje, opens Orbit and closes it across narrow and wide web shells", { timeout: 10 * 60 * 1000 }, async () => {
  const scratch = mkdtempSync(join(tmpdir(), "orbit-desktop-probe-"))
  execFileSync(
    "openssl",
    ["req", "-x509", "-newkey", "rsa:2048", "-nodes", "-keyout", "key.pem", "-out", "cert.pem", "-days", "1", "-subj", "/CN=localhost"],
    { cwd: scratch, stdio: "ignore" },
  )
  const tls = { key: readFileSync(join(scratch, "key.pem")), cert: readFileSync(join(scratch, "cert.pem")) }
  const fixturesPath = join(scratch, "fixtures.json")
  execFileSync(process.execPath, ["--import", "tsx", join(repository, "tools", "desktop-bench", "fixtures.ts"), fixturesPath], { cwd: repository })
  const fixtures = await readFixtures(fixturesPath)
  const [mockPort, webPort, proxyPort] = await freePorts(3)
  const origin = `https://localhost:${proxyPort}`
  const environment = {
    ...process.env,
    API_BASE: `http://127.0.0.1:${mockPort}`,
    NEXT_PUBLIC_EVENT_API_BASE: origin,
    NEXT_PUBLIC_SITE_URL: origin,
    HERMETIC_DESKTOP_ORIGIN: origin,
    NEXT_TELEMETRY_DISABLED: "1",
  }

  let mock
  let web
  let proxy
  let browser
  let builtWeb = false
  try {
    rmSync(nextOutput, { recursive: true, force: true })
    builtWeb = true
    execFileSync(process.execPath, ["--import", "tsx", join(webDirectory, "scripts", "build-hermetic.mjs")], {
      cwd: repository,
      env: { ...environment, NODE_OPTIONS: `${environment.NODE_OPTIONS ? `${environment.NODE_OPTIONS} ` : ""}--max-old-space-size=4096` },
      stdio: "ignore",
    })
    const standalone = join(webDirectory, ".next", "standalone", "apps", "web")
    cpSync(join(webDirectory, "public"), join(standalone, "public"), { recursive: true })
    cpSync(join(webDirectory, ".next", "static"), join(standalone, ".next", "static"), { recursive: true })

    const mockSource = [
      "import { createServer } from 'node:http'",
      `import { createAcceptanceHandler } from ${JSON.stringify(MOCK_URL)}`,
      `import { validateFixturesOrExit } from ${JSON.stringify(HANDLER_URL)}`,
      "validateFixturesOrExit()",
      "createServer(createAcceptanceHandler(process.argv[1])).listen(Number(process.argv[2]), '127.0.0.1')",
    ].join("\n")
    mock = spawn(process.execPath, ["--import", "tsx", "--input-type=module", "-e", mockSource, fixtures.token, String(mockPort)], {
      cwd: repository,
      detached: true,
      stdio: "ignore",
    })
    await waitUntil(
      () => fetch(`http://127.0.0.1:${mockPort}/health`).then((response) => response.ok, () => false),
      "the desktop acceptance mock API",
      30_000,
    )
    const seeded = await fetch(`http://127.0.0.1:${mockPort}/_test/session-fixtures`, {
      method: "PUT",
      headers: { Authorization: `Bearer ${fixtures.token}`, "content-type": "application/json" },
      body: JSON.stringify({ fixtures: fixtures.fixtures }),
    })
    assert.equal(seeded.ok, true, `Hermetic seed failed: ${seeded.status}`)

    web = spawn(process.execPath, [join(standalone, "server.js")], {
      cwd: webDirectory,
      detached: true,
      stdio: "ignore",
      env: { ...environment, PORT: String(webPort), HOSTNAME: "127.0.0.1" },
    })
    await waitUntil(
      () => fetch(`http://127.0.0.1:${webPort}/api/health`).then((response) => response.ok, () => false),
      "the standalone Next web server",
      30_000,
    )

    proxy = await startProxy({
      probePath: join(repository, "tools", "desktop-bench", "acceptance-probe.js"),
      port: proxyPort,
      upstreamPort: webPort,
      tls,
      route(request, response) {
        if (!request.url?.startsWith("/api/events?")) return false
        const events = httpRequest({ host: "127.0.0.1", port: mockPort, path: request.url, method: "GET" }, (upstream) => {
          response.writeHead(upstream.statusCode ?? 502, upstream.headers)
          upstream.pipe(response)
          response.on("close", () => upstream.destroy())
        })
        events.on("error", (error) => response.destroy(error))
        events.end()
        return true
      },
    })

    browser = await chromium.launch()
    const context = await browser.newContext({ viewport: { width: 800, height: 600 }, ignoreHTTPSErrors: true })
    await context.addInitScript(() => { window.__ORBIT_DESKTOP_VERSION__ = "1.0.0" })
    let page = await context.newPage()

    await page.goto(`${origin}/`)
    await waitUntil(() => proxy.read("email-completed"), "email-completed probe report", 30_000)
    await page.locator('[data-habit-id="bench-0000"]').waitFor({ state: "attached", timeout: 30_000 })
    await page.locator(TALK_SELECTOR).filter({ visible: true }).first().waitFor({ state: "visible", timeout: 15_000 })

    const firstHoje = await waitUntil(() => proxy.read("hoje"), "hoje probe report at 800x600", 5_000)
    assert.equal(firstHoje.route, "/")
    assert.equal(firstHoje.nativeVersion, "1.0.0")
    await exerciseOrbitCycle(page, proxy, "800x600 dial scene")

    await page.getByRole("radio", { name: "All", exact: true }).click()
    await waitUntil(
      () => page.evaluate(() => document.documentElement.dataset.orbitSeat === "plus"),
      "Orbit seated on the plus control in All view",
      10_000,
    )
    await exerciseOrbitCycle(page, proxy, "800x600 plus seat")

    for (const [width, height] of [[360, 640], [1280, 800]]) {
      await page.goto("about:blank")
      await page.close()
      proxy.reset({ expectAuthenticated: true })
      page = await context.newPage()
      await page.setViewportSize({ width, height })
      await page.goto(`${origin}/`)
      await page.locator('[data-habit-id="bench-0000"]').waitFor({ state: "attached", timeout: 30_000 })
      await page.locator(TALK_SELECTOR).filter({ visible: true }).first().waitFor({ state: "visible", timeout: 15_000 })

      const hoje = await waitUntil(() => proxy.read("hoje"), `hoje probe report at ${width}x${height}`, 5_000)
      assert.equal(hoje.route, "/")
      assert.equal(hoje.nativeVersion, "1.0.0")
      await exerciseOrbitCycle(page, proxy, `${width}x${height}`)
    }
    await page.goto("about:blank")
    await page.close()
    await context.close()
  } finally {
    await browser?.close()
    await proxy?.stop()
    stopProcessGroup(web)
    stopProcessGroup(mock)
    if (builtWeb) rmSync(nextOutput, { recursive: true, force: true })
    rmSync(scratch, { recursive: true, force: true })
  }
})
