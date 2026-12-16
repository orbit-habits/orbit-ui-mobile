import { existsSync, readFileSync, statSync, writeFileSync } from "node:fs"
import { join } from "node:path"

import { main, parseArguments } from "../drive.mjs"
import { readRepositoryState } from "../lib/github.mjs"
import { accountStopped, limitRowOf, pullfrogStart, reviewerSecretStore, reviewerTarget } from "../lib/reviewer-move.mjs"
import { root, same } from "./_harness.mjs"

const N = "lib/reviewer-move.mjs"
const SLUGS = ["thomasluizon/orbit-ui-mobile", "thomasluizon/orbit-api", "thomasluizon/orbit-landing-page"]
const slugOf = (args) => args[args.indexOf("--repo") + 1]

/** A fake gh: `secrets` maps a repository to the token of its secret, and `fail` names the (repository, token) pairs that answer exit 1. */
const fakeGh = (secrets, fail = []) => {
  const calls = []
  const runGh = async (args, input) => {
    calls.push({ args, input })
    if (fail.some(([slug, token]) => slug === slugOf(args) && token === input)) return { status: 1, stdout: "", stderr: `denied for ${input}` }
    secrets[slugOf(args)] = input
    return { status: 0, stdout: "", stderr: "" }
  }
  return { calls, runGh }
}

export const cases = async () => {
  casesTarget()
  await casesStore()
  await casesStart()
  await casesSwap()
  await casesCommand()
}

const casesTarget = () => {
  const row = (name, extra = {}) => ({ name, runner: "claude", workers: 3, ...extra })
  const pace = (stopped, free = 1, limitedUntil = stopped ? 1 : null) => ({ stopped, free, limitedUntil })
  const rows = [row("main"), row("a"), row("b"), row("gem", { runner: "gemini" })]
  const all = ["main", "a", "b", "gem"]
  const target = (paces, extra = {}) => reviewerTarget({ rows, paces, known: all, declared: "main", ...extra })
  same(`${N}: a Reviewer row that is not stopped keeps the role`, target({ main: pace(false), a: pace(false) }), null)
  same(`${N}: a holder with a bad login moves the role to the open row with the most free slots, though no row hit a usage limit`, target({ main: pace(false), a: pace(false, 1), b: pace(false, 2) }, { bad: ["main"] }), "b")
  same(`${N}: a row with a bad login never takes the role`, target({ main: pace(false), a: pace(false, 1), b: pace(false, 2) }, { bad: ["main", "b"] }), "a")
  same(`${N}: a bad login with no other open row gives no target`, target({ main: pace(false), a: pace(true), b: pace(false) }, { bad: ["main", "b"] }), null)
  same(`${N}: a bad login of a row that is not the holder moves nothing`, target({ main: pace(false), a: pace(false, 1) }, { bad: ["a"] }), null)
  same(`${N}: a weekly pace stop of the Reviewer row (no usage limit) never moves the role`, target({ main: pace(true, 0, null), a: pace(false, 3) }), null)
  same(`${N}: no declared Reviewer row gives no move`, target({ main: pace(true), a: pace(false) }, { declared: null }), null)
  same(`${N}: the usage-limited Reviewer row gives the role to the claude row with the most free slots`, target({ main: pace(true), a: pace(false, 1), b: pace(false, 2), gem: pace(false, 9) }), "b")
  same(`${N}: a tie in free slots goes to the first claude row in table order`, target({ main: pace(true), a: pace(false, 2), b: pace(false, 2) }), "a")
  same(`${N}: a stopped row, a row with no known login and a row with 0 workers never take the role`, reviewerTarget({ rows: [row("main"), row("a"), row("b"), row("c", { workers: 0 })], paces: { main: pace(true), a: pace(true), b: pace(false), c: pace(false, 5) }, known: ["main", "a", "c"], declared: "main" }), null)
  same(`${N}: a gemini row never takes the role`, target({ main: pace(true), a: pace(true), b: pace(true), gem: pace(false, 3) }), null)
  same(`${N}: a moved holder that hits a usage limit while the Reviewer row is at a weekly stop moves to the next open claude row`, target({ main: pace(true, 0, null), a: pace(true, 0, 2), b: pace(false, 1), gem: pace(false, 9) }, { holder: "a" }), "b")
  const keyed = (key, extra = {}) => ({ key, runner: "claude", stopped: false, free: 2, limitedUntil: null, signInStop: false, foreignStop: false, ...extra })
  same(`${N}: limitRowOf shares a usage limit across claude rows of one key and keeps the owning row across shared paces`, [
    limitRowOf({ main: keyed("k1", { stopped: true, limitedUntil: 10 }), lr: keyed("k1") }, "lr"),
    limitRowOf({ main: keyed("k1", { stopped: true, limitedUntil: 10, limitRow: "lr" }), lr: keyed("k1", { stopped: true, limitedUntil: 10, limitRow: "lr" }) }, "main"),
  ], ["main", "lr"])
  same(`${N}: limitRowOf and accountStopped ignore gemini rows, even on the same key`, [
    limitRowOf({ agy1: keyed("k1", { runner: "gemini", stopped: true, limitedUntil: 10 }), agy2: keyed("k1", { runner: "gemini" }) }, "agy2"),
    limitRowOf({ agy1: keyed("k1", { runner: "gemini", stopped: true, limitedUntil: 10 }), main: keyed("k1") }, "main"),
    accountStopped({ main: keyed("k1", { stopped: true, limitedUntil: 10 }), agy1: keyed("k1", { runner: "gemini" }) }, "main", "agy1"),
  ], [null, null, false])
  same(`${N}: a foreign Pullfrog limit stays on its holder row in limitRowOf, accountStopped and reviewerTarget`, [
    limitRowOf({ main: keyed("k1", { stopped: true, limitedUntil: 10, foreignStop: true }), lr: keyed("k1") }, "main"),
    limitRowOf({ main: keyed("k1", { stopped: true, limitedUntil: 10, foreignStop: true }), lr: keyed("k1") }, "lr"),
    accountStopped({ main: keyed("k1", { stopped: true, limitedUntil: 10, foreignStop: true }), lr: keyed("k1") }, "main", "lr"),
    accountStopped({ main: keyed("k1", { stopped: true, weekly: true, limitedUntil: 10, foreignStop: true }), lr: keyed("k1") }, "main", "lr"),
    reviewerTarget({ rows: [row("main"), row("lr")], paces: { main: keyed("k1", { stopped: true, free: 0, limitedUntil: 10, foreignStop: true }), lr: keyed("k1", { free: 4 }) }, known: ["main", "lr"], declared: "main" }),
  ], ["main", null, false, true, "lr"])
}

const FOOTER = (parts) => `\n\n<!-- PULLFROG_DIVIDER_DO_NOT_REMOVE_PLZ -->\n<sup><a href="https://pullfrog.com"><picture><source media="(prefers-color-scheme: dark)" srcset="https://pullfrog.com/logos/frog-squircle-18px.png"><img src="https://pullfrog.com/logos/frog-green-full-18px.png" width="9px" height="9px" style="vertical-align: middle; " alt="Pullfrog"></picture></a>&nbsp;&nbsp;｜ ${parts.join(" ｜ ")}</sup>`
const RUN_FOOTER = FOOTER(["[View workflow run](https://github.com/thomasluizon/orbit-ui-mobile/actions/runs/47211018327/job/144628123213)", "via [Pullfrog](https://pullfrog.com)", "Using `claude-opus-5-5`", "[𝕏](https://x.com/pullfrogai)"])
const FAILED_FOOTER = FOOTER(["[Rerun failed job ➔](https://pullfrog.com/trigger/thomasluizon/orbit-ui-mobile/47347014426?action=rerun)", "[View workflow run](https://github.com/thomasluizon/orbit-ui-mobile/actions/runs/47347014426)", "via [Pullfrog](https://pullfrog.com)", "Using `claude-opus-5-5`"])
const CHECKLIST_BODY = `- [x] Read changed files\n- [ ] <picture><img src="https://pullfrog.com/todo-spinner.svg" width="12" height="12" /></picture> Review tools/drive.mjs${RUN_FOOTER}`
const LEAPING_BODY = `Leaping into action...${RUN_FOOTER}`
/** Recorded `pullfrog` issue comments from a usage-limit run: single-subscription limit and credential-pool refusal. */
const SUBSCRIPTION_LIMIT_BODY = `**Your Claude subscription has hit its usage limit.** It resets at **Dec 10, 7am (UTC)**. Re-trigger after that, or connect an Anthropic API key, which Pullfrog falls back to automatically.\n\n<details><summary>The provider's response</summary>\n\n\`\`\`\nYou've hit your weekly limit · resets Dec 10, 7am (UTC)\n\`\`\`\n\n</details>\n\n[Connect a provider →](https://pullfrog.com/console/thomasluizon#billing)${FAILED_FOOTER}`
const POOL_LIMIT_BODY = `**No configured credential can serve this run.** Every credential for \`anthropic/claude-opus-5-5\` was turned down:\n\n- Your Claude subscription has hit its usage limit, which resets at **2026-12-09 10:00 UTC**. Re-trigger after it resets, or add an API key for this provider, which Pullfrog falls back to automatically.\n- Your Claude subscription has hit its usage limit, which resets at **2026-12-10 07:00 UTC**. Re-trigger after it resets, or add an API key for this provider, which Pullfrog falls back to automatically.\n\n<details><summary>The providers' responses</summary>\n\n\`\`\`\nCLAUDE_CODE_OAUTH_TOKEN: 429: This request would exceed your account's rate limit. Please try again later.\nCLAUDE_CODE_OAUTH_TOKEN: 429: This request would exceed your account's rate limit. Please try again later.\n\`\`\`\n\n</details>\n\n[Pick another model →](https://pullfrog.com/console/thomasluizon/orbit-ui-mobile)${FAILED_FOOTER}`

const readPulls = async (rawPulls) => {
  const numbers = rawPulls.map((_, index) => 30 + index)
  const entries = Object.fromEntries(rawPulls.map((raw, index) => {
    const number = 30 + index
    return [`pr${number}`, {
      number, state: "OPEN", isDraft: false, headRefName: `fix/ticket-${number}`, headRefOid: "a".repeat(40),
      baseRefName: "main", baseRefOid: "b".repeat(40), mergeStateStatus: "CLEAN", body: "", changedFiles: 1,
      author: { login: "thomasluizon" }, statusCheckRollup: null,
      reviews: { pageInfo: { hasPreviousPage: false }, nodes: raw.reviews ?? [] },
      comments: { nodes: raw.comments ?? [] },
    }]
  }))
  const response = { data: { repository: { defaultBranchRef: { name: "main" }, open: { pageInfo: { hasNextPage: false }, nodes: numbers.map((number) => ({ number })) }, ...entries } } }
  return (await readRepositoryState("ui", { knownNumbers: numbers, slugOf: (key) => (key === "tickets" ? "thomasluizon/orbit-tickets" : SLUGS[0]), run: async () => JSON.stringify(response) })).pulls
}

const casesStart = async () => {
  const at = Date.parse("2026-12-03T21:50:00Z")
  const rawComment = (login, body, createdAt) => ({ id: `IC_${login}_${createdAt}`, url: "https://example.test/c", author: { login }, body, createdAt })
  const rawReview = (submittedAt, login = "pullfrog") => ({ state: "COMMENTED", submittedAt, body: "", author: { login }, commit: { oid: "a".repeat(40) }, comments: { nodes: [] } })
  const request = rawComment("thomasluizon", "<!-- orbit-drive:request -->\n@pullfrog review", "2026-12-03T21:50:41Z")
  const start = (login = "pullfrog", createdAt = "2026-12-03T21:50:47Z", body = CHECKLIST_BODY) => rawComment(login, body, createdAt)

  same(`${N}: no request after the move is not requested and not started`, pullfrogStart(await readPulls([{}]), at), { requested: false, started: false })
  same(`${N}: a request after the move with no Pullfrog comment or review is requested and not started`, pullfrogStart(await readPulls([{ comments: [request] }]), at), { requested: true, started: false })
  same(`${N}: a Pullfrog checklist comment after the request is a start through readRepositoryState, for pullfrog and pullfrog[bot]`, [
    pullfrogStart(await readPulls([{ comments: [request, start("pullfrog")] }]), at).started,
    pullfrogStart(await readPulls([{ comments: [request, start("pullfrog[bot]")] }]), at).started,
  ], [true, true])
  same(`${N}: a checklist item that quotes a usage-limit phrase still counts as a start`, pullfrogStart(await readPulls([{ comments: [request, start("pullfrog", "2026-12-03T21:50:47Z", `- [x] Check "No configured credential can serve this run"${RUN_FOOTER}`)] }]), at).started, true)
  same(`${N}: a Pullfrog review submitted after the request confirms the start once the checklist comment is deleted`, [
    pullfrogStart(await readPulls([{ comments: [request], reviews: [rawReview("2026-12-03T21:57:56Z", "pullfrog")] }]), at).started,
    pullfrogStart(await readPulls([{ comments: [request], reviews: [rawReview("2026-12-03T21:57:56Z", "pullfrog[bot]")] }]), at).started,
  ], [true, true])
  for (const [label, body] of [
    ["the initial Leaping into action comment", LEAPING_BODY],
    ["the recorded subscription usage-limit comment", SUBSCRIPTION_LIMIT_BODY],
    ["the recorded credential-pool usage-limit comment", POOL_LIMIT_BODY],
    ["a usage-limit headline without a footer", "**No configured credential can serve this run.**"],
    ["a Claude CLI usage-limit message", "You've hit your weekly limit · resets Dec 10, 7am (UTC)"],
  ]) {
    same(`${N}: ${label} after the request is no start`, pullfrogStart(await readPulls([{ comments: [request, start("pullfrog", "2026-12-03T21:50:47Z", body)] }]), at), { requested: true, started: false })
  }
  same(`${N}: a request before the move counts for nothing`, pullfrogStart(await readPulls([{ comments: [request, start()], reviews: [rawReview("2026-12-03T21:57:56Z")] }]), at + 60_000), { requested: false, started: false })
  same(`${N}: a Pullfrog comment or review before the request is no start`, [
    pullfrogStart(await readPulls([{ comments: [start("pullfrog", "2026-12-03T21:40:00Z"), request] }]), at).started,
    pullfrogStart(await readPulls([{ comments: [request], reviews: [rawReview("2026-12-03T21:40:00Z")] }]), at).started,
  ], [false, false])
  same(`${N}: a Pullfrog comment or review on another pull request is no start`, pullfrogStart(await readPulls([{ comments: [request] }, { comments: [start()], reviews: [rawReview("2026-12-03T21:57:56Z")] }]), at).started, false)
}

const casesStore = async () => {
  const dir = join(root, "reviewer-store")
  const store = reviewerSecretStore({ dir, slugs: SLUGS, runGh: async () => ({ status: 0 }) })
  same(`${N}: a store with no file has no holder and no token`, [store.holder(), store.has("main")], [null, false])
  store.save("main", "token-main")
  same(`${N}: a saved token is a file of mode 0600 in a directory of mode 0700`, [statSync(join(dir, "reviewer-tokens", "main")).mode & 0o777, statSync(join(dir, "reviewer-tokens")).mode & 0o777, store.has("main")], [0o600, 0o700, true])
  same(`${N}: the saved token file holds the token`, readFileSync(join(dir, "reviewer-tokens", "main"), "utf8"), "token-main\n")
  same(`${N}: a row name with a path part is refused`, [store.has("../main"), (() => { try { store.save("../x", "t"); return "saved" } catch { return "refused" } })()], [false, "refused"])
  store.setHolder("main")
  store.clearHolder()
  same(`${N}: clearing the holder removes its file`, [store.holder(), existsSync(join(dir, "reviewer-holder"))], [null, false])
  same(`${N}: a store with no move file has no move`, store.move(), null)
  store.setMove({ from: "main", to: "worker", at: 1000 })
  same(`${N}: the move of the role is kept next to the holder file`, [store.move(), existsSync(join(dir, "reviewer-move"))], [{ from: "main", to: "worker", at: 1000 }, true])
  writeFileSync(join(dir, "reviewer-move"), "not json")
  same(`${N}: a move file that is not valid gives no move`, store.move(), null)
  store.setMove({ from: "a", to: "b", at: 1 })
  store.clearHolder()
  same(`${N}: clearing the holder removes the move file too`, [store.move(), existsSync(join(dir, "reviewer-move"))], [null, false])
}

const casesSwap = async () => {
  const secrets = {}
  const gh = fakeGh(secrets)
  const store = reviewerSecretStore({ dir: join(root, "reviewer-swap"), slugs: SLUGS, runGh: gh.runGh })
  store.save("old", "token-old")
  store.save("new", "token-new")
  const first = await store.swap("old")
  same(`${N}: a swap sets the secret of each repository from stdin and records the holder`, [first, gh.calls.map((call) => call.args), gh.calls.every((call) => call.input === "token-old"), store.holder()], [{ ok: true }, SLUGS.map((slug) => ["secret", "set", "CLAUDE_CODE_OAUTH_TOKEN", "--repo", slug]), true, "old"])

  const missing = await store.swap("absent")
  same(`${N}: a swap to a row with no saved token gives ok false and a reason, and makes no call`, [missing.ok, missing.reason, gh.calls.length, store.holder()], [false, "no saved Pullfrog token for the row absent", 3, "old"])

  const gh2 = fakeGh(secrets, [[SLUGS[1], "token-new"]])
  const rolling = reviewerSecretStore({ dir: join(root, "reviewer-swap"), slugs: SLUGS, runGh: gh2.runGh })
  const failed = await rolling.swap("new")
  same(`${N}: a swap where repository 2 fails after repository 1 passes puts repository 1 back on the old token and keeps the holder`, [failed.ok, secrets[SLUGS[0]], secrets[SLUGS[1]], secrets[SLUGS[2]], rolling.holder()], [false, "token-old", "token-old", "token-old", "old"])
  same(`${N}: the result reason says that the rollback worked, makes no call for repository 3 and never holds a token`, [failed.reason, gh2.calls.map((call) => slugOf(call.args)), JSON.stringify(failed).includes("token-")], [`the secret did not change in ${SLUGS[1]}; the rollback to the row old worked`, [SLUGS[0], SLUGS[1], SLUGS[0]], false])

  same(`${N}: a swap that rolled back fully records no mixed state`, [rolling.mixed(), existsSync(join(root, "reviewer-swap", "reviewer-mixed"))], [false, false])

  const gh3 = fakeGh(secrets, [[SLUGS[1], "token-new"], [SLUGS[0], "token-old"]])
  const stuck = await reviewerSecretStore({ dir: join(root, "reviewer-swap"), slugs: SLUGS, runGh: gh3.runGh }).swap("new")
  same(`${N}: a rollback that fails says so and keeps the holder`, [stuck.ok, stuck.reason, store.holder()], [false, `the secret did not change in ${SLUGS[1]}; the rollback to the row old failed in ${SLUGS[0]}`, "old"])

  same(`${N}: a rollback that fails in one repository records the mixed state`, reviewerSecretStore({ dir: join(root, "reviewer-swap"), slugs: SLUGS, runGh: gh3.runGh }).mixed(), true)
  const healed = reviewerSecretStore({ dir: join(root, "reviewer-swap"), slugs: SLUGS, runGh: fakeGh(secrets).runGh })
  same(`${N}: a swap that passes clears the mixed state and records the holder`, [(await healed.swap("new")).ok, healed.mixed(), healed.holder()], [true, false, "new"])

  const none = fakeGh({}, [[SLUGS[1], "token-new"]])
  const fresh = reviewerSecretStore({ dir: join(root, "reviewer-fresh"), slugs: SLUGS, runGh: none.runGh })
  fresh.save("new", "token-new")
  const noOld = await fresh.swap("new")
  same(`${N}: a failed swap with no recorded holder says that the rollback is not possible`, [noOld.ok, noOld.reason, fresh.holder()], [false, `the secret did not change in ${SLUGS[1]}; the rollback of ${SLUGS[0]} is not possible: no holder is recorded`, null])
  same(`${N}: a failed swap with no recorded holder records the mixed state`, fresh.mixed(), true)

  const first_fails = fakeGh({}, [[SLUGS[0], "token-new"]])
  const early = reviewerSecretStore({ dir: join(root, "reviewer-early"), slugs: SLUGS, runGh: first_fails.runGh })
  early.save("new", "token-new")
  same(`${N}: a swap that fails in the first repository has nothing to roll back and records no mixed state`, [(await early.swap("new")).reason, first_fails.calls.length, early.mixed()], [`the secret did not change in ${SLUGS[0]}`, 1, false])
}

const casesCommand = async () => {
  const TOKEN = `sk-ant-oat01-${"q".repeat(40)}`
  const run = async (argv, { input = `${TOKEN}\n`, dir, before, fail = [] } = {}) => {
    const stateDir = join(root, dir)
    const gh = fakeGh({}, fail)
    const lines = []
    before?.(reviewerSecretStore({ dir: stateDir, slugs: SLUGS, runGh: gh.runGh }))
    const code = await main(argv, { out: (line) => lines.push(line), err: (line) => lines.push(line), stdin: async () => input, runGh: gh.runGh, slugs: SLUGS, stateDir })
    return { code, lines, calls: gh.calls, store: reviewerSecretStore({ dir: stateDir, slugs: SLUGS, runGh: gh.runGh }) }
  }
  const saved = await run(["--reviewer-token", "--row", "contact"], { dir: "cmd-row", before: (store) => store.setHolder("old-max") })
  same("drive: --reviewer-token --row saves the token, makes 0 gh calls and leaves the holder", [saved.code, saved.calls.length, saved.store.has("contact"), saved.store.holder()], [0, 0, true, "old-max"])
  same("drive: --reviewer-token --row never prints the token", JSON.stringify(saved.lines).includes(TOKEN), false)
  const reversed = await run(["--row", "contact", "--reviewer-token"], { dir: "cmd-row-reversed" })
  same("drive: --row may come before --reviewer-token", [reversed.code, reversed.calls.length, reversed.store.has("contact")], [0, 0, true])
  const empty = await run(["--reviewer-token", "--row", "contact"], { dir: "cmd-row-empty", input: "\n" })
  same("drive: --reviewer-token --row with an empty stdin exits 2 and saves nothing", [empty.code, empty.store.has("contact")], [2, false])
  const plain = await run(["--reviewer-token"], { dir: "cmd-plain", before: (store) => store.setHolder("old-max") })
  same("drive: a plain --reviewer-token sets the secret in the three repositories and clears the holder", [plain.code, plain.calls.map((call) => slugOf(call.args)), plain.calls.every((call) => call.input === TOKEN), plain.store.holder()], [0, SLUGS, true, null])
  same("drive: a plain --reviewer-token prints each result and never the token", [plain.lines, JSON.stringify([plain.calls.map((call) => call.args), plain.lines]).includes(TOKEN)], [SLUGS.map((slug) => `${slug}: set`), false])
  same("drive: a plain --reviewer-token that sets all three repositories records no mixed state", plain.store.mixed(), false)
  const plainFailed = await run(["--reviewer-token"], { dir: "cmd-plain-failed", fail: [[SLUGS[1], TOKEN]], before: (store) => store.setHolder("old-max") })
  same("drive: a plain --reviewer-token that fails in one repository exits 3, clears the holder and records the mixed state", [plainFailed.code, plainFailed.store.mixed(), plainFailed.store.holder()], [3, true, null])
  const plainHealed = await run(["--reviewer-token"], { dir: "cmd-plain-failed" })
  same("drive: a plain --reviewer-token that passes after a failed one removes the mixed state", [plainHealed.code, plainHealed.store.mixed()], [0, false])
  for (const argv of [["--row", "contact"], ["--reviewer-token", "--row"], ["--reviewer-token", "--row", "../x"], ["--reviewer-token", "--row", "Contact"], ["--reviewer-token", "--row", "a", "--once"]]) {
    same(`drive: ${argv.join(" ")} is a usage error`, typeof parseArguments(argv).error, "string")
  }
  same("drive: --reviewer-token --row <name> parses as the reviewer-token mode with the row", [parseArguments(["--reviewer-token", "--row", "old-max"]).mode, parseArguments(["--reviewer-token", "--row", "old-max"]).row, parseArguments(["--reviewer-token"]).row], ["reviewer-token", "old-max", undefined])
}
