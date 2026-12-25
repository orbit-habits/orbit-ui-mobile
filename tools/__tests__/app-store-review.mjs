import { apiClient } from "../lib/app-store-connect.mjs"
import { gate, parseArguments, prepare, submit } from "../app-store-review.mjs"
import { T } from "./_harness.mjs"

/** A fake App Store Connect that keeps the versions it is given and records each write. `open` holds the items of a submission that an earlier attempt left open. */
const fakeApi = ({ versions = [], buildState = "VALID", open = null }) => {
  const writes = []
  const request = async (url, options) => {
    const address = new URL(url)
    const route = `${options.method} ${address.pathname}`
    const body = options.body ? JSON.parse(options.body) : null
    if (options.method !== "GET") writes.push({ route, body })
    const created = (type, id) => Response.json({ data: { type, id } }, { status: 201 })
    if (route === "GET /v1/apps/app-1/appStoreVersions") return Response.json({ data: versions, links: { self: String(url) } })
    if (route === "GET /v1/builds") return Response.json({ data: buildState ? [{ type: "builds", id: "build-1", attributes: { processingState: buildState } }] : [], links: { self: String(url) } })
    if (route === "POST /v1/appStoreVersions") return created("appStoreVersions", "version-new")
    if (route === "POST /v1/reviewSubmissions") return created("reviewSubmissions", "submission-1")
    if (route === "POST /v1/reviewSubmissionItems") return created("reviewSubmissionItems", "item-1")
    if (route === "GET /v1/reviewSubmissions") return Response.json({ data: open ? [{ type: "reviewSubmissions", id: "submission-open" }] : [], links: { self: String(url) } })
    if (route === "GET /v1/reviewSubmissions/submission-open/items") return Response.json({ data: open, links: { self: String(url) } })
    if (route.endsWith("/relationships/build")) return new Response(null, { status: 204 })
    if (options.method === "PATCH") return Response.json({ data: { id: "x" } })
    throw new Error(`no answer for ${route}`)
  }
  return { writes, client: apiClient(() => "token", request, async () => {}) }
}
const version = (id, versionString, appStoreState) => ({ type: "appStoreVersions", id, attributes: { versionString, appStoreState } })
const rejects = async (promise) => { try { await promise; return null } catch (error) { return error.message } }

export const cases = async () => {
  const waiting = fakeApi({ versions: [version("v1", "1.3.220", "WAITING_FOR_REVIEW")] })
  const refused = await rejects(submit({ client: waiting.client, appId: "app-1", version: "1.3.221", buildNumber: "9" }))
  T("app store review: a version that waits for review stops the next one before any write", refused?.includes("1.3.220 waits for App Store review") === true && waiting.writes.length === 0)
  T("app store review: the gate refuses while one waits, also while Apple reviews it", (await rejects(gate({ client: fakeApi({ versions: [version("v1", "1.3.220", "IN_REVIEW")] }).client, appId: "app-1", version: "1.3.221" }))) !== null)
  T("app store review: the gate passes when approved and rejected versions are the only ones", (await rejects(gate({ client: fakeApi({ versions: [version("v1", "1.3.220", "READY_FOR_SALE"), version("v2", "1.3.219", "REJECTED")] }).client, appId: "app-1", version: "1.3.221" }))) === null)

  const fresh = fakeApi({ versions: [version("v1", "1.3.220", "READY_FOR_SALE")] })
  const sent = await submit({ client: fresh.client, appId: "app-1", version: "1.3.221", buildNumber: "9" })
  const routes = fresh.writes.map((write) => write.route)
  T("app store review: a new version is created, gets its build and goes to review", sent.submitted && JSON.stringify(routes) === JSON.stringify([
    "POST /v1/appStoreVersions", "PATCH /v1/appStoreVersions/version-new/relationships/build", "POST /v1/reviewSubmissions", "POST /v1/reviewSubmissionItems", "PATCH /v1/reviewSubmissions/submission-1"]))
  T("app store review: the version releases by itself after approval", fresh.writes[0].body.data.attributes.releaseType === "AFTER_APPROVAL")
  T("app store review: the review submission is sent", fresh.writes.at(-1).body.data.attributes.submitted === true)

  const draft = fakeApi({ versions: [version("v2", "1.3.221", "PREPARE_FOR_SUBMISSION")] })
  await submit({ client: draft.client, appId: "app-1", version: "1.3.221", buildNumber: "9" })
  T("app store review: a draft of the version is set to automatic release and reused", draft.writes[0].route === "PATCH /v1/appStoreVersions/v2" && draft.writes[0].body.data.attributes.releaseType === "AFTER_APPROVAL" && !draft.writes.some((write) => write.route === "POST /v1/appStoreVersions"))

  const drafted = fakeApi({ versions: [version("v1", "1.3.220", "READY_FOR_SALE")] })
  await prepare({ client: drafted.client, appId: "app-1", version: "1.3.221" })
  T("app store review: prepare makes only the draft, with automatic release", drafted.writes.length === 1 && drafted.writes[0].route === "POST /v1/appStoreVersions" && drafted.writes[0].body.data.attributes.releaseType === "AFTER_APPROVAL")

  const again = fakeApi({ versions: [version("v2", "1.3.221", "WAITING_FOR_REVIEW")] })
  const repeated = await submit({ client: again.client, appId: "app-1", version: "1.3.221", buildNumber: "9" })
  T("app store review: a version that already waits is not sent twice", !repeated.submitted && again.writes.length === 0)

  const draftOf = [version("v2", "1.3.221", "PREPARE_FOR_SUBMISSION")]
  const empty = fakeApi({ versions: draftOf, open: [] })
  await submit({ client: empty.client, appId: "app-1", version: "1.3.221", buildNumber: "9" })
  T("app store review: a second attempt puts the version in the submission that the first one left open", !empty.writes.some((write) => write.route === "POST /v1/reviewSubmissions")
    && empty.writes.find((write) => write.route === "POST /v1/reviewSubmissionItems")?.body.data.relationships.reviewSubmission.data.id === "submission-open" && empty.writes.at(-1).route === "PATCH /v1/reviewSubmissions/submission-open")

  const filled = fakeApi({ versions: draftOf, open: [{ type: "reviewSubmissionItems", id: "item-1" }] })
  await submit({ client: filled.client, appId: "app-1", version: "1.3.221", buildNumber: "9" })
  T("app store review: a second attempt adds no second item to an open submission", !filled.writes.some((write) => write.route.startsWith("POST")) && filled.writes.at(-1).route === "PATCH /v1/reviewSubmissions/submission-open")

  const unprocessed = fakeApi({ buildState: "PROCESSING" })
  const early = await rejects(submit({ client: unprocessed.client, appId: "app-1", version: "1.3.221", buildNumber: "9" }))
  T("app store review: a build that is not VALID never goes to review", early?.includes("is not VALID") === true && !unprocessed.writes.some((write) => write.route.includes("reviewSubmission")))

  T("app store review: the arguments are checked", parseArguments(["submit", "--app-id", "1", "--version", "1.3.221"]) === null && parseArguments(["gate", "--app-id", "1", "--version", "1.3.221"])?.command === "gate")
}
