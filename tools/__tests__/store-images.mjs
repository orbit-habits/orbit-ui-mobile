import { cpSync, mkdirSync, readFileSync, writeFileSync } from "node:fs"
import { join } from "node:path"

import sharp from "sharp"

import { REPO_ROOT, T, check, root } from "./_harness.mjs"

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

export const cases = async () => {
  check("store-images.mjs", "prints usage on --help", ["--help"], { status: 0, stdout: /usage: store-images\.mjs/ })
  check("store-images.mjs", "needs --raw", [], { status: 2, stderr: /--raw is required/ })
  check("store-images.mjs", "refuses an unknown slot", ["--raw", root, "--slot", "watch"], { status: 2, stderr: /unknown --slot/ })

  const first = await fixture("first", ["Say what you did.", "Orbit logs it."])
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

  const second = await fixture("second", ["A different headline.", "Read from the listing."])
  render(second, "play-phone")
  const other = await pixels(join(second, "out", "play-phone", "en-US", `${SLUG}.png`))
  T("store-images.mjs: the headline comes from the frames of the listing json", Buffer.compare(data, other.data) !== 0, "two headlines gave the same pixels")

  render(first, "feature-graphic")
  const graphic = await sharp(join(first, "out", "feature-graphic", "en-US.png")).metadata()
  T("store-images.mjs: the feature graphic is 1024 x 500", graphic.width === 1024 && graphic.height === 500 && graphic.channels === 3, JSON.stringify(graphic))
}
