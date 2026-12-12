#!/usr/bin/env node
// The contact sheets of the store images: one page for each store and locale with the listing text and every image, for the owner to approve before an upload.
import { mkdirSync, mkdtempSync, readFileSync, writeFileSync } from "node:fs"
import { createRequire } from "node:module"
import { homedir, tmpdir } from "node:os"
import { dirname, join, resolve } from "node:path"
import { fileURLToPath, pathToFileURL } from "node:url"

const USAGE = `usage: store-contact-sheet.mjs [--root <path>] [--out <dir>] [--images <dir>]

  Writes four PNG contact sheets, one for each store (google-play, app-store) and locale (en-US, pt-BR):
  the listing text of apps/mobile/store/<locale>.json with its character counts, and every store image of that store.
  It draws them in headless Chromium from playwright, which apps/web declares and the workspace hoists.

  --root <path>    repository root (defaults to the parent of tools/)
  --images <dir>   store images (defaults to <root>/apps/mobile/store/images)
  --out <dir>      output directory (defaults to ~/.ecliptic-build/shots), files store-<store>-<locale>.png
  --help, -h       print this usage and exit 0

exit codes: 0 sheets written, 1 render failed, 2 usage error`

export const STORES = ["google-play", "app-store"]
export const LOCALES = ["en-US", "pt-BR"]
const WIDTH = 2400

// Dark block of DESIGN.md: --bg, --bg-card, --fg-1, --fg-2, --fg-3, --hairline-strong, --primary (graphic) and --primary-text.
const CSS = `
* { box-sizing: border-box; margin: 0; padding: 0; }
html, body { background: #09090B; color: #F4F4F6; font-family: 'Geist', sans-serif; -webkit-font-smoothing: antialiased; }
body { width: ${WIDTH}px; padding: 48px; }
header { display: flex; align-items: baseline; justify-content: space-between; border-bottom: 1px solid rgba(255,255,255,0.16); padding-bottom: 24px; margin-bottom: 36px; }
header .left { display: flex; align-items: center; gap: 20px; }
svg.lockup { width: 120px; height: auto; color: #F4F4F6; }
svg.lockup > g:first-of-type > path:last-of-type { fill: #C4530F; }
h1 { font-family: 'Space Grotesk', sans-serif; font-size: 32px; font-weight: 600; letter-spacing: -0.02em; }
.meta, figcaption { font-family: 'Geist Mono', monospace; font-size: 15px; color: #8F8F93; }
.columns { display: grid; grid-template-columns: 740px 1fr; gap: 40px; align-items: start; }
.text-col, .images-col { display: flex; flex-direction: column; gap: 18px; }
.field { background: #131315; border: 1px solid rgba(255,255,255,0.16); border-radius: 16px; padding: 18px 20px; }
.label { font-family: 'Geist Mono', monospace; font-size: 12px; color: #ED773E; text-transform: uppercase; letter-spacing: 0.04em; margin-bottom: 8px; }
.val { font-size: 14px; line-height: 1.5; color: #C9C9CC; white-space: pre-wrap; word-break: break-word; }
h2 { font-family: 'Space Grotesk', sans-serif; font-size: 20px; font-weight: 600; margin: 14px 0; }
.hero-row { display: flex; gap: 24px; align-items: flex-end; }
.grid-6 { display: grid; grid-template-columns: repeat(6, 1fr); gap: 14px; }
.grid-3 { display: grid; grid-template-columns: repeat(3, 1fr); gap: 16px; }
figure { display: flex; flex-direction: column; gap: 8px; }
figure img { width: 100%; height: auto; border-radius: 12px; border: 1px solid rgba(255,255,255,0.16); display: block; }
figcaption { font-size: 12px; text-align: center; }
.icon img { width: 180px; height: 180px; border-radius: 28px; }
.feature img { height: 220px; width: auto; }
.preview img { width: 340px; height: 166px; }
`

export const escapeHtml = (text) => String(text).replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;")

const chars = (value) => value.length
const bytes = (value) => Buffer.byteLength(value, "utf8")

/** The text fields of one store, each with its label and the limit that the store sets. */
export const fields = (store, data) => {
  const full = `${data.fullDescription}\n\n${data.appStoreSubscriptionFooter}`
  if (store === "google-play") {
    return [
      [`Title (${chars(data.name)}/30 chars)`, data.name],
      [`Short description (${chars(data.shortDescription)}/80 chars)`, data.shortDescription],
      [`Release notes (${chars(data.whatsNew)}/500 chars)`, data.whatsNew],
      [`Full description (${chars(data.fullDescription)}/4000 chars)`, data.fullDescription],
      ["Links", `Website: ${data.marketingUrl}\nPrivacy Policy: ${data.privacyPolicyUrl}`],
    ]
  }
  return [
    [`Name (${chars(data.name)}/30 chars)`, data.name],
    [`Subtitle (${chars(data.subtitle)}/30 chars)`, data.subtitle],
    [`Promotional Text (${chars(data.promotionalText)}/170 chars)`, data.promotionalText],
    [`Keywords (${bytes(data.keywords)}/100 UTF-8 bytes)`, data.keywords],
    [`What's New (${chars(data.whatsNew)}/4000 chars)`, data.whatsNew],
    [`Description + Subscription Footer (${chars(full)}/4000 chars)`, full],
    ["URLs", `Marketing: ${data.marketingUrl}\nSupport: ${data.supportUrl}\nPrivacy: ${data.privacyPolicyUrl}`],
  ]
}

/** The image groups of one store: a title, a grid class and the files, relative to the images directory. */
export const groups = (store, data) => {
  const locale = data.locale
  const frames = (slot) => data.frames.map((frame, index) => ({ file: `${slot}/${locale}/${frame.slug}.png`, caption: `0${index + 1} · ${frame.slug}` }))
  if (store === "google-play") {
    return [
      { title: "Phone Screenshots - 1080 x 1920", grid: "grid-6", images: frames("play-phone") },
      { title: "7-inch Tablet Screenshots - 1920 x 1080", grid: "grid-3", images: frames("play-tablet-7") },
      { title: "10-inch Tablet Screenshots - 2560 x 1440", grid: "grid-3", images: frames("play-tablet-10") },
    ]
  }
  return [
    { title: "iPhone 6.7\" Display - 1320 x 2868", grid: "grid-6", images: frames("iphone-67") },
    { title: "iPhone 6.5\" Display - 1242 x 2688", grid: "grid-6", images: frames("iphone-65") },
    { title: "iPad 12.9\" / 13\" Display - 2064 x 2752", grid: "grid-6", images: frames("ipad-129") },
  ]
}

/** The HTML of one contact sheet. `lockupSvg` and `fontCss` come from design/brand, `imagesDir` holds the store images. */
export const contactSheetHtml = ({ store, data, imagesDir, lockupSvg, fontCss }) => {
  const locale = data.locale
  const url = (file) => pathToFileURL(join(imagesDir, file)).href
  const figure = ({ file, caption }) => `<figure><img src="${url(file)}" alt=""><figcaption>${escapeHtml(caption)}</figcaption></figure>`
  const hero =
    store === "google-play"
      ? `<section><h2>Store icon, feature graphic and Play mobile preview (340 x 166)</h2><div class="hero-row">
          <div class="icon">${figure({ file: "icon/play-icon-512.png", caption: "icon/play-icon-512.png (512 x 512)" })}</div>
          <div class="feature">${figure({ file: `feature-graphic/${locale}.png`, caption: `feature-graphic/${locale}.png (1024 x 500)` })}</div>
          <div class="preview">${figure({ file: `feature-graphic/${locale}.png`, caption: "Play mobile size (340 x 166)" })}</div>
        </div></section>`
      : ""
  const sections = groups(store, data)
    .map((group) => `<section><h2>${escapeHtml(group.title)} (listing order 01 to 06)</h2><div class="${group.grid}">${group.images.map(figure).join("")}</div></section>`)
    .join("")
  const text = fields(store, data)
    .map(([label, value]) => `<div class="field"><div class="label">${escapeHtml(label)}</div><div class="val">${escapeHtml(value)}</div></div>`)
    .join("")
  return `<!doctype html>
<html lang="${locale}">
<head>
<meta charset="utf-8">
<style>
${fontCss}${CSS}</style>
</head>
<body>
<header>
  <div class="left">${lockupSvg}<h1>${store === "google-play" ? "Google Play" : "Apple App Store"} · ${locale}</h1></div>
  <div class="meta">Source: apps/mobile/store/${locale}.json</div>
</header>
<div class="columns">
  <div class="text-col">${text}</div>
  <div class="images-col">${hero}${sections}</div>
</div>
</body>
</html>`
}

/** The lockup (with a class for the CSS) and the @font-face rules of the brand fonts. */
export const loadSheetBrand = (root) => {
  const dir = join(root, "design", "brand")
  const lockup = readFileSync(join(dir, "orbit-lockup.svg"), "utf8").replace(/<\?xml[^>]*>/, "").trim().replace("<svg ", '<svg class="lockup" ')
  const face = (family, file, weights) => `@font-face { font-family: '${family}'; src: url('${pathToFileURL(join(dir, "fonts", file)).href}') format('truetype'); font-weight: ${weights}; font-display: block; }\n`
  const fontCss = face("Space Grotesk", "SpaceGrotesk[wght].ttf", "300 700") + face("Geist", "Geist[wght].ttf", "100 900") + face("Geist Mono", "GeistMono[wght].ttf", "100 900")
  return { lockupSvg: lockup, fontCss }
}

export const run = async ({ root, images, out }) => {
  const { chromium } = createRequire(import.meta.url)("@playwright/test")
  const { lockupSvg, fontCss } = loadSheetBrand(root)
  const work = mkdtempSync(join(tmpdir(), "store-contact-sheet-"))
  mkdirSync(out, { recursive: true })
  const written = []
  const browser = await chromium.launch({ headless: true })
  try {
    for (const store of STORES) {
      for (const locale of LOCALES) {
        const data = JSON.parse(readFileSync(join(root, "apps", "mobile", "store", `${locale}.json`), "utf8"))
        const html = join(work, `sheet-${store}-${locale}.html`)
        writeFileSync(html, contactSheetHtml({ store, data, imagesDir: images, lockupSvg, fontCss }), "utf8")
        const page = await browser.newPage({ viewport: { width: WIDTH, height: 1800 }, deviceScaleFactor: 1 })
        await page.goto(pathToFileURL(html).href, { waitUntil: "load" })
        await page.evaluate(() => document.fonts.ready)
        const file = join(out, `store-${store}-${locale}.png`)
        await page.screenshot({ path: file, type: "png", fullPage: true })
        await page.close()
        written.push(file)
      }
    }
  } finally {
    await browser.close()
  }
  return written
}

const main = async () => {
  const args = process.argv.slice(2)
  if (args.includes("--help") || args.includes("-h")) {
    console.log(USAGE)
    return 0
  }
  const options = {}
  for (let i = 0; i < args.length; i += 2) {
    const flag = args[i]?.replace(/^--/, "")
    if (!["root", "out", "images"].includes(flag) || !args[i + 1]) {
      console.error(`store-contact-sheet: bad argument: ${args[i]}`)
      return 2
    }
    options[flag] = args[i + 1]
  }
  const root = resolve(options.root ?? join(dirname(fileURLToPath(import.meta.url)), ".."))
  try {
    const written = await run({ root, images: resolve(options.images ?? join(root, "apps", "mobile", "store", "images")), out: resolve(options.out ?? join(homedir(), ".ecliptic-build", "shots")) })
    for (const file of written) console.log(`store-contact-sheet: wrote ${file}`)
    return 0
  } catch (error) {
    console.error(`store-contact-sheet: ${error.message}`)
    return 1
  }
}

if (process.argv[1] && import.meta.url === pathToFileURL(resolve(process.argv[1])).href) process.exit(await main())
