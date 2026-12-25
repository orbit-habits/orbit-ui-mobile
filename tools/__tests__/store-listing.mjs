import { mkdtempSync, readFileSync } from "node:fs"
import { tmpdir } from "node:os"
import { dirname, join } from "node:path"
import { loadAppStoreSource, pushAppStoreListing } from "../app-store-listing.mjs"
import { loadPlaySource, pushGooglePlayListing, writePlayNews } from "../google-play-listing.mjs"
import { check, REPO_ROOT, stage, T } from "./_harness.mjs"

const pngHeader = (file) => { const b = readFileSync(file); return { width: b.readUInt32BE(16), height: b.readUInt32BE(20), colorType: b[25] } }

export const cases = async () => {
  check("google-play-listing.mjs", "prints help", ["--help"], { status: 0, stdout: /usage: google-play-listing\.mjs/ })
  check("google-play-listing.mjs", "rejects bad option", ["--nope"], { status: 2 })
  check("google-play-listing.mjs", "dry-run validates store files", ["--dry-run"], { status: 0, stdout: /Validated Google Play listing/ })
  check("app-store-listing.mjs", "prints help", ["--help"], { status: 0, stdout: /usage: app-store-listing\.mjs/ })
  check("app-store-listing.mjs", "rejects bad option", ["--nope"], { status: 2 })
  check("app-store-listing.mjs", "dry-run validates store files", ["--dry-run", "--include-65"], { status: 0, stdout: /Validated App Store listing/ })

  const storeDir = join(REPO_ROOT, "apps/mobile/store")
  const playEntries = loadPlaySource(storeDir)
  const news = mkdtempSync(join(tmpdir(), "play-news-"))
  writePlayNews(news, storeDir)
  T("google-play-listing: the news of the version goes to one file for each language",
    playEntries.every(({ locale, data }) => readFileSync(join(news, `whatsnew-${locale}`), "utf8") === data.whatsNew))
  const ascEntries = loadAppStoreSource(storeDir, true)
  const fits = (files, width, height) => files.every((f) => { const p = pngHeader(f); return p.width === width && p.height === height && p.colorType === 2 })
  const dimsOk = playEntries.every(({ images: i }) => pngHeader(i.icon[0]).width === 512 && fits(i.featureGraphic, 1024, 500) && fits(i.phoneScreenshots, 1080, 1920) && fits(i.sevenInchScreenshots, 1920, 1080) && fits(i.tenInchScreenshots, 2560, 1440)) &&
    ascEntries.every(({ sets: s }) => fits(s.APP_IPHONE_67, 1320, 2868) && fits(s.APP_IPHONE_65, 1242, 2688) && fits(s.APP_IPAD_PRO_3GEN_129, 2064, 2752))
  T("store-listing: every store image matches exact pixel dimensions and opaque RGB format", dimsOk)
  const rejects = async (run, re) => { try { await run() } catch (e) { return re.test(e.message) } return false }; const bad = (i, over) => dirname(["en-US", "pt-BR"].map((l) => stage(`bad-${i}/${l}.json`, JSON.stringify({ ...JSON.parse(readFileSync(join(storeDir, `${l}.json`), "utf8")), ...over })))[0])
  T("store-listing: validators reject a 31 character name, a wrong-store term and missing images", await rejects(() => loadPlaySource(bad(0, { name: "x".repeat(31) })), /exceeds limit/) && await rejects(() => loadAppStoreSource(bad(1, { name: "x".repeat(31) })), /exceeds limit/) && await rejects(() => loadPlaySource(bad(2, { fullDescription: "On the App Store." })), /Apple platform/) &&
    await rejects(() => loadAppStoreSource(bad(3, { fullDescription: "On Google Play." })), /non-Apple/) && await rejects(() => loadPlaySource(bad(4, {})), /missing image/) && await rejects(() => loadAppStoreSource(bad(5, {})), /missing image/))

  T("store-listing: news over the limit of Google Play is refused", await rejects(() => loadPlaySource(bad(6, { whatsNew: "x".repeat(501) })), /1 to 500 characters/))

  const playState = { listings: new Map(), images: new Map(), calls: [], edits: 0, committed: [], deleted: [] }
  const playSend = async (url, init) => {
    const u = new URL(url)
    playState.calls.push(`${init.method} ${u.pathname}`)
    if (init.method === "POST" && u.pathname.endsWith("/edits")) return Response.json({ id: `edit-${++playState.edits}` })
    if (init.method === "POST" && u.pathname.endsWith(":commit")) { playState.committed.push(u.pathname); return Response.json({}) }
    if (init.method === "DELETE" && /\/edits\/edit-\d+$/.test(u.pathname)) { playState.deleted.push(u.pathname); return new Response(null, { status: 204 }) }
    const listMatch = /\/listings\/([^/]+)$/.exec(u.pathname)
    if (init.method === "PUT" && listMatch) { playState.listings.set(listMatch[1], { ...JSON.parse(init.body), ...playState.over }); return Response.json(JSON.parse(init.body)) }
    if (init.method === "GET" && u.pathname.endsWith("/listings")) return Response.json({ listings: [...playState.listings.values()] })
    const imgMatch = /\/listings\/([^/]+)\/([^/]+)$/.exec(u.pathname)
    if (imgMatch && init.method === "DELETE") { playState.images.set(`${imgMatch[1]}:${imgMatch[2]}`, []); return Response.json({}) }
    if (imgMatch && init.method === "POST") { const k = `${imgMatch[1]}:${imgMatch[2]}`; if (!playState.drop) playState.images.get(k).push({ id: "img" }); return Response.json({ image: { id: "img" } }) }
    if (imgMatch && init.method === "GET") return Response.json({ images: playState.images.get(`${imgMatch[1]}:${imgMatch[2]}`) ?? [] })
    throw new Error(`unexpected Play call ${init.method} ${u.pathname}`)
  }
  await pushGooglePlayListing({ storeDir, token: "tok", send: playSend })
  T("google-play-listing: commits edit, reads back, deletes verify edit, and never touches tracks or countries",
    playState.committed.length === 1 && playState.deleted.length === 1 && playState.calls.every((c) => !/track|bundle|apk|country/i.test(c))); playState.over = { title: "Stale" }
  T("google-play-listing: a read-back with other text rejects", await rejects(() => pushGooglePlayListing({ storeDir, token: "tok", send: playSend }), /read-back text mismatch/)); playState.over = {}; playState.drop = true
  T("google-play-listing: a read-back that misses an uploaded image rejects", await rejects(() => pushGooglePlayListing({ storeDir, token: "tok", send: playSend }), /count mismatch/))

  const refused = (url, init) => new URL(url).pathname.endsWith(":commit") ? Response.json({ error: { message: "The caller does not have permission" } }, { status: 403 }) : playSend(url, init)
  playState.drop = false
  T("google-play-listing: a refused call shows the reason that Google gives", await rejects(() => pushGooglePlayListing({ storeDir, token: "tok", send: refused }), /HTTP 403\): The caller does not have permission/))

  const ascState = { infoLocs: new Map(), verLocs: new Map(), sets: new Map(), shots: new Map(), puts: 0, seq: 0, deleted: [], patched: 0 }
  const ascSend = async (url, init) => {
    const u = new URL(url)
    if (u.hostname === "upload.example.test") { ascState.puts++; return new Response("", { status: init.method === "PUT" ? 200 : 405 }) }
    const b = init.body ? JSON.parse(init.body) : null
    if (u.pathname === "/v1/apps/6831372835/appStoreVersions") return Response.json({ data: [{ id: "ver-1", attributes: { versionString: "1.3.164", appStoreState: ascState.versionState ?? "PREPARE_FOR_SUBMISSION" } }] })
    if (u.pathname === "/v1/apps/6831372835/appInfos") return Response.json({ data: [{ id: "info-1", attributes: { appStoreState: "PREPARE_FOR_SUBMISSION" } }] })
    if (u.pathname === "/v1/appInfos/info-1/appInfoLocalizations") return Response.json({ data: [...ascState.infoLocs.values()] })
    if (u.pathname === "/v1/appInfoLocalizations" && init.method === "POST") { const r = { id: `il-${++ascState.seq}`, attributes: b.data.attributes }; ascState.infoLocs.set(r.attributes.locale, r); return Response.json({ data: r }, { status: 201 }) }
    if (u.pathname === "/v1/appStoreVersions/ver-1/appStoreVersionLocalizations") return Response.json({ data: [...ascState.verLocs.values()] })
    if (u.pathname === "/v1/appStoreVersionLocalizations" && init.method === "POST") { const r = { id: `vl-${++ascState.seq}`, attributes: b.data.attributes }; ascState.verLocs.set(r.attributes.locale, r); return Response.json({ data: r }, { status: 201 }) }
    const setList = /^\/v1\/appStoreVersionLocalizations\/([^/]+)\/appScreenshotSets$/.exec(u.pathname)
    if (setList) return Response.json({ data: ascState.sets.get(setList[1]) ?? [] })
    if (u.pathname === "/v1/appScreenshotSets" && init.method === "POST") { const locId = b.data.relationships.appStoreVersionLocalization.data.id; const s = { id: `set-${++ascState.seq}`, attributes: b.data.attributes }; ascState.sets.set(locId, [...(ascState.sets.get(locId) ?? []), s]); return Response.json({ data: s }, { status: 201 }) }
    const shotList = /^\/v1\/appScreenshotSets\/([^/]+)\/appScreenshots$/.exec(u.pathname)
    if (shotList) return Response.json({ data: ascState.shots.get(shotList[1]) ?? [] })
    if (u.pathname === "/v1/appScreenshots" && init.method === "POST") {
      const setId = b.data.relationships.appScreenshotSet.data.id
      const s = { id: `shot-${++ascState.seq}`, setId, attributes: ascState.reserve ?? { uploadOperations: [{ method: "PUT", url: "https://upload.example.test/part", offset: 0, length: b.data.attributes.fileSize, requestHeaders: [{ name: "Content-Type", value: "image/png" }] }] } }
      ascState.shots.set(setId, [...(ascState.shots.get(setId) ?? []), s])
      return Response.json({ data: s }, { status: 201 })
    }
    if (init.method === "PATCH" && /^\/v1\/app(?:Info|StoreVersion)Localizations\/[^/]+$/.test(u.pathname)) { const r = [...ascState.infoLocs.values(), ...ascState.verLocs.values()].find((x) => u.pathname.endsWith(`/${x.id}`)); Object.assign(r.attributes, b.data.attributes, ascState.over); ascState.patched++; return Response.json({ data: r }) }
    if (init.method === "DELETE" && u.pathname.startsWith("/v1/appScreenshots/")) { const id = u.pathname.split("/").pop(); ascState.deleted.push(id); if (!ascState.keep) for (const [k, v] of ascState.shots) ascState.shots.set(k, v.filter((x) => x.id !== id)); return new Response(null, { status: 204 }) }
    if (u.pathname.startsWith("/v1/appScreenshots/") && init.method === "PATCH") return Response.json({ data: { id: b.data.id, attributes: b.data.attributes } })
    throw new Error(`unexpected ASC call ${init.method} ${u.pathname}`)
  }
  ascState.versionState = "WAITING_FOR_REVIEW"
  const waits = await pushAppStoreListing({ createToken: () => "jwt", storeDir, send: ascSend, version: "1.3.164" })
  T("app-store-listing: a version that waits for review stays as it is", waits.locales.length === 0 && ascState.seq === 0 && ascState.puts === 0); ascState.versionState = undefined
  await pushAppStoreListing({ createToken: () => "jwt", storeDir, send: ascSend })
  T("app-store-listing: writes info + version localizations with footer, omits whatsNew on first launch, and uploads 24 screenshots",
    ascState.puts === 24 && ascState.verLocs.get("en-US").attributes.whatsNew === undefined && ascState.verLocs.get("en-US").attributes.description.includes("Apple Account"))
  await pushAppStoreListing({ createToken: () => "jwt", storeDir, send: ascSend })
  T("app-store-listing: a second push patches the 4 existing localizations and deletes the 24 old screenshots", ascState.patched === 4 && ascState.deleted.length === 24 && ascState.puts === 48); ascState.reserve = {}
  T("app-store-listing: a reservation without uploadOperations fails and is not reported as verified", await rejects(() => pushAppStoreListing({ createToken: () => "jwt", storeDir, send: ascSend }), /not iterable/))
  const op = { method: "PUT", url: "https://upload.example.test/part", offset: 0, length: 1, requestHeaders: [] }; const asc = () => pushAppStoreListing({ createToken: () => "jwt", storeDir, send: ascSend })
  ascState.reserve = { uploadOperations: [{ ...op, requestHeaders: undefined }] }; const noHeaders = await rejects(asc, /reading 'map'/); ascState.reserve = { uploadOperations: [{ ...op, method: undefined }] }
  T("app-store-listing: an upload operation without requestHeaders or method fails", noHeaders && await rejects(asc, /slice upload failed/)); ascState.reserve = undefined; ascState.over = { description: "Stale" }
  T("app-store-listing: a read-back with other text rejects", await rejects(asc, /App Store read-back mismatch/)); ascState.over = undefined; ascState.keep = true
  T("app-store-listing: a read-back with extra screenshots rejects", await rejects(asc, /count mismatch/))
}
