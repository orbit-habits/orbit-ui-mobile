/** Table tests of the staging proof: its item and records, the answer line of a run, its order, its invocation, and the read of the commit that staging serves. */

import { mkdirSync } from "node:fs"
import { join } from "node:path"

import { PROOF_ITEM, PROOF_LIMITS, PROOF_RECORDS, parseProofAnswer, proofOrder, stagingServes } from "../lib/staging-proof.mjs"
import { CODE_WORKER_DENY, WORKER_LIMITS, WORKER_MODEL, proofInvocation } from "../lib/worker.mjs"
import { root, same } from "./_harness.mjs"

const SHA = "a".repeat(40)

export const cases = async () => {
  same("staging-proof: only a proof item with a text is one", ["proof: bulk-80", "Proof:owner-water", "proof:", "owner-work: emulator", "add a proof: here"].map((item) => PROOF_ITEM.test(item)), [true, true, false, false, false])
  same("staging-proof: only the passed record is an owner-work-done comment", Object.values(PROOF_RECORDS).map((record) => [record.kind, record.line(9)]), [["owner-work-done", "Proof passed for #9"], ["proof-failed", "Proof failed for #9"], ["proof-blocked", "Proof blocked for #9"]])
  same("staging-proof: a proof run gets longer clocks than a worker", [PROOF_LIMITS.hardCeilingMs > WORKER_LIMITS.hardCeilingMs, PROOF_LIMITS.noProgressMs > WORKER_LIMITS.noProgressMs], [true, true])
  const home = join(root, "staging-proof-home")
  mkdirSync(join(home, ".claude", "skills"), { recursive: true })
  const { command } = proofInvocation({ home, parentEnvironment: {}, token: "t" })
  const settings = JSON.parse(command.args[command.args.indexOf("--settings") + 1])
  same("staging-proof: a proof run uses the worker model, the limits of a code worker and no Stop gate", [command.args[command.args.indexOf("--model") + 1], CODE_WORKER_DENY.every((rule) => settings.permissions.deny.includes(rule)), Object.keys(settings.hooks).sort()], [WORKER_MODEL, true, ["PostToolUse", "PreToolUse"]])
  same("staging-proof: a Measured line with on <where> passes", parseProofAnswer("log\nMeasured: 12/12 on staging"), { outcome: "passed", text: "Measured: 12/12 on staging" })
  same("staging-proof: a Measured line with no place is blocked", parseProofAnswer("Measured: 12/12").outcome, "blocked")
  same("staging-proof: the last answer line decides", parseProofAnswer("Measured: 1 on staging\nFailed: 3 of 12 missed").outcome, "failed")
  same("staging-proof: no answer line is blocked", parseProofAnswer("done").outcome, "blocked")
  const order = proofOrder({ ticket: { number: 7, title: "T", repoKey: "api" }, pull: { number: 9, mergeCommit: { oid: SHA } }, items: ["proof: bulk-80 at 80/80"], measure: "none" })
  same("staging-proof: the order names the merge and the item without its prefix", [order.includes(SHA), order.includes("- bulk-80 at 80/80")], [true, true])
  const env = (commit, files = [], status = "behind") => ({ fetchJson: async (url, { headers }) => ({ body: { commit, headers } }), gh: async () => status, slugOf: () => "o/r", releasePorts: { changedFiles: async () => files } })
  same("staging-proof: staging serves its own merge commit", await stagingServes(env(SHA), "api", SHA), true)
  same("staging-proof: an API that serves an older commit does not serve the merge", await stagingServes(env("b".repeat(40)), "api", SHA), false)
  same("staging-proof: a web merge that changes no web file needs no release", await stagingServes(env("b".repeat(40), ["tools/drive.mjs"]), "ui", SHA), true)
  same("staging-proof: a landing merge waits for no staging", await stagingServes(env(null), "landing", SHA), true)
  same("staging-proof: a served commit that holds the merge serves it", await stagingServes(env("b".repeat(40), [], "ahead"), "api", SHA), true)
  same("staging-proof: a web merge with a web change, or with too many files to read, needs a release", [await stagingServes(env("b".repeat(40), ["apps/web/app/page.tsx"]), "ui", SHA), await stagingServes(env("b".repeat(40), null), "ui", SHA)], [false, false])
  same("staging-proof: a health answer with no commit is an error", await stagingServes(env(null), "api", SHA).catch((error) => error.message), "the api staging health answer names no commit")
}
