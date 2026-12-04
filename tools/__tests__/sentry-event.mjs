/** Table tests of the Event section of a Sentry ticket, replayed on the recorded real response of the latest-event endpoint. */

import { readFileSync } from "node:fs"

import { sentryEventSection } from "../lib/sentry-event.mjs"
import { same } from "./_harness.mjs"

const { issue, body: event } = JSON.parse(readFileSync(new URL("../__fixtures__/sentry-latest-event.json", import.meta.url), "utf8"))

export const cases = async () => {
  const N = "lib/sentry-event.mjs: sentryEventSection"
  const section = sentryEventSection(issue, event)
  same(`${N} starts with the Event heading and the facts of the recorded event`, section.split("\n").slice(0, 5), ["## Event", "", "Events of the issue: 1. Users of the issue: 1.", "App release: org.useorbit.app@1.3.176+252.", "Device model: CPH2791."])
  same(`${N} lists the tags, the extra and the contexts of the recorded event`, [section.includes("### Tags"), section.includes("- reason: below_window"), section.includes("### Extra"), section.includes("- footer_height: 92"), section.includes("### Contexts"), section.includes("- device: ")], [true, true, true, true, true, true])
  same(`${N} keeps an app release that holds an at sign and a number out of the email mask`, [section.includes("<email>"), section.includes("- release: org.useorbit.app@1.3.176+252")], [false, true])
  same(`${N} drops the user tag and each identifier key of the recorded event`, [section.includes("- user:"), section.includes("session_id"), section.includes("trace_id"), section.includes("0".repeat(32))], [false, false, false, false])
  same(`${N} writes only the facts line for an event with no tags, extra or contexts`, sentryEventSection({}, { tags: [] }), "## Event\n\nEvents of the issue: unknown. Users of the issue: unknown.")
}
