#!/usr/bin/env node
import { execFileSync } from "node:child_process"
import { createHash } from "node:crypto"
import { existsSync, readdirSync, readFileSync } from "node:fs"
import { homedir } from "node:os"
import { basename, dirname, join, resolve } from "node:path"
import { fileURLToPath } from "node:url"
import { IN_REVIEW } from "./app-store-review.mjs"
import { apiClient, appStoreToken } from "./lib/app-store-connect.mjs"

const STORE_DIR = resolve(dirname(fileURLToPath(import.meta.url)), "../apps/mobile/store")
const LOCALES = ["en-US", "pt-BR"]
const EDITABLE_STATES = new Set(["PREPARE_FOR_SUBMISSION", "DEVELOPER_REJECTED", "REJECTED", "METADATA_REJECTED"])
const USAGE = `usage: app-store-listing.mjs [--dry-run] [--version <x.y.z>] [--promotional-only] [--include-65] [--app-id <id>]\n\n  Pushes apps/mobile/store/{en-US,pt-BR}.json and apps/mobile/store/images/ to App Store Connect\n  and verifies the listing by reading it back.`

export const loadAppStoreSource = (storeDir = STORE_DIR, include65 = false) => LOCALES.map((locale) => {
  const data = JSON.parse(readFileSync(join(storeDir, `${locale}.json`), "utf8"))
  const description = `${data.fullDescription}\n\n${data.appStoreSubscriptionFooter}`
  if (data.name.length > 30 || data.subtitle.length > 30 || data.promotionalText.length > 170 || description.length > 4000 || Buffer.byteLength(data.keywords, "utf8") > 100) throw new Error(`${locale}: App Store text exceeds limit`)
  if (/\b(Android|Google Play|Play Store|Stripe)\b/i.test(`${data.name}\n${data.subtitle}\n${data.promotionalText}\n${description}`)) throw new Error(`${locale}: App Store text mentions non-Apple platform or billing terms`)
  const slugs = data.frames.map((f) => `${f.slug}.png`)
  const sets = {
    APP_IPHONE_67: slugs.map((s) => join(storeDir, `images/iphone-67/${locale}/${s}`)),
    ...(include65 ? { APP_IPHONE_65: slugs.map((s) => join(storeDir, `images/iphone-65/${locale}/${s}`)) } : {}),
    APP_IPAD_PRO_3GEN_129: slugs.map((s) => join(storeDir, `images/ipad-129/${locale}/${s}`)),
  }
  for (const files of Object.values(sets)) for (const f of files) if (!existsSync(f)) throw new Error(`missing image: ${f}`)
  return { locale, data, description, sets }
})

const loadAscCredentials = () => {
  const issuerId = process.env.ORBIT_ASC_ISSUER_ID || execFileSync("security", ["find-generic-password", "-s", "orbit-asc-api-issuer-id", "-w"], { encoding: "utf8" }).trim()
  if (process.env.ORBIT_ASC_KEY_ID && process.env.ORBIT_ASC_PRIVATE_KEY) return { issuerId, keyId: process.env.ORBIT_ASC_KEY_ID, privateKey: process.env.ORBIT_ASC_PRIVATE_KEY }
  const signDir = join(homedir(), ".orbit-ios-signing")
  const keyFile = readdirSync(signDir).find((f) => /^AuthKey_[A-Z0-9]+\.p8$/.test(f))
  if (!keyFile) throw new Error("missing AuthKey_<KEYID>.p8 in ~/.orbit-ios-signing")
  return { issuerId, keyId: keyFile.slice(8, -3), privateKey: readFileSync(join(signDir, keyFile), "utf8") }
}

export const pushAppStoreListing = async ({ createToken, appId = "6831372835", version = null, promotionalOnly = false, include65 = false, storeDir = STORE_DIR, send = fetch }) => {
  const client = apiClient(createToken, send)
  const mutate = async (method, path, body) => {
    const res = await send(`https://api.appstoreconnect.apple.com${path}`, {
      method, headers: { Authorization: `Bearer ${createToken()}`, ...(body ? { "Content-Type": "application/json" } : {}) },
      body: body ? JSON.stringify(body) : undefined,
    })
    if (!res.ok) throw new Error(`App Store Connect ${method} ${path} failed (HTTP ${res.status})`)
    return res.status === 204 ? null : res.json()
  }
  const entries = loadAppStoreSource(storeDir, include65)
  const versions = await client.getAll(`/v1/apps/${appId}/appStoreVersions`)
  const hasReadyForSale = versions.some((v) => v.attributes?.appStoreState === "READY_FOR_SALE")
  const target = version ? versions.find((v) => v.attributes?.versionString === version) : versions.find((v) => EDITABLE_STATES.has(v.attributes?.appStoreState))
  if (!target) throw new Error(`no matching App Store version (${version ?? "editable"})`)
  if (IN_REVIEW.has(target.attributes.appStoreState)) return { versionId: target.id, versionString: target.attributes.versionString, locales: [] }

  if (!promotionalOnly) {
    const infos = await client.getAll(`/v1/apps/${appId}/appInfos`)
    const info = infos.find((i) => EDITABLE_STATES.has(i.attributes?.appStoreState)) ?? infos[0]
    const infoLocs = new Map((await client.getAll(`/v1/appInfos/${info.id}/appInfoLocalizations`)).map((l) => [l.attributes.locale, l]))
    for (const { locale, data } of entries) {
      const attrs = { name: data.name, subtitle: data.subtitle, privacyPolicyUrl: data.privacyPolicyUrl }
      const existing = infoLocs.get(locale)
      if (existing) await mutate("PATCH", `/v1/appInfoLocalizations/${existing.id}`, { data: { type: "appInfoLocalizations", id: existing.id, attributes: attrs } })
      else await client.post("/v1/appInfoLocalizations", { data: { type: "appInfoLocalizations", attributes: { locale, ...attrs }, relationships: { appInfo: { data: { type: "appInfos", id: info.id } } } } })
    }
  }

  const verLocs = new Map((await client.getAll(`/v1/appStoreVersions/${target.id}/appStoreVersionLocalizations`)).map((l) => [l.attributes.locale, l]))
  for (const { locale, data, description, sets } of entries) {
    const attrs = promotionalOnly
      ? { promotionalText: data.promotionalText }
      : { description, keywords: data.keywords, promotionalText: data.promotionalText, marketingUrl: data.marketingUrl, supportUrl: data.supportUrl, ...(hasReadyForSale ? { whatsNew: data.whatsNew } : {}) }
    let loc = verLocs.get(locale)
    if (loc) await mutate("PATCH", `/v1/appStoreVersionLocalizations/${loc.id}`, { data: { type: "appStoreVersionLocalizations", id: loc.id, attributes: attrs } })
    else loc = (await client.post("/v1/appStoreVersionLocalizations", { data: { type: "appStoreVersionLocalizations", attributes: { locale, ...attrs }, relationships: { appStoreVersion: { data: { type: "appStoreVersions", id: target.id } } } } })).data
    if (promotionalOnly) continue

    const setMap = new Map((await client.getAll(`/v1/appStoreVersionLocalizations/${loc.id}/appScreenshotSets`)).map((s) => [s.attributes.screenshotDisplayType, s]))
    for (const [displayType, files] of Object.entries(sets)) {
      const set = setMap.get(displayType) ?? (await client.post("/v1/appScreenshotSets", {
        data: { type: "appScreenshotSets", attributes: { screenshotDisplayType: displayType }, relationships: { appStoreVersionLocalization: { data: { type: "appStoreVersionLocalizations", id: loc.id } } } },
      })).data
      for (const old of await client.getAll(`/v1/appScreenshotSets/${set.id}/appScreenshots`)) await mutate("DELETE", `/v1/appScreenshots/${old.id}`)
      for (const file of files) {
        const buf = readFileSync(file)
        const reserved = (await client.post("/v1/appScreenshots", {
          data: { type: "appScreenshots", attributes: { fileName: basename(file), fileSize: buf.length }, relationships: { appScreenshotSet: { data: { type: "appScreenshotSets", id: set.id } } } },
        })).data
        for (const op of reserved.attributes.uploadOperations) {
          const headers = Object.fromEntries(op.requestHeaders.map((h) => [h.name, h.value]))
          const put = await send(op.url, { method: op.method, headers, body: buf.subarray(op.offset, op.offset + op.length) })
          if (!put.ok) throw new Error(`screenshot slice upload failed (HTTP ${put.status})`)
        }
        const md5 = createHash("md5").update(buf).digest("hex")
        await mutate("PATCH", `/v1/appScreenshots/${reserved.id}`, { data: { type: "appScreenshots", id: reserved.id, attributes: { uploaded: true, sourceFileChecksum: md5 } } })
      }
    }
  }

  const verified = new Map((await client.getAll(`/v1/appStoreVersions/${target.id}/appStoreVersionLocalizations`)).map((l) => [l.attributes.locale, l]))
  for (const { locale, data, description, sets } of entries) {
    const got = verified.get(locale)?.attributes
    if (!got || got.promotionalText !== data.promotionalText || (!promotionalOnly && (got.description !== description || got.keywords !== data.keywords))) throw new Error(`App Store read-back mismatch for ${locale}`)
    if (!promotionalOnly) {
      const gotSets = new Map((await client.getAll(`/v1/appStoreVersionLocalizations/${verified.get(locale).id}/appScreenshotSets`)).map((s) => [s.attributes.screenshotDisplayType, s]))
      for (const [displayType, files] of Object.entries(sets)) {
        if ((await client.getAll(`/v1/appScreenshotSets/${gotSets.get(displayType)?.id}/appScreenshots`)).length !== files.length) throw new Error(`App Store ${displayType} count mismatch for ${locale}`)
      }
    }
  }
  return { versionId: target.id, versionString: target.attributes.versionString, locales: entries.map((e) => e.locale) }
}

if (resolve(process.argv[1] ?? "") === fileURLToPath(import.meta.url)) {
  const args = process.argv.slice(2)
  if (args.includes("--help") || args.includes("-h")) { console.log(USAGE); process.exit(0) }
  let dryRun = false, promotionalOnly = false, include65 = false, version = null
  let appId = process.env.ORBIT_IOS_APP_STORE_ID || "6831372835"
  for (let i = 0; i < args.length; i++) {
    if (args[i] === "--dry-run") dryRun = true
    else if (args[i] === "--promotional-only") promotionalOnly = true
    else if (args[i] === "--include-65") include65 = true
    else if (args[i] === "--version" && args[i + 1]) version = args[++i]
    else if (args[i] === "--app-id" && args[i + 1]) appId = args[++i]
    else { console.error(`app-store-listing: invalid option ${args[i]}\n${USAGE}`); process.exit(2) }
  }
  const entries = loadAppStoreSource(STORE_DIR, include65)
  if (dryRun) { console.log(`Validated App Store listing (${appId}): ${entries.map((e) => e.locale).join(", ")}`); process.exit(0) }
  const creds = loadAscCredentials()
  const out = await pushAppStoreListing({ createToken: () => appStoreToken(creds), appId, version, promotionalOnly, include65 })
  console.log(out.locales.length > 0 ? `Updated and verified App Store version ${out.versionString} (${out.locales.join(", ")})` : `App Store version ${out.versionString} waits for review, so its listing stays as it is`)
}
