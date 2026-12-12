/** Table tests of the Event section of a Sentry ticket, replayed on the recorded real response of the latest-event endpoint. */

import { readFileSync } from "node:fs"

import { sentryEventSection } from "../lib/sentry-event.mjs"
import { same } from "./_harness.mjs"

const { issue, body: event } = JSON.parse(readFileSync(new URL("../__fixtures__/sentry-latest-event.json", import.meta.url), "utf8"))

const thrown = JSON.parse(readFileSync(new URL("../__fixtures__/sentry-latest-event-exception.json", import.meta.url), "utf8"))

export const cases = async () => {
  const N = "lib/sentry-event.mjs: sentryEventSection"
  const section = sentryEventSection(issue, event)
  same(`${N} starts with the Event heading and the facts of the recorded event`, section.split("\n").slice(0, 6), ["## Event", "", "Events of the issue: 1. Users of the issue: 1.", "App release: org.useorbit.app@1.3.176+252.", "Environment: production.", "Device model: CPH2791."])
  same(`${N} lists the tags, the extra and the contexts of the recorded event`, [section.includes("### Tags"), section.includes("- reason: below_window"), section.includes("### Extra"), section.includes("- footer_height: 92"), section.includes("### Contexts"), section.includes("- device: ")], [true, true, true, true, true, true])
  same(`${N} keeps an app release that holds an at sign and a number out of the email mask`, [section.includes("<email>"), section.includes("- release: org.useorbit.app@1.3.176+252")], [false, true])
  same(`${N} drops the user tag and each identifier key of the recorded event`, [section.includes("- user:"), section.includes("session_id"), section.includes("trace_id"), section.includes("0".repeat(32))], [false, false, false, false])
  same(`${N} writes only the facts line for an event with no tags, extra or contexts`, sentryEventSection({}, { tags: [] }), "## Event\n\nEvents of the issue: unknown. Users of the issue: unknown.")
  const guid = (n) => `3f2504e0-4f89-11d3-9a0c-0305e82c33${n}`
  const structured = sentryEventSection(issue, { ...event, tags: [...event.tags, { key: "UserId", value: guid("01") }, { key: "TurnId", value: guid("02") }, { key: "CancellationId", value: guid("03") }, { key: "PendingOperationId", value: guid("04") }, { key: "userEmail", value: "x" }, { key: "ClientIPAddress", value: "x" }, { key: "Subject", value: `for ${guid("05")}` }], context: { ...event.context, UserId: guid("06"), Note: guid("07").toUpperCase() } })
  same(`${N} leaves out a PascalCase or camelCase identifier key and masks a dashed GUID under any key`, [/3f2504e0/i.test(structured), /- (UserId|TurnId|CancellationId|PendingOperationId|userEmail|ClientIPAddress):/.test(structured), structured.includes("- Subject: for <id>"), structured.includes("- Note: <id>")], [false, false, true, true])
  const nested = sentryEventSection(issue, { tags: [], context: { request: { userId: 4821, UserIds: [4822], username: "jdoe", path: "/habits" }, TurnIds: [4823] }, contexts: { user: { name: "Jane Doe" }, geo: { city: "Recife" }, job: { owner: [{ session_id: "s-4824", step: "sync" }] } } })
  same(`${N} leaves out a private key at any depth and a context that is named for a person`, [/482\d|jdoe|Jane|Recife/.test(nested), nested.includes('- request: {"path":"/habits"}'), nested.includes('- job: owner=[{"step":"sync"}]')], [false, true, true])
  const addresses = ["2001:db8::1", "fe80::1ff:fe23:4567:890a", "::1", "::ffff:203.0.113.9"]
  const network = sentryEventSection(issue, { tags: [], context: { seen: `from ${addresses[0]}: refused, ip:${addresses[1]}, [${addresses[2]}]:443 and ${addresses[3]}`, code: "global::System.String std::vector at 21:45:00" } })
  same(`${N} masks a compressed IPv6 address and keeps a scope operator and a clock time`, [addresses.filter((address) => network.includes(address)), network.includes("- code: global::System.String std::vector at 21:45:00")], [[], true])
  const hash = "ebbe6579f2ef5c97c7e3d9b2d416138e8129529b"
  const device = sentryEventSection(issue, { tags: [{ key: "app.device", value: hash }, { key: "url", value: "https://app.useorbit.org/verify?email=jane%40example.com" }], contexts: { app: { device_app_hash: hash, app_build: "261" } } })
  same(`${N} leaves out the device hash of an app and masks an email that a URL encodes`, [device.includes(hash), device.includes("example.com"), device.includes("?email=<email>"), device.includes("- app: app_build=261")], [false, false, true, true])
  same(`${N} keeps a key that only contains the letters of a private word`, [sentryEventSection(issue, { tags: [{ key: "Valid", value: "yes" }, { key: "IdentifierKind", value: "k" }] }).includes("- Valid: yes"), sentryEventSection(issue, { tags: [{ key: "Valid", value: "yes" }, { key: "IdentifierKind", value: "k" }] }).includes("- IdentifierKind: k")], [true, true])
  const withException = sentryEventSection(thrown.issue, thrown.body).split("\n")
  same(`${N} writes the facts of the recorded exception event: release, environment, culprit, first and last seen and the counts`, withException.slice(0, 7), ["## Event", "", "Events of the issue: 47. Users of the issue: 3.", "App release: Orbit.Api@aab18735d69018b108c0aedac3afbfff40749b84.", "Environment: production.", "Culprit: POST /mcp/.", "First seen: 2026-12-01T16:14:00Z. Last seen: 2026-12-09T16:12:22Z."])
  same(`${N} lists the exception type and message, then only the in-app frames with file and line, the newest call first`, withException.slice(withException.indexOf("### Exception") + 2, withException.indexOf("### Tags") - 1).map((line) => line.replace(/ in .*/, "")), ["- System.ArgumentException: The arguments dictionary is missing a value for the required parameter 'dateFrom'. (Parameter 'arguments')", "  - AIFunctionMcpServerTool.cs:315", "  - Mcp/FeatureFlagToolAccess.cs:33", "  - McpServerImpl.cs:1692"])
  const noisy = { ...thrown.body, entries: [
    ...thrown.body.entries,
    { type: "request", data: { url: "https://api.useorbit.org/mcp", data: { email: "jane@example.com" }, headers: [["X-Forwarded-For", "203.0.113.9"]], env: { REMOTE_ADDR: "203.0.113.9" } } },
    { type: "breadcrumbs", data: { values: [{ message: "user jane@example.com" }] } },
  ], user: { email: "jane@example.com", ip_address: "203.0.113.9" } }
  const text = sentryEventSection(thrown.issue, noisy)
  same(`${N} never reads the request, breadcrumb or user of an event`, [/jane|example\.com|203\.0\.113/.test(text), text.includes("### Exception")], [false, true])
  const personal = sentryEventSection(thrown.issue, { ...thrown.body, entries: [{ type: "exception", data: { values: [{ type: "System.InvalidOperationException", value: "No habit for jane@example.com from 203.0.113.9", stacktrace: { frames: [{ filename: "Habits/Reader.cs", lineNo: 7, function: "Read", inApp: true }] } }] } }] })
  same(`${N} masks an email and an address in the exception message`, [personal.includes("No habit for <email> from <ip>"), /jane|203\.0/.test(personal)], [true, false])
  same(`${N} writes no Exception list for an event with no exception entry, and keeps the frames of a frame with no line`, [sentryEventSection(issue, event).includes("### Exception"), sentryEventSection(thrown.issue, { ...thrown.body, entries: [{ type: "exception", data: { values: [{ type: "E", value: "m", stacktrace: { frames: [{ filename: "a.cs", inApp: true }, { filename: "b.cs", lineNo: 2, inApp: false }] } }] } }] }).split("\n").filter((line) => line.startsWith("  - ")).join("|")], [false, "  - a.cs"])
  same(`${N} keeps at most 8 frames`, sentryEventSection(thrown.issue, { ...thrown.body, entries: [{ type: "exception", data: { values: [{ type: "E", value: "m", stacktrace: { frames: Array.from({ length: 12 }, (_, index) => ({ filename: `f${index}.cs`, lineNo: index + 1, inApp: true })) } }] } }] }).split("\n").filter((line) => line.startsWith("  - ")).length, 8)
}
