import assert from "node:assert/strict"
import { chmodSync, existsSync, mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs"
import { createServer } from "node:net"
import { tmpdir } from "node:os"
import { join } from "node:path"
import { after, test } from "node:test"
import { stop, upWeb } from "./app.mjs"

// The proof puts the old code in the checkout and back while the dev server runs. A later server on the saved cache of that run
// reloaded one page without end, so each new server starts with no cache. A server that still runs keeps its own.
const folder = mkdtempSync(join(tmpdir(), "orbit-web-cache-"))
const ui = join(folder, "ui")
const state = join(folder, "state")
const web = join(ui, "apps", "web")
const cache = join(web, ".next", "dev", "cache")
const build = join(web, ".next", "BUILD_ID")

const freePort = () =>
  new Promise((done) => {
    const server = createServer().listen(0, "127.0.0.1", () => {
      const { port } = server.address()
      server.close(() => done(port))
    })
  })

const target = { ui, state, ports: { web: await freePort(), api: 1, sentry: 1 } }

mkdirSync(join(ui, "node_modules", ".bin"), { recursive: true })
mkdirSync(state, { recursive: true })
const next = join(ui, "node_modules", ".bin", "next")
writeFileSync(
  next,
  `#!/usr/bin/env node
const held = require("node:fs").existsSync(".next/dev/cache")
require("node:http").createServer((_, response) => response.end(String(held))).listen(Number(process.argv[process.argv.indexOf("--port") + 1]))
`,
)
chmodSync(next, 0o755)

after(() => {
  stop(target, "web")
  rmSync(folder, { recursive: true, force: true })
})

const heldCache = async () => (await fetch(`http://localhost:${target.ports.web}/login`)).text()

test("a new web server starts with no cache of an earlier one, and a server that runs keeps its cache", async () => {
  mkdirSync(cache, { recursive: true })
  writeFileSync(build, "production build")
  await upWeb(target)
  assert.equal(await heldCache(), "false", "the new server found the cache of an earlier server")
  assert.equal(existsSync(build), true, "the production build stays")

  mkdirSync(cache, { recursive: true })
  await upWeb(target)
  assert.equal(existsSync(cache), true, "up on a server that runs removed its cache")
})
