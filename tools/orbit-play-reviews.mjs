#!/usr/bin/env node
/**
 * The store reviews of Orbit for the hourly intake of the factory (`factory/intake.mjs`). The store keys live only in GitHub
 * Actions, so `orbit-play-reviews.yml` reads the reviews there and uploads them as artifacts, and `reviewCycle` on the Mac
 * starts that workflow, waits for its run and reads the artifacts. Nothing here replies to a review.
 * Restored from `tools/orbit-play-reviews.mjs` at 3d70e9ed6^ (orbit-habits/orbit-tickets#2236).
 *
 * Fields: https://androidpublisher.googleapis.com/$discovery/rest?version=v3 (revision 20261216, read 2026-12-23):
 * reviews.list (maxResults, token; reviews[].reviewId, authorName, comments[].userComment.text, starRating,
 * reviewerLanguage, lastModified.seconds, lastModified.nanos, appVersionName, androidOsVersion, device; tokenPagination.nextPageToken).
 * https://developers.google.com/android-publisher/reply-to-reviews: the list holds reviews with a comment, created or changed in the last week.
 */
import { randomBytes } from "node:crypto"
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs"
import { tmpdir } from "node:os"
import { isAbsolute, join } from "node:path"
import { setTimeout as wait } from "node:timers/promises"
import { pathToFileURL } from "node:url"
import { exchangePlayToken } from "./google-play-listing.mjs"

export const PLAY_PACKAGE = "org.useorbit.app"
export const REVIEW_WORKFLOW = "orbit-play-reviews.yml"
export const REVIEW_ARTIFACTS = Object.freeze({ play: "orbit-play-reviews", appStore: "orbit-app-store-reviews" })
/** The longest wait for the run of one cycle. The run reads two stores in about a minute. */
export const REVIEW_RUN_SECONDS = 600
const REVIEW_POLL_MILLISECONDS = 15_000
const USAGE = `usage: orbit-play-reviews.mjs --collect --output <absolute file>
Runs in ${REVIEW_WORKFLOW} with GOOGLE_PLAY_SERVICE_ACCOUNT_JSON in the environment.
Reads every review page of ${PLAY_PACKAGE} with GET only and writes them to the file, never a key.
Google lists the reviews with a comment that were created or changed in the last week.
--help, -h print usage
exit codes: 0 success; 1 API failure (a failed review page still writes the file with its failure); 2 invalid arguments`

export const reviewItem = (packageName, review, comment) => {
  const seconds = comment.lastModified?.seconds
  const nanos = comment.lastModified?.nanos ?? 0
  if (typeof review.reviewId !== "string" || !review.reviewId || !/^\d+$/.test(seconds ?? "") ||
      !Number.isInteger(nanos) || nanos < 0 || nanos > 999999999 || typeof comment.text !== "string") throw new Error("Invalid Play review response")
  const version = `${seconds}.${String(nanos).padStart(9, "0")}`
  return { id: `${packageName}:${review.reviewId}:${version}`, packageName, reviewId: review.reviewId,
    version, modifiedAt: new Date(Number(seconds) * 1000).toISOString(), text: comment.text, language: comment.reviewerLanguage ?? null,
    stars: comment.starRating ?? null, author: review.authorName ?? null, appVersion: comment.appVersionName ?? null,
    android: comment.androidOsVersion ?? null, device: comment.device ?? null }
}

export const readPlayReviews = async (accessToken, request = fetch) => {
  const result = { collectedAt: new Date().toISOString(), packages: [PLAY_PACKAGE], reviews: [], failures: [] }
  let token
  try {
    do {
      const url = new URL(`https://androidpublisher.googleapis.com/androidpublisher/v3/applications/${PLAY_PACKAGE}/reviews`)
      url.search = new URLSearchParams({ maxResults: "100", ...(token ? { token } : {}) }).toString()
      const response = await request(url, { method: "GET", headers: { Authorization: `Bearer ${accessToken}` }, signal: AbortSignal.timeout(30_000) })
      if (!response.ok) throw new Error(`Play reviews failed (HTTP ${response.status})`)
      const page = await response.json()
      for (const review of page.reviews ?? []) for (const comment of review.comments ?? []) {
        if (comment.userComment) result.reviews.push(reviewItem(PLAY_PACKAGE, review, comment.userComment))
      }
      token = page.tokenPagination?.nextPageToken
    } while (token)
  } catch (error) { result.failures.push({ packageName: PLAY_PACKAGE, reason: error.message }) }
  return result
}

/** The UTC second keeps cycles readable; the random suffix keeps two cycles in one second apart. */
export const reviewCycleName = (date, suffix = randomBytes(3).toString("hex")) =>
  `review-${date.toISOString().replace(/[-:]/g, "").replace(/\.\d+Z$/, "")}-${suffix}`

const parse = (text, label) => {
  try { return JSON.parse(text) } catch { throw new Error(`${label} printed invalid JSON`) }
}

/**
 * One review cycle on the Mac, with `gh(args)` the GitHub CLI that prints its output or throws. `cycle` is the cycle that a
 * stopped tick started and saved, or null. `remember(cycle)` saves a cycle before its dispatch, so a restart waits for the same
 * run and never starts a second one. Returns the Play snapshot and the App Store snapshot, which is null while the App Store
 * app id is not set in the ios-production environment.
 */
export const reviewCycle = async ({ gh, repository, cycle = null, remember = () => {}, sleep = wait, now = Date.now }) => {
  let name = cycle
  if (!name) {
    name = reviewCycleName(new Date(now()))
    remember(name)
    await gh(["workflow", "run", REVIEW_WORKFLOW, "-R", repository, "--ref", "main", "-f", `cycle=${name}`])
  }
  const deadline = now() + REVIEW_RUN_SECONDS * 1000
  let found
  for (;;) {
    const runs = parse(await gh(["run", "list", "-R", repository, "--workflow", REVIEW_WORKFLOW, "--event", "workflow_dispatch",
      "--branch", "main", "--limit", "100", "--json", "databaseId,displayTitle,status,conclusion"]), "gh run list")
    found = Array.isArray(runs) ? runs.find((entry) => entry.displayTitle === `Orbit review intake ${name}`) : undefined
    if (found?.status === "completed" || now() >= deadline) break
    await sleep(Math.max(0, Math.min(REVIEW_POLL_MILLISECONDS, deadline - now())))
  }
  if (!found) { remember(null); throw new Error(`the review run of ${name} did not start within ${REVIEW_RUN_SECONDS} seconds`) }
  // A run that still works keeps its cycle, so the next tick reads that run instead of starting another one.
  if (found.status !== "completed") throw new Error(`the review run of ${name} did not end within ${REVIEW_RUN_SECONDS} seconds`)
  remember(null)
  const names = parse(await gh(["api", `repos/${repository}/actions/runs/${found.databaseId}/artifacts`, "--jq", "[.artifacts[] | select(.expired | not) | .name]"]), "gh api artifacts")
  if (!Array.isArray(names) || !names.includes(REVIEW_ARTIFACTS.play)) throw new Error(`the review run of ${name} ended ${found.conclusion} without the ${REVIEW_ARTIFACTS.play} artifact`)
  const download = async (artifact) => {
    const directory = mkdtempSync(join(tmpdir(), "orbit-review-cycle-"))
    try {
      await gh(["run", "download", String(found.databaseId), "-R", repository, "--name", artifact, "--dir", directory])
      return parse(readFileSync(join(directory, `${artifact}.json`), "utf8"), artifact)
    } finally { rmSync(directory, { recursive: true, force: true }) }
  }
  const play = await download(REVIEW_ARTIFACTS.play)
  if (!Array.isArray(play?.reviews) || !Array.isArray(play.failures)) throw new Error("Invalid Play review artifact")
  const appStore = names.includes(REVIEW_ARTIFACTS.appStore) ? await download(REVIEW_ARTIFACTS.appStore) : null
  if (appStore && !Array.isArray(appStore.reviews)) throw new Error("Invalid App Store review artifact")
  return { play, appStore }
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  const args = process.argv.slice(2)
  if (args.includes("--help") || args.includes("-h")) { console.log(USAGE); process.exit(0) }
  if (!(args.length === 3 && args[0] === "--collect" && args[1] === "--output" && isAbsolute(args[2]))) { console.error(USAGE); process.exit(2) }
  try {
    if (!process.env.GOOGLE_PLAY_SERVICE_ACCOUNT_JSON) throw new Error("Publishing service account is unavailable")
    const snapshot = await readPlayReviews(await exchangePlayToken(process.env.GOOGLE_PLAY_SERVICE_ACCOUNT_JSON))
    writeFileSync(args[2], JSON.stringify(snapshot), { mode: 0o600 })
    console.log(JSON.stringify({ reviews: snapshot.reviews.length, failures: snapshot.failures }))
    if (snapshot.failures.length) process.exit(1)
  } catch (error) { console.error(error.message); process.exit(1) }
}
