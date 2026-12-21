import assert from "node:assert/strict"
import { spawnSync } from "node:child_process"
import { existsSync, readFileSync } from "node:fs"
import { createServer } from "node:http"
import { dirname, join } from "node:path"
import { after, before, test } from "node:test"
import { fileURLToPath } from "node:url"
import { chromium } from "@playwright/test"

/**
 * The landing hero of ticket 2337, in a real browser on the built landing page: three light phones, no phone hardware, no focus stop
 * inside them, and the Your week row in the features section. It needs the landing checkout beside `ui`, which only the factory has.
 */
const ui = join(dirname(fileURLToPath(import.meta.url)), "..")
const landing = join(ui, "..", "landing")
const missing = existsSync(join(landing, "package.json")) ? false : "the landing checkout is not beside ui"
const dist = join(landing, "dist")
const PORT = 4397
const url = `http://localhost:${PORT}/`

let server
let browser

before(async () => {
  if (missing) return
  if (!existsSync(join(landing, "node_modules"))) assert.equal(spawnSync("npm", ["ci", "--no-audit", "--no-fund", "--ignore-scripts"], { cwd: landing }).status, 0, "npm ci")
  assert.equal(spawnSync("npx", ["astro", "build"], { cwd: landing }).status, 0, "astro build")
  const types = { ".html": "text/html", ".js": "text/javascript", ".css": "text/css", ".svg": "image/svg+xml", ".png": "image/png", ".woff2": "font/woff2" }
  server = createServer((request, response) => {
    const path = new URL(request.url, url).pathname
    const candidates = [join(dist, path), join(dist, path, "index.html")].filter((file) => file.startsWith(dist) && existsSync(file) && !file.endsWith("/") && /\.[a-z0-9]+$/.test(file))
    const file = candidates[0]
    if (!file) return void response.writeHead(404).end()
    response.writeHead(200, { "content-type": types[file.slice(file.lastIndexOf("."))] ?? "application/octet-stream" }).end(readFileSync(file))
  })
  await new Promise((resolve) => server.listen(PORT, resolve))
  browser = await chromium.launch()
})

after(async () => {
  await browser?.close()
  server?.close()
})

const open = async (width, options = {}) => {
  const page = await browser.newPage({ viewport: { width, height: width < 500 ? 780 : 900 }, ...options })
  await page.goto(url)
  await page.waitForLoadState("networkidle")
  return page
}

test("three phones sit side by side at every width with no horizontal scroll", { skip: missing }, async () => {
  for (const width of [1440, 1024, 768, 375, 320]) {
    const page = await open(width)
    const view = await page.evaluate(() => ({
      overflow: document.documentElement.scrollWidth - innerWidth,
      phones: ["left", "center", "right"].map((side) => {
        const box = document.querySelector(`.hero-phone-${side}`)?.getBoundingClientRect()
        return box && { left: box.left, right: box.right, width: box.width, visible: box.width > 0 && box.right > 0 && box.left < innerWidth }
      }),
      page: getComputedStyle(document.body).backgroundColor,
      screens: [...document.querySelectorAll(".hero-fan .device-screen")].map((screen) => getComputedStyle(screen).backgroundColor),
      card: getComputedStyle(document.querySelector(".hero-fan .product-block, .hero-fan .habit-row, .hero-fan [class*=card]") ?? document.body).backgroundColor,
    }))
    assert.equal(view.overflow, 0, `no horizontal scroll at ${width}`)
    assert.ok(view.phones.every((phone) => phone?.visible), `three phones visible at ${width}`)
    assert.equal(view.page, "rgb(9, 9, 11)", "the page stays #09090B")
    assert.deepEqual(view.screens, Array(3).fill("rgb(250, 250, 250)"), "the screens use the light --bg #FAFAFA")
    const [left, center, right] = view.phones
    assert.ok(left.left < center.left && center.left < right.left, "left, centre, right order")
    await page.close()
  }
})

test("the centre phone is upright and in front, the side phones tilt behind it", { skip: missing }, async () => {
  const page = await open(1440)
  const rotation = (selector) => page.evaluate((target) => getComputedStyle(document.querySelector(target)).rotate, selector)
  assert.equal(await rotation(".hero-phone-center"), "none", "centre phone is not tilted")
  assert.notEqual(await rotation(".hero-phone-left"), "none")
  assert.notEqual(await rotation(".hero-phone-right"), "none")
  const order = await page.evaluate(() => ["left", "center", "right"].map((side) => Number(getComputedStyle(document.querySelector(`.hero-phone-${side}`)).zIndex) || 0))
  assert.ok(order[1] > order[0] && order[1] > order[2], "centre phone above the sides")
  const { island, buttons, floating } = await page.evaluate(() => ({
    island: document.querySelectorAll(".device-speaker, [class*=notch], [class*=island]").length,
    buttons: document.querySelectorAll("[class*=side-button]").length,
    floating: document.querySelectorAll("[class*=hero-float], [data-hero-float], [data-phone-carousel], .hero-pager").length,
  }))
  assert.deepEqual([island, buttons, floating], [0, 0, 0])
  await page.close()
})

test("the screens switch every word to Brazilian Portuguese", { skip: missing }, async () => {
  const page = await open(1440)
  const words = () => page.evaluate(() => document.querySelector(".hero-fan").innerText.replace(/\s+/g, " "))
  const english = await words()
  for (const text of ["How did my week go?", "One habit at a time.", "Ask Orbit", "Last 7 days"]) assert.ok(english.includes(text), `EN shows ${text}`)
  await page.click("#lang-toggle")
  await page.waitForFunction(() => document.documentElement.lang === "pt-BR")
  const portuguese = await words()
  for (const text of ["Como foi minha semana?", "Um hábito de cada vez.", "Peça ao Orbit"]) assert.ok(portuguese.includes(text), `PT-BR shows ${text}`)
  for (const text of ["How did my week go?", "One habit at a time.", "Ask Orbit", "Last 7 days", "Today", "Calendar"]) assert.ok(!portuguese.includes(text), `PT-BR no longer shows ${text}`)
  await page.close()
})

test("Tab goes from the hero buttons to the downloads toggle and past the phones", { skip: missing }, async () => {
  const page = await open(1440)
  await page.evaluate(() => document.querySelector("#hero .hero-actions a").focus())
  const stops = []
  for (let step = 0; step < 4; step++) {
    await page.keyboard.press("Tab")
    stops.push(await page.evaluate(() => ({ inFan: !!document.activeElement?.closest(".hero-fan"), id: document.activeElement?.id ?? "" })))
  }
  assert.ok(stops.every(({ inFan }) => !inFan), "no focus stop inside the static screens")
  assert.ok(stops.some(({ id }) => id === "downloads-toggle"), "the downloads toggle is a stop")
  await page.close()
})

test("the features section starts with the Your week row and a day can be chosen", { skip: missing }, async () => {
  const page = await open(1440)
  const first = await page.evaluate(() => document.querySelector("#features .example-row")?.dataset.exampleRow)
  assert.equal(first, "week")
  const card = page.locator("[data-week-card]")
  await card.scrollIntoViewIfNeeded()
  const days = card.locator("[data-day-key]")
  assert.equal(await days.count(), 7)
  const readout = () => card.locator("[data-week-readout]:not([hidden])").innerText()
  const before = await readout()
  const other = card.locator("[data-day-key]:not([aria-pressed=true]):not([aria-checked=true])").first()
  await other.click()
  assert.notEqual(await readout(), before, "the readout follows the chosen day")
  await page.close()
})

test("reduced motion shows the phones still", { skip: missing }, async () => {
  const page = await open(1440, { reducedMotion: "reduce" })
  const before = await page.evaluate(() => [...document.querySelectorAll(".hero-phone")].map((phone) => phone.getBoundingClientRect().top))
  await page.waitForTimeout(1500)
  const after = await page.evaluate(() => [...document.querySelectorAll(".hero-phone")].map((phone) => phone.getBoundingClientRect().top))
  assert.deepEqual(after, before)
  const running = await page.evaluate(() => document.getAnimations().filter((animation) => animation.playState === "running" && animation.effect?.target?.closest?.(".hero-fan")).length)
  assert.equal(running, 0)
  await page.close()
})
