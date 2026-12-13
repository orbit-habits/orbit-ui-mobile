import { existsSync, mkdirSync, readFileSync, rmSync, writeFileSync } from "node:fs"
import { join } from "node:path"

import { setReviewerToken } from "./github.mjs"
import { isUsageLimitMessage } from "./worker.mjs"

/**
 * The Reviewer role of the driver account table. Pullfrog runs on the login of the OAuth token in the `CLAUDE_CODE_OAUTH_TOKEN` secret.
 * The role moves only when the secret changes: the store below keeps one saved token for each row and swaps the secret to the token of
 * the row that takes the role, and `reviewerTarget` picks the claude row with quota while the Reviewer row waits on a usage limit.
 * Precedent: the LiteLLM Router removes a deployment that answers 429 from the pool, serves from the other deployments and re-enables it
 * when the cooldown ends (https://docs.litellm.ai/docs/routing, section "How Cooldowns Work").
 */

const isClaude = (pace) => (pace?.runner ?? "claude") === "claude"
const ownOnly = (pace) => pace?.signInStop === true || pace?.foreignStop === true
const declaredAccountStop = (pace) =>
  isClaude(pace) && pace?.stopped === true && (!ownOnly(pace) || pace.weekly === true || (pace.heldUntil ?? null) !== null) && (pace.key ?? null) !== null

/**
 * The claude row whose stop holds the account of the claude row `name`, or null: the row itself when it holds its own usage limit, sign-in stop or
 * foreign Pullfrog stop, else the first claude row of the same account (the `key` of its pace) that holds its own usage limit. A usage limit counts
 * for the Claude account, never for the row name (https://support.claude.com/en/articles/11647753-how-do-usage-and-length-limits-work), while two
 * Gemini rows of one login keep separate quotas. A sign-in stop (`signInStop`) and a Pullfrog limit on a holder whose login differs from its Account
 * cell (`foreignStop`) stay on their own row.
 */
export const limitRowOf = (paces, name) => {
  if (!isClaude(paces[name])) return null
  const key = paces[name]?.key ?? null
  const rows = key === null ? [name] : [name, ...Object.keys(paces).filter((other) => other !== name && isClaude(paces[other]) && paces[other].key === key)]
  return rows.find((row) => (paces[row]?.limitedUntil ?? null) !== null && (paces[row].limitRow ?? row) === row && (row === name || !ownOnly(paces[row]))) ?? null
}

/**
 * True when the account of the row `name` cannot serve the role: it waits on a usage limit, the row has a sign-in or foreign stop of its own, or it
 * is the account of the stopped declared row. A sign-in stop or a foreign Pullfrog stop of the declared row stops no other row of its account.
 */
export const accountStopped = (paces, declared, name) =>
  limitRowOf(paces, name) !== null || (isClaude(paces[name]) && declaredAccountStop(paces[declared]) && paces[name]?.key === paces[declared].key)

/**
 * True when the Pullfrog requests wait on the row `holder` that holds the secret: its own pace stops it, or `accountStopped` closes its
 * account. No holder means no stop. This is the only copy of the rule, so the push step and the tick plan cannot disagree.
 */
export const holderStopped = (paces, declared, holder) => holder !== null && (paces[holder].stopped || accountStopped(paces, declared, holder))

/**
 * The row that takes the Pullfrog login while the Reviewer row (or the moved `holder`) waits on a usage limit or holds a login that a
 * Pullfrog run found bad (`bad` names such rows), or null: the claude row with the most free slots among the rows that have a known login,
 * run workers in their window and have no stop, on an account that `accountStopped` leaves open. A row in `bad` never takes the role. A tie goes to the first row in table order.
 * A weekly pace stop alone never moves the role, because the login still has quota.
 */
export const reviewerTarget = ({ rows, paces, known, declared, holder = declared, bad = [] }) => {
  const limited = limitRowOf(paces, declared) ?? limitRowOf(paces, holder)
  if (declared === null || (limited === null && !bad.includes(holder))) return null
  const open = rows.filter((row) => row.name !== declared && row.name !== holder && row.runner === "claude" && row.workers > 0 && known.includes(row.name) && !bad.includes(row.name) && paces[row.name]?.stopped === false && !accountStopped(paces, declared, row.name))
  let best = null
  for (const row of open) if (best === null || paces[row.name].free > paces[best.name].free) best = row
  return best?.name ?? null
}

/**
 * A login error in the end of a failed Pullfrog log: the provider rejected the subscription, answered 401 or refused the sign-in.
 * Precedent: `gh run view --log-failed` prints the log of each failed step (https://cli.github.com/manual/gh_run_view).
 */
export const LOGIN_ERROR = /subscription was rejected|\b401\b|authentication/i

/** The logins that Pullfrog comments with: GraphQL names the bot `pullfrog`, REST names it `pullfrog[bot]`. */
const PULLFROG_LOGINS = ["pullfrog", "pullfrog[bot]"]
const PULLFROG_DIVIDER = "<!-- PULLFROG_DIVIDER_DO_NOT_REMOVE_PLZ -->"
const LEAPING_HEADLINE = /^Leaping into action(?:\.\.\.)?$/i
const FAILURE_HEADLINE = /^(?:No configured credential can serve this run|Your .+ (?:has hit its usage limit|is out of credit|has reached its API spend limit|was rejected|sign-in has expired or been revoked|doesn't allow subscription sign-in|keyless auth could not be used)|No API key found|No credential reached the model provider|Your Pullfrog (?:Router )?balance (?:is empty|is used up|ran out)|You've reached the limit of your free trial credits|Pullfrog couldn't load your stored secrets|Pullfrog's model credential for this run was refused|The requested model is not available|An unrecognized error occurred)\b/i

/**
 * True for a Pullfrog issue comment that proves its run got quota: a checklist or an agent comment, never the initial
 * `"Leaping into action..."` placeholder and never a usage-limit or failure comment.
 */
const isStartComment = (body) => {
  const [content = "", footer = ""] = String(body ?? "").split(PULLFROG_DIVIDER)
  const firstLine = content.trim().split(/\r?\n/, 1)[0].trim()
  if (firstLine === "" || footer.includes("[Rerun failed job")) return false
  const headline = /^\*\*([^*]+)\*\*/.exec(firstLine)?.[1]?.trim() ?? firstLine
  return !LEAPING_HEADLINE.test(headline) && !FAILURE_HEADLINE.test(headline) && !isUsageLimitMessage(headline)
}

/**
 * Reads the pull requests for the proof that the Pullfrog login has quota after `since` (epoch milliseconds). `requested` is true when a
 * request comment after `since` exists, and `started` is true when a Pullfrog start comment or a Pullfrog review follows such a request on
 * the same pull request. Pullfrog deletes its checklist comment when the run ends, so a review submitted after the request also proves quota.
 */
export const pullfrogStart = (pulls, since) => {
  let requested = false
  let started = false
  for (const pull of pulls) {
    const requests = pull.comments.filter((entry) => entry.kind === "request" && Date.parse(entry.createdAt) >= since)
    if (requests.length === 0) continue
    requested = true
    const first = Math.min(...requests.map((entry) => Date.parse(entry.createdAt)))
    const commentStarted = pull.comments.some((entry) => PULLFROG_LOGINS.includes(entry.author) && Date.parse(entry.createdAt) >= first && isStartComment(entry.body))
    const reviewStarted = (pull.reviews ?? []).some((review) => PULLFROG_LOGINS.includes(review.author) && Date.parse(review.submittedAt) >= first)
    if (commentStarted || reviewStarted) started = true
  }
  return { requested, started }
}

const TABLE_NAME = /^[a-z0-9]+(-[a-z0-9]+)*$/

/** True for a short kebab-case table row name, the only form that is safe as a file name. */
export const validRowName = (name) => typeof name === "string" && TABLE_NAME.test(name)

/**
 * The saved Pullfrog tokens and the holder of the secret, in the state directory of the driver.
 * `<dir>/reviewer-tokens/<table name>` holds the OAuth token of one row (mode 0600). `<dir>/reviewer-holder` names the row whose token
 * the secret holds now. `<dir>/reviewer-move` holds the last move of the role as JSON (`from`, `to` and `at`, with `at` in epoch milliseconds), so a restart keeps it. `swap` sets the secret of every repository to the token of a row, all or nothing: when one repository fails,
 * it sets the repositories that already changed back to the token of the old holder. It records the holder only when every set passed.
 * `<dir>/reviewer-mixed` records that the repositories may hold different tokens: `swap` writes it when a set failed after another repository changed and the rollback was not possible or did not fully work, and a plain `--reviewer-token` that failed in any repository writes it too. A swap that passed and a plain `--reviewer-token` that passed remove it. While it exists, the driver sets all repositories to the token of the chosen row again, whatever the holder says.
 * Precedent: Terraform marks an object tainted when a multi step create fails partway, and the next apply replaces it (https://developer.hashicorp.com/terraform/cli/v1.9.x/state/taint).
 * Nothing here prints or returns a token.
 */
export const reviewerSecretStore = ({ dir, slugs, runGh }) => {
  const tokenFile = (name) => join(dir, "reviewer-tokens", name)
  const holderFile = join(dir, "reviewer-holder")
  const moveFile = join(dir, "reviewer-move")
  const mixedFile = join(dir, "reviewer-mixed")
  const store = {
    holder: () => {
      try { return readFileSync(holderFile, "utf8").trim() || null } catch { return null }
    },
    has: (name) => validRowName(name) && existsSync(tokenFile(name)),
    save: (name, token) => {
      if (!validRowName(name)) throw new Error(`${JSON.stringify(name)} is not a short kebab-case row name`)
      mkdirSync(join(dir, "reviewer-tokens"), { recursive: true, mode: 0o700 })
      writeFileSync(tokenFile(name), `${token}\n`, { mode: 0o600 })
    },
    setHolder: (name) => { mkdirSync(dir, { recursive: true }); writeFileSync(holderFile, `${name}\n`) },
    clearHolder: () => { rmSync(holderFile, { force: true }); rmSync(moveFile, { force: true }) },
    mixed: () => existsSync(mixedFile),
    markMixed: () => { mkdirSync(dir, { recursive: true }); writeFileSync(mixedFile, "\n") },
    clearMixed: () => { rmSync(mixedFile, { force: true }) },
    move: () => {
      try {
        const { from, to, at } = JSON.parse(readFileSync(moveFile, "utf8"))
        return typeof from === "string" && typeof to === "string" && Number.isFinite(at) ? { from, to, at } : null
      } catch { return null }
    },
    setMove: ({ from, to, at }) => { mkdirSync(dir, { recursive: true }); writeFileSync(moveFile, `${JSON.stringify({ from, to, at })}\n`) },
    swap: async (name) => {
      if (!store.has(name)) return { ok: false, reason: `no saved Pullfrog token for the row ${name}` }
      const setOne = (slug, row) => setReviewerToken({ token: readFileSync(tokenFile(row), "utf8").trim(), slugs: [slug], runGh, out: () => {} })
      const changed = []
      for (const slug of slugs) {
        if (await setOne(slug, name) === 0) { changed.push(slug); continue }
        const old = store.holder()
        const failed = `the secret did not change in ${slug}`
        if (changed.length === 0) return { ok: false, reason: failed }
        if (old === null || !store.has(old)) {
          store.markMixed()
          return { ok: false, reason: `${failed}; the rollback of ${changed.join(", ")} is not possible: ${old === null ? "no holder is recorded" : `no saved Pullfrog token for the row ${old}`}` }
        }
        const stuck = []
        for (const done of changed) if (await setOne(done, old) !== 0) stuck.push(done)
        if (stuck.length > 0) store.markMixed()
        return { ok: false, reason: stuck.length === 0 ? `${failed}; the rollback to the row ${old} worked` : `${failed}; the rollback to the row ${old} failed in ${stuck.join(", ")}` }
      }
      store.clearMixed()
      store.setHolder(name)
      return { ok: true }
    },
  }
  return store
}
