/**
 * The Reviewer role of the driver account table. Pullfrog runs on the login of the Reviewer row, so a stop of that row held every
 * Pullfrog request while another claude row still had quota. This module holds the pure rules of the move. `drive.mjs` applies them.
 * Precedent: the LiteLLM Router removes a deployment that answers 429 from the pool, serves the traffic from the other deployments,
 * and re-enables it when the cooldown ends (https://docs.litellm.ai/docs/routing, section "How Cooldowns Work").
 */

/** The logins that Pullfrog comments with: GraphQL names the bot `pullfrog`, REST names it `pullfrog[bot]`. */
const PULLFROG_LOGINS = ["pullfrog", "pullfrog[bot]"]

/**
 * The row that takes the Reviewer role while the Reviewer row is stopped, or null: the claude row with the most free slots among the
 * rows that have a known login, run workers in their window and are not stopped. A tie goes to the first row in table order.
 * `known` lists the row names whose login is known, and `paces` maps a row name to its pace record.
 */
export const reviewerTarget = ({ rows, paces, known, declared }) => {
  if (declared === null || paces[declared]?.stopped !== true) return null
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
