// The approved drawings of the app.
// node design/canvas/app/preview.mjs [port]  opens all the screens in a browser.
// node design/canvas/app/preview.mjs --shot <file.png> --ids today,habit [--cols 4] [--mode light] [--lang en] [--small] [--wide] [--z 0.6] [--at 2.6]
import { createServer } from "node:http"
import { readFile } from "node:fs/promises"
import { createRequire } from "node:module"
import { dirname, extname, join, normalize } from "node:path"
import { fileURLToPath } from "node:url"

const root = dirname(fileURLToPath(import.meta.url))
const types = { ".html": "text/html", ".js": "text/javascript", ".css": "text/css", ".json": "application/json", ".woff2": "font/woff2" }
const args = process.argv.slice(2)
const read = (name, otherwise) => (args.includes(`--${name}`) ? args[args.indexOf(`--${name}`) + 1] : otherwise)

const serve = (port) => new Promise((done) => {
  const server = createServer(async (request, response) => {
    const path = normalize(decodeURIComponent(new URL(request.url, "http://localhost").pathname)).replace(/^\/$/, "/index.html")
    const file = path.startsWith("/packages/scene/src/") ? join(root, "../../..", path) : join(root, path)
    try {
      const body = await readFile(file)
      response.writeHead(200, { "content-type": types[extname(path)] ?? "application/octet-stream" }).end(body)
    } catch {
      response.writeHead(404).end()
    }
  }).listen(port, "127.0.0.1", () => done(server))
})

if (args.includes("--shot")) {
  const { chromium } = createRequire(join(root, "../../../apps/web/package.json"))("@playwright/test")
  const server = await serve(0)
  const browser = await chromium.launch({ args: ["--use-angle=metal", "--enable-gpu", "--ignore-gpu-blocklist"] })
  try {
    const scale = Number(read("z", "0.6"))
    const width = Math.ceil(Number(read("cols", "4")) * ((args.includes("--wide") ? 1280 : 390) * scale + 24) + 12)
    const page = await browser.newPage({ viewport: { width, height: 200 } })
    page.on("pageerror", (error) => { process.exitCode = 1; console.error(error.message) })
    const query = new URLSearchParams({ ids: read("ids", "today"), mode: read("mode", "dark"), lang: read("lang", "pt-BR"), z: String(scale), ...(args.includes("--small") ? { small: "1" } : {}) })
    await page.goto(`http://127.0.0.1:${server.address().port}/?${query}`, { waitUntil: "networkidle" })
    await page.waitForFunction(() => window.ready)
    await page.setViewportSize({ width, height: Math.min(await page.evaluate(() => document.documentElement.scrollHeight), 7000) })
    await page.evaluate((time) => window.hold(time), Number(read("at", "2.6")))
    await page.waitForTimeout(1500)
    await page.screenshot({ path: read("shot") })
  } finally {
    await browser.close()
    server.close()
  }
} else {
  const port = Number(args[0] ?? 4650)
  await serve(port)
  console.log(`http://localhost:${port}`)
}
