import { existsSync, mkdirSync, readFileSync, rmSync, writeFileSync } from "node:fs"
import { join } from "node:path"

import { setReviewerToken } from "./github.mjs"

/**
 * The Reviewer role of the driver account table. Pullfrog runs on the login of the OAuth token in the `CLAUDE_CODE_OAUTH_TOKEN` secret,
 * so a usage limit of that login held every Pullfrog request while another claude row still had quota. The role moves only when the
 * secret changes: the store below keeps one saved token for each row and swaps the secret to the token of the row that takes the role.
 * This module holds the rules of the move. `drive.mjs` applies them.
 * Precedent: the LiteLLM Router removes a deployment that answers 429 from the pool, serves the traffic from the other deployments,
 * and re-enables it when the cooldown ends (https://docs.litellm.ai/docs/routing, section "How Cooldowns Work").
 */

/** The logins that Pullfrog comments with: GraphQL names the bot `pullfrog`, REST names it `pullfrog[bot]`. */
const PULLFROG_LOGINS = ["pullfrog", "pullfrog[bot]"]

/**
 * The row that takes the Reviewer role while the Reviewer row waits on a usage limit, or null: the claude row with the most free slots
 * among the rows that have a known login, run workers in their window and are not stopped. A tie goes to the first row in table order.
 * A weekly pace stop never moves the role, because the login still has quota. `known` lists the row names whose login is known,
 * and `paces` maps a row name to its pace record.
 */
export const reviewerTarget = ({ rows, paces, known, declared }) => {
  if (declared === null || paces[declared]?.limitedUntil === null || paces[declared]?.limitedUntil === undefined) return null
  const open = rows.filter((row) => row.name !== declared && row.runner === "claude" && row.workers > 0 && known.includes(row.name) && paces[row.name]?.stopped === false)
  let best = null
  for (const row of open) if (best === null || paces[row.name].free > paces[best.name].free) best = row
  return best?.name ?? null
}

/**
 * Reads the pull requests for the proof that the Pullfrog login has quota after `since` (epoch milliseconds). `requested` is true when a
 * request comment after `since` exists, and `started` is true when a Pullfrog comment follows such a request on the same pull request.
 * Pullfrog posts its start comment a few seconds after the request, so the creation time of the comment is the start.
 */
export const pullfrogStart = (pulls, since) => {
  let requested = false
  let started = false
  for (const pull of pulls) {
    const requests = pull.comments.filter((entry) => entry.kind === "request" && Date.parse(entry.createdAt) >= since)
    if (requests.length === 0) continue
    requested = true
    const first = requests.map((entry) => entry.createdAt).sort()[0]
    if (pull.comments.some((entry) => PULLFROG_LOGINS.includes(entry.author) && entry.createdAt >= first)) started = true
  }
  return { requested, started }
}

const TABLE_NAME = /^[a-z0-9]+(-[a-z0-9]+)*$/

/**
 * The saved Pullfrog tokens and the holder of the secret, in the state directory of the driver.
 * `<dir>/reviewer-tokens/<table name>` holds the OAuth token of one row (mode 0600). `<dir>/reviewer-holder` names the row whose token
 * the secret holds now. `swap` sets the secret of every repository to the token of a row, and records the holder only when all sets pass.
 * Nothing here prints or returns a token.
 */
export const reviewerSecretStore = ({ dir, slugs, runGh }) => {
  const tokenFile = (name) => join(dir, "reviewer-tokens", name)
  const holderFile = join(dir, "reviewer-holder")
  const valid = (name) => typeof name === "string" && TABLE_NAME.test(name)
  const store = {
    holder: () => {
      try { return readFileSync(holderFile, "utf8").trim() || null } catch { return null }
    },
    has: (name) => valid(name) && existsSync(tokenFile(name)),
    save: (name, token) => {
      if (!valid(name)) throw new Error(`${JSON.stringify(name)} is not a short kebab-case row name`)
      mkdirSync(join(dir, "reviewer-tokens"), { recursive: true, mode: 0o700 })
      writeFileSync(tokenFile(name), `${token}\n`, { mode: 0o600 })
    },
    setHolder: (name) => writeFileSync(holderFile, `${name}\n`),
    clearHolder: () => rmSync(holderFile, { force: true }),
    swap: async (name) => {
      if (!store.has(name)) return { ok: false, reason: `no saved Pullfrog token for the row ${name}` }
      const token = readFileSync(tokenFile(name), "utf8").trim()
      const lines = []
      const code = await setReviewerToken({ token, slugs, runGh, out: (line) => lines.push(line) })
      if (code !== 0) return { ok: false, reason: `the secret did not change (${lines.filter((line) => !line.endsWith(": set")).join("; ")})` }
      store.setHolder(name)
      return { ok: true }
    },
  }
  return store
}
