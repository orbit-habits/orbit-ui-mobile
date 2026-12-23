#!/usr/bin/env node
/**
 * The App Store customer reviews of Orbit for the hourly intake of the factory (`factory/intake.mjs`). It runs in
 * `orbit-play-reviews.yml`, where the App Store Connect key lives, and reads with GET only: nothing here answers a review.
 * Restored from `tools/orbit-app-store-reviews.mjs` at 3d70e9ed6^ (orbit-habits/orbit-tickets#2236).
 *
 * Fields: App Store Connect API OpenAPI 4.6.1 (https://developer.apple.com/sample-code/app-store-connect/app-store-connect-openapi-specification.zip,
 * read 2026-12-23) and https://developer.apple.com/documentation/appstoreconnectapi/get-v1-apps-_id_-customerreviews:
 * GET /v1/apps/{id}/customerReviews (limit up to 200, sort -createdDate; data[].id, attributes.rating, title, body,
 * reviewerNickname, createdDate, territory; links.next). A review has no modification time, so a hash of its content
 * makes an edited review a new item.
 */
import { createHash } from "node:crypto"
import { writeFileSync } from "node:fs"
import { isAbsolute } from "node:path"
import { pathToFileURL } from "node:url"
import { apiClient, appStoreToken } from "./lib/app-store-connect.mjs"

const USAGE = `usage: orbit-app-store-reviews.mjs --collect --output <absolute file>
Runs in orbit-play-reviews.yml with ORBIT_IOS_APP_STORE_ID, APP_STORE_CONNECT_API_KEY_ID,
APP_STORE_CONNECT_API_ISSUER_ID and APP_STORE_CONNECT_API_PRIVATE_KEY in the environment.
Reads every customer review page with GET only and writes them to the file, never a key.
--help, -h print usage
exit codes: 0 success; 1 API failure; 2 invalid arguments`

export const readAppStoreReviews = async (appId, createToken, request = fetch) => {
  if (!/^\d+$/.test(appId ?? "")) throw new Error("ORBIT_IOS_APP_STORE_ID is required")
  const customerReviews = await apiClient(createToken, request).getAll(`/v1/apps/${appId}/customerReviews`, { limit: "200", sort: "-createdDate" })
  const reviews = customerReviews.map((review) => {
    const attributes = review.attributes
    if (typeof review.id !== "string" || !attributes || !Number.isFinite(Date.parse(attributes.createdDate))) throw new Error("Invalid App Store review identity")
    const contents = { createdAt: attributes.createdDate, title: attributes.title ?? "", text: attributes.body ?? "",
      stars: attributes.rating ?? null, author: attributes.reviewerNickname ?? null, territory: attributes.territory ?? null }
    const version = createHash("sha256").update(JSON.stringify(contents)).digest("hex")
    return { id: `${review.id}:${version}`, reviewId: review.id, ...contents }
  })
  return { appId, collectedAt: new Date().toISOString(), reviews }
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  const args = process.argv.slice(2)
  if (args.includes("--help") || args.includes("-h")) { console.log(USAGE); process.exit(0) }
  if (!(args.length === 3 && args[0] === "--collect" && args[1] === "--output" && isAbsolute(args[2]))) { console.error(USAGE); process.exit(2) }
  try {
    const keys = { keyId: process.env.APP_STORE_CONNECT_API_KEY_ID, issuerId: process.env.APP_STORE_CONNECT_API_ISSUER_ID, privateKey: process.env.APP_STORE_CONNECT_API_PRIVATE_KEY }
    const snapshot = await readAppStoreReviews(process.env.ORBIT_IOS_APP_STORE_ID, () => appStoreToken(keys))
    writeFileSync(args[2], JSON.stringify(snapshot), { mode: 0o600 })
    console.log(JSON.stringify({ reviews: snapshot.reviews.length }))
  } catch (error) { console.error(error.message); process.exit(1) }
}
