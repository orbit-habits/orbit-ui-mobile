import { mkdirSync, readFileSync } from "node:fs"
import { join } from "node:path"

import sharp from "sharp"

import { REPO_ROOT, root, same } from "./_harness.mjs"

// An alpha channel has 8 bits (0.22 becomes 0.21960784), so two decimals compare.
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

/** The class: a brand image of a store paints a colour or an opacity that the dark block of DESIGN.md does not define. */
export const cases = async () => {
  const allowed = allowedPaints(readFileSync(join(REPO_ROOT, "DESIGN.md"), "utf8"))
  mkdirSync(join(root, "store-images"), { recursive: true })
  for (const image of STORE_IMAGES) {
    same(`store images: the flat pixels of ${image} are DESIGN.md dark colours`, await undefinedPixels(join(REPO_ROOT, image), allowed), [])
  }
  const square = join(root, "store-images", "square.png")
  await sharp({ create: { width: 16, height: 16, channels: 3, background: "#09090B" } })
    .composite([{ input: { create: { width: 8, height: 8, channels: 3, background: "#121216" } }, left: 4, top: 4 }])
    .png()
    .toFile(square)
  same("store images: a flat undefined square fails the raster check", await undefinedPixels(square, allowed), ["#121216 at 1"])

  const tokens = "### Dark mode\n\n```\n--a #010203 /* was #121216 */\n--b rgba(255,255,255,0.22) /* -> #040506 */\n```\n"
  same("store images: the allowed set follows the values of the token block", [...allowedPaints(tokens)], ["#010203 at 1", "#FFFFFF at 0.22", "#040506 at 1"])
}
