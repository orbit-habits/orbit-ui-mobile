import { cpSync, mkdirSync, readFileSync, writeFileSync } from "node:fs"
import { createRequire } from "node:module"
import { join } from "node:path"

import sharp from "sharp"

import { DEFAULT_MASCOT, MASCOT_BY_SLUG, SLOTS, frameSvg, loadBrand } from "../store-images.mjs"
import { REPO_ROOT, T, check, root, same } from "./_harness.mjs"

const SLUG = "01-conversation"

/** A repository root with the brand sources, one listing and one synthetic raw screen. */
const fixture = async (label, headline) => {
  const directory = join(root, "store-images", label)
  mkdirSync(join(directory, "apps", "mobile", "store"), { recursive: true })
  cpSync(join(REPO_ROOT, "design", "brand"), join(directory, "design", "brand"), { recursive: true, filter: (source) => !/[\\/](exports|png)([\\/]|$)/.test(source) })
  const listing = {
    featureGraphic: { headline: ["Feature line one", "line two"], supporting: "Supporting line" },
    frames: [{ slug: SLUG, headline }],
  }
  writeFileSync(join(directory, "apps", "mobile", "store", "en-US.json"), JSON.stringify(listing))
  const rawDirectory = join(directory, "raw", "android-phone", "en-US")
  mkdirSync(rawDirectory, { recursive: true })
  await sharp({ create: { width: 1080, height: 2424, channels: 4, background: { r: 24, g: 24, b: 27, alpha: 1 } } }).png().toFile(join(rawDirectory, `${SLUG}.png`))
  return directory
}

const render = (directory, slot) =>
  check(
    "store-images.mjs",
    `renders ${slot} of one frame`,
    ["--root", directory, "--raw", join(directory, "raw"), "--out", join(directory, "out"), "--slot", slot, "--locale", "en-US", "--slug", SLUG],
    { status: 0, stdout: /rendered 1 images/ },
  )

const pixels = (path) => sharp(path).raw().toBuffer({ resolveWithObject: true })

// resvg-js is declared by apps/mobile and hoisted, as in tools/store-images.mjs.
const { Resvg } = createRequire(import.meta.url)("@resvg/resvg-js")

const PAINTS = [["fill", "fill-opacity"], ["stroke", "stroke-opacity"], ["stop-color", "stop-opacity"], ["flood-color", "flood-opacity"]]

// usvg stores the alpha of an rgba() value in 8 bits (0.22 becomes 0.21960784), so two decimals compare.
const paintName = (colour, opacity) => `${colour.toUpperCase()} at ${Math.round(Number(opacity) * 100) / 100}`

/** The colours of the dark token block of DESIGN.md. A comment counts only for the composite that it names after `->`. */
const allowedPaints = (design) => {
  const block = design.match(/^### Dark mode[\s\S]*?^```\n([\s\S]*?)^```/m)?.[1]
  if (!block) throw new Error("store-images test: DESIGN.md has no code block under ### Dark mode")
  const values = block.replace(/\/\*[\s\S]*?\*\//g, (comment) => comment.match(/-> #[0-9A-Fa-f]{6}/)?.[0] ?? "")
  return new Set(
    [...values.matchAll(/#[0-9A-Fa-f]{6}\b|rgba\(\s*(\d+),\s*(\d+),\s*(\d+),\s*([\d.]+)\s*\)/g)].map(([value, r, g, b, alpha]) =>
      alpha === undefined ? paintName(value, 1) : paintName(`#${[r, g, b].map((channel) => Number(channel).toString(16).padStart(2, "0")).join("")}`, alpha),
    ),
  )
}

/** Each paint of an SVG that `allowed` does not hold, read from the SVG that the renderer draws. */
const undefinedPaints = (svg, allowed, fonts) => {
  const drawn = new Resvg(svg, { font: { fontFiles: fonts, loadSystemFonts: false } }).toString().replace(/<(clipPath|mask)\b[\s\S]*?<\/\1>/g, "")
  const found = new Set()
  for (const [tag] of drawn.matchAll(/<[A-Za-z][^>]*>/g)) {
    const attributes = Object.fromEntries([...tag.matchAll(/\s([\w:-]+)="([^"]*)"/g)].map(([, name, value]) => [name, value]))
    for (const [paint, opacity] of PAINTS) {
      if (attributes[paint] === undefined || attributes[paint] === "none") continue
      const name = paintName(attributes[paint], attributes[opacity] ?? 1)
      if (!allowed.has(name)) found.add(name)
    }
    // A group or element opacity composites a colour that no token names.
    if (Number(attributes.opacity ?? 1) < 1) found.add(`opacity ${attributes.opacity}`)
  }
  return [...found].sort()
}

/** Each flat pixel colour that `allowed` does not hold. A flat pixel equals its four neighbours, so an edge does not count. */
const undefinedPixels = async (path, allowed) => {
  const { data, info } = await sharp(path).ensureAlpha().raw().toBuffer({ resolveWithObject: true })
  const pixel = new Uint32Array(data.buffer, data.byteOffset, info.width * info.height)
  const flat = new Set()
  for (let y = 1; y < info.height - 1; y += 1) {
    for (let x = 1; x < info.width - 1; x += 1) {
      const at = y * info.width + x
      if ([at - 1, at + 1, at - info.width, at + info.width].every((next) => pixel[next] === pixel[at])) flat.add(pixel[at])
    }
  }
  return [...flat]
    .map((value) => {
      const at = pixel.indexOf(value) * 4
      return paintName(`#${data.subarray(at, at + 3).toString("hex")}`, data[at + 3] / 255)
    })
    .filter((name) => !allowed.has(name))
    .sort()
}

const STORE_IMAGES = ["apps/mobile/store/images/icon/play-icon-512.png", "design/brand/exports/play-icon-512.png", "apps/mobile/store/feature-graphic.png"]

/** The class: a store image paints a colour or an opacity that the dark block of DESIGN.md does not define. */
const paintCases = async (shot) => {
  const allowed = allowedPaints(readFileSync(join(REPO_ROOT, "DESIGN.md"), "utf8"))
  const brand = loadBrand(REPO_ROOT)
  const size = await sharp(shot).metadata()
  const frame = (spec, mascot) =>
    frameSvg({ spec, headline: ["Headline", "line two"], note: spec.note ? "Supporting line" : undefined, mascotMarkup: brand.mascot(mascot), wordmarkMarkup: brand.wordmark, shot, size })

  const found = []
  for (const [slot, spec] of Object.entries(SLOTS)) {
    for (const mascot of new Set([DEFAULT_MASCOT, ...Object.values(MASCOT_BY_SLUG)])) {
      found.push(...undefinedPaints(frame(spec, mascot), allowed, brand.fonts).map((paint) => `${slot}, ${mascot}: ${paint}`))
    }
  }
  same("store-images.mjs: each slot and mascot paints only DESIGN.md dark colours", found, [])

  const old = frame(SLOTS["feature-graphic"], DEFAULT_MASCOT)
    .replaceAll('fill="#131315"', 'fill="#121216"')
    .replaceAll('stroke-opacity="0.16"', 'stroke-opacity="0.22"')
    .replaceAll("#C9C9CC", "#D4D4D8")
  same("store-images.mjs: the check names the three undefined paints of the old frame", undefinedPaints(old, allowed, brand.fonts), ["#121216 at 1", "#D4D4D8 at 1", "#FFFFFF at 0.22"])

  const shape = (body) => `<svg xmlns="http://www.w3.org/2000/svg" width="8" height="8">${body}</svg>`
  same("store-images.mjs: a shape with no fill paints black", undefinedPaints(shape('<rect width="8" height="8"/>'), allowed, brand.fonts), ["#000000 at 1"])
  same(
    "store-images.mjs: a group opacity is a finding",
    undefinedPaints(shape('<g opacity="0.5"><rect width="8" height="8" fill="#09090B"/></g>'), allowed, brand.fonts),
    ["opacity 0.5"],
  )

  for (const image of STORE_IMAGES) {
    same(`store-images.mjs: the flat pixels of ${image} are DESIGN.md dark colours`, await undefinedPixels(join(REPO_ROOT, image), allowed), [])
  }
  const square = join(root, "store-images", "square.png")
  await sharp({ create: { width: 16, height: 16, channels: 3, background: "#09090B" } })
    .composite([{ input: { create: { width: 8, height: 8, channels: 3, background: "#121216" } }, left: 4, top: 4 }])
    .png()
    .toFile(square)
  same("store-images.mjs: a flat undefined square fails the raster check", await undefinedPixels(square, allowed), ["#121216 at 1"])

  const tokens = "### Dark mode\n\n```\n--a #010203 /* was #121216 */\n--b rgba(255,255,255,0.22) /* -> #040506 */\n```\n"
  same("store-images.mjs: the allowed set follows the values of the token block", [...allowedPaints(tokens)], ["#010203 at 1", "#FFFFFF at 0.22", "#040506 at 1"])
}

export const cases = async () => {
  check("store-images.mjs", "prints usage on --help", ["--help"], { status: 0, stdout: /usage: store-images\.mjs/ })
  check("store-images.mjs", "needs --raw", [], { status: 2, stderr: /--raw is required/ })
  check("store-images.mjs", "refuses an unknown slot", ["--raw", root, "--slot", "watch"], { status: 2, stderr: /unknown --slot/ })

  const first = await fixture("first", ["Say what you did.", "Orbit logs it."])
  await paintCases(join(first, "raw", "android-phone", "en-US", `${SLUG}.png`))
  render(first, "play-phone")
  const frame = join(first, "out", "play-phone", "en-US", `${SLUG}.png`)
  const { data, info } = await pixels(frame)
  T(
    "store-images.mjs: the play-phone frame is 1080 x 1920 and opaque RGB",
    info.width === 1080 && info.height === 1920 && info.channels === 3,
    JSON.stringify(info),
  )

  // The moon of the mascot is the one #C4530F shape on the canvas. The raw screen is grey and the headline is white.
  let moon = 0
  for (let index = 0; index < data.length; index += 3) {
    if (Math.abs(data[index] - 0xc4) < 8 && Math.abs(data[index + 1] - 0x53) < 8 && Math.abs(data[index + 2] - 0x0f) < 8) moon += 1
  }
  T("store-images.mjs: the mascot moon is drawn in the primary fill", moon > 200, `${moon} primary pixels`)

  // DESIGN.md dark tokens: the device bezel is --bg-card (#131315). The pixel sits in the bezel band, left of the screen.
  const bezelAt = (1000 * info.width + 216) * 3
  same("store-images.mjs: the device bezel is the --bg-card token", [...data.subarray(bezelAt, bezelAt + 3)], [0x13, 0x13, 0x15])

  const second = await fixture("second", ["A different headline.", "Read from the listing."])
  render(second, "play-phone")
  const other = await pixels(join(second, "out", "play-phone", "en-US", `${SLUG}.png`))
  T("store-images.mjs: the headline comes from the frames of the listing json", Buffer.compare(data, other.data) !== 0, "two headlines gave the same pixels")

  render(first, "feature-graphic")
  const graphic = await sharp(join(first, "out", "feature-graphic", "en-US.png")).metadata()
  // The supporting line is --fg-2 (#C9C9CC). Its brightest pixel is a fully covered one.
  const noteImage = await pixels(join(first, "out", "feature-graphic", "en-US.png"))
  let brightest = [0, 0, 0]
  for (let y = 370; y < 410; y += 1) {
    for (let x = 40; x < 600; x += 1) {
      const at = (y * noteImage.info.width + x) * 3
      if (noteImage.data[at] > brightest[0]) brightest = [...noteImage.data.subarray(at, at + 3)]
    }
  }
  // Antialiasing of the stroke and the fill can land one step off, so each channel may differ by 2. #D4D4D8 is 11 off.
  T(
    "store-images.mjs: the supporting line of the feature graphic is the --fg-2 token",
    brightest.every((channel, index) => Math.abs(channel - [0xc9, 0xc9, 0xcc][index]) <= 2),
    `got ${JSON.stringify(brightest)}, want about [201,201,204]`,
  )
  T("store-images.mjs: the feature graphic is 1024 x 500", graphic.width === 1024 && graphic.height === 500 && graphic.channels === 3, JSON.stringify(graphic))
}
