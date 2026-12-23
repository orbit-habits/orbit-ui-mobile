import { readAppStoreReviews } from "../orbit-app-store-reviews.mjs"
import { T } from "./_harness.mjs"

const rejects = async (promise) => { try { await promise; return null } catch (error) { return error.message } }

export const cases = async () => {
  const calls = []
  const request = async (url, options) => {
    calls.push({ url: new URL(url), options })
    const second = new URL(url).searchParams.has("cursor")
    return Response.json({ data: [{ type: "customerReviews", id: second ? "review-2" : "review-1", attributes: {
      rating: 5, title: "Great", body: "Thanks", reviewerNickname: "Reviewer", createdDate: "2026-12-20T00:00:00Z", territory: "USA",
    } }], links: { self: String(url), ...(second ? {} : { next: "/v1/apps/123/customerReviews?cursor=next" }) } })
  }
  const snapshot = await readAppStoreReviews("123", () => "token", request)
  T("app store: every customer review page is read with GET", snapshot.reviews.length === 2 && calls.every(({ options }) => options.method === "GET"))
  T("app store: the newest reviews come first, 200 a page", calls[0].url.searchParams.get("sort") === "-createdDate" && calls[0].url.searchParams.get("limit") === "200")
  T("app store: a review gives its text, stars and time", snapshot.reviews[0].text === "Thanks" && snapshot.reviews[0].stars === 5 &&
    snapshot.reviews[0].createdAt === "2026-12-20T00:00:00Z" && snapshot.reviews[0].reviewId === "review-1" && snapshot.appId === "123")
  const updated = await readAppStoreReviews("123", () => "token", async (url, options) => {
    const page = await (await request(url, options)).json()
    page.data[0].attributes.body = "Changed text"
    return Response.json(page)
  })
  T("app store: an edited review is a new item, since a review has no modification time", updated.reviews[0].id !== snapshot.reviews[0].id && updated.reviews[0].reviewId === "review-1")
  const hosts = []
  const forged = await rejects(readAppStoreReviews("123", () => "token", async (url) => {
    hosts.push(new URL(url).host)
    return Response.json({ data: [], links: { self: String(url), next: "https://example.org/steal" } })
  }))
  T("app store: pagination cannot send the key to another host", forged === "Invalid App Store Connect pagination link" && hosts.join() === "api.appstoreconnect.apple.com")
  const failed = await rejects(readAppStoreReviews("123", () => "token", async () => new Response("{}", { status: 403 })))
  T("app store: reviews are read through the shared App Store Connect transport", failed === "App Store Connect GET /v1/apps/123/customerReviews failed (HTTP 403)")
  T("app store: an app id is required", (await rejects(readAppStoreReviews("", () => "token", request))) === "ORBIT_IOS_APP_STORE_ID is required")
}
