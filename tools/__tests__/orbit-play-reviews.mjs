import { readFileSync, writeFileSync } from "node:fs"
import { join } from "node:path"
import yaml from "js-yaml"
import { PLAY_PACKAGE, readPlayReviews, REVIEW_RUN_SECONDS, reviewCycle } from "../orbit-play-reviews.mjs"
import { T, REPO_ROOT, same } from "./_harness.mjs"

const REPOSITORY = "orbit-habits/orbit-ui-mobile"
const rejects = async (promise) => { try { await promise; return null } catch (error) { return error.message } }

/** A gh stand-in with the run list fields and the artifact names of live orbit-play-reviews.yml runs. */
const runner = ({ play, appStore = null, completed = true, artifacts } = {}) => {
  const log = []
  let cycle = null
  const gh = async (args) => {
    log.push(args)
    if (args[0] === "workflow") { cycle = args.at(-1).slice("cycle=".length); return "" }
    if (args[0] === "run" && args[1] === "list") {
      return JSON.stringify([{ conclusion: "success", databaseId: 42516228559, displayTitle: "Orbit review intake review-20261108T194000-aaaaaa", status: "completed" },
        ...(cycle ? [{ conclusion: completed ? "success" : "", databaseId: 42531799858, displayTitle: `Orbit review intake ${cycle}`, status: completed ? "completed" : "in_progress" }] : [])])
    }
    if (args[0] === "api") return JSON.stringify(artifacts ?? ["orbit-play-reviews", ...(appStore ? ["orbit-app-store-reviews"] : [])])
    if (args[0] === "run" && args[1] === "download") {
      const name = args[args.indexOf("--name") + 1]
      writeFileSync(join(args[args.indexOf("--dir") + 1], `${name}.json`), JSON.stringify(name === "orbit-play-reviews" ? play : appStore))
      return ""
    }
    throw new Error(`unexpected gh ${args.join(" ")}`)
  }
  return { gh, log, cycle: () => cycle }
}

export const cases = async () => {
  const calls = []
  const snapshot = await readPlayReviews("access", async (address, options) => {
    const url = new URL(address)
    calls.push({ url, options })
    return url.searchParams.has("token")
      ? Response.json({ reviews: [{ reviewId: "r2", authorName: "B", comments: [{ userComment: { text: "Crash", starRating: 1, lastModified: { seconds: "1766400000", nanos: 5 }, appVersionName: "1.41.0" } }] }] })
      : Response.json({ reviews: [{ reviewId: "r1", authorName: "A", comments: [{ userComment: { text: "Bom", starRating: 5, reviewerLanguage: "pt_BR", lastModified: { seconds: "1766300000" } } }, { developerComment: { text: "Obrigado" } }] }],
        tokenPagination: { nextPageToken: "next" } })
  })
  same("play: each review page of the app is read, and a developer comment is not a review", snapshot.reviews.map((review) => review.id),
    [`${PLAY_PACKAGE}:r1:1766300000.000000000`, `${PLAY_PACKAGE}:r2:1766400000.000000005`])
  T("play: the reviews of org.useorbit.app are read with GET only", calls.length === 2 && calls.every(({ url, options }) => options.method === "GET" &&
    url.pathname === "/androidpublisher/v3/applications/org.useorbit.app/reviews"))
  T("play: a review gives its text, stars, version and modification time", snapshot.reviews[1].text === "Crash" && snapshot.reviews[1].stars === 1 &&
    snapshot.reviews[1].appVersion === "1.41.0" && snapshot.reviews[1].modifiedAt === "2025-12-22T10:40:00.000Z" && snapshot.reviews[0].language === "pt_BR")
  const failed = await readPlayReviews("access", async () => new Response("denied", { status: 403 }))
  T("play: a refused read is a failure in the snapshot", failed.reviews.length === 0 && failed.failures[0]?.reason === "Play reviews failed (HTTP 403)")

  const appStore = { appId: "6831372835", collectedAt: "2026-12-23T12:00:00.000Z", reviews: [] }
  const complete = runner({ play: snapshot, appStore })
  const remembered = []
  const result = await reviewCycle({ gh: complete.gh, repository: REPOSITORY, remember: (cycle) => remembered.push(cycle), sleep: async () => {}, now: () => Date.parse("2026-12-23T12:00:00Z") })
  T("cycle: the cycle is saved before its dispatch and cleared after its run", remembered.length === 2 && remembered[0] === complete.cycle() && remembered[1] === null &&
    /^review-20261223T120000-[0-9a-f]{6}$/.test(remembered[0]))
  same("cycle: the workflow starts on main of the app repository", complete.log[0], ["workflow", "run", "orbit-play-reviews.yml", "-R", REPOSITORY, "--ref", "main", "-f", `cycle=${remembered[0]}`])
  T("cycle: only the run of this cycle is read", complete.log.filter((args) => args[1] === "download").every((args) => args[2] === "42531799858"))
  T("cycle: both artifacts come back", result.play.reviews.length === 2 && result.appStore.appId === "6831372835")

  const withoutAppStore = await reviewCycle({ gh: runner({ play: snapshot }).gh, repository: REPOSITORY, sleep: async () => {} })
  T("cycle: no App Store artifact while the app id is not set", withoutAppStore.appStore === null && withoutAppStore.play.reviews.length === 2)

  const resumed = runner({ play: snapshot })
  await resumed.gh(["workflow", "run", "orbit-play-reviews.yml", "-f", "cycle=review-20261223T110000-bbbbbb"])
  resumed.log.length = 0
  await reviewCycle({ gh: resumed.gh, repository: REPOSITORY, cycle: "review-20261223T110000-bbbbbb", sleep: async () => {} })
  T("cycle: a saved cycle reads its run and starts no second one", !resumed.log.some((args) => args[0] === "workflow"))

  let clock = 0
  const slow = runner({ play: snapshot, completed: false })
  const kept = []
  const late = await rejects(reviewCycle({ gh: slow.gh, repository: REPOSITORY, remember: (cycle) => kept.push(cycle), sleep: async (milliseconds) => { clock += milliseconds }, now: () => clock }))
  T("cycle: a run that still works keeps its cycle for the next tick", late === `the review run of ${slow.cycle()} did not end within ${REVIEW_RUN_SECONDS} seconds` && kept.length === 1)

  const missing = await rejects(reviewCycle({ gh: runner({ play: snapshot, artifacts: [] }).gh, repository: REPOSITORY, sleep: async () => {} }))
  T("cycle: a run without the Play artifact fails", /without the orbit-play-reviews artifact$/.test(missing ?? ""))

  const workflow = yaml.load(readFileSync(join(REPO_ROOT, ".github/workflows/orbit-play-reviews.yml"), "utf8"))
  const steps = Object.values(workflow.jobs).flatMap((job) => job.steps)
  T("workflow: its runs carry the cycle in their title", workflow["run-name"] === "Orbit review intake ${{ inputs.cycle }}")
  T("workflow: it only reads the stores", workflow.permissions.contents === "read" && Object.keys(workflow.on).join() === "workflow_dispatch" &&
    steps.filter((step) => step.run?.includes("node ")).every((step) => / --collect --output "\$REVIEW_OUTPUT"$/.test(step.run.trim())))
  T("workflow: the Play key comes from production and the App Store key from ios-production",
    workflow.jobs.play.environment.name === "production" && workflow.jobs["app-store"].environment.name === "ios-production" &&
    Object.values(workflow.jobs).every((job) => job.environment.deployment === false))
  same("workflow: the artifacts are the ones that the cycle reads", steps.filter((step) => step.uses?.startsWith("actions/upload-artifact")).map((step) => step.with.name),
    ["orbit-play-reviews", "orbit-app-store-reviews"])
}
