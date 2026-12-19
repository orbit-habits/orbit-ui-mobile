/** The driver's one GitHub adapter: reads of pull request and ticket state, the merge bar, and every write the driver makes. */

import { existsSync, readFileSync } from "node:fs"

import { runBounded } from "./bounded-process.mjs"
import { readDriveConfig } from "./config.mjs"
import { gitFiles, overCap } from "./diff-size.mjs"
import { LOCK_REVIEW_KIND, parseGateReviewComment, parseLockReviewComment } from "./driver-review.mjs"
import { escapeRegex } from "./escape-regex.mjs"
import { repositorySlug } from "./github-auth.mjs"
import { readRequiredChecksAt } from "./github-read.mjs"
import { DESIGN_LABEL, FLAG_LABEL, GATE_LABEL, lockKindOf, lockedPathsOf } from "./locks.mjs"
import { ownerParts, partOf, partProblem } from "./order.mjs"
import { RED_BAR_FAILURE, redApplies } from "./red-check.mjs"
import { maskPrivate, sentryEventSection } from "./sentry-event.mjs"

const COMMAND_TIMEOUT_MS = 30000
const PULLFROG_WEEK_TIMEOUT_MS = 120000
const COMMAND_MAX_BUFFER = 32 * 1024 * 1024
const PASSING_CONCLUSIONS = new Set(["SUCCESS", "NEUTRAL", "SKIPPED"])
/** The GitHub App of Pullfrog. Its review state already gives the verdict of each check run that it posts, so a red one is not a CI failure. */
export const PULLFROG_APP_ID = 1768019
/** A state query with every open pull request of a large repository ends in HTTP 502 or 504 at GitHub, so each query holds this many at most. */
const PULLS_PER_STATE_QUERY = 8
const PULL_FILES_LIMIT = 100
const WHOLE_DIFF_FILES = 30
const WHOLE_DIFF_WINDOW_BYTES = 200
const MANIFEST_FILE = /(?:^|\/)(?:package\.json|package-lock\.json|Cargo\.toml|Cargo\.lock|Directory\.Packages\.props|packages\.lock\.json|[^/]+\.csproj)$/
const MARKER = /^<!-- orbit-drive:([a-z-]+) -->/
/** The comment of the Deleted test guard job. It holds the head sha of the pull request and lists the lost tests that only the review can judge. */
const GUARD_MARKER = /^<!-- deleted-test-guard:([0-9a-f]{40}) -->/
const GUARD_AUTHOR = "github-actions"
const SHA = /^[0-9a-f]{40}$/
/** orbit-api runs the barrier step in `Unit Tests`; its older pull requests and push runs report it as `Guard Migrations`. */
const BARRIER_CHECKS = new Set(["Guard Migrations", "Unit Tests"])
const BARRIER_STEP = "Require deployment barriers for schema contractions"
const SETUP_STEP = "Set up job"
/** The checks that read only the pull request, so a rerun at the same head, text and labels gives the same result. */
const DETERMINISTIC_CHECKS = new Set(["PR Metadata", "Guards"])
/** The default name of a checkout step, or the name that `guards.yml` gives it. The post step is no checkout. */
const CHECKOUT_STEP = /^(?:Run actions\/checkout@\S+|Checkout)$/
/** The `test.yml` steps that read the result of a needed job. A failure there comes from that job, so it is no flake. */
const GATE_STEPS = new Set(["Require the plan", "Require every test job or its cached result", "Require the build and every shard", "Verify coverage reports"])
const OWNER_LABEL = "needs:owner"
/** The ticket label of work that the owner's own Claude session runs. No pull request of such a ticket merges. */
export const OWNER_WORK_LABEL = "owner-work"
const LINTABLE_PATH = /\.(?:ts|tsx|js|jsx|mjs|cjs)$/
/**
 * The check that holds the lint of the pull requests of each repository: the `Checks` job of ui, whose step lints the changed files.
 * A repository that is absent has no lint check that could turn green, so the bar asks for none there.
 */
const LINT_CHECK_BY_REPOSITORY = { ui: "Checks" }
/** The name of the lint check of a repository, or null when the repository has none. */
export const lintCheckOf = (repositoryKey) => LINT_CHECK_BY_REPOSITORY[repositoryKey] ?? null
/** Only the `ui` repository holds the design-system and gate paths of `locks.mjs`. */
const PATH_LOCK_BY_REPOSITORY = { ui: true }
/** True when the path lock applies to the pull requests of a repository. */
export const pathLockOf = (repositoryKey) => PATH_LOCK_BY_REPOSITORY[repositoryKey] ?? false
/**
 * The merge bar failures that no worker order clears, so the driver hands them to the owner. `closing-keyword` is a closing line in a commit
 * message: only a rewrite of the branch history removes it, and a worker never force-pushes.
 */
export const OWNER_BAR_FAILURES = new Set(["diff-unknown", "lint-missing", "closing-keyword"])
/** The merge bar failure that a worker order clears: a closing line in the pull request body, which `gh pr edit --body-file` rewrites. */
export const BODY_KEYWORD_FAILURE = "closing-keyword-body"
/** The merge bar failures of the permanent fix of a Bug ticket. No worker order clears them, so the driver hands them to the owner with the paths. */
export const OWNER_FIX_FAILURES = new Set(["permanent-fix-missing", "permanent-fix-unchanged"])
/** The line of a pull request body when no part of the ticket stays open. */
export const REMAINING_NONE = /^Remaining: none\s*$/m

const BUG_LABEL = "Bug"
/** The labels of the owner that unlock a locked path, a feature flag or first priority. On a driver-filed ticket, one stays only for the pull request and paths that the owner approved with Sim in Ecliptic. */
const LOCK_LABELS = ["design-system", "gate", "flag:approved", "priority:first"]
/** The owner label that means "must be ready before the store launch". It puts a ticket ahead of every other ticket. */
export const PRIORITY_LABEL = "priority:first"
/** Why `labels` may not hold `priority:first`, or null. Only the owner sets first priority. */
export const priorityLabelProblem = (labels) =>
  labels.includes(PRIORITY_LABEL) ? `The \`${PRIORITY_LABEL}\` label is an owner label: only the owner sets first priority` : null

/** A driver notice is an issue and not a ticket: no check applies to it, and it holds no finding. */
const NOTICE_LABEL = "notice"

/** True when an issue carries the `notice` label. `labels` holds names (a ticket) or `{ name }` objects (`gh issue list --json labels`). */
export const isNotice = (issue) => (issue.labels ?? []).some((label) => (typeof label === "string" ? label : label?.name) === NOTICE_LABEL)

const PULL_FIELDS = `number state isDraft isCrossRepository createdAt headRefName headRefOid baseRefName baseRefOid mergeStateStatus body changedFiles
  author { login }
  labels(first: 50) { nodes { name } }
  mergeCommit { oid }
  files(first: 100) { nodes { path additions deletions changeType } }
  commits(last: 100) { nodes { commit { oid authoredDate parents(first: 3) { totalCount } statusCheckRollup { state } } } }
  baseRef { name
    branchProtectionRule { requiredStatusChecks { context app { databaseId } } } }
  statusCheckRollup { contexts(first: 100) { pageInfo { hasNextPage } nodes {
    __typename
    ... on CheckRun { databaseId name status conclusion startedAt detailsUrl checkSuite { app { databaseId } } }
    ... on StatusContext { context state createdAt }
  } } }
  reviews(last: 100, author: "pullfrog[bot]") { pageInfo { hasPreviousPage } nodes {
    state submittedAt body author { login } commit { oid }
    comments(first: 50) { nodes { body path line } }
  } }
  reviewThreads(first: 100) { pageInfo { hasNextPage } nodes { id isResolved comments(first: 1) { nodes { author { login } } } } }
  comments(last: 100) { nodes { id body createdAt author { login } } }`

const stateQuery = (numbers) => `query DriveState($owner: String!, $name: String!) {
  repository(owner: $owner, name: $name) {
    defaultBranchRef { name }
    open: pullRequests(states: OPEN, first: 100) { pageInfo { hasNextPage } nodes { number } }
    ${numbers.map((number) => `pr${number}: pullRequest(number: ${number}) { ${PULL_FIELDS} }`).join("\n    ")}
  }
}`

/** A ticket page costs one point for each 100 nested reads, and the blockers are most of them, so the page reads this many blockers of a ticket. A ticket with that many reads all of its blockers in one more query. */
const BLOCKERS_PER_PAGE = 20
const ALL_BLOCKERS = 100
const BLOCKER_FIELDS = "number state labels(first: 50) { nodes { name } }"

const TICKET_FIELDS = `number state title body createdAt lastEditedAt
        labels(first: 50) { nodes { name } }
        blockedBy(first: ${BLOCKERS_PER_PAGE}) { nodes { ${BLOCKER_FIELDS} } }
        comments(first: 100) { pageInfo { hasNextPage endCursor } nodes { id url body createdAt lastEditedAt author { login } } }`

const TICKETS_QUERY = `query DriveTickets($owner: String!, $name: String!, $after: String) {
  repository(owner: $owner, name: $name) {
    issues(states: OPEN, first: 50, after: $after, orderBy: { field: CREATED_AT, direction: ASC }) {
      pageInfo { hasNextPage endCursor }
      nodes {
        ${TICKET_FIELDS}
      }
    }
  }
}`

/**
 * The tickets that changed since a time, open or closed, newest change first. A page holds this many tickets because GitHub charges a
 * page for its size, not for what it returns: 10 tickets cost 2 points and 50 cost 12 (measured with rateLimit(dryRun: true)).
 */
const CHANGES_PER_PAGE = 10
const CHANGED_TICKETS_QUERY = `query DriveChangedTickets($owner: String!, $name: String!, $since: DateTime!, $after: String) {
  repository(owner: $owner, name: $name) {
    issues(states: [OPEN, CLOSED], first: ${CHANGES_PER_PAGE}, after: $after, filterBy: { since: $since }, orderBy: { field: UPDATED_AT, direction: DESC }) {
      pageInfo { hasNextPage endCursor }
      nodes {
        ${TICKET_FIELDS}
      }
    }
  }
}`

const MORE_COMMENTS_QUERY = `query DriveComments($owner: String!, $name: String!, $number: Int!, $after: String) {
  repository(owner: $owner, name: $name) {
    issue(number: $number) { comments(first: 100, after: $after) { pageInfo { hasNextPage endCursor } nodes { id url body createdAt lastEditedAt author { login } } } }
  }
}`

const ALL_BLOCKERS_QUERY = `query DriveBlockers($owner: String!, $name: String!, $number: Int!) {
  repository(owner: $owner, name: $name) {
    issue(number: $number) { blockedBy(first: ${ALL_BLOCKERS}) { nodes { ${BLOCKER_FIELDS} } } }
  }
}`

const PROJECT_ITEMS_QUERY = `query DriveProjectItems($owner: String!, $name: String!, $number: Int!) {
  repository(owner: $owner, name: $name) {
    issue(number: $number) { id projectItems(first: 10) { nodes { id project { id } } } }
  }
}`

const SET_STATUS_MUTATION = `mutation DriveStatus($project: ID!, $item: ID!, $field: ID!, $option: String!) {
  updateProjectV2ItemFieldValue(input: { projectId: $project, itemId: $item, fieldId: $field, value: { singleSelectOptionId: $option } }) { projectV2Item { id } }
}`

const ADD_ITEM_MUTATION = `mutation DriveAddItem($project: ID!, $content: ID!) {
  addProjectV2ItemById(input: { projectId: $project, contentId: $content }) { item { id } }
}`

const defaultRun = async (args, { input, timeoutMs = COMMAND_TIMEOUT_MS } = {}) => {
  const result = await runBounded(process.env.GH_BIN || "gh", args, { env: process.env, timeoutMs, maxBuffer: COMMAND_MAX_BUFFER, input })
  const command = `gh ${args.join(" ")}`
  if (result.timedOut) throw new Error(`${command} timed out after ${timeoutMs}ms`)
  if (result.overflowed) throw new Error(`${command} exceeded ${COMMAND_MAX_BUFFER} bytes of output`)
  if (result.error || result.status !== 0) throw new Error(`${command} failed: ${(result.stderr || result.stdout || result.error?.message || `exit ${result.status}`).trim()}`)
  return result.stdout
}

/** One call's seams. `run` is the gh runner, `config` the driver configuration and `slugOf` the repository slug lookup. */
let loadedConfig
const bind = ({ run = defaultRun, config, slugOf } = {}) => {
  const injected = config
  const readConfig = () => (config ??= (loadedConfig ??= readDriveConfig()))
  // A `slugOf` seam with no `config` seam reads no file: the ticket repository has no former name and no owner record then.
  const ticketsConfig = () => (injected ?? (slugOf ? null : readConfig()))?.tickets
  const api = {
    run,
    get config() { return readConfig() },
    /** The ticket repository, its former names and the project owner login, read from the config seam or the real configuration. */
    tickets: () => ({ repository: api.slugOf("tickets"), formerRepositories: ticketsConfig()?.formerRepositories ?? [], projectOwner: ticketsConfig()?.projectOwner ?? null }),
    slugOf: slugOf ?? ((key) => (key === "tickets" ? readConfig().tickets.repository : repositorySlug(readConfig().repos[key]))),
  }
  return api
}

/** The `owner/repository` slug of the code repository `key` (`ui`, `api` or `landing`), read from the git remote of its checkout. */
export const repositorySlugOf = (key, seams = {}) => bind(seams).slugOf(key)

const parseJson = (command, text) => {
  try {
    return JSON.parse(text)
  } catch (error) {
    throw new Error(`${command} returned invalid JSON: ${error.message}`)
  }
}

const graphql = async (api, query, variables = {}) => {
  const args = ["api", "graphql", "-f", `query=${query}`]
  for (const [name, value] of Object.entries(variables)) args.push(typeof value === "number" ? "-F" : "-f", `${name}=${value}`)
  const response = parseJson("gh api graphql", await api.run(args))
  if (response?.errors || !response?.data) throw new Error(`gh api graphql returned errors: ${JSON.stringify(response?.errors ?? response).slice(0, 500)}`)
  return response.data
}

const splitSlug = (slug) => {
  const [owner, name] = slug.split("/")
  return { owner, name }
}

const nodes = (connection) => connection?.nodes ?? []
const botLogin = (author) => (author?.login ?? "").replace(/\[bot\]$/, "")
const labelNames = (connection) => nodes(connection).map((label) => label.name)
const repoKeyOf = (labels) => {
  const keys = labels.filter((name) => name.startsWith("repo:")).map((name) => name.slice(5))
  return keys.length === 1 ? keys[0] : null
}

/** The ticket repository and each former name of it, without a repeat. */
const ticketNames = (ticketRepository, former = []) => [...new Set([ticketRepository, ...former])]
const namesPattern = (names) => `(?:${names.map(escapeRegex).join("|")})`

/** The ticket number of the line `Tracks <ticket repository>#<N>` in a pull request body, or null. A former name of the ticket repository counts too. */
export const tracksOf = (body, ticketRepository, former = []) => {
  const match = new RegExp(`(?:^|\\s)Tracks ${namesPattern(ticketNames(ticketRepository, former))}#(\\d+)(?!\\d)`).exec(body)
  return match ? Number(match[1]) : null
}

/** A Pullfrog BLOCKING finding after an optional leading severity badge (`<a>...</a>` or `<img>`), captured from `BLOCKING` on. */
export const FINDING_HEAD = /^(?:(?:<a\b[^>]*>(?:(?!<\/a>)[\s\S])*<\/a>|<img\b[^>]*>)\s*)?(BLOCKING(?: \((?:[^()\n]|\([^()\n]*\))+\))?:[\s\S]*)$/
const FINDING_LINE = new RegExp(`^(?:(\\s*)((?:[-*+]|\\d\\.)\\s+))?${FINDING_HEAD.source.slice(1)}`)
const LIST_ITEM = /^(\s*)(?:[-*+]|\d\.)\s/

/**
 * The merged-pull-request search for one ticket under the ticket repository and each former name: one quoted
 * `Tracks <name>#<N>` phrase for each name, joined with OR, and the body test that keeps only a real match.
 * A merged pull request counts for the ticket of its first `Tracks` mention and for each ticket that a whole
 * `Tracks <name>#<N>` line names, so a joined pull request counts for every ticket that it ships.
 */
export const trackedSearch = ({ repository, formerRepositories = [] }, ticketNumber) => {
  const names = ticketNames(repository, formerRepositories)
  const phrases = names.map((name) => `"Tracks ${name}#${ticketNumber}"`)
  const search = phrases.length === 1 ? `${phrases[0]} in:body` : `(${phrases.join(" OR ")}) in:body`
  const wholeLine = new RegExp(`^Tracks ${namesPattern(names)}#${ticketNumber}$`, "m")
  return { search, tracks: (body) => tracksOf(body, repository, formerRepositories) === ticketNumber || wholeLine.test(body) }
}

/**
 * The BLOCKING findings in the body of a review. A finding runs from a line that starts with `BLOCKING:` or `BLOCKING (<text>):` (after an optional
 * list marker `-`, `*`, `+` or `1.` to `9.` and an optional HTML severity badge) to the next finding line, a `## ` heading or the Pullfrog divider.
 * A finding that a list marker opens also ends at a list item of its own level or above that is not a finding
 * (CommonMark list items: https://spec.commonmark.org/0.31.2/#list-items). The text of a finding starts at `BLOCKING`, so neither the marker nor
 * the badge is part of it. Pullfrog writes a finding in the body when its file has no diff line, as a binary file has none, and under `## Standards`
 * and `## Spec` of its two-axis review. A body finding has no path and no line.
 */
export const bodyFindings = (body) => {
  const findings = []
  let open = null
  let itemOffset = null
  for (const line of body.split("\n")) {
    const finding = FINDING_LINE.exec(line)
    if (finding) {
      open = [finding[3]]
      itemOffset = finding[2] === undefined ? null : finding[1].length + finding[2].length
      findings.push(open)
    } else if (/^## |^<!-- PULLFROG_DIVIDER/.test(line)) open = null
    else if (open && itemOffset !== null && (LIST_ITEM.exec(line)?.[1].length ?? Infinity) < itemOffset) open = null
    else open?.push(line)
  }
  return findings.map((lines) => ({ path: null, line: null, body: lines.join("\n").trim() }))
}

/**
 * The closing lines of a text for a ticket of the ticket repository: a close, fix or resolve word in any case, an optional colon,
 * white space, then `<repository>#N` or the issue URL, with nothing between. `Tracks <repository>#N` is no match.
 */
export const closingLines = (text, ticketRepository, former = []) => {
  const repository = namesPattern(ticketNames(ticketRepository, former))
  return [...String(text ?? "").matchAll(new RegExp(`\\b(?:close[sd]?|fix(?:e[sd])?|resolve[sd]?):?\\s+(?:${repository}#\\d+|https://github\\.com/${repository}/issues/\\d+)`, "gi"))].map((match) => match[0])
}

/** True when the text holds GitHub's closing grammar for a ticket of the ticket repository. */
export const closesTicket = (text, ticketRepository, former = []) => closingLines(text, ticketRepository, former).length > 0

/** The trimmed text under the exact line `## <heading>` of each review, up to the next `## ` line. A review with no such section or an empty one adds nothing. */
export const reviewSection = (reviews, heading) => reviews.flatMap((review) => {
  const lines = review.body.split("\n")
  const start = lines.findIndex((line) => line.trimEnd() === `## ${heading}`)
  if (start < 0) return []
  const end = lines.findIndex((line, index) => index > start && line.startsWith("## "))
  const text = lines.slice(start + 1, end < 0 ? undefined : end).join("\n").trim()
  return text === "" ? [] : [text]
})

const CLASS_CHECKS = new Set(["lint rule", "type", "test", "hook"])
const CLASS_LINE = /^- ([^|]+)\|([^|]+)\|([^|]+)\|(.+)$/

/**
 * The class lines of the `## Class checks` sections of Pullfrog reviews, each `- <key> | <check> | <path:line> | <sentence>`, as `{ key, check, at, sentence }`.
 * A line that does not read this way is skipped. A key that two lines name gives the first line only.
 */
export const classLines = (reviews) => {
  const lines = new Map()
  for (const line of reviewSection(reviews, "Class checks").flatMap((text) => text.split("\n"))) {
    const match = CLASS_LINE.exec(line.trim())
    if (!match) continue
    const [key, check, at, sentence] = match.slice(1).map((field) => field.trim())
    if (key === "" || at === "" || sentence === "" || !CLASS_CHECKS.has(check.toLowerCase())) continue
    if (!lines.has(key.toLowerCase())) lines.set(key.toLowerCase(), { key: key.toLowerCase(), check: check.toLowerCase(), at, sentence })
  }
  return [...lines.values()]
}

const STRICT_PART_HEADING = /^## Part \d+ of \d+: \S/
const CLASS_NAME_LINE = /^Class:[ \t]*(\S.*?)[ \t]*$/m
const FILED_BY_DRIVER = /^Filed by: driver[ \t]*$/m
const PRIMITIVE_LIST_FILE = new URL("../lint-changed.mjs", import.meta.url)
/** Until `tools/lint-changed.mjs` lists the primitives, a file of the `ui` folder of an app is one. */
const DEFAULT_PRIMITIVE = /^apps\/[^/]+\/components\/ui\/./
/** A JS or TS test file, or a C# file of an `orbit-api` test project. */
const TEST_FILE = /(?:^|\/)__tests__\/.+\.[cm]?[jt]sx?$|\.(?:test|spec)\.[cm]?[jt]sx?$|^tests\/Orbit\.[^/]+\.Tests\/.+\.cs$/

const NO_CLASS_LINE = "A Bug ticket needs a `Class: <name>` line."
const NO_FIX_SECTION = "A Bug ticket needs a `## Permanent fix` section."
const NO_BEST_APPROACH = "A ticket needs a `## Best approach` section."
const NO_PRECEDENT = "The `## Best approach` section needs a `Precedent:` line."
const NO_PRECEDENT_LINK = "Each `Precedent:` line needs an `https://` link to a primary source, or `none: <the searches that found no product>`."
const NO_MEASURE = "The `## Best approach` section needs a `Measure:` line: what is measured, the target value and where, or `Measure: none: <reason>`."
const NO_COST = "A ticket that adds repeated or high-volume work (a loop, a poll, a tick, a schedule, a render path, or a query or model call for each item) needs a `Cost:` line in `## Best approach`: `Cost: <unit of work>: <calls or renders per hour at today's size> and <at ten times that size>: <the limit it must stay under>`."
const NO_REAL_MEASURE = "A ticket that adds repeated or high-volume work cannot carry `Measure: none`. The `Measure:` line names the real target and the measured number."
const NO_EVERY_PLACE = "A ticket needs a `## Every place` section."
const NO_SEARCH = "The `## Every place` section needs a `Search:` line with the search command."
/** The refusals of `checkTicket` that a build clears by itself: the driver starts it, and its order writes the missing lines first. */
export const FIRST_STEP_PROBLEMS = Object.freeze([NO_CLASS_LINE, NO_FIX_SECTION, NO_BEST_APPROACH, NO_PRECEDENT, NO_PRECEDENT_LINK, NO_MEASURE, NO_COST, NO_REAL_MEASURE, NO_EVERY_PLACE, NO_SEARCH])

/**
 * An acceptance criterion that counts later events: no build can finish it, so each launch ends with no change.
 * It counts a noun that only time produces (merges, runs, ticks), or it watches a state over the next days or weeks.
 * A time window of product behavior ("due in the next 7 days") has no watch verb, so a test proves it at merge time.
 */
const LATER_EVENTS = /\bthe next \d+ (?:\w+ )?(?:merges?|commits?|runs?|releases?|deploys?|switches?|ticks?)\b|\b(?:stays?|remains?|holds?)\b.*\b(?:for|over|during) the next \d+ (?:days?|weeks?)\b/i

/** The acceptance criteria of a ticket body that count later events. */
export const laterEventCriteria = (body) => (sectionOf(body, "## Acceptance criteria") ?? "").split("\n")
  .map((line) => /^[ \t]*(?:[-*]|\d+\.)[ \t]+(?:\[[ xX]\][ \t]+)?(\S.*?)[ \t]*$/.exec(line)?.[1])
  .filter((text) => text !== undefined && LATER_EVENTS.test(text))

const lf = (text) => String(text ?? "").replace(/\r\n/g, "\n")
/** The value of the `Class:` line of a ticket body, or null. */
export const classOf = (body) => CLASS_NAME_LINE.exec(lf(body))?.[1] ?? null

/** A word with each `{a,b}` group written out, as bash brace expansion does: one word for each name. A group with no comma stays. */
const expandBraces = (word) => {
  const group = /^(.*?)\{([^{}]*,[^{}]*)\}(.*)$/.exec(word)
  return group ? group[2].split(",").flatMap((name) => expandBraces(`${group[1]}${name}${group[3]}`)) : [word]
}

/** The paths in a text: each word with a slash, with its brace groups written out and its backticks, its line number and its end mark removed. A link is no path. A comma inside a brace group splits no word. */
const pathsIn = (text) => [...new Set(text.split(/(?:[\s`;"'<>]|,(?![^\s`{}]*\}))+/).flatMap(expandBraces)
  .map((word) => word.replace(/^[([]+/, "").replace(/(?::\d+)*[).:]*$/, "").replace(/^\.\//, ""))
  .filter((word) => word.includes("/") && !/^[a-z]+:\/\//.test(word) && !word.startsWith("/")))]

/** The text of the section that starts at the line `heading` (for example `## Permanent fix`) and ends at the next `## ` line, trimmed, or null when the body has no such line. */
export const sectionOf = (body, heading) => {
  const lines = lf(body).split("\n")
  const start = lines.findIndex((line) => line.trimEnd() === heading)
  if (start < 0) return null
  const end = lines.findIndex((line, index) => index > start && line.startsWith("## "))
  return lines.slice(start + 1, end < 0 ? undefined : end).join("\n").trim()
}

/** The `## Permanent fix` section of a ticket body as `{ none, paths }`, or null when the body has none. `none` is true for `none: <reason>`, and then `paths` is empty, because the reason is prose and names no code. */
export const permanentFixOf = (body) => {
  const text = sectionOf(body, "## Permanent fix")
  if (text === null) return null
  const none = /^none:[ \t]*\S/.test(text)
  return { none, paths: none ? [] : pathsIn(text) }
}

/**
 * The ticket body with `paths` added as list items at the end of its `## Permanent fix` section, each with `note`. A path that the section names stays as it is.
 * Returns null when the body has no such section, or when the section reads `none: <reason>`, because a reason names no code to extend.
 */
export const withPermanentFixPaths = (body, paths, note) => {
  const fix = permanentFixOf(body)
  if (fix === null || fix.none) return null
  const fresh = paths.filter((path) => !fix.paths.some((own) => samePath(own, path)))
  if (fresh.length === 0) return lf(body)
  const lines = lf(body).split("\n")
  const start = lines.findIndex((line) => line.trimEnd() === "## Permanent fix")
  const next = lines.findIndex((line, index) => index > start && line.startsWith("## "))
  const end = next < 0 ? lines.length : next
  let last = end - 1
  while (last > start && lines[last].trim() === "") last -= 1
  lines.splice(last + 1, 0, ...fresh.map((path) => `- \`${path}\` (${note})`))
  return lines.join("\n")
}

/** The kinds of locked path that a `## Permanent fix` names (`lockKindOf` of each named path). */
export const permanentFixKinds = (body) => [...new Set((permanentFixOf(body)?.paths ?? []).map(lockKindOf))].sort()

/** The value of each line of a section text that starts with `label:`, with an optional list mark before it. */
const labelled = (text, label) => text.split("\n").map((line) => new RegExp(`^(?:[-*][ \\t]+)?${label}:[ \\t]*(\\S.*?)[ \\t]*$`).exec(line.trim())?.[1]).filter((value) => value !== undefined)
const NONE_WITH_REASON = /^none:[ \t]*\S/i
const HTTPS_LINK = /https:\/\/[^\s)>\]`"']+/

/** One `Precedent:` value as `{ none, link, text }`. `none` is true for `none: <searches>`. `link` is the first `https://` link without its end mark, or null. A precedent is valid with a link or with `none`. */
const precedentOf = (text) => ({ none: NONE_WITH_REASON.test(text), link: HTTPS_LINK.exec(text)?.[0].replace(/[.,;:]+$/, "") ?? null, text })

/**
 * The `Measure:` line inside the `## Best approach` section of a ticket body: `{ real: true, text }` for a measure,
 * `{ real: false, reason }` for `none: <reason>`, or null when the section or the line is missing, or when the value is `none` with no reason.
 */
export const measureOf = (body) => {
  const section = sectionOf(body, "## Best approach")
  const text = section === null ? undefined : labelled(section, "Measure")[0]
  if (text === undefined || /^none:?$/i.test(text)) return null
  return NONE_WITH_REASON.test(text) ? { real: false, reason: text.replace(/^none:[ \t]*/i, "") } : { real: true, text }
}

/**
 * Words that say a ticket adds repeated or high-volume work: a poll, a fixed period, a tick, a loop, a schedule, a render path, or a query or call for each item.
 * Bare "subscription", "schedule" and "interval" stay out: they name a billing plan, a habit schedule and a recurrence.
 * "hourly", "per hour" and "every day" stay out: they name a calendar row, a rate limit and a daily habit.
 */
const REPEATED_WORK = new RegExp([
  String.raw`\bpoll(?:s|ed|ing)?\b`,
  String.raw`\bevery \d+ ?(?:ms|milliseconds?|seconds?|secs?|s|minutes?|mins?|m|hours?|h)\b`,
  String.raw`\bevery (?:few|two|three|four|five|ten|fifteen|twenty|thirty|sixty) (?:seconds|minutes|hours)\b`,
  String.raw`\b(?:every|each|once an?) (?:second|minute|hour)\b`,
  String.raw`\b(?:each|every|per) (?:\w+ )?ticks?\b`,
  String.raw`\bsetInterval\b|\bcron\b|\bon a (?:fixed )?schedule\b|\bscheduled (?:job|task|run|workflow)s?\b`,
  String.raw`\b(?:render|retry|event|polling|tick) loops?\b|\b(?:a|the) loops?\b|\bloops? (?:over|through|across)\b`,
  String.raw`\brender paths?\b|\bre-?render(?:s|ed|ing)?\b`,
  String.raw`\b(?:realtime|real-time|websocket|live|push) subscriptions?\b`,
  String.raw`\b(?:call|quer(?:y|ie)|read|fetch(?:e)?)s? (?:the|a|an|one) \w+ (?:for|per) (?:each|every)\b`,
  String.raw`\bper-item\b|\b(?:for|per) (?:each|every) item\b|\b(?:quer(?:y|ies)|calls?|requests?|fetch(?:es)?|reads?) (?:for|per) (?:each|every) \w+`,
].join("|"), "i")

/** The verb "render". It reads the case, because "Render" is also the host of the API. "Renders", "Rendered" and "Rendering" always count, because the host name never inflects. A bare capital "Render" counts only before the thing it draws: a determiner, a pronoun or a code name. A file name such as `render.yaml` stays out. */
const RENDER_WORK = /\brender(?:s|ed|ing)?\b(?![./_-]\w)|\bRender(?:s|ed|ing)\b(?![./_-]\w)|\bRender (?:(?:only|just) )?(?:`|(?:the|a|an|all|any|both|each|every|one|some|its|our|their|your|this|that|these|those|it|them)\b)/

/** True when the Scope or Technical details section of a ticket body says that the ticket adds repeated or high-volume work. */
export const addsRepeatedWork = (body) => ["## Scope", "## Technical details"].some((heading) => {
  const section = sectionOf(body, heading) ?? ""
  return REPEATED_WORK.test(section) || RENDER_WORK.test(section)
})

/** The `Cost:` shape: a unit of work, a number at today's size and a number at ten times that size, then the limit. */
const COST_SHAPE = /^[^:]*\S[^:]*:[^:]*\d[^:]*\band\b[^:]*(?:\d|\bten\b)[^:]*:[ \t]*\S/i

/** True when the `## Best approach` section has a `Cost:` line of the right shape. */
export const hasCostLine = (body) => labelled(sectionOf(body, "## Best approach") ?? "", "Cost").some((text) => COST_SHAPE.test(text))

/** The `## Best approach` section of a ticket body as `{ precedents, measure, rejected }`, or null when the body has none. `measure` is what `measureOf` returns. `rejected` lists the text of each `Rejected:` line. */
export const bestApproachOf = (body) => {
  const section = sectionOf(body, "## Best approach")
  if (section === null) return null
  return { precedents: labelled(section, "Precedent").map(precedentOf), measure: measureOf(body), rejected: labelled(section, "Rejected") }
}

/** The path in the text of one hit: the first word that has a slash or a file extension, without its backticks, its line number and its end mark, or null. */
const hitPath = (text) => text.split(/[\s`,;()]+/)
  .map((word) => word.replace(/(?::\d+)*[.:]*$/, ""))
  .find((word) => word !== "" && !/^[a-z]+:\/\//.test(word) && (word.includes("/") || /^[\w-]+(?:\.[\w-]+)*\.[A-Za-z][A-Za-z0-9]{1,5}$/.test(word))) ?? null

/** The `## Every place` section of a ticket body as `{ search, hits }`, or null when the body has none. `search` is the value of the `Search:` line without its backticks, or null. Each hit is `{ path, text }` for one list item, and `path` is null when the item names no path. */
export const everyPlaceOf = (body) => {
  const section = sectionOf(body, "## Every place")
  if (section === null) return null
  const search = labelled(section, "Search")[0]?.replace(/^`([^`]+)`$/, "$1") ?? null
  const hits = section.split("\n").map((line) => /^[ \t]*(?:[-*]|\d+\.)[ \t]+(\S.*?)[ \t]*$/.exec(line)?.[1])
    .filter((text) => text !== undefined && !/^Search:/.test(text)).map((text) => ({ path: hitPath(text), text }))
  return { search, hits }
}

/** The files that `lint-changed.mjs` lists as primitives, or null while the file is absent or lists none. */
const primitiveList = () => {
  if (!existsSync(PRIMITIVE_LIST_FILE)) return null
  const paths = [...readFileSync(PRIMITIVE_LIST_FILE, "utf8").matchAll(/["'`]((?:apps|packages)\/[^"'`\s]+)["'`]/g)].map((match) => match[1])
  return paths.length === 0 ? null : paths
}

const samePath = (first, second) => first === second || (first.endsWith("/") && second.startsWith(first)) || (second.endsWith("/") && first.startsWith(second))

const isPrimitive = (path, primitives) => (primitives === null ? DEFAULT_PRIMITIVE.test(path) : primitives.some((entry) => samePath(entry, path)))

const splitGrantPaths = (paths) => (Array.isArray(paths) ? paths : []).flatMap((entry) => String(entry ?? "").split(", ").map((path) => path.trim()).filter(Boolean))

const validTicketGrants = (ticket, grants) => {
  if (!Array.isArray(grants) || typeof ticket?.number !== "number") return []
  return grants.filter((grant) =>
    grant !== null && typeof grant === "object" && grant.open !== false
    && grant.ticket === ticket.number
    && typeof grant.repoKey === "string" && grant.repoKey !== ""
    && Number.isInteger(grant.pull) && grant.pull > 0
    && Array.isArray(grant.labels) && splitGrantPaths(grant.paths).length > 0)
}

/**
 * The lock labels on a ticket filed by the driver that have no open Ecliptic grant in `grants`.
 * A lock label on a driver-filed ticket stays only for the pull request and paths that the owner approved with Sim in Ecliptic, and no comment or note grants it.
 */
export const driverLockedLabels = (ticket, grants = []) => {
  if (isNotice(ticket) || !FILED_BY_DRIVER.test(lf(ticket.body))) return []
  const present = (ticket.labels ?? []).filter((label) => LOCK_LABELS.includes(label))
  if (present.length === 0) return []
  const granted = new Set(validTicketGrants(ticket, grants).flatMap((grant) => grant.labels).filter((label) => LOCK_LABELS.includes(label)))
  return present.filter((label) => !granted.has(label))
}

/**
 * The `ticketLabels` and `grantedPaths` of `lockReport` for one pull request (`repoKey` and `pull`).
 * On a driver-filed ticket, a lock label stays in `ticketLabels` only when `grants` holds an open grant for this pull request and label, limited to its `paths`.
 */
export const pullLockGrant = (ticket, { repoKey, pull, grants = [] } = {}) => {
  if (!ticket) return { ticketLabels: [], grantedPaths: null }
  if (isNotice(ticket) || !FILED_BY_DRIVER.test(lf(ticket.body))) return { ticketLabels: ticket.labels ?? [], grantedPaths: null }
  const grantedPaths = {}
  for (const grant of validTicketGrants(ticket, grants)) {
    if (grant.repoKey !== repoKey || grant.pull !== pull) continue
    const paths = splitGrantPaths(grant.paths)
    for (const label of grant.labels) {
      if (!LOCK_LABELS.includes(label)) continue
      grantedPaths[label] = [...new Set([...(grantedPaths[label] ?? []), ...paths])]
    }
  }
  const ticketLabels = (ticket.labels ?? []).filter((label) => !LOCK_LABELS.includes(label) || Object.hasOwn(grantedPaths, label))
  return { ticketLabels, grantedPaths }
}

/** True for a refusal about the part comments of a ticket. A worker writes the body only, so it cannot clear this refusal. */
export const isPartProblem = (problem) => /^(?:The comment |Part \d+ has two live comments|The part heading |The edit changes the number of part )/.test(problem)

/**
 * The only ticket check. It returns the reasons that the ticket is refused, and an empty list when the ticket is sound.
 * `ticket`: `{ number, body, labels, comments, edits }`. `edits` lists `{ before, after }` texts of the part comments that a write changes.
 * `board`: the other tickets, open or closed, with `number` and `body`. `readBoardFor` reads them. `primitives` replaces the list that `lint-changed.mjs` gives.
 */
export const checkTicket = (ticket, board = [], { primitives = primitiveList(), grants = [] } = {}) => {
  if (isNotice(ticket)) return []
  const problems = []
  const comments = (ticket.comments ?? []).filter((entry) => (entry.kind ?? null) === null)
  const fault = partProblem(comments)
  if (fault !== null) problems.push(fault)
  for (const entry of ownerParts(comments)) {
    const line = entry.body.split("\n", 1)[0]
    if (!STRICT_PART_HEADING.test(line)) problems.push(`The part heading "${line}" is not exactly "## Part <n> of <m>: <title>".`)
  }
  for (const { before, after } of ticket.edits ?? []) {
    const was = partOf({ body: before })
    if (was !== null && partOf({ body: after })?.number !== was.number) problems.push(`The edit changes the number of part ${was.number}. A part keeps its number.`)
  }
  const labels = ticket.labels ?? []
  const name = classOf(ticket.body)
  const fix = permanentFixOf(ticket.body)
  if (labels.includes(BUG_LABEL)) {
    if (name === null) problems.push(NO_CLASS_LINE)
    if (fix === null) problems.push(NO_FIX_SECTION)
  }
  const best = bestApproachOf(ticket.body)
  if (best === null) problems.push(NO_BEST_APPROACH)
  else {
    if (best.precedents.length === 0) problems.push(NO_PRECEDENT)
    else if (best.precedents.some((entry) => !entry.none && entry.link === null)) problems.push(NO_PRECEDENT_LINK)
    if (best.measure === null) problems.push(NO_MEASURE)
    if (addsRepeatedWork(ticket.body)) {
      if (!hasCostLine(ticket.body)) problems.push(NO_COST)
      if (best.measure?.real === false) problems.push(NO_REAL_MEASURE)
    }
  }
  const place = everyPlaceOf(ticket.body)
  if (place === null) problems.push(NO_EVERY_PLACE)
  else if (place.search === null) problems.push(NO_SEARCH)
  const holdsClass = (path) => path.startsWith("eslint-rules/") || TEST_FILE.test(path) || isPrimitive(path, primitives)
  if (fix !== null && !fix.none && !fix.paths.some(holdsClass)) {
    problems.push("The `## Permanent fix` section names no path under `eslint-rules/`, no primitive file and no test file. Name the code that holds the class, or write `none: <reason>`.")
  }
  if (fix !== null && name !== null) {
    const earlier = board.filter((other) => other.number !== ticket.number && classOf(other.body)?.toLowerCase() === name.toLowerCase())
      .map((other) => ({ number: other.number, paths: permanentFixOf(other.body)?.paths ?? [] })).filter((other) => other.paths.length > 0)
    if (earlier.length > 0 && !earlier.some((other) => other.paths.some((path) => fix.paths.some((own) => samePath(own, path))))) {
      problems.push(`The class "${name}" repeats ${earlier.map((other) => `#${other.number}`).join(", ")}. Name the code of that ticket in the \`## Permanent fix\` section: ${earlier.flatMap((other) => other.paths).join(", ")}.`)
    }
  }
  for (const text of laterEventCriteria(ticket.body ?? "")) {
    problems.push(`The acceptance criterion "${text}" counts later events, so no build can finish it. Write a check that holds it at each event (a test, a stage budget or a CI gate) as the criterion, and keep the count in the \`Measure:\` line.`)
  }
  {
    const locked = driverLockedLabels(ticket, grants)
    if (locked.length > 0) problems.push(`A ticket that the driver filed never carries ${locked.map((label) => `\`${label}\``).join(" or ")}. Only the owner adds that label.`)
  }
  return problems
}

const normalizeComment = (comment) => ({
  id: comment.id,
  url: comment.url,
  author: comment.author?.login ?? null,
  body: comment.body,
  createdAt: comment.createdAt,
  editedAt: comment.lastEditedAt ?? null,
  kind: MARKER.exec(comment.body)?.[1] ?? null,
  guardHead: GUARD_MARKER.exec(comment.body)?.[1] ?? null,
})

/** The comments of a pull request that the driver reads: a driver marker, a Deleted test guard marker, a `@pullfrog review` request or a comment of the `pullfrog` login. Takes the raw nodes of the `comments` connection. */
export const normalizePullComments = (rawNodes) =>
  rawNodes
    .filter((comment) => MARKER.test(comment.body) || GUARD_MARKER.test(comment.body) || /@pullfrog review/.test(comment.body) || botLogin(comment.author) === "pullfrog")
    .map(normalizeComment)

const normalizePull = (raw, ticketRepository, former = [], projectOwner = null) => {
  const protection = raw.baseRef?.branchProtectionRule
  return {
    number: raw.number,
    state: raw.state,
    draft: raw.isDraft,
    crossRepository: Boolean(raw.isCrossRepository),
    createdAt: raw.createdAt ?? null,
    author: botLogin(raw.author),
    labels: labelNames(raw.labels),
    headRef: raw.headRefName,
    headSha: raw.headRefOid,
    baseRef: raw.baseRefName,
    baseSha: raw.baseRefOid,
    mergeState: raw.mergeStateStatus,
    body: raw.body ?? "",
    tracks: tracksOf(raw.body ?? "", ticketRepository, former),
    changedFiles: raw.changedFiles,
    diffFiles: Array.isArray(raw.files?.nodes)
      ? raw.files.nodes.map((file) => ({ path: file.path, status: file.changeType ?? null, additions: file.additions ?? 0, deletions: file.deletions ?? 0 }))
      : null,
    // The driver sets `files` and `commitMessages` from git before it plans: `files` holds every path past 100 and both sides of a rename.
    files: null,
    commitMessages: null,
    ticketRepository,
    formerTicketRepositories: former,
    projectOwner,
    commits: nodes(raw.commits).map(({ commit }) => ({ sha: commit.oid, authoredAt: commit.authoredDate ?? null, parents: commit.parents.totalCount, checkState: commit.statusCheckRollup?.state ?? null })),
    mergeCommit: raw.mergeCommit?.oid ?? null,
    checks: nodes(raw.statusCheckRollup?.contexts),
    checksComplete: raw.statusCheckRollup === null || raw.statusCheckRollup?.contexts?.pageInfo?.hasNextPage === false,
    requiredChecks: nodes({ nodes: protection?.requiredStatusChecks }).map((check) => ({ context: check.context, appId: check.app?.databaseId ?? null })),
    reviews: nodes(raw.reviews).map((review) => ({
      state: review.state,
      commit: review.commit?.oid ?? null,
      submittedAt: review.submittedAt,
      body: review.body ?? "",
      author: botLogin(review.author),
      blocking: [
        ...nodes(review.comments).flatMap((comment) => {
          const finding = FINDING_HEAD.exec(comment.body)
          return finding ? [{ path: comment.path, line: comment.line, body: finding[1] }] : []
        }),
        ...bodyFindings(review.body ?? ""),
      ],
    })),
    threads: nodes(raw.reviewThreads).map((thread) => ({ id: thread.id, resolved: thread.isResolved, author: botLogin(thread.comments?.nodes?.[0]?.author) })),
    threadsComplete: raw.reviewThreads?.pageInfo?.hasNextPage === false,
    comments: normalizePullComments(nodes(raw.comments)),
  }
}

/** True for a failure that GitHub gave because a rate limit holds: HTTP 403 or a rate limit message. A read again at once fails the same way. */
export const isRateLimited = (error) => /\bHTTP 403\b|rate limit/i.test(error?.message ?? "")

/** The read of one batch of pull requests. A failed read runs again once at half size: the two halves of the batch, or the same single pull request. A rate limit fails at once. */
const readBatch = async (numbers, read) => {
  try {
    return [await read(numbers)]
  } catch (error) {
    if (isRateLimited(error)) throw error
    const middle = Math.ceil(numbers.length / 2)
    const halves = numbers.length < 2 ? [numbers] : [numbers.slice(0, middle), numbers.slice(middle)]
    const reads = []
    for (const half of halves) reads.push(await read(half))
    return reads
  }
}

/**
 * Every open pull request of one repository. The first read lists the open numbers and holds the first `knownNumbers` of the last
 * tick. The other open numbers follow in batches, one after the other, so the reads add no burst on the rate limit. A failed batch
 * reads again once at half size. A batch that fails twice fails the whole call, so no caller gets a partial state.
 */
export const readRepositoryState = async (repositoryKey, { knownNumbers = [], ...seams } = {}) => {
  if (!knownNumbers.every((number) => Number.isInteger(number) && number > 0)) throw new Error("knownNumbers must be positive integers")
  const api = bind(seams)
  const slug = api.slugOf(repositoryKey)
  const { owner, name } = splitSlug(slug)
  const read = async (numbers) => (await graphql(api, stateQuery(numbers), { owner, name })).repository
  let firstNumbers = knownNumbers.slice(0, PULLS_PER_STATE_QUERY)
  let first
  try {
    first = await read(firstNumbers)
  } catch (error) {
    if (isRateLimited(error)) throw error
    // The numbers that the smaller read leaves out count as unread below, so the next batches read them.
    firstNumbers = firstNumbers.slice(0, Math.ceil(firstNumbers.length / 2))
    first = await read(firstNumbers)
  }
  if (first.open.pageInfo.hasNextPage) throw new Error(`${slug} has more than 100 open pull requests; the driver reads 100`)
  const open = first.open.nodes.map((pull) => pull.number)
  const unread = open.filter((number) => !firstNumbers.includes(number))
  const raw = { ...first }
  for (let start = 0; start < unread.length; start += PULLS_PER_STATE_QUERY) {
    for (const part of await readBatch(unread.slice(start, start + PULLS_PER_STATE_QUERY), read)) Object.assign(raw, part)
  }
  const ticketsOf = api.tickets()
  const pulls = open.map((number) => normalizePull(raw[`pr${number}`], ticketsOf.repository, ticketsOf.formerRepositories, ticketsOf.projectOwner))
  return { repositoryKey, slug, defaultBranch: first.defaultBranchRef.name, numbers: open, pulls }
}

/** One pull request, read again with the fields of the state read: the checks of its head as they are now. */
export const readPull = async (repositoryKey, number, seams = {}) => {
  if (!Number.isInteger(number) || number <= 0) throw new Error("number must be a positive integer")
  const api = bind(seams)
  const { owner, name } = splitSlug(api.slugOf(repositoryKey))
  const raw = (await graphql(api, stateQuery([number]), { owner, name })).repository
  const tickets = api.tickets()
  return normalizePull(raw[`pr${number}`], tickets.repository, tickets.formerRepositories, tickets.projectOwner)
}

const readMoreComments = async (api, number, after) => {
  const { owner, name } = splitSlug(api.slugOf("tickets"))
  const comments = []
  for (let cursor = after; cursor !== null;) {
    const page = (await graphql(api, MORE_COMMENTS_QUERY, { owner, name, number, after: cursor })).repository.issue.comments
    comments.push(...page.nodes)
    cursor = page.pageInfo.hasNextPage ? page.pageInfo.endCursor : null
  }
  return comments
}

const readAllBlockers = async (api, number) => {
  const { owner, name } = splitSlug(api.slugOf("tickets"))
  return nodes((await graphql(api, ALL_BLOCKERS_QUERY, { owner, name, number })).repository.issue.blockedBy)
}

const ticketOf = async (api, issue) => {
  const labels = labelNames(issue.labels)
  const [more, blockers] = await Promise.all([
    issue.comments.pageInfo.hasNextPage ? readMoreComments(api, issue.number, issue.comments.pageInfo.endCursor) : [],
    nodes(issue.blockedBy).length < BLOCKERS_PER_PAGE ? nodes(issue.blockedBy) : readAllBlockers(api, issue.number),
  ])
  return {
    number: issue.number,
    title: issue.title,
    body: issue.body ?? "",
    createdAt: issue.createdAt ?? null,
    bodyEditedAt: issue.lastEditedAt ?? null,
    labels,
    repoKey: repoKeyOf(labels),
    blockedBy: blockers.map((blocker) => {
      const blockerLabels = labelNames(blocker.labels)
      return { number: blocker.number, open: blocker.state === "OPEN", labels: blockerLabels, repoKey: repoKeyOf(blockerLabels) }
    }),
    comments: [...issue.comments.nodes, ...more].map(normalizeComment),
  }
}

/** Every open ticket, in the order of the pages. The extra comment and blocker reads of one page run together, and while the next page reads. */
const readAllTickets = async (api) => {
  const { owner, name } = splitSlug(api.slugOf("tickets"))
  const pages = []
  for (let after = null; ;) {
    const page = (await graphql(api, TICKETS_QUERY, after === null ? { owner, name } : { owner, name, after })).repository.issues
    const tickets = Promise.all(page.nodes.map((issue) => ticketOf(api, issue)))
    tickets.catch(() => { /* The next page reads before this batch is awaited, so a failed batch needs a handler now. The await below still throws it. */ })
    pages.push(tickets)
    if (!page.pageInfo.hasNextPage) return (await Promise.all(pages)).flat()
    after = page.pageInfo.endCursor
  }
}

/** Every ticket that changed since `since` (an ISO time), open or closed: `{ open, ticket }` for each. A closed ticket has no read of extra comments. */
const readChangedTickets = async (api, since) => {
  const { owner, name } = splitSlug(api.slugOf("tickets"))
  const changed = []
  for (let after = null; ;) {
    const page = (await graphql(api, CHANGED_TICKETS_QUERY, after === null ? { owner, name, since } : { owner, name, since, after })).repository.issues
    changed.push(...await Promise.all(page.nodes.map(async (issue) => ({ open: issue.state === "OPEN", ticket: await ticketOf(api, issue) }))))
    if (!page.pageInfo.hasNextPage) return changed
    after = page.pageInfo.endCursor
  }
}

/** A full read of the board after this long, so a change that the incremental read cannot see (a blocker of another repository) shows within it. */
export const TICKET_FULL_READ_MS = 10 * 60 * 1000
/** An incremental read starts this long before the last read began, so a clock difference or a change during that read is never missed. A ticket read twice is the same ticket. */
const TICKET_READ_OVERLAP_MS = 2 * 60 * 1000
const byCreation = (left, right) => (left.createdAt ?? "").localeCompare(right.createdAt ?? "") || left.number - right.number

/**
 * A reader of the open tickets that keeps the board between its calls. The first call reads every ticket. Each later call asks GitHub
 * only for the tickets that changed since the last read (`issues(filterBy: { since })`, 2 points) and merges them into the board:
 * a ticket that is no longer open leaves it, a changed ticket replaces its old copy, and a blocker that changed updates each ticket that it blocks.
 * A new reader (a restart) and a board older than `TICKET_FULL_READ_MS` read every ticket again. A failed read leaves the board as it was.
 * `now` is the clock. The result is a copy that the caller may change. Precedent: GitHub tells a polling client to ask only for what changed
 * (https://docs.github.com/en/rest/using-the-rest-api/best-practices-for-using-the-rest-api).
 */
export const ticketReader = ({ now = Date.now } = {}) => {
  let board = null
  return async (seams = {}) => {
    const api = bind(seams)
    const startedAt = now()
    if (board === null || startedAt - board.fullAt >= TICKET_FULL_READ_MS) {
      const tickets = await readAllTickets(api)
      board = { tickets: new Map(tickets.map((ticket) => [ticket.number, ticket])), readAt: startedAt, fullAt: startedAt }
      return structuredClone(tickets)
    }
    const changed = await readChangedTickets(api, new Date(board.readAt - TICKET_READ_OVERLAP_MS).toISOString())
    const tickets = new Map(board.tickets)
    const changedByNumber = new Map(changed.map(({ open, ticket }) => [ticket.number, { open, ticket }]))
    // A ticket that the board knows keeps its place. A new ticket goes last, as the creation order of a full read puts it.
    const created = [...changedByNumber.values()].filter(({ open, ticket }) => open && !tickets.has(ticket.number)).map(({ ticket }) => ticket).sort(byCreation)
    for (const [number, { open, ticket }] of changedByNumber) {
      if (!open) tickets.delete(number)
      else if (tickets.has(number)) tickets.set(number, ticket)
    }
    for (const ticket of created) tickets.set(ticket.number, ticket)
    for (const [number, ticket] of tickets) {
      if (!ticket.blockedBy.some((blocker) => changedByNumber.has(blocker.number))) continue
      tickets.set(number, { ...ticket, blockedBy: ticket.blockedBy.map((blocker) => {
        const changedBlocker = changedByNumber.get(blocker.number)
        return changedBlocker === undefined ? blocker : { number: blocker.number, open: changedBlocker.open, labels: changedBlocker.ticket.labels, repoKey: changedBlocker.ticket.repoKey }
      }) })
    }
    board = { tickets, readAt: startedAt, fullAt: board.fullAt }
    return structuredClone([...tickets.values()])
  }
}

/** Every open ticket with its labels, blockers and comments, in the order of the pages. A failed read fails the whole call, so no caller gets a partial list. */
export const readTickets = async (seams = {}) => readAllTickets(bind(seams))

/**
 * The other tickets, open or closed, that name the class of `ticket`, for `checkTicket`. A ticket with no `Class:` line needs none, so the read is empty.
 * The search narrows the list and `checkTicket` compares the class lines exactly.
 */
export const readBoardFor = async (ticket, seams = {}) => {
  const name = classOf(ticket.body)
  if (name === null) return []
  const api = bind(seams)
  const phrase = `"Class: ${name.replace(/"/g, " ")}" in:body`
  const listed = parseJson("gh issue list", await api.run(["issue", "list", "--repo", api.slugOf("tickets"), "--state", "all", "--search", phrase, "--limit", "200", "--json", "number,state,body,labels"]))
  return listed.filter((other) => other.number !== ticket.number && !isNotice(other)).map((other) => ({ number: other.number, state: other.state, body: other.body ?? "" }))
}

const TICKET_QUERY = `query DriveTicket($owner: String!, $name: String!, $number: Int!) {
  repository(owner: $owner, name: $name) {
    issue(number: $number) {
      number title body state createdAt lastEditedAt
      labels(first: 50) { nodes { name } }
      comments(first: 100) { pageInfo { hasNextPage endCursor } nodes { id url body createdAt lastEditedAt author { login } } }
    }
  }
}`

/** One ticket, open or closed, with its body, state, labels and every comment. */
export const readTicket = async (number, seams = {}) => {
  const api = bind(seams)
  const { owner, name } = splitSlug(api.slugOf("tickets"))
  const issue = (await graphql(api, TICKET_QUERY, { owner, name, number })).repository.issue
  if (!issue) throw new Error(`Ticket ${number} does not exist`)
  const more = issue.comments.pageInfo.hasNextPage ? await readMoreComments(api, number, issue.comments.pageInfo.endCursor) : []
  return { number: issue.number, title: issue.title, body: issue.body ?? "", state: issue.state, createdAt: issue.createdAt, bodyEditedAt: issue.lastEditedAt ?? null, labels: labelNames(issue.labels), comments: [...issue.comments.nodes, ...more].map(normalizeComment) }
}

/** Replaces the body of a ticket. The body goes on stdin, because a body can be long. */
export const updateBody = async (number, body, seams = {}) => {
  const api = bind(seams)
  await api.run(["issue", "edit", String(number), "--repo", api.slugOf("tickets"), "--body-file", "-"], { input: nonEmpty(body, "ticket body") })
}

/** Replaces the body of one pull request. The body goes on stdin, because a body can be long. */
export const updatePullBody = async (repositoryKey, number, body, seams = {}) => {
  const api = bind(seams)
  await api.run(["pr", "edit", String(number), "--repo", api.slugOf(repositoryKey), "--body-file", "-"], { input: nonEmpty(body, "pull request body") })
}

/** The `deploy-first:<environment>/<task>` holds a ticket label list carries. */
export const deployFirstHolds = (labels) => labels.flatMap((label) => {
  const match = /^deploy-first:([^/]+)\/(.+)$/.exec(label)
  return match ? [{ environment: match[1], task: match[2] }] : []
})

/** The newest check of each producer: a rerun replaces its own earlier entry, and a same-named check of another app stays separate. Each entry keeps its rollup `node`. */
const newestChecks = (nodesOfRollup) => {
  const newest = new Map()
  for (const node of nodesOfRollup) {
    const check = node.__typename === "CheckRun"
      ? { name: node.name, appId: node.checkSuite?.app?.databaseId ?? null, passed: node.status === "COMPLETED" && PASSING_CONCLUSIONS.has(node.conclusion), at: node.startedAt ?? "", id: node.databaseId, node }
      : { name: node.context, appId: null, passed: node.state === "SUCCESS", at: node.createdAt ?? "", id: 0, node }
    const key = JSON.stringify([check.name, check.appId])
    const previous = newest.get(key)
    // Two runs can start in the same second and GitHub lists the newer first, so the higher check run id is the newer run.
    if (!previous || check.at > previous.at || (check.at === previous.at && check.id > previous.id)) newest.set(key, check)
  }
  return [...newest.values()]
}

const holdsCheck = (checks, wanted) => checks.some((check) => check.context === wanted.context && check.app_id === wanted.app_id)

/**
 * The required checks that the default branch has after a change of the required checks file: `current` without the checks
 * that the change removes, plus the checks that it adds. `base` is the file at the merge base, or null when the change
 * creates the file, and then `current` stands for it. So a branch behind its base keeps the checks that the base gained.
 */
const checksAfter = (current, { base, head }) => {
  const before = base?.checks ?? current
  const kept = current.filter((check) => !holdsCheck(before, check) || holdsCheck(head.checks, check))
  return [...kept, ...head.checks.filter((check) => !holdsCheck(before, check) && !holdsCheck(kept, check))]
}

/** The protection to write just before the merge of a change that removes a required check, or null when it removes none. */
export const protectionForMerge = (protection, change) => {
  const checks = checksAfter(protection.checks, change)
  return protection.checks.every((check) => holdsCheck(checks, check)) ? null : { strict: protection.strict, checks }
}

/** True when two sets of required checks hold the same `strict` value and the same checks in any order. */
export const sameRequiredChecks = (first, second) => first.strict === second.strict &&
  first.checks.every((check) => holdsCheck(second.checks, check)) && second.checks.every((check) => holdsCheck(first.checks, check))

/** The checks that the merge bar requires: those of the branch protection, changed as the pull request changes the required checks file. */
const requiredOf = (pull) => {
  const change = pull.requiredChecksChange
  if (!change?.head) return pull.requiredChecks
  const current = pull.requiredChecks.map((check) => ({ context: check.context, app_id: check.appId }))
  return checksAfter(current, change).map((check) => ({ context: check.context, appId: check.app_id }))
}

const reportsCheck = (newest, need) => newest.some((check) => check.name === need.context && (need.appId === null || check.appId === need.appId))

const checkFailures = (pull) => {
  if (!pull.checksComplete) return ["checks-incomplete"]
  const newest = newestChecks(pull.checks)
  const missing = requiredOf(pull).filter((need) => !reportsCheck(newest, need))
  return [...missing.map((need) => `required-check-missing:${need.context}`), ...newest.filter((check) => !check.passed && check.appId !== PULLFROG_APP_ID).map((check) => `check-not-green:${check.name}`)]
}

/** True when every check of the head reports and passes, as the merge bar counts it. */
export const checksGreen = (pull) => checkFailures(pull).length === 0

/** True when GitHub can block the merge for a check that this pull request removes: the protection requires it and the head never reports it. The driver removes it from the protection before the merge. */
const blockedByRemovedCheck = (pull) => {
  if (pull.mergeState !== "BLOCKED") return false
  const needed = requiredOf(pull)
  const newest = newestChecks(pull.checks)
  return pull.requiredChecks.some((check) => !needed.some((need) => need.context === check.context && need.appId === check.appId) && !reportsCheck(newest, check))
}

const inWholeDiffWindow = (body) => Buffer.from(body).subarray(0, WHOLE_DIFF_WINDOW_BYTES).toString().includes("Whole diff:")

/** True when the Deleted test guard commented on the head: a lost test that only the review can judge. */
export const guardOwesReview = (pull) => (pull.comments ?? []).some((comment) => comment.guardHead === pull.headSha && comment.author === GUARD_AUTHOR)

/**
 * True when the pull request needs an approval-head whole-diff pass: a fix launch, over 30 changed files, a dependency manifest,
 * or a lost test that the Deleted test guard cannot judge. The review reads the comment of the guard in that pass.
 */
export const needsWholeDiff = (pull, { fixLaunches = 0 } = {}) =>
  fixLaunches > 0 || pull.changedFiles > WHOLE_DIFF_FILES || (pull.files ?? []).some((file) => MANIFEST_FILE.test(file)) || guardOwesReview(pull)

/**
 * An APPROVED whole-diff review submitted after the driver's request for its own commit. It covers the head at that
 * commit, or at a later head when every later commit is a clean base merge (two parents and an empty remerge diff) or the
 * own diff of that commit equals the diff of the head (`pull.sameDiffAs`).
 */
export const wholeDiffApproved = (pull, { wholeDiffRequests = {}, cleanMerges = [] } = {}) =>
  pull.reviews.some((review) => {
    const requestedAt = wholeDiffRequests[review.commit]
    if (review.state !== "APPROVED" || !inWholeDiffWindow(review.body) || requestedAt === undefined || Date.parse(review.submittedAt) <= Date.parse(requestedAt)) return false
    if ((pull.sameDiffAs ?? []).includes(review.commit)) return true
    const position = pull.commits.findIndex((commit) => commit.sha === review.commit)
    return position >= 0 && pull.commits.slice(position + 1).every((commit) => commit.parents === 2 && cleanMerges.includes(commit.sha))
  })

/** A Pullfrog review that is a pass: its reply to a review thread is a COMMENTED review with an empty body and no BLOCKING comment. */
export const isReviewPass = (review) => review.state !== "COMMENTED" || review.body.trim() !== "" || review.blocking.length > 0

const newestReview = (pull) => [...pull.reviews].filter(isReviewPass).sort((first, second) => first.submittedAt.localeCompare(second.submittedAt)).at(-1) ?? null

/** The time of the review that the merge bar reads, or null when the pull request has no review pass. */
export const approvalTime = (pull) => newestReview(pull)?.submittedAt ?? null

/**
 * The newest review pass when it approves an earlier commit whose own diff equals the diff of the head, or null. `pull.sameDiffAs`
 * lists the commits with that diff. The approval carries to the head, so a clean merge of the base asks for no new review.
 */
export const carriedApproval = (pull) => {
  const review = newestReview(pull)
  return review !== null && review.state === "APPROVED" && review.commit !== pull.headSha && (pull.sameDiffAs ?? []).includes(review.commit) ? review : null
}

/** The identity of a BLOCKING finding across reviews: its file and its text. A line number moves with a fix push, so it is no part of it. A reworded finding counts as new. */
const findingKey = ({ path, body }) => `${path} ${body.replace(/<!--[\s\S]*?(?:-->|$)/g, "").replace(/(\.\w+):\d+/g, "$1").replace(/\s+/g, " ").trim()}`

/**
 * The BLOCKING findings that fix workers settled, or null when the head has had no complete blocking round. A review pass opens a round
 * when it names a finding that no earlier pass named. Each such pass is at an earlier commit, and a fix launch carried it
 * (`answeredReviews` holds its time). A launch that never read the review settles nothing.
 */
export const fixedBlockingFindings = (pull, answeredReviews = []) => {
  const known = new Set()
  const settled = []
  for (const pass of pull.reviews.filter(isReviewPass).sort((first, second) => first.submittedAt.localeCompare(second.submittedAt))) {
    const added = (pass.blocking ?? []).filter((finding) => !known.has(findingKey(finding)))
    if (added.length === 0) continue
    if (pass.commit === pull.headSha || !answeredReviews.includes(pass.submittedAt)) return null
    for (const finding of added) known.add(findingKey(finding))
    settled.push(...added)
  }
  return settled.length === 0 ? null : settled
}

/** The first of major, minor and patch that differs between two dotted versions, or null when either is not numeric. */
const semverChange = (from, to) => {
  if (!from || !to) return null
  const [before, after] = [from.split(".").map(Number), to.split(".").map(Number)]
  if ([...before, ...after].some(Number.isNaN)) return null
  const index = before.findIndex((value, position) => value !== after[position])
  return index < 0 ? null : ["major", "minor"][index] ?? "patch"
}

/**
 * The update type of each dependency in the `updated-dependencies` block of Dependabot commit messages. The block names
 * `update-type` only for some updates, so the rest compare `dependency-version` with the `from <old> to <new>` that the
 * same message prints. A type the message does not settle is null.
 */
export const dependabotUpdateTypes = (messages) => messages.flatMap((message) => {
  const block = /^---\nupdated-dependencies:\n([\s\S]*?)^\.\.\.$/m.exec(message)?.[1]
  return (block?.split(/^- /m).slice(1) ?? []).map((entry) => {
    const explicit = /update-type: version-update:semver-(major|minor|patch)/.exec(entry)?.[1]
    const to = /dependency-version: (\S+)/.exec(entry)?.[1]
    const from = to === undefined ? undefined : new RegExp(`from (\\S+) to ${escapeRegex(to)}\\b`).exec(message)?.[1]
    return explicit ?? semverChange(from, to)
  })
})

/** The update types of one Dependabot pull request, read from its commit messages. */
export const readDependabotUpdateTypes = async (repositoryKey, prNumber, seams = {}) => {
  const api = bind(seams)
  const messages = parseJson("gh api pull commits", await api.run(["api", `repos/${api.slugOf(repositoryKey)}/pulls/${prNumber}/commits?per_page=100`, "--jq", "[.[].commit.message]"]))
  return dependabotUpdateTypes(messages)
}

const dependabotFailures = (types) => {
  if (types === undefined || types.length === 0 || types.includes(null)) return ["dependabot-update-type-unknown"]
  return types.includes("major") ? ["dependabot-major"] : []
}

/** The newest check of the given name, or null when none ran. */
const newestCheckNamed = (pull, name) => newestChecks(pull.checks).filter((check) => check.name === name).reduce((first, second) => (first === null || second.at > first.at ? second : first), null)

/** True while a check has no result: a check run that is not COMPLETED, or a status that is pending or expected. */
const isUnfinished = (node) => (node.__typename === "CheckRun" ? node.status !== "COMPLETED" : node.state === "PENDING" || node.state === "EXPECTED")

/**
 * True while the head can still get its lint check: a check has no result, or a required check other than the lint check did
 * not report. GitHub creates the check run of a job only after the jobs that it needs end.
 */
const awaitsChecks = (pull, lintCheck) => {
  const newest = newestChecks(pull.checks)
  return newest.some((check) => isUnfinished(check.node)) ||
    requiredOf(pull).some((need) => need.context !== lintCheck && !reportsCheck(newest, need))
}

/**
 * The failures that the git diff of the pull request settles: a diff the driver did not read, a lintable path with no green Lint,
 * and a closing line for a ticket in a commit message (`closing-keyword`) or in the body (`closing-keyword-body`). Only the driver closes a ticket. `lint-missing` is a final
 * result: a Lint that runs or can still come, and a check list that ends early, already fail the bar, so they add none.
 */
const diffFailures = (pull, context) => {
  if (!Array.isArray(pull.files) || !Array.isArray(pull.commitMessages) || pull.diffFiles === null) return ["diff-unknown"]
  const failed = []
  if (context.lintCheck && pull.checksComplete && pull.files.some((file) => LINTABLE_PATH.test(file))) {
    const lint = newestCheckNamed(pull, context.lintCheck)
    const running = lint === null ? awaitsChecks(pull, context.lintCheck) : isUnfinished(lint.node)
    const green = lint !== null && (lint.node.__typename === "CheckRun" ? lint.node.status === "COMPLETED" && lint.node.conclusion === "SUCCESS" : lint.node.state === "SUCCESS")
    if (!green && !running) failed.push("lint-missing")
  }
  if (pull.commitMessages.some((text) => closesTicket(text, pull.ticketRepository, pull.formerTicketRepositories ?? []))) failed.push("closing-keyword")
  if (closesTicket(pull.body, pull.ticketRepository, pull.formerTicketRepositories ?? [])) failed.push(BODY_KEYWORD_FAILURE)
  return failed
}

/**
 * The `overCap` reasons of a pull request (`size-over-cap:<n>`, `files-over-cap:<n>`, `chromium-deletions-over-cap:<n>`), or an
 * empty list. GitHub cuts `files(first: 100)` at 100, so a pull request with more than 100 files is over the cap.
 */
export const pullOverCap = (pull, { proved, cwd, base = pull.baseSha, head = pull.headSha } = {}) => {
  let files = Array.isArray(pull.diffFiles) ? pull.diffFiles : []
  // GitHub gives the first 100 files only. A deleted chromium test past them shows in the full git diff, so a pull request of more than 100 files reads it there.
  if (cwd && Math.max(pull.changedFiles ?? 0, files.length) > PULL_FILES_LIMIT) files = gitFiles({ cwd, base, head })
  const reasons = overCap(files, { ...(proved ? { proved } : {}), ...(cwd ? { cwd, base, head } : {}) })
  const totalFiles = Math.max(pull.changedFiles ?? 0, files.length)
  if (totalFiles > PULL_FILES_LIMIT && !reasons.some((reason) => reason.startsWith("files-over-cap:"))) {
    reasons.push(`files-over-cap:${totalFiles}`)
  }
  return reasons
}

/**
 * The cap reasons that still count once a review pass read the pull request. The size and file reasons decide only before the first
 * review pass. The chromium deletion reason protects test coverage, so it counts with or without a review pass.
 */
export const capAfterReview = (reasons, reviewed) => (reviewed ? reasons.filter((reason) => reason.startsWith("chromium-deletions-over-cap:")) : reasons)

/** True when a changed file is one of the paths, or sits under one that ends in a slash. */
export const touchesPath = (files, paths) => paths.some((path) => files.some((file) => file === path || (path.endsWith("/") && file.startsWith(path))))

/**
 * The failures of the permanent fix of a Bug ticket, for the pull request that ends it (`Remaining: none`). `fix` is the context field
 * `permanentFix`: `{ section, paths, changedOnMain }`. A `none` section skips the check. A path that the section names must change in
 * this pull request or on main after the ticket was created.
 */
export const fixFailures = (pull, fix) => {
  if (!fix || !REMAINING_NONE.test(pull.body ?? "") || fix.section === "none") return []
  if (fix.section === "missing" || fix.paths.length === 0) return ["permanent-fix-missing"]
  return fix.changedOnMain || (Array.isArray(pull.files) && touchesPath(pull.files, fix.paths)) ? [] : ["permanent-fix-unchanged"]
}

/** The locked paths that a Bug ticket with the `design-system` label may change besides the paths of its permanent fix: the lint of the changed files and its test, for a fix that names a rule or a primitive. */
const CLASS_LINT_PATHS = ["tools/lint-changed.mjs", "tools/__tests__/lint-changed.mjs", "tools/__tests__/lint-changed.test.mjs"]

/** The `gate-review` records posted on `pull` by `pull.projectOwner`, oldest first. */
export const ownerGateReviewsOf = (pull) => {
  const owner = typeof pull.projectOwner === "string" && pull.projectOwner !== "" ? pull.projectOwner : null
  if (!owner) return []
  return (pull.comments ?? [])
    .filter((entry) => entry.kind === "gate-review" && entry.author === owner)
    .map((entry) => parseGateReviewComment(MARKER.test(entry.body ?? "") ? entry.body.split("\n").slice(1).join("\n") : entry.body))
    .filter((entry) => entry !== null)
}

/** The `lock-review` records posted on `pull` by `pull.projectOwner` that cover `pull.headSha` (or an earlier commit with the same own diff), oldest first. */
export const ownerLockReviewsOf = (pull) => {
  const owner = typeof pull.projectOwner === "string" && pull.projectOwner !== "" ? pull.projectOwner : null
  if (!owner) return []
  return (pull.comments ?? [])
    .filter((entry) => entry.kind === LOCK_REVIEW_KIND && entry.author === owner)
    .map((entry) => parseLockReviewComment(MARKER.test(entry.body ?? "") ? entry.body.split("\n").slice(1).join("\n") : entry.body))
    .filter((entry) => entry !== null && (entry.head === pull.headSha || (pull.sameDiffAs ?? []).includes(entry.head)))
}

/** The newest owner-authored `gate-review` record that covers `pull.headSha` (or an earlier commit with the same own diff), or null. */
export const gateReviewOf = (pull) => ownerGateReviewsOf(pull).filter((entry) => entry.head === pull.headSha || (pull.sameDiffAs ?? []).includes(entry.head)).at(-1) ?? null

/**
 * True when a pull request carries a valid `gate` seal at its head: `ticketLabels` holds `gate`, or `pull.labels` holds `gate` and
 * the newest owner-authored `gate-review` comment passed at `pull.headSha` (or an earlier commit in `pull.sameDiffAs`). Pushing a
 * new diff after a passing review invalidates the seal until a fresh review passes.
 */
export const gateSealHolds = (pull, ticketLabels = []) => {
  const records = ownerGateReviewsOf(pull)
  const latest = records.at(-1) ?? null
  if (latest !== null && latest.verdict !== "pass" && (latest.head === pull.headSha || (pull.sameDiffAs ?? []).includes(latest.head))) return false
  if (ticketLabels.includes(GATE_LABEL)) return true
  if (!(pull.labels ?? []).includes(GATE_LABEL)) return false
  return latest !== null && latest.verdict === "pass" && (latest.head === pull.headSha || (pull.sameDiffAs ?? []).includes(latest.head))
}

/**
 * The locked paths of a pull request that its ticket or seal does not open, as `[{ failure, label, paths }]`. `pull.files` is the list of `git diff --name-only --no-renames`.
 * A label that lacks its seal gives `lock:<label>`: `design-system` reads `ticketLabels` only, while `gate` reads `gateSealHolds`. When `grantedPaths` names a label, any locked
 * path of that label outside `grantedPaths[label]` still gives `lock:<label>` (including `gate`). On a Bug ticket the `design-system` label
 * opens only the locked paths that `fixPaths` (the paths of its `## Permanent fix`) names, plus the lint of the changed files and its test when `fixPaths` names a rule or a
 * primitive. Any other locked path gives `lock-unnamed:design-system`. `pathLock` comes from `pathLockOf` and defaults to true so a call with no repository fails closed.
 * The `flag:approved` lock (`lock.flag`) holds in every repository, so a false `pathLock` keeps it.
 */
export const lockReport = (pull, { pathLock = true, ticketLabels = [], lock = {}, fixPaths = [], grantedPaths = null, primitives = primitiveList() } = {}) => {
  if (!Array.isArray(pull.files)) return []
  const bug = ticketLabels.includes(BUG_LABEL)
  const names = (path) => fixPaths.some((own) => samePath(own, path))
  const opensLint = fixPaths.some((path) => path.startsWith("eslint-rules/") || isPrimitive(path, primitives))
  return Object.entries(lockedPathsOf(pull.files, lock)).filter(([label]) => pathLock || label === FLAG_LABEL).flatMap(([label, paths]) => {
    const allowed = grantedPaths?.[label]
    const ungranted = Array.isArray(allowed) ? paths.filter((path) => !allowed.some((own) => samePath(own, path))) : []
    const labels = ungranted.length > 0 ? ticketLabels.filter((entry) => entry !== label) : ticketLabels
    const sealed = label === GATE_LABEL ? gateSealHolds(pull, labels) : labels.includes(label)
    if (!sealed) return [{ failure: `lock:${label}`, label, paths: ungranted.length > 0 ? ungranted : paths }]
    const unnamed = label === DESIGN_LABEL && bug ? paths.filter((path) => !names(path) && !(opensLint && CLASS_LINT_PATHS.includes(path))) : []
    return unnamed.length === 0 ? [] : [{ failure: `lock-unnamed:${label}`, label, paths: unnamed }]
  })
}

/**
 * The failed conditions of the merge bar at the exact head; an empty list means the bar holds.
 * `context`: `fixLaunches`, `answeredReviews` (the times of the reviews that a fix launch carried), `wholeDiffRequests` (ISO time of the request, by head sha), `cleanMerges` (shas of empty
 * remerge diffs), `blockers` (open blockedBy numbers), `ticketLabels` (label names of the tracked ticket), `reportHeld`
 * (true while a `needs-owner` report holds a pull request with no open ticket), `lintCheck` (the name of the lint check of the repository,
 * which `lintCheckOf` gives; none means the repository has no lint check and the bar asks for none), `permanentFix` (for the pull request
 * of a Bug ticket: `{ section: "paths" | "none" | "missing", paths, changedOnMain }`), `red` (the verdict of the red test check
 * at the head; where `redApplies` holds, only `"red"` passes) and, for a Dependabot pull request, `updateTypes`. `pull.files` is the list of `git diff --name-only --no-renames` and `pull.commitMessages` the messages of the commits
 * between base and head, both read by the driver.
 */
export const mergeBar = (pull, context = {}) => {
  const failed = []
  if (pull.state !== "OPEN") failed.push("not-open")
  if (pull.draft) failed.push("draft")
  const dependabot = pull.author === "dependabot"
  if (!dependabot && pull.tracks === null) failed.push("untracked")
  if (!SHA.test(pull.headSha)) failed.push("head-unknown")
  if (pull.requiredChecksChange?.head === null) failed.push("required-checks-invalid")
  failed.push(...checkFailures(pull))
  failed.push(...diffFailures(pull, context))
  // The size and file caps decide only before the first review pass, the same rule as the plan. The chromium deletion cap always applies.
  failed.push(...capAfterReview(pullOverCap(pull, context), newestReview(pull) !== null))
  failed.push(...fixFailures(pull, context.permanentFix))
  failed.push(...lockReport(pull, context).map((entry) => entry.failure))
  if (redApplies({ labels: context.ticketLabels, files: pull.files }) && context.red !== "red") failed.push(RED_BAR_FAILURE)
  // A head after a complete blocking round needs the driver's own gate review of the new commits, not a second Pullfrog verdict.
  if (fixedBlockingFindings(pull, context.answeredReviews) !== null) {
    if (gateReviewOf(pull)?.verdict !== "pass") failed.push("gate-review-missing")
    // The gate review reads no guard comment: the lost tests that only the review can judge need a whole-diff approval at this head too.
    if (guardOwesReview(pull) && !wholeDiffApproved(pull, context)) failed.push("whole-diff-review-missing")
  } else {
    const review = newestReview(pull)
    if (review === null || (review.commit !== pull.headSha && carriedApproval(pull) === null) || review.state !== "APPROVED") failed.push("review-not-approved-at-head")
    if (needsWholeDiff(pull, context) && !wholeDiffApproved(pull, context)) failed.push("whole-diff-review-missing")
  }
  if (!pull.threadsComplete) failed.push("threads-incomplete")
  const unresolved = pull.threads.filter((thread) => !thread.resolved).length
  if (unresolved > 0) failed.push(`threads-unresolved:${unresolved}`)
  if (pull.mergeState !== "CLEAN" && !blockedByRemovedCheck(pull)) failed.push(`merge-state:${pull.mergeState}`)
  if ((context.blockers ?? []).length > 0) failed.push(`blocked-by:${context.blockers.join(",")}`)
  if (dependabot) failed.push(...dependabotFailures(context.updateTypes))
  if (pull.labels.includes(OWNER_LABEL) || (context.ticketLabels ?? []).includes(OWNER_LABEL) || context.reportHeld) failed.push("needs-owner")
  if ((context.ticketLabels ?? []).includes(OWNER_WORK_LABEL)) failed.push(OWNER_WORK_LABEL)
  return failed
}

/**
 * The failing checks of a pull request, from the same newest run of each check that the merge bar reads. A check run of
 * GitHub Actions is one job, so its id names the job inside the run of its details URL.
 */
export const failedChecks = (pull) => newestChecks(pull.checks)
  .filter((check) => check.appId !== PULLFROG_APP_ID)
  .map((check) => check.node)
  .filter((node) => node.__typename === "CheckRun" && node.status === "COMPLETED" && !PASSING_CONCLUSIONS.has(node.conclusion))
  .map((node) => ({ name: node.name, conclusion: node.conclusion, jobId: node.databaseId, runId: /\/actions\/runs\/(\d+)/.exec(node.detailsUrl ?? "")?.[1] ?? null }))

/** The newest passing check runs of a pull request, each with the id of its workflow run. A check of another kind has a null run id. */
export const passedChecks = (pull) => newestChecks(pull.checks)
  .filter((check) => check.passed && check.node.__typename === "CheckRun")
  .map((check) => ({ name: check.name, runId: /\/actions\/runs\/(\d+)/.exec(check.node.detailsUrl ?? "")?.[1] ?? null }))

/** True for a check whose result does not change on a rerun at the same head: the driver never reruns it. */
export const isDeterministicCheck = (name) => DETERMINISTIC_CHECKS.has(name)

/**
 * What to do about one failed check, from the names of its failed steps: a rerun for the job setup, the checkout or a gate step, the owner for a barrier,
 * otherwise a fix order. A deterministic check is never a rerun: its failure goes to a fix order.
 */
export const classifyCheckFailure = ({ name, failedSteps }) => {
  if (BARRIER_CHECKS.has(name) &&failedSteps.includes(BARRIER_STEP)) return "needs-owner"
  return failedSteps.some((step) => step === SETUP_STEP || CHECKOUT_STEP.test(step) || GATE_STEPS.has(step)) && !isDeterministicCheck(name) ? "rerun" : "ci-fix"
}

/** True while a job of one workflow run has not completed. GitHub refuses to rerun the failed jobs of such a run. */
export const runInProgress = (pull, runId) => newestChecks(pull.checks).some((check) => check.node.__typename === "CheckRun" && check.node.status !== "COMPLETED" && /\/actions\/runs\/(\d+)/.exec(check.node.detailsUrl ?? "")?.[1] === runId)

/**
 * The names of the failed steps of one job. The read names the job by its id, which stays the same across attempts: `gh run view`
 * lists only the newest attempt, so after a rerun it no longer holds the job of the first attempt.
 * https://docs.github.com/en/rest/actions/workflow-jobs#get-a-job-for-a-workflow-run
 */
export const readFailedSteps = async (repositoryKey, runId, jobId, seams = {}) => {
  const api = bind(seams)
  const job = parseJson("gh api job", await api.run(["api", `repos/${api.slugOf(repositoryKey)}/actions/jobs/${jobId}`]))
  return (job.steps ?? []).filter((step) => step.conclusion === "failure").map((step) => step.name)
}

/** The newest 200 `pullfrog.yml` runs of a repository. One list serves every pull request of the repository. */
export const pullfrogRuns = async (repositoryKey, seams = {}) => {
  const api = bind(seams)
  const args = ["run", "list", "--repo", api.slugOf(repositoryKey), "--workflow", "pullfrog.yml", "--json", "databaseId,displayTitle,status,conclusion,createdAt,updatedAt", "--limit", "200"]
  return parseJson("gh run list", await api.run(args))
}

/** The runs of a `pullfrogRuns` list that name one pull request in their display title. */
export const runsNaming = (runs, prNumber) => {
  const mention = new RegExp(`#${prNumber}(?!\\d)`)
  return runs.filter((run) => mention.test(run.displayTitle))
}

const DAY_MS = 86400000
/** GitHub returns at most 1,000 items for a search-backed list (`gh pr list --search` and `gh run list --created`). */
const GITHUB_SEARCH_LIMIT = 1000
/** Inclusive UTC days in one `gh run list --created` window, sized so peak daily run volume stays well below 1,000. */
const PULLFROG_RUN_WINDOW_DAYS = 3

const isoDate = (ms) => new Date(ms).toISOString().slice(0, 10)
const utcDayStart = (ms) => Date.parse(`${isoDate(ms)}T00:00:00Z`)

/**
 * The Pullfrog cost of the pull requests of a repository that merged since `sinceIso`: their count and the runner minutes of the
 * `pullfrog.yml` runs that name them. A run's minutes are `updatedAt` minus `startedAt`.
 */
export const pullfrogWeek = async (repositoryKey, sinceIso, seams = {}) => {
  const api = bind(seams)
  const slug = api.slugOf(repositoryKey)
  const sinceMs = Date.parse(sinceIso)
  const sinceDate = isoDate(sinceMs)
  const merged = parseJson("gh pr list", await api.run(["pr", "list", "--repo", slug, "--state", "merged", "--search", `merged:>=${sinceDate}`, "--json", "number,createdAt,mergedAt", "--limit", String(GITHUB_SEARCH_LIMIT)], { timeoutMs: PULLFROG_WEEK_TIMEOUT_MS }))
  if (merged.length >= GITHUB_SEARCH_LIMIT) throw new Error(`gh pr list for ${slug} (merged:>=${sinceDate}) reached GitHub's 1,000-result search cap`)
  const pulls = merged.filter((pull) => Date.parse(pull.mergedAt) >= sinceMs)
  if (pulls.length === 0) return { pulls: 0, minutes: 0 }
  const created = pulls.map((pull) => Date.parse(pull.createdAt))
  const toDayMs = utcDayStart(Math.max(...pulls.map((pull) => Date.parse(pull.mergedAt)), sinceMs))
  const fromDayMs = utcDayStart(created.every(Number.isFinite) ? Math.min(...created, toDayMs) : Math.min(...created.filter(Number.isFinite), sinceMs, toDayMs))
  const runsById = new Map()
  for (let startMs = fromDayMs; startMs <= toDayMs; startMs += PULLFROG_RUN_WINDOW_DAYS * DAY_MS) {
    const range = `${isoDate(startMs)}..${isoDate(Math.min(startMs + (PULLFROG_RUN_WINDOW_DAYS - 1) * DAY_MS, toDayMs))}`
    const batch = parseJson("gh run list", await api.run(["run", "list", "--repo", slug, "--workflow", "pullfrog.yml", "--created", range, "--json", "databaseId,createdAt,startedAt,updatedAt,displayTitle", "--limit", String(GITHUB_SEARCH_LIMIT)], { timeoutMs: PULLFROG_WEEK_TIMEOUT_MS }))
    if (batch.length >= GITHUB_SEARCH_LIMIT) throw new Error(`gh run list for ${slug} (${range}) reached GitHub's 1,000-run search cap`)
    for (const run of batch) runsById.set(run.databaseId, run)
  }
  const runs = [...runsById.values()]
  let minutes = 0
  for (const pull of pulls) {
    for (const run of runsNaming(runs, pull.number)) {
      const started = Date.parse(run.startedAt)
      const span = Date.parse(run.updatedAt) - started
      if (Number.isFinite(started) && started > 0 && Number.isFinite(span) && span >= 0) minutes += span / 60000
    }
  }
  return { pulls: pulls.length, minutes }
}

/** The newest deployment of an environment and task whose latest status is `success`, or null. It holds the `payload` that the release workflow wrote. */
export const deployedAt = async (repositoryKey, environment, task, seams = {}) => {
  const api = bind(seams)
  const slug = api.slugOf(repositoryKey)
  const query = `environment=${encodeURIComponent(environment)}&task=${encodeURIComponent(task)}&per_page=100`
  const deployments = parseJson("gh api deployments", await api.run(["api", `repos/${slug}/deployments?${query}`]))
  for (const deployment of [...deployments].sort((first, second) => second.created_at.localeCompare(first.created_at))) {
    const latest = parseJson("gh api deployment statuses", await api.run(["api", `repos/${slug}/deployments/${deployment.id}/statuses?per_page=1`]))[0]
    if (latest?.state === "success") return { id: deployment.id, sha: deployment.sha, createdAt: deployment.created_at, payload: deployment.payload ?? {} }
  }
  return null
}

/** True when `sha` is contained in `ofSha`: the compare status is `ahead` or `identical`. */
export const isAncestor = async (repositoryKey, sha, ofSha, seams = {}) => {
  if (!SHA.test(sha) || !SHA.test(ofSha)) throw new Error("isAncestor needs two full 40-character shas")
  const api = bind(seams)
  const status = (await api.run(["api", `repos/${api.slugOf(repositoryKey)}/compare/${sha}...${ofSha}`, "--jq", ".status"])).trim()
  return status === "ahead" || status === "identical"
}

/**
 * The merge commit of the newest merged pull request that counts for the ticket by the test of `trackedSearch`, or null.
 * GitHub search does not index every pull request, so the 100 recent merged pull requests of a plain list join the search result.
 */
export const trackedMergeSha = async (repositoryKey, ticketNumber, seams = {}) => {
  const api = bind(seams)
  const { search, tracks } = trackedSearch(api.tickets(), ticketNumber)
  const base = ["pr", "list", "--repo", api.slugOf(repositoryKey), "--state", "merged"]
  const fields = ["--json", "number,body,mergedAt,mergeCommit"]
  const [found, recent] = await Promise.all([
    api.run([...base, "--search", search, ...fields, "--limit", "50"]),
    api.run([...base, ...fields, "--limit", "100"]),
  ])
  const pulls = new Map([...parseJson("gh pr list", recent), ...parseJson("gh pr list", found)].map((pull) => [pull.number, pull]))
  const merged = [...pulls.values()].filter((pull) => tracks(pull.body))
  return merged.sort((first, second) => second.mergedAt.localeCompare(first.mergedAt))[0]?.mergeCommit.oid ?? null
}

/**
 * The unmet holds of one blocker: each `deploy-first` label whose newest successful deployment does not contain the blocker's merge.
 * A blocker with no `deploy-first` label has no hold, so it reads nothing.
 */
export const unmetDeployFirst = async (blocker, seams = {}) => {
  if (blocker.repoKey === null || deployFirstHolds(blocker.labels).length === 0) return deployFirstHolds(blocker.labels)
  const mergeSha = await trackedMergeSha(blocker.repoKey, blocker.number, seams)
  const unmet = []
  for (const hold of deployFirstHolds(blocker.labels)) {
    const deployment = mergeSha === null ? null : await deployedAt(blocker.repoKey, hold.environment, hold.task, seams)
    if (deployment === null || !(await isAncestor(blocker.repoKey, mergeSha, deployment.sha, seams))) unmet.push(hold)
  }
  return unmet
}

const nonEmpty = (value, name) => {
  if (typeof value !== "string" || value.trim().length === 0) throw new Error(`${name} must be a non-empty string`)
  return value
}

/** Resolves review threads by id, one mutation with an alias for each. */
export const resolveThreads = async (threadIds, seams = {}) => {
  if (threadIds.length === 0) return
  const api = bind(seams)
  const calls = threadIds.map((id, index) => `t${index}: resolveReviewThread(input: { threadId: ${JSON.stringify(id)} }) { thread { id isResolved } }`)
  const data = await graphql(api, `mutation DriveResolve { ${calls.join(" ")} }`)
  const open = Object.values(data).filter((result) => result.thread.isResolved !== true)
  if (open.length > 0) throw new Error(`resolveReviewThread left ${open.length} thread(s) unresolved`)
}

export const merge = async (repositoryKey, prNumber, headSha, seams = {}) => {
  if (!SHA.test(headSha)) throw new Error("merge needs the full 40-character head sha")
  const api = bind(seams)
  await api.run(["pr", "merge", String(prNumber), "--repo", api.slugOf(repositoryKey), "--squash", "--match-head-commit", headSha])
}

/** The required checks file of a repository at a ref: null when the ref holds none, and `required` is null when its shape is wrong. */
export const readRequiredChecksFile = async (repositoryKey, ref, seams = {}) => {
  const api = bind(seams)
  return readRequiredChecksAt(api.slugOf(repositoryKey), ref, api.run)
}

const protectionPath = (api, repositoryKey, branch) => `repos/${api.slugOf(repositoryKey)}/branches/${nonEmpty(branch, "branch name")}/protection/required_status_checks`

/** The required status checks of the protection of a branch, in the shape of the required checks file. */
export const readProtectionChecks = async (repositoryKey, branch, seams = {}) => {
  const api = bind(seams)
  const { strict, checks } = parseJson("gh api required status checks", await api.run(["api", protectionPath(api, repositoryKey, branch)]))
  return { strict, checks: checks.map((check) => ({ context: check.context, app_id: check.app_id })) }
}

/** Replaces the required status checks of the protection of a branch. GitHub reads the app id -1 as every app. */
export const writeProtectionChecks = async (repositoryKey, branch, { strict, checks }, seams = {}) => {
  const api = bind(seams)
  const body = { strict, checks: checks.map((check) => ({ context: check.context, app_id: check.app_id ?? -1 })) }
  await api.run(["api", protectionPath(api, repositoryKey, branch), "--method", "PATCH", "--input", "-"], { input: JSON.stringify(body) })
}

export const updateBranch = async (repositoryKey, prNumber, seams = {}) => {
  const api = bind(seams)
  await api.run(["pr", "update-branch", String(prNumber), "--repo", api.slugOf(repositoryKey)])
}

export const retarget = async (repositoryKey, prNumber, base, seams = {}) => {
  const api = bind(seams)
  await api.run(["pr", "edit", String(prNumber), "--repo", api.slugOf(repositoryKey), "--base", nonEmpty(base, "base branch")])
}

export const rerunFailed = async (repositoryKey, runId, seams = {}) => {
  const api = bind(seams)
  await api.run(["run", "rerun", String(runId), "--failed", "--repo", api.slugOf(repositoryKey)])
}

/** Posts one comment on a pull request or a ticket; `repositoryKey` is `tickets` for a ticket. */
export const comment = async (repositoryKey, number, body, seams = {}) => {
  const api = bind(seams)
  await api.run(["api", `repos/${api.slugOf(repositoryKey)}/issues/${number}/comments`, "--method", "POST", "--input", "-"], { input: JSON.stringify({ body: nonEmpty(body, "comment body") }) })
}

const EDIT_COMMENT_MUTATION = `mutation DriveEditComment($id: ID!, $body: String!) {
  updateIssueComment(input: { id: $id, body: $body }) { issueComment { id } }
}`

/** Replaces the body of one issue comment, by its node id. The body goes on stdin, because a comment can be long. */
export const editComment = async (id, body, seams = {}) => {
  const api = bind(seams)
  const input = JSON.stringify({ query: EDIT_COMMENT_MUTATION, variables: { id: nonEmpty(id, "comment id"), body: nonEmpty(body, "comment body") } })
  const response = parseJson("gh api graphql", await api.run(["api", "graphql", "--input", "-"], { input }))
  if (response?.errors || response?.data?.updateIssueComment?.issueComment?.id !== id) throw new Error(`updateIssueComment failed: ${JSON.stringify(response?.errors ?? response).slice(0, 500)}`)
}

const listLabels = async (api, repositoryKey) => {
  const labels = parseJson("gh label list", await api.run(["label", "list", "--repo", api.slugOf(repositoryKey), "--limit", "1000", "--json", "name"]))
  return labels.map((label) => label.name)
}

/** Adds and removes labels on a pull request or a ticket; an unknown label is refused before any change. */
export const editLabels = async (repositoryKey, number, { add = [], remove = [] } = {}, seams = {}) => {
  const api = bind(seams)
  const labelProblem = repositoryKey === "tickets" ? priorityLabelProblem(add) : null
  if (labelProblem !== null) throw new Error(labelProblem)
  const wanted = [...new Set([...add, ...remove])]
  if (wanted.length === 0) throw new Error("editLabels needs at least one label to add or remove")
  const available = await listLabels(api, repositoryKey)
  const unknown = wanted.filter((label) => !available.includes(label))
  if (unknown.length > 0) throw new Error(`Unknown label(s): ${unknown.join(", ")}`)
  const command = repositoryKey === "tickets" ? "issue" : "pr"
  await api.run([command, "edit", String(number), "--repo", api.slugOf(repositoryKey), ...add.flatMap((label) => ["--add-label", label]), ...remove.flatMap((label) => ["--remove-label", label])])
}

/** Creates a label in a repository when it has none. The name, the color and the description are the caller's. */
export const ensureLabel = async (repositoryKey, { name, color, description }, seams = {}) => {
  const api = bind(seams)
  if ((await listLabels(api, repositoryKey)).includes(name)) return false
  await api.run(["api", `repos/${api.slugOf(repositoryKey)}/labels`, "--method", "POST", "--input", "-"], { input: JSON.stringify({ name, color, description }) })
  return true
}

/** Closes a pull request with no merge. */
export const closePull = async (repositoryKey, number, seams = {}) => {
  const api = bind(seams)
  await api.run(["api", `repos/${api.slugOf(repositoryKey)}/pulls/${number}`, "--method", "PATCH", "--input", "-"], { input: JSON.stringify({ state: "closed" }) })
}

/** Opens a closed pull request again (REST "Update a pull request", `state: open`: https://docs.github.com/en/rest/pulls/pulls#update-a-pull-request). */
export const reopenPull = async (repositoryKey, number, seams = {}) => {
  const api = bind(seams)
  await api.run(["api", `repos/${api.slugOf(repositoryKey)}/pulls/${number}`, "--method", "PATCH", "--input", "-"], { input: JSON.stringify({ state: "open" }) })
}

/** Deletes a remote branch by its name. */
export const deleteBranch = async (repositoryKey, branch, seams = {}) => {
  const api = bind(seams)
  await api.run(["api", `repos/${api.slugOf(repositoryKey)}/git/refs/heads/${nonEmpty(branch, "branch name")}`, "--method", "DELETE"])
}

const projectItemOf = async (api, number) => {
  const { owner, name } = splitSlug(api.slugOf("tickets"))
  const issue = (await graphql(api, PROJECT_ITEMS_QUERY, { owner, name, number })).repository.issue
  return { contentId: issue.id, itemId: nodes(issue.projectItems).find((item) => item.project.id === api.config.tickets.projectId)?.id ?? null }
}

/** Sets the board Status of one ticket. */
export const setStatus = async (number, status, seams = {}) => {
  const api = bind(seams)
  const { tickets } = api.config
  const option = tickets.statusOptions[status]
  if (option === undefined) throw new Error(`Unknown ticket status ${JSON.stringify(status)}`)
  const { itemId } = await projectItemOf(api, number)
  if (itemId === null) throw new Error(`Ticket ${number} is not on the configured project`)
  await graphql(api, SET_STATUS_MUTATION, { project: tickets.projectId, item: itemId, field: tickets.statusFieldId, option })
}

/** Closes a ticket as completed, then sets its Status to Done. */
export const closeTicket = async (number, seams = {}) => {
  const api = bind(seams)
  await api.run(["issue", "close", String(number), "--repo", api.slugOf("tickets"), "--reason", "completed"])
  await setStatus(number, "Done", seams)
}

/**
 * Creates a ticket, adds its Projects card, sets its Status and writes its blockedBy links. A write after the create that fails never loses the created
 * number: the result lists it in `failed` as `{ write, message }`, and `ensureOnBoard` repeats the board writes later (a created resource that a later step failed
 * stays known, as Terraform keeps it tainted: https://developer.hashicorp.com/terraform/language/provisioners). GitHub CLI prints exactly
 * the created issue URL on stdout after a successful create (pkg/cmd/issue/create/create.go, `fmt.Fprintln(opts.IO.Out, newIssue.URL)`).
 */
export const createTicket = async ({ title, body, labels, milestone = null, status = "Todo", blockedBy = [] }, seams = {}) => {
  const api = bind(seams)
  const { tickets } = api.config
  const ticketRepository = api.slugOf("tickets")
  if (milestone !== null) throw new Error("The driver adapter does not set milestones")
  nonEmpty(title, "Ticket title")
  nonEmpty(body, "Ticket body")
  if (!Array.isArray(labels) || labels.length === 0) throw new Error("Ticket labels must be a non-empty array")
  const labelProblem = priorityLabelProblem(labels)
  if (labelProblem !== null) throw new Error(labelProblem)
  if (status === "Done" || tickets.statusOptions[status] === undefined) throw new Error(`A new ticket cannot start at ${JSON.stringify(status)}`)
  const available = await listLabels(api, "tickets")
  const missing = [...new Set(labels)].filter((label) => !available.includes(label))
  if (missing.length > 0) throw new Error(`Unknown ticket label(s): ${missing.join(", ")}`)
  const blockers = [...new Set(blockedBy.map((reference) => {
    const match = /^#?([1-9]\d*)$/.exec(String(reference).trim())
    if (!match) throw new Error(`Ticket blocker must be #N or N, got ${JSON.stringify(reference)}`)
    return match[1]
  }))]
  for (const blocker of blockers) await api.run(["api", `repos/${ticketRepository}/issues/${blocker}`, "--jq", ".number"])
  const created = (await api.run(["issue", "create", "--repo", ticketRepository, "--title", title, "--body-file", "-", ...[...new Set(labels)].flatMap((label) => ["--label", label])], { input: body })).trim()
  const number = Number(new RegExp(`^https://github\\.com/${ticketRepository}/issues/([1-9]\\d*)$`).exec(created)?.[1])
  if (!Number.isInteger(number)) throw new Error(`gh issue create printed no issue URL for ${ticketRepository}`)
  // The issue exists from here on. A failed write below never loses its number: the result names each failed write, and the caller keeps the number.
  const failed = []
  const attempt = async (write, step) => {
    try {
      await step()
    } catch (error) {
      failed.push({ write, message: error.message })
    }
  }
  await attempt("board", () => addToBoard(api, number))
  if (failed.length === 0) await attempt("status", () => setStatus(number, status, seams))
  if (blockers.length > 0) await attempt("blockedBy", () => api.run(["issue", "edit", String(number), "--repo", ticketRepository, "--add-blocked-by", blockers.join(",")]))
  return { number, url: created, title, milestone: null, status, failed }
}

const addToBoard = async (api, number) => {
  const { contentId } = await projectItemOf(api, number)
  await graphql(api, ADD_ITEM_MUTATION, { project: api.config.tickets.projectId, content: contentId })
}

/**
 * Puts a ticket on the project and sets its Status. A repeat is safe: `addProjectV2ItemById` returns the existing item for an item that is already there
 * (https://docs.github.com/en/issues/planning-and-tracking-with-projects/automating-your-project/using-the-api-to-manage-projects).
 */
export const ensureOnBoard = async (number, status, seams = {}) => {
  const api = bind(seams)
  await addToBoard(api, number)
  await setStatus(number, status, seams)
}

const SENTRY_ORGANIZATION = "orbit-ai-habit-tracker"
const SENTRY_REPO = { "orbit-api": "api", "orbit-web": "ui", "orbit-mobile": "ui" }
const SENTRY_TITLE_LIMIT = 120
const REVIEWER_SECRET = "CLAUDE_CODE_OAUTH_TOKEN"

/** All pages of the unresolved Sentry issues of the organization: a page names the next one in its `Link` header with `results="true"`. */
export const sentryIssues = async (fetchJson, token) => {
  const issues = []
  for (let url = `https://sentry.io/api/0/organizations/${SENTRY_ORGANIZATION}/issues/?query=is:unresolved`; url !== null;) {
    const page = await fetchJson(url, { headers: { Authorization: `Bearer ${token}` } })
    issues.push(...page.body)
    url = /<([^>]+)>; rel="next"; results="true"/.exec(page.link ?? "")?.[1] ?? null
  }
  return issues
}

/** The latest event of a Sentry issue, or null when the answer is no event with tags (an empty object or a list). A failed read throws. */
export const sentryLatestEvent = async (fetchJson, token, issue) => {
  const { body } = await fetchJson(`https://sentry.io/api/0/organizations/${SENTRY_ORGANIZATION}/issues/${issue.id}/events/latest/`, { headers: { Authorization: `Bearer ${token}` } })
  return body !== null && typeof body === "object" && !Array.isArray(body) && Array.isArray(body.tags) && body.tags.length > 0 ? body : null
}

/** Where each Sentry project ships: the repository, the production deployment task, and the Sentry release name that the deployment gives. Each name was read from the releases of the project on 2026-12-11. */
const SENTRY_RELEASES = {
  "orbit-api": { repoKey: "api", task: "deploy", name: ({ sha }) => `Orbit.Api@${sha}` },
  "orbit-web": { repoKey: "ui", task: "deploy", name: ({ sha }) => sha },
  "orbit-mobile": { repoKey: "ui", task: "android-release", name: ({ payload }) => `org.useorbit.app@${payload.app_version}+${payload.android_version_code}` },
}

/**
 * The fix of a ticket in a Sentry project. `merged` is true when a merged pull request tracks the ticket. `release` is the Sentry release name of the production deployment that carries that merge, or null while no production deployment carries it.
 * A ticket that closed with no merged pull request (a duplicate or a not-planned close) has no fix, and a project with no repository has none.
 */
export const sentryFixRelease = async (projectSlug, ticketNumber, seams = {}) => {
  const target = SENTRY_RELEASES[projectSlug]
  if (target === undefined) return { merged: false, release: null }
  const mergeSha = await trackedMergeSha(target.repoKey, ticketNumber, seams)
  if (mergeSha === null) return { merged: false, release: null }
  const deployment = await deployedAt(target.repoKey, "production", target.task, seams)
  return { merged: true, release: deployment !== null && (await isAncestor(target.repoKey, mergeSha, deployment.sha, seams)) ? target.name(deployment) : null }
}

/** Resolves a Sentry issue in a release: an event of an older release is no regression, and an event of a newer one reopens the issue. https://docs.sentry.io/api/events/update-an-issue/ */
export const sentryResolve = async (fetchJson, token, issue, release) => {
  await fetchJson(`https://sentry.io/api/0/organizations/${SENTRY_ORGANIZATION}/issues/${issue.id}/`, { method: "PUT", headers: { Authorization: `Bearer ${token}`, "Content-Type": "application/json" }, body: JSON.stringify({ status: "resolved", statusDetails: { inRelease: release } }) })
}

/** True when `text` holds `needle` and the next character does not continue a word or a number (an alert url ends in its number). */
export const holds = (text, needle) => new RegExp(`${escapeRegex(needle)}(?![A-Za-z0-9])`).test(text)

/** True when `text` names the Sentry short id as a whole word: `ORBIT-API-1A` is not named by `ORBIT-API-1AB`. */
const namesShortId = (text, shortId) => new RegExp(`(?<![A-Za-z0-9])${escapeRegex(shortId)}(?![A-Za-z0-9])`).test(text)

/** The `Bug` ticket for a Sentry issue, or null for a project with no repository. A ticket holds the issue when it names the short id, the permalink or the `/issues/<id>/` path. A regressed issue also carries `regressedAt`, the time of its last event. The body ends with the `## Event` section when the latest event of the issue is given. */
export const sentryCandidate = (issue, event = null) => {
  const repoKey = SENTRY_REPO[issue.project?.slug]
  if (!repoKey) return null
  const suffix = ` (Sentry ${issue.shortId})`
  const title = maskPrivate(issue.title)
  return {
    repoKey,
    title: `${title.slice(0, SENTRY_TITLE_LIMIT - suffix.length)}${suffix}`,
    body: `${title}\n\n${issue.permalink}\n\nProject: ${issue.project.slug}${event === null ? "" : `\n\n${sentryEventSection(issue, event)}`}`,
    issue,
    held: (text) => namesShortId(text, issue.shortId) || holds(text, issue.permalink) || holds(text, `/issues/${issue.id}/`),
    label: issue.permalink,
    finding: `sentry ${issue.shortId}`,
    ...(issue.substatus === "regressed" ? { regressedAt: Date.parse(issue.lastSeen) } : {}),
  }
}

/** Sets the reviewer secret of each repository from the token on stdin of `gh`. It prints each result and never the token. Returns the exit code. */
export const setReviewerToken = async ({ token, slugs, runGh, out }) => {
  let failures = 0
  for (const slug of slugs) {
    const result = await runGh(["secret", "set", REVIEWER_SECRET, "--repo", slug], token)
    const done = result.status === 0 && !result.error
    if (!done) failures += 1
    out(`${slug}: ${done ? "set" : `failed, exit ${result.status ?? "none"}`}`)
  }
  return failures === 0 ? 0 : 3
}
