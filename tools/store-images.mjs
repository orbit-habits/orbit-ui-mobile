#!/usr/bin/env node

import { mkdirSync, readFileSync, writeFileSync } from "node:fs"
import { dirname, join, resolve } from "node:path"
import { fileURLToPath, pathToFileURL } from "node:url"
import { createRequire } from "node:module"

import sharp from "sharp"

// resvg-js is declared by apps/mobile and hoisted. It loads the brand fonts from a file, which the
// libvips text input of sharp did not do on this Mac (measured: it drew a fallback sans).
const { Resvg } = createRequire(import.meta.url)("@resvg/resvg-js")

const USAGE = `usage: store-images.mjs --raw <dir> [--root <path>] [--out <dir>] [--slot <slot>] [--slug <slug>] [--locale <locale>]

  Renders the store images from the raw app screens: the mascot, the headline of each
  frame and a device frame on the Orbit canvas. Headlines come from the frames of
  apps/mobile/store/{en-US,pt-BR}.json and the feature graphic from its featureGraphic.
  It writes opaque RGB PNGs to <out>/<slot>/<locale>/<slug>.png and
  <out>/feature-graphic/<locale>.png.

  --raw <dir>      raw screens, <dir>/<android-phone|iphone|ipad>/<locale>/<slug>.png (required)
  --root <path>    repository root (defaults to the parent of tools/)
  --out <dir>      output directory (defaults to <root>/apps/mobile/store/images)
  --slot <slot>    one of ${"play-phone, play-tablet-7, play-tablet-10, iphone-67, iphone-65, ipad-129, feature-graphic"}
  --slug <slug>    one frame slug, for example 01-conversation
  --locale <loc>   en-US or pt-BR
  --help, -h       print this usage and exit 0

exit codes: 0 images rendered, 1 render failed, 2 usage error`

const LOCALES = ["en-US", "pt-BR"]
const CANVAS = "#09090B"
const FG = "#F4F4F6"
const BEZEL = "#131315"
const PRIMARY = "#C4530F"
export const DEFAULT_MASCOT = "orbit-mascot.svg"
export const MASCOT_BY_SLUG = {
  "01-conversation": "orbit-mascot-pensando.svg",
  "03-create": "orbit-mascot-pensando.svg",
  "05-progress": "orbit-mascot-feliz.svg",
}
// Space Grotesk ships as a variable font and resvg draws its lightest instance, so the semibold of the
// headline is a stroke of this many em in the text colour (measured against the approved sheets).
const HEADLINE_STROKE_EM = 0.04
const LEADING = 1.05
const MASCOT_RATIO = 300 / 420
const WORDMARK_RATIO = 50.55 / 17.743

// Layouts in CSS pixels. The pixel size of a slot is width x scale by height x scale.
// portrait: mascot over the headline over the device. landscape: mascot and wordmark over the headline on the left.
export const SLOTS = {
  "play-phone": { raw: "android-phone", w: 540, h: 960, scale: 2, top: 18, mascot: 148, fs: 33, devTop: 190, devW: 334, radius: 40, pad: 7 },
  "iphone-67": { raw: "iphone", w: 440, h: 956, scale: 3, top: 18, mascot: 136, fs: 29, devTop: 180, devW: 338, radius: 46, pad: 7 },
  "iphone-65": { raw: "iphone", w: 414, h: 896, scale: 3, top: 16, mascot: 128, fs: 27, devTop: 168, devW: 318, radius: 43, pad: 7 },
  "ipad-129": { raw: "ipad", w: 1032, h: 1376, scale: 2, top: 24, mascot: 188, fs: 46, devTop: 242, devW: 812, radius: 34, pad: 9, gap: 10 },
  "play-tablet-7": { raw: "android-phone", w: 960, h: 540, scale: 2, left: 84, mascot: 176, wordmark: 24, fs: 46, devRight: 108, devTop: 22, devW: 220, radius: 31, pad: 6, gap: 22, rowGap: 18 },
  "play-tablet-10": { raw: "android-phone", w: 1280, h: 720, scale: 2, left: 112, mascot: 236, wordmark: 32, fs: 62, devRight: 144, devTop: 30, devW: 292, radius: 40, pad: 7, gap: 30, rowGap: 24 },
  "feature-graphic": { raw: "android-phone", w: 1024, h: 500, scale: 1, left: 56, mascot: 236, wordmark: 30, fs: 58, devRight: 52, devTop: 32, devW: 342, radius: 38, pad: 7, gap: 24, rowGap: 20, note: 19, noteGap: 18, tracking: 0.03 },
}

const escapeXml = (text) => text.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;")
const num = (value) => Number(value.toFixed(2))

/** The mascot or wordmark markup placed in a nested svg, so its own ids and viewBox stay intact. */
const place = (markup, x, y, width, height, viewBox) =>
  `<svg x="${num(x)}" y="${num(y)}" width="${num(width)}" height="${num(height)}" viewBox="${viewBox}" color="${FG}" fill="none" overflow="visible">${markup}</svg>`

export const loadBrand = (root) => {
  const dir = join(root, "design", "brand")
  const read = (name) => readFileSync(join(dir, name), "utf8").replace(/<\?xml[^>]*>/, "").trim()
  const inner = (svg) => svg.replace(/^<svg[^>]*>/, "").replace(/<\/svg>$/, "")
  const lockup = read("orbit-lockup.svg")
  const wordmark = lockup.match(/<g transform="translate\(38\.84610376 15\.708\)"[^>]*>[\s\S]*?<\/g>/)
  if (!wordmark) throw new Error("store-images: no wordmark group in design/brand/orbit-lockup.svg")
  return {
    // resvg does not resolve var() fallbacks: the moon is the primary fill, the cut-outs are the canvas.
    mascot: (name) => inner(read(name)).replace(/var\(--primary, currentColor\)/g, PRIMARY).replace(/var\(--orbit-surface, var\(--bg, #09090B\)\)|var\(--bg, #09090B\)/g, CANVAS),
    wordmark: wordmark[0],
    fonts: [join(dir, "fonts", "SpaceGrotesk[wght].ttf"), join(dir, "fonts", "Geist[wght].ttf")],
  }
}

/** The SVG of one frame, in CSS pixels. `shot` is the raw screen file and `size` its pixel size. */
export const frameSvg = ({ spec, headline, note, mascotMarkup, wordmarkMarkup, shot, size }) => {
  const { w, h, fs, pad, radius } = spec
  const landscape = spec.left !== undefined
  const mh = spec.mascot * MASCOT_RATIO
  const vInset = spec.mascot * 0.114
  const devW = spec.devW
  const imgW = devW - 3 - 2 * pad
  const imgH = (imgW * size.height) / size.width
  const devX = landscape ? w - spec.devRight - devW : (w - devW) / 2
  const imgX = devX + 1.5 + pad
  const imgY = spec.devTop + 1.5 + pad
  const rowH = landscape ? mh - 2 * vInset : 0
  const lineH = fs * LEADING
  const noteBlock = note ? spec.noteGap + spec.note * 1.35 : 0
  const textH = rowH + spec.gap + 2 * lineH + noteBlock
  const copyTop = landscape ? (h - textH) / 2 : spec.top - spec.mascot * 0.108
  const mascotY = landscape ? copyTop - vInset : copyTop
  const headTop = landscape ? copyTop + rowH + spec.gap : copyTop + mh - spec.mascot * 0.095 + (spec.gap ?? 8)
  const anchor = landscape ? "start" : "middle"
  const x = landscape ? spec.left : w / 2
  const tracking = -(spec.tracking ?? 0.025) * fs
  const lines = headline
    .map((line, i) => `<text x="${x}" y="${num(headTop + i * lineH + lineH / 2 + 0.36 * fs)}" text-anchor="${anchor}" font-family="Space Grotesk" font-size="${fs}" letter-spacing="${num(tracking)}" fill="${FG}" stroke="${FG}" stroke-width="${num(fs * HEADLINE_STROKE_EM)}" stroke-linejoin="round">${escapeXml(line)}</text>`)
    .join("")
  const noteText = note
    ? `<text x="${x}" y="${num(headTop + 2 * lineH + spec.noteGap + spec.note)}" font-family="Geist" font-size="${spec.note}" fill="#C9C9CC" stroke="#C9C9CC" stroke-width="0.3">${escapeXml(note)}</text>`
    : ""
  const mascotX = landscape ? spec.left - 10 : (w - spec.mascot) / 2
  const wordmarkH = spec.wordmark ?? 0
  const wordmarkSvg = landscape
    ? place(wordmarkMarkup, mascotX + spec.mascot + spec.rowGap, mascotY + (mh - wordmarkH) / 2, wordmarkH * WORDMARK_RATIO, wordmarkH, "38.846 0 50.55 17.743")
    : ""
  const data = `data:image/png;base64,${readFileSync(shot).toString("base64")}`
  return `<svg xmlns="http://www.w3.org/2000/svg" xmlns:xlink="http://www.w3.org/1999/xlink" width="${w * spec.scale}" height="${h * spec.scale}" viewBox="0 0 ${w} ${h}">
<defs><clipPath id="screen"><rect x="${num(imgX)}" y="${num(imgY)}" width="${num(imgW)}" height="${num(imgH)}" rx="${radius - pad}"/></clipPath></defs>
<rect width="${w}" height="${h}" fill="${CANVAS}"/>
${place(mascotMarkup, mascotX, mascotY, spec.mascot, mh, "-210 -150 420 300")}${wordmarkSvg}${lines}${noteText}
<rect x="${num(devX + 0.75)}" y="${num(spec.devTop + 0.75)}" width="${devW - 1.5}" height="${num(imgH + 2 * pad + 1.5)}" rx="${radius}" fill="${BEZEL}" stroke="#FFFFFF" stroke-opacity="0.16" stroke-width="1.5"/>
<image x="${num(imgX)}" y="${num(imgY)}" width="${num(imgW)}" height="${num(imgH)}" xlink:href="${data}" clip-path="url(#screen)"/>
</svg>`
}

/** The opaque RGB PNG of one frame. */
export const renderFrame = async (input) => {
  const png = new Resvg(frameSvg(input), { font: { fontFiles: input.fonts, loadSystemFonts: false } }).render().asPng()
  return sharp(png).flatten({ background: CANVAS }).removeAlpha().png().toBuffer()
}

export const run = async ({ root, raw, out, slot, slug, locale }) => {
  const brand = loadBrand(root)
  const slots = slot ? [slot] : Object.keys(SLOTS)
  const written = []
  for (const loc of locale ? [locale] : LOCALES) {
    const listing = JSON.parse(readFileSync(join(root, "apps", "mobile", "store", `${loc}.json`), "utf8"))
    for (const name of slots) {
      const spec = SLOTS[name]
      const jobs = name === "feature-graphic"
        ? [{ slug: "01-conversation", headline: listing.featureGraphic.headline, note: listing.featureGraphic.supporting, file: join(out, name, `${loc}.png`) }]
        : listing.frames.filter((frame) => !slug || frame.slug === slug).map((frame) => ({ ...frame, file: join(out, name, loc, `${frame.slug}.png`) }))
      for (const job of jobs) {
        const shot = join(raw, spec.raw, loc, `${job.slug}.png`)
        const size = await sharp(shot).metadata()
        const mascotName = MASCOT_BY_SLUG[job.slug] ?? DEFAULT_MASCOT
        const png = await renderFrame({
          spec, headline: job.headline, note: job.note, mascotMarkup: brand.mascot(mascotName), wordmarkMarkup: brand.wordmark, shot, size, fonts: brand.fonts,
        })
        mkdirSync(dirname(job.file), { recursive: true })
        writeFileSync(job.file, png)
        written.push(job.file)
      }
    }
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
  const flags = ["raw", "root", "out", "slot", "slug", "locale"]
  for (let i = 0; i < args.length; i += 2) {
    const flag = args[i]?.replace(/^--/, "")
    if (!flags.includes(flag) || !args[i + 1]) {
      console.error(`store-images: bad argument: ${args[i]}`)
      return 2
    }
    options[flag] = args[i + 1]
  }
  if (!options.raw) {
    console.error("store-images: --raw is required")
    return 2
  }
  if ((options.slot && !SLOTS[options.slot]) || (options.locale && !LOCALES.includes(options.locale))) {
    console.error("store-images: unknown --slot or --locale")
    return 2
  }
  const root = resolve(options.root ?? join(dirname(fileURLToPath(import.meta.url)), ".."))
  try {
    const written = await run({ ...options, root, raw: resolve(options.raw), out: resolve(options.out ?? join(root, "apps", "mobile", "store", "images")) })
    console.log(`store-images: rendered ${written.length} images`)
    return 0
  } catch (error) {
    console.error(`store-images: ${error.message}`)
    return 1
  }
}

if (process.argv[1] && import.meta.url === pathToFileURL(resolve(process.argv[1])).href) process.exit(await main())
