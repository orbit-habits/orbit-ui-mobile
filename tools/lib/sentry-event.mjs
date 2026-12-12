/** The `## Event` section of a Sentry ticket: the culprit, the exception with its in-app frames, the tags, the extra, the contexts, the release and the device of the latest event, with no secret and no personal value. The request, breadcrumb and user entries are never read. */

import { isIPv6 } from "node:net"

import { redactSecrets } from "./github-auth.mjs"

const SECTION_LIMIT = 6000
const VALUE_LIMIT = 200
const FRAME_LIMIT = 8
const EXCEPTION_LIMIT = 4
/** A key or a context name that names an identifier, a person or a secret, at any depth. Its value never enters the section. The test runs on the key with its camelCase and PascalCase words split by an underscore (`UserId` is `User_Id`). */
const PRIVATE_KEY = /(^|[._-])(id|ids|uid|user|email|username|ip|address|token|secret|password|authorization|cookie|session|geo)([._-]|$)|^app\.device$|device_app_hash/i
/** A value that looks like personal data or a secret, wherever its key stands. */
const PRIVATE_VALUE = [
  [/[\w.+-]+(?:@|%40)[\w-]+(?:\.[\w-]+)*\.[A-Za-z]{2,}\b/g, "<email>"],
  [/\b(?:\d{1,3}\.){3}\d{1,3}\b/g, "<ip>"],
  [/\b(?:[0-9a-f]{1,4}:){3,7}[0-9a-f]{1,4}\b/gi, "<ip>"],
  // A compressed IPv6 address. Node decides, so a scope operator (`std::vector`) and a clock time stay.
  [/(?<!\w)[0-9a-f]*(?::[0-9a-f]*){2,}(?!\w)/gi, (text) => {
    const address = text.replace(/(?<!:):$/, "")
    return isIPv6(address) ? `<ip>${text.slice(address.length)}` : text
  }],
  [/\b[0-9a-f]{32}\b/gi, "<id>"],
  [/\b[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}\b/gi, "<id>"],
  [/\bsntry[a-z]_[A-Za-z0-9+/=_-]{16,}/g, "<redacted>"],
  [/\bBearer\s+\S+/gi, "Bearer <redacted>"],
]

/** `text` with each secret and each value that looks like personal data replaced. */
export const maskPrivate = (text) => PRIVATE_VALUE.reduce((masked, [pattern, replacement]) => masked.replace(pattern, replacement), redactSecrets(text))

const words = (key) => key.replace(/([a-z0-9])([A-Z])/g, "$1_$2").replace(/([A-Z]+)([A-Z][a-z])/g, "$1_$2")

const isPrivateKey = (key) => PRIVATE_KEY.test(words(key))

const valueOf = (value) => {
  const text = maskPrivate(typeof value === "string" ? value : JSON.stringify(value, (key, nested) => (isPrivateKey(key) ? undefined : nested))).replace(/\s+/g, " ").trim()
  return text.length > VALUE_LIMIT ? `${text.slice(0, VALUE_LIMIT)}...` : text
}

/** The `[key, text]` pairs of an object whose key is not private and whose value is not empty. */
const pairsOf = (object) => Object.entries(object ?? {})
  .filter(([key, value]) => key !== "type" && !isPrivateKey(key) && value !== null && value !== undefined && value !== "")
  .map(([key, value]) => [key, valueOf(value)])

const objectOf = (value) => (value !== null && typeof value === "object" && !Array.isArray(value) ? value : {})

/** The `- Type: message` line of each exception value of the event, with its in-app frames as `file:line in function`, the newest call first. Sentry lists a call after the call that made it. */
const exceptionLines = (event) => {
  const values = (Array.isArray(event.entries) ? event.entries : []).filter((entry) => entry?.type === "exception").flatMap((entry) => (Array.isArray(entry.data?.values) ? entry.data.values : []))
  return values.slice(-EXCEPTION_LIMIT).reverse().flatMap((value) => {
    const frames = (Array.isArray(value.stacktrace?.frames) ? value.stacktrace.frames : []).filter((frame) => frame.inApp === true && (frame.filename || frame.absPath)).reverse().slice(0, FRAME_LIMIT)
    return [`- ${valueOf(value.type ?? "Exception")}: ${valueOf(value.value ?? "")}`, ...frames.map((frame) => `  - ${valueOf(frame.filename || frame.absPath)}${frame.lineNo ? `:${frame.lineNo}` : ""}${frame.function ? ` in ${valueOf(frame.function)}` : ""}`)]
  })
}

/** The `## Event` section for the latest event of `issue`. It stops at a size that keeps the ticket body far under the GitHub limit. */
export const sentryEventSection = (issue, event) => {
  const tags = (Array.isArray(event.tags) ? event.tags : []).map((tag) => [tag.key, tag.value])
  const release = event.release?.version ?? tags.find(([key]) => key === "release")?.[1]
  const device = event.contexts?.device?.model
  const facts = [
    `Events of the issue: ${issue.count ?? "unknown"}. Users of the issue: ${issue.userCount ?? "unknown"}.`,
    release ? `App release: ${valueOf(release)}.` : null,
    tags.find(([key]) => key === "environment") ? `Environment: ${valueOf(tags.find(([key]) => key === "environment")[1])}.` : null,
    (event.culprit ?? issue.culprit) ? `Culprit: ${valueOf(event.culprit ?? issue.culprit)}.` : null,
    issue.firstSeen ? `First seen: ${valueOf(issue.firstSeen)}. Last seen: ${valueOf(issue.lastSeen ?? "unknown")}.` : null,
    device ? `Device model: ${valueOf(device)}.` : null,
  ].filter(Boolean)
  const lists = [
    ["Exception", exceptionLines(event)],
    ["Tags", pairsOf(Object.fromEntries(tags)).map(([key, value]) => `- ${key}: ${value}`)],
    ["Extra", pairsOf(event.context).map(([key, value]) => `- ${key}: ${value}`)],
    ["Contexts", Object.entries(objectOf(event.contexts)).filter(([name]) => !isPrivateKey(name)).map(([name, context]) => `- ${name}: ${pairsOf(context).map(([key, value]) => `${key}=${value}`).join(", ")}`)],
  ].filter(([, lines]) => lines.length > 0)
  const lines = ["## Event", "", ...facts]
  for (const [heading, list] of lists) lines.push("", `### ${heading}`, "", ...list)
  const text = lines.join("\n")
  return text.length <= SECTION_LIMIT ? text : `${text.slice(0, SECTION_LIMIT).replace(/\n[^\n]*$/, "")}\n\n(The rest of the event is cut.)`
}
