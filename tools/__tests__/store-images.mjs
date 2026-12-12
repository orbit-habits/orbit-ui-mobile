import { cpSync, mkdirSync, readFileSync, writeFileSync } from "node:fs"
import { join } from "node:path"

import sharp from "sharp"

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
