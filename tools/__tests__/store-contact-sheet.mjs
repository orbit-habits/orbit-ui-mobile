import { readFileSync } from "node:fs"
import { join } from "node:path"

import { LOCALES, STORES, contactSheetHtml, escapeHtml, fields, groups, loadSheetBrand } from "../store-contact-sheet.mjs"
import { REPO_ROOT, T, check, same } from "./_harness.mjs"

const listing = (locale) => JSON.parse(readFileSync(join(REPO_ROOT, "apps", "mobile", "store", `${locale}.json`), "utf8"))
const IMAGES = "/store/images"

export const cases = async () => {
  const en = listing("en-US")
  const ptBr = listing("pt-BR")
  const data = { ...en, name: "Orbit", keywords: "hábito,rotina", shortDescription: "a<b", fullDescription: "Full", appStoreSubscriptionFooter: "Footer", whatsNew: "New" }

  same("escapeHtml escapes the four characters of markup", escapeHtml(`<a href="x">&</a>`), "&lt;a href=&quot;x&quot;&gt;&amp;&lt;/a&gt;")
  same(
    "fields counts the Play limits in characters",
    fields("google-play", data).map(([label]) => label),
    ["Title (5/30 chars)", "Short description (3/80 chars)", "Release notes (3/500 chars)", "Full description (4/4000 chars)", "Links"],
  )
  const store = fields("app-store", data)
  same("fields counts the keywords of the App Store in UTF-8 bytes and joins the description with its footer", [store[3][0], store[5]], ["Keywords (14/100 UTF-8 bytes)", ["Description + Subscription Footer (12/4000 chars)", "Full\n\nFooter"]])
  same("groups lists the Play phone, 7 inch and 10 inch sets, six images each, in listing order", groups("google-play", en).map((g) => [g.images.length, g.images[0].file, g.images[5].file]), [
    [6, "play-phone/en-US/01-conversation.png", "play-phone/en-US/06-routine.png"],
    [6, "play-tablet-7/en-US/01-conversation.png", "play-tablet-7/en-US/06-routine.png"],
    [6, "play-tablet-10/en-US/01-conversation.png", "play-tablet-10/en-US/06-routine.png"],
  ])
  same("groups lists the three App Store sets of the pt-BR listing", groups("app-store", ptBr).map((g) => g.images[0].file), ["iphone-67/pt-BR/01-conversation.png", "iphone-65/pt-BR/01-conversation.png", "ipad-129/pt-BR/01-conversation.png"])

  const brand = loadSheetBrand(REPO_ROOT)
  T("loadSheetBrand returns the lockup with its class and the three brand fonts", brand.lockupSvg.startsWith('<svg class="lockup"') && ["Space Grotesk", "Geist", "Geist Mono"].every((family) => brand.fontCss.includes(`font-family: '${family}'`)))

  for (const store of STORES) {
    for (const locale of LOCALES) {
      const html = contactSheetHtml({ store, data: listing(locale), imagesDir: IMAGES, lockupSvg: brand.lockupSvg, fontCss: brand.fontCss })
      const images = [...html.matchAll(/<img src="file:\/\/([^"]+)"/g)].map((m) => m[1])
      const hero = store === "google-play" ? 3 : 0
      same(`${store} ${locale} sheet shows ${hero + 18} images from the images directory`, [images.length, images.every((src) => src.startsWith(IMAGES))], [hero + 18, true])
      T(`${store} ${locale} sheet names the store and the locale`, html.includes(`${store === "google-play" ? "Google Play" : "Apple App Store"} · ${locale}`))
      T(`${store} ${locale} sheet paints no gradient and no glow`, !/gradient|box-shadow|text-shadow|blur\(/.test(html))
    }
  }
  const escaped = contactSheetHtml({ store: "google-play", data, imagesDir: IMAGES, lockupSvg: "", fontCss: "" })
  T("contactSheetHtml escapes the listing text", escaped.includes('<div class="val">a&lt;b</div>') && !escaped.includes("a<b"))
  check("store-contact-sheet.mjs", "prints usage on --help", ["--help"], { status: 0, stdout: /usage: store-contact-sheet\.mjs/ })
  check("store-contact-sheet.mjs", "refuses an unknown option", ["--x", "1"], { status: 2, stderr: /bad argument: --x/ })
}
