import { mkdirSync, writeFileSync } from "node:fs"
import { join } from "node:path"

import { ACCOUNT_COLUMNS, accountTablePath, parseAccountTable, parseBrt, readAccountTable } from "../lib/accounts.mjs"
import { root, same } from "./_harness.mjs"

const HOME = "/Users/owner"
const HEADER = `| ${ACCOUNT_COLUMNS.join(" | ")} |\n|${ACCOUNT_COLUMNS.map(() => "---").join("|")}|`
const row = (overrides = {}) => {
  const base = { Name: "main", Account: "owner@example.test", Runner: "claude", Home: "`~/.claude`", Workers: "3", Pace: "0.90", Model: "", From: "", Until: "", Reviewer: "" }
  const cells = { ...base, ...overrides }
  return `| ${ACCOUNT_COLUMNS.map((column) => cells[column]).join(" | ")} |`
}
const note = (...rows) => `# Current setup\n\n## Driver accounts\n\n${HEADER}\n${rows.join("\n")}\n\n## Machines\n\n| Role | Machine |\n|---|---|\n| Main | Mac |\n`
const parse = (...rows) => parseAccountTable(note(...rows), { home: HOME })
const reasonOf = (result) => result.errors.map((error) => `${error.name}: ${error.reason}`)

const TEN = [
  row({ Name: "main", Reviewer: "yes" }),
  row({ Name: "extra", Account: "extra@example.test", Home: "~/.claude-extra", Workers: "3", Pace: "off", Until: "2026-12-04 00:00" }),
  row({ Name: "third", Account: "third@example.test", Home: "~/.claude-third", Workers: "2", Pace: "0.50", From: "2026-12-03 09:30" }),
  row({ Name: "agy", Account: "owner@example.test", Runner: "gemini", Home: "~/.gemini", Workers: "4", Pace: "0.85", Model: "gemini-3-pro" }),
  row({ Name: "agy-b", Account: "a@example.test", Runner: "gemini", Home: "~/.gemini", Workers: "1", Pace: "0.01", Model: "gemini-3-flash" }),
  row({ Name: "agy-c", Account: "b@example.test", Runner: "gemini", Home: "~/.gemini", Workers: "0", Pace: "1.00" }),
  row({ Name: "c4", Account: "c4@example.test", Home: "~/.claude-c4", Workers: "5", Pace: "0.7" }),
  row({ Name: "c5", Account: "c5@example.test", Home: "~/.claude-c5", Workers: "1", Pace: "off", From: "2026-11-29 00:00", Until: "2026-11-30 23:59" }),
  row({ Name: "c6", Account: "c6@example.test", Home: "/opt/claude-c6", Workers: "10", Pace: "0.95", Model: "claude-opus-5-5" }),
  row({ Name: "c7", Account: "c7@example.test", Home: "`~/.claude-c7`", Workers: "2", Pace: "0.20" }),
]

const goodCases = () => {
  const good = parse(...TEN)
  same("lib/accounts.mjs: a 10-row table of mixed runners, caps, paces and windows gives 10 records and no error", [good.status, good.rows.length, good.errors], ["ok", 10, []])
  same("lib/accounts.mjs: a record holds the ten fields, with the home expanded, the pace a number or off and the model null when empty", good.rows[3], { name: "agy", account: "owner@example.test", runner: "gemini", home: "/Users/owner/.gemini", workers: 4, pace: 0.85, model: "gemini-3-pro", from: null, until: null, reviewer: false })
  same("lib/accounts.mjs: the rows keep the table order, off stays off, the reviewer is the one yes and Workers 0 stays a record", [good.rows.map((r) => r.name).join(","), good.rows[1].pace, good.rows.filter((r) => r.reviewer).map((r) => r.name), good.rows[5].workers, good.rows[0].model], ["main,extra,third,agy,agy-b,agy-c,c4,c5,c6,c7", "off", ["main"], 0, null])
  same("lib/accounts.mjs: From and Until are epoch milliseconds read as BRT (UTC-03:00)", [good.rows[2].from, good.rows[1].until, good.rows[0].from], [Date.UTC(2026, 11, 3, 12, 30), Date.UTC(2026, 11, 4, 3, 0), null])
  same("lib/accounts.mjs: the table ends at the next heading, so a later table adds no row", parse(row()).rows.map((r) => r.name), ["main"])
  same("lib/accounts.mjs: the header may be written in any case, and Reviewer no is no reviewer", parseAccountTable(note(row({ Reviewer: "no" })).replace("| Name |", "| name |"), { home: HOME }).rows.map((r) => r.reviewer), [false])
}

const refusedCases = () => {
  const refused = (name, ...rows) => {
    const result = parse(...rows)
    same(`lib/accounts.mjs: ${name} refuses that row and keeps the good row`, [result.rows.map((r) => r.name), result.errors.map((e) => e.name)], [["good"], ["bad"]])
    return result
  }
  const good = row({ Name: "good" })
  const bad = (overrides) => row({ Name: "bad", ...overrides })
  const dup = parse(row({ Name: "same" }), row({ Name: "same", Home: "~/.claude-two" }), good)
  same("lib/accounts.mjs: a duplicate name refuses both rows with one error each and keeps the others", [dup.rows.map((r) => r.name), dup.errors.map((e) => e.name), /more than one row/.test(dup.errors[0].reason)], [["good"], ["same", "same"], true])
  same("lib/accounts.mjs: an error names its line of the note", dup.errors.map((e) => e.line), [7, 8])
  refused("a pace of 0", good, bad({ Pace: "0" }))
  const high = refused("a pace of 1.5", good, bad({ Pace: "1.5" }))
  same("lib/accounts.mjs: the pace error names the cell", /Pace "1.5"/.test(high.errors[0].reason), true)
  refused("the pace on, which is 0.90 in the table", good, bad({ Pace: "on" }))
  refused("a pace of 0.001", good, bad({ Pace: "0.001" }))
  refused("Workers -1", good, bad({ Workers: "-1" }))
  refused("Workers 1.5", good, bad({ Workers: "1.5" }))
  refused("an empty Workers", good, bad({ Workers: "" }))
  refused("an unknown runner", good, bad({ Runner: "grok" }))
  const camel = parse(good, row({ Name: "Bad_Name" }))
  same("lib/accounts.mjs: a name that is not kebab-case refuses that row and keeps the good row", [camel.rows.map((r) => r.name), camel.errors.map((e) => e.name)], [["good"], ["Bad_Name"]])
  refused("an empty account", good, bad({ Account: "" }))
  refused("a From after Until", good, bad({ From: "2026-12-05 00:00", Until: "2026-12-04 00:00" }))
  refused("a bad window text", good, bad({ From: "2026-12-04" }))
  refused("a window on a day that is not in the calendar", good, bad({ Until: "2026-02-30 10:00" }))
  refused("a gemini row whose home is not ~/.gemini", good, bad({ Runner: "gemini", Home: "~/.gemini-two", Model: "m" }))
  refused("a gemini row that has Workers and no model", good, bad({ Runner: "gemini", Home: "~/.gemini" }))
  refused("a Reviewer that is not yes", good, bad({ Reviewer: "maybe" }))
  refused("a row with a missing cell", good, "| bad | a@example.test | claude |")
  const two = parse(row({ Name: "a", Reviewer: "yes" }), row({ Name: "b", Reviewer: "yes" }), good)
  same("lib/accounts.mjs: two Reviewer yes rows refuse both and keep the row that is no reviewer", [two.rows.map((r) => r.name), two.errors.map((e) => e.name)], [["good"], ["a", "b"]])
  const badReviewer = parse(row({ Name: "main", Reviewer: "yes", Pace: "1.5" }), row({ Name: "extra", Reviewer: "yes" }))
  same("lib/accounts.mjs: a reviewer row that breaks another rule still counts, so the second reviewer row is refused too", [badReviewer.rows.map((r) => r.reviewer), badReviewer.errors.map((e) => e.name)], [[], ["main", "extra"]])
  const nameThenReviewer = parse(row({ Name: "same", Reviewer: "yes" }), row({ Name: "same", Home: "~/.claude-two" }), row({ Name: "other", Reviewer: "yes" }))
  same("lib/accounts.mjs: rows that the name rule refuses still count as reviewers, so no other row becomes the reviewer", [nameThenReviewer.rows.map((r) => r.name), nameThenReviewer.errors.map((e) => e.name)], [[], ["same", "same", "other"]])
  const badThenGood = parse(row({ Name: "same", Pace: "1.5" }), row({ Name: "same", Home: "~/.claude-two" }))
  same("lib/accounts.mjs: a name that a refused row shares refuses the good row too", [badThenGood.rows.map((r) => r.name), badThenGood.errors.map((e) => e.name), /more than one row/.test(badThenGood.errors[1].reason)], [[], ["same", "same"], true])
  same("lib/accounts.mjs: a row with a missing cell claims no name, so a good row of that name stays", parse("| same | a@example.test | claude |", row({ Name: "same" })).rows.map((r) => r.name), ["same"])
  same("lib/accounts.mjs: a gemini row with Workers 0 and no model is fine, and ~/.gemini may be written in full", parse(row({ Name: "agy", Runner: "gemini", Home: "/Users/owner/.gemini", Workers: "0" })).rows.map((r) => r.home), ["/Users/owner/.gemini"])
  same("lib/accounts.mjs: every refusal carries a reason", reasonOf(parse(bad({ Pace: "0" }))).every((text) => text.length > "bad: ".length), true)
}

const tableCases = () => {
  const noSection = parseAccountTable("# Current setup\n\n## Machines\n\n| Role | Machine |\n|---|---|\n", { home: HOME })
  same("lib/accounts.mjs: a note with no section is missing, with no row and one error", [noSection.status, noSection.rows, noSection.errors.length], ["missing", [], 1])
  const noTable = parseAccountTable("## Driver accounts\n\nNothing yet.\n\n## Machines\n", { home: HOME })
  same("lib/accounts.mjs: a section with no table is missing", [noTable.status, noTable.errors.length], ["missing", 1])
  const wrongHeader = parseAccountTable(note(row()).replace("| Workers |", "| Cap |"), { home: HOME })
  same("lib/accounts.mjs: a header that is not the ten columns in order is unreadable and gives no row", [wrongHeader.status, wrongHeader.rows, wrongHeader.errors.length], ["unreadable", [], 1])
  const missingFile = readAccountTable({ file: join(root, "accounts", "none.md"), home: HOME })
  same("lib/accounts.mjs: a missing file is missing, with the cause in the error", [missingFile.status, missingFile.rows, /ENOENT/.test(missingFile.errors[0].reason)], ["missing", [], true])
  mkdirSync(join(root, "accounts"), { recursive: true })
  const file = join(root, "accounts", "Current setup.md")
  writeFileSync(file, note(...TEN))
  const fromFile = readAccountTable({ file, home: HOME })
  same("lib/accounts.mjs: readAccountTable reads the file with the same rows", [fromFile.status, fromFile.rows.length], ["ok", 10])
  same("lib/accounts.mjs: the note lives in the brain vault under the owner's home", accountTablePath(HOME), "/Users/owner/Developer/brain/2 Areas/Current setup.md")
}

const brtCases = () => {
  same("lib/accounts.mjs: parseBrt reads the minute as UTC-03:00", [parseBrt("2026-12-04 00:00"), parseBrt("2026-12-04 21:30")], [Date.UTC(2026, 11, 4, 3, 0), Date.UTC(2026, 11, 5, 0, 30)])
  same("lib/accounts.mjs: parseBrt refuses a text that is no minute of the calendar", ["2026-13-01 00:00", "2026-12-04 24:00", "2026-12-04 10:60", "2026-12-04T10:00", "", "2026-02-29 10:00"].map(parseBrt), [null, null, null, null, null, null])
  same("lib/accounts.mjs: parseBrt accepts 29 February of a leap year", parseBrt("2028-02-29 12:00"), Date.UTC(2028, 1, 29, 15, 0))
}

export const cases = () => {
  goodCases()
  refusedCases()
  tableCases()
  brtCases()
}
