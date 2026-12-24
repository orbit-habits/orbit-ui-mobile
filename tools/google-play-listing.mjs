#!/usr/bin/env node
import { sign } from "node:crypto"
import { existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs"
import { dirname, join, resolve } from "node:path"
import { fileURLToPath } from "node:url"

const STORE_DIR = resolve(dirname(fileURLToPath(import.meta.url)), "../apps/mobile/store")
const LOCALES = ["en-US", "pt-BR"]
const USAGE = `usage: google-play-listing.mjs [--dry-run] [--package <id>]\n       google-play-listing.mjs --news <directory>   write only the news of the version, one file for each language\n\n  Pushes apps/mobile/store/{en-US,pt-BR}.json and apps/mobile/store/images/ to Google Play\n  listings and images only (never tracks or countries), commits the edit, and reads it back.`

export const loadPlaySource = (storeDir = STORE_DIR) => LOCALES.map((locale) => {
  const data = JSON.parse(readFileSync(join(storeDir, `${locale}.json`), "utf8"))
  if (data.name.length > 30 || data.shortDescription.length > 80 || data.fullDescription.length > 4000) throw new Error(`${locale}: Play text exceeds limit`)
  if (!data.whatsNew || data.whatsNew.length > 500) throw new Error(`${locale}: Google Play takes news of 1 to 500 characters. Change whatsNew in apps/mobile/store/${locale}.json`)
  if (/\b(iPhone|iPad|App Store|Apple Account|Conta Apple)\b/i.test(`${data.name}\n${data.shortDescription}\n${data.fullDescription}`)) throw new Error(`${locale}: Play text mentions Apple platform terms`)
  const slugs = data.frames.map((f) => `${f.slug}.png`)
  const images = {
    icon: [join(storeDir, "images/icon/play-icon-512.png")],
    featureGraphic: [join(storeDir, `images/feature-graphic/${locale}.png`)],
    phoneScreenshots: slugs.map((s) => join(storeDir, `images/play-phone/${locale}/${s}`)),
    sevenInchScreenshots: slugs.map((s) => join(storeDir, `images/play-tablet-7/${locale}/${s}`)),
    tenInchScreenshots: slugs.map((s) => join(storeDir, `images/play-tablet-10/${locale}/${s}`)),
  }
  for (const list of Object.values(images)) for (const file of list) if (!existsSync(file)) throw new Error(`missing image: ${file}`)
  return { locale, data, images }
})

/** The news of the version in the files that the upload action reads: https://github.com/r0adkll/upload-google-play#whatsnewdirectory */
export const writePlayNews = (directory, storeDir = STORE_DIR) => {
  mkdirSync(directory, { recursive: true })
  for (const { locale, data } of loadPlaySource(storeDir)) writeFileSync(join(directory, `whatsnew-${locale}`), data.whatsNew)
}

const b64u = (v) => Buffer.from(typeof v === "string" ? v : JSON.stringify(v)).toString("base64url")

export const exchangePlayToken = async (saJson, send = fetch, nowSec = Math.floor(Date.now() / 1000)) => {
  const sa = JSON.parse(saJson)
  const aud = sa.token_uri || "https://oauth2.googleapis.com/token"
  const unsigned = `${b64u({ alg: "RS256", typ: "JWT" })}.${b64u({ iss: sa.client_email, scope: "https://www.googleapis.com/auth/androidpublisher", aud, iat: nowSec, exp: nowSec + 3600 })}`
  const assertion = `${unsigned}.${sign("RSA-SHA256", Buffer.from(unsigned), sa.private_key).toString("base64url")}`
  const res = await send(aud, { method: "POST", headers: { "Content-Type": "application/x-www-form-urlencoded" }, body: new URLSearchParams({ grant_type: "urn:ietf:params:oauth:grant-type:jwt-bearer", assertion }) })
  if (!res.ok) throw new Error(`Google OAuth failed (HTTP ${res.status})`)
  return (await res.json()).access_token
}

const messageOf = (text) => {
  try {
    return JSON.parse(text).error.message
  } catch {
    return text.slice(0, 300)
  }
}

export const pushGooglePlayListing = async ({ packageName = "org.useorbit.app", storeDir = STORE_DIR, token, send = fetch }) => {
  const entries = loadPlaySource(storeDir)
  const base = `https://androidpublisher.googleapis.com/androidpublisher/v3/applications/${packageName}/edits`
  const uploadBase = `https://androidpublisher.googleapis.com/upload/androidpublisher/v3/applications/${packageName}/edits`
  const call = async (method, url, body, type = "application/json") => {
    const res = await send(url, { method, headers: { Authorization: `Bearer ${token}`, ...(body ? { "Content-Type": type } : {}) }, body })
    const text = await res.text()
    // Google names the missing permission or the wrong field only in the answer, so the error shows it.
    if (!res.ok) throw new Error(`Play API ${method} ${new URL(url).pathname} failed (HTTP ${res.status}): ${messageOf(text)}`)
    return text ? JSON.parse(text) : null
  }
  const edit = await call("POST", base, "{}")
  for (const { locale, data, images } of entries) {
    await call("PUT", `${base}/${edit.id}/listings/${locale}`, JSON.stringify({ language: locale, title: data.name, shortDescription: data.shortDescription, fullDescription: data.fullDescription, video: "" }))
    for (const [imageType, files] of Object.entries(images)) {
      await call("DELETE", `${base}/${edit.id}/listings/${locale}/${imageType}`)
      for (const file of files) await call("POST", `${uploadBase}/${edit.id}/listings/${locale}/${imageType}?uploadType=media`, readFileSync(file), "image/png")
    }
  }
  await call("POST", `${base}/${edit.id}:commit`)
  const verify = await call("POST", base, "{}")
  try {
    const byLang = new Map(((await call("GET", `${base}/${verify.id}/listings`))?.listings ?? []).map((item) => [item.language, item]))
    for (const { locale, data, images } of entries) {
      const got = byLang.get(locale)
      if (!got || got.title !== data.name || got.shortDescription !== data.shortDescription || got.fullDescription !== data.fullDescription) throw new Error(`read-back text mismatch for ${locale}`)
      for (const [imageType, files] of Object.entries(images)) {
        const list = await call("GET", `${base}/${verify.id}/listings/${locale}/${imageType}`)
        if ((list?.images ?? []).length !== files.length) throw new Error(`read-back ${imageType} count mismatch for ${locale}`)
      }
    }
  } finally {
    await call("DELETE", `${base}/${verify.id}`)
  }
  return { packageName, locales: entries.map((e) => e.locale), editId: edit.id }
}

if (resolve(process.argv[1] ?? "") === fileURLToPath(import.meta.url)) {
  const args = process.argv.slice(2)
  if (args.includes("--help") || args.includes("-h")) { console.log(USAGE); process.exit(0) }
  let dryRun = false
  let packageName = "org.useorbit.app"
  let news = null
  for (let i = 0; i < args.length; i++) {
    if (args[i] === "--dry-run") dryRun = true
    else if (args[i] === "--package" && args[i + 1]) packageName = args[++i]
    else if (args[i] === "--news" && args[i + 1]) news = args[++i]
    else { console.error(`google-play-listing: invalid option ${args[i]}\n${USAGE}`); process.exit(2) }
  }
  if (news) { writePlayNews(news); process.exit(0) }
  const entries = loadPlaySource()
  if (dryRun) { console.log(`Validated Google Play listing (${packageName}): ${entries.map((e) => e.locale).join(", ")}`); process.exit(0) }
  if (!process.env.GOOGLE_PLAY_SERVICE_ACCOUNT_JSON) { console.error("GOOGLE_PLAY_SERVICE_ACCOUNT_JSON is required"); process.exit(2) }
  const token = await exchangePlayToken(process.env.GOOGLE_PLAY_SERVICE_ACCOUNT_JSON)
  const out = await pushGooglePlayListing({ packageName, token })
  console.log(`Committed and verified Google Play edit ${out.editId} for ${out.packageName} (${out.locales.join(", ")})`)
}
