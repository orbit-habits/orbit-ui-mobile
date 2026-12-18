/** Table tests of the staging proof: the answer line of a run, its order, and the read of the commit that staging serves. */

import { parseProofAnswer, proofOrder, stagingServes } from "../lib/staging-proof.mjs"
import { same } from "./_harness.mjs"

const SHA = "a".repeat(40)

export const cases = async () => {
  same("staging-proof: a Measured line with on <where> passes", parseProofAnswer("log\nMeasured: 12/12 on staging"), { outcome: "passed", text: "Measured: 12/12 on staging" })
  same("staging-proof: a Measured line with no place is blocked", parseProofAnswer("Measured: 12/12").outcome, "blocked")
  same("staging-proof: the last answer line decides", parseProofAnswer("Measured: 1 on staging\nFailed: 3 of 12 missed").outcome, "failed")
  same("staging-proof: no answer line is blocked", parseProofAnswer("done").outcome, "blocked")
  const order = proofOrder({ ticket: { number: 7, title: "T", repoKey: "api" }, pull: { number: 9, mergeCommit: { oid: SHA } }, items: ["proof: bulk-80 at 80/80"], measure: "none" })
  same("staging-proof: the order names the merge and the item without its prefix", [order.includes(SHA), order.includes("- bulk-80 at 80/80")], [true, true])
  const env = (commit, files = []) => ({ fetchJson: async (url, { headers }) => ({ body: { commit, headers } }), gh: async () => "behind", slugOf: () => "o/r", releasePorts: { changedFiles: async () => files } })
  same("staging-proof: staging serves its own merge commit", await stagingServes(env(SHA), "api", SHA), true)
  same("staging-proof: an API that serves an older commit does not serve the merge", await stagingServes(env("b".repeat(40)), "api", SHA), false)
  same("staging-proof: a web merge that changes no web file needs no release", await stagingServes(env("b".repeat(40), ["tools/drive.mjs"]), "ui", SHA), true)
  same("staging-proof: a landing merge waits for no staging", await stagingServes(env(null), "landing", SHA), true)
}
