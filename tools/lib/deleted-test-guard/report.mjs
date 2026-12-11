/** The text output of the guard: the summary for the job page and the comment that asks the AI review. */

const MAX_DETAILS = 3
const place = ({ file, start, end }) => (start === end ? `${file}:${start}` : `${file}:${start}-${end}`)
const clip = (text, size) => String(text).replace(/\s+/g, " ").trim().slice(0, size)
const tests = (list) => list.map((test) => `\`${test}\``).join(", ")

/** The review items grouped by lost test file and reason: `{ test, reason, count, places }`. */
export const groupReview = (review) => {
  const groups = new Map()
  for (const item of review) {
    const key = `${item.test}\n${item.reason}`
    const group = groups.get(key) ?? { test: item.test, reason: item.reason, count: 0, places: [] }
    group.count++
    if (item.file !== undefined && group.places.length < MAX_DETAILS) group.places.push(place(item))
    groups.set(key, group)
  }
  return [...groups.values()]
}

/** The verdict: `fail` when a lost test of code that stays is proven, `review` when only the AI review can judge, else `pass`. */
export const verdictOf = (result) => (result.lost.length > 0 || result.survived.length > 0 ? "fail" : result.review.length > 0 ? "review" : "pass")

/** The Markdown summary of a result: `survived`, `lost` and `review`, each with its file and line. */
export const renderSummary = (result) => {
  const lines = ["## Deleted test guard", "", `Verdict: **${verdictOf(result)}**.`, ""]
  if (result.survived.length > 0) {
    lines.push("### Mutants that a lost test killed and the head does not kill", "")
    for (const item of result.survived) lines.push(`- \`${item.file}:${item.line}\`: ${item.mutator} with \`${String(item.replacement).replace(/\s+/g, " ").trim().slice(0, 120)}\`. Lost test: ${tests(item.tests)}.`)
    lines.push("")
  }
  if (result.lost.length > 0) {
    lines.push("### Lines that a lost test covered and no head test covers", "")
    for (const item of result.lost) lines.push(`- \`${place(item)}\`. Lost test: ${tests([item.test])}.`)
    lines.push("")
  }
  if (result.review.length > 0) {
    lines.push("### For the AI review", "")
    for (const item of groupReview(result.review)) lines.push(`- \`${item.test}\`: ${clip(item.reason, 240)}${item.count > 1 ? ` (${item.count} items)` : ""}${item.places.length > 0 ? `. Lines: ${item.places.map((text) => `\`${text}\``).join(", ")}` : ""}.`)
    lines.push("")
  }
  if (result.lost.length === 0 && result.survived.length === 0 && result.review.length === 0) lines.push("Each lost test is dead with its code or ported, or the pull request loses no test.", "")
  return lines.join("\n")
}

/** The marker line of the comment. The sha is the head of the pull request, never the merge commit. */
export const guardMarker = (sha) => `<!-- deleted-test-guard:${sha} -->`

/** The comment that asks the review. It is empty when no item needs the review. */
export const renderComment = (result, sha) => {
  if (result.review.length === 0) return ""
  return `${guardMarker(sha)}\n${renderSummary(result)}\nConfirm that each item of the list "For the AI review" is dead with its code, or that a test of the same behavior replaces it. Approve the head only when every item holds.\n`
}
