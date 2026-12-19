import { comment, keepWrites, only, scenario, ticket } from "./_drive-tick.mjs"
import { same } from "./_harness.mjs"

const MERGED_AT = "2026-11-19T11:59:00.000Z"

const tickAfterMerge = async (remaining, comments = []) => {
  const merged = { number: 40, body: `Tracks thomasluizon/orbit-tickets#7\n\n${remaining}`, mergedAt: MERGED_AT, headRefName: "chore/ticket-7" }
  const tickets = [ticket(7, { comments })]
  const scene = scenario({ tickets, routes: [["--state merged", () => JSON.stringify([merged])]] })
  keepWrites(scene, tickets)
  await scene.run()
  return { labels: tickets[0].labels, closed: only(scene.calls, "closeTicket").length, launched: scene.launched.length }
}

export const cases = async () => {
  const beside = await tickAfterMerge("Remaining: none; owner-work: run the measure")
  same("drive: Remaining: none beside an owner-work item gives the ticket owner-work, with no build and no close", [beside.labels.includes("owner-work"), beside.launched, beside.closed], [true, 0, 0])

  const alone = await tickAfterMerge("Remaining: none")
  same("drive: Remaining: none still closes the ticket", [alone.closed, alone.launched, alone.labels.includes("owner-work")], [1, 0, false])

  const passed = await tickAfterMerge("Remaining: none; owner-work: run the measure", [comment("owner-work-done", "Owner work passed for #40", -30 * 1000)])
  same("drive: a passed owner-work item beside none closes the ticket", [passed.closed, passed.launched], [1, 0])
}
