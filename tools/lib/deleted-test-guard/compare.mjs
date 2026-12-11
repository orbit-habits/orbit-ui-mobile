/** Compares the mutants that the lost tests killed on the base commit with the same mutants on the head commit. */

export const TIMEOUT_ON_HEAD = "timeout on head"

/** The identity of a mutant across two runs: its file, its place, its mutator and its replacement. The Stryker differ uses the same fields. */
export const mutantKey = ({ file, start, end, startColumn, endColumn, mutator, replacement }) =>
  `${file}|${start}:${startColumn}-${end}:${endColumn}|${mutator}|${replacement ?? ""}`

/** The key of a mutant of a Stryker report (a mutant that `readMutants` returns). */
export const reportKey = (mutant) => mutantKey({
  file: mutant.file, start: mutant.location.start.line, end: mutant.location.end.line, startColumn: mutant.location.start.column, endColumn: mutant.location.end.column,
  mutator: mutant.mutatorName, replacement: mutant.replacement,
})

/**
 * Judges each mutant that a lost test killed on the base commit.
 * - `killed`: the base mutants (`baseMutants` of `stryker.mjs`).
 * - `placeOf(mutant)`: the head place `{ file, start, end }` of a base mutant, or null when the pull request changed one of its lines.
 * - `headByKey`: Map from `mutantKey` to the head mutant of a Stryker report.
 * - `retried`: true after the second head run of the timed out mutants.
 * Returns `{ passed, survived, review, changed, retry }`. A mutant that survives or has no coverage on head is `survived`.
 * A mutant that times out on both runs passes. A mutant killed on base that times out on head is in `retry` until `retried`, then in `review`.
 * The rest goes to `review` with a reason, or to `changed`.
 */
export const judgeMutants = ({ killed, placeOf, headByKey, retried = false }) => {
  const result = { passed: [], survived: [], review: [], changed: [], retry: [] }
  for (const base of killed) {
    const place = placeOf(base)
    if (place === null) { result.changed.push(base); continue }
    const head = headByKey.get(mutantKey({ ...base, ...place }))
    const status = head?.status
    if (status === "Killed" || (status === "Timeout" && base.status === "Timeout")) result.passed.push(base)
    else if (status === "Timeout" && !retried) result.retry.push({ mutant: base, place })
    else if (status === "Timeout") result.review.push({ mutant: base, place, reason: TIMEOUT_ON_HEAD })
    else if (status === "Survived" || status === "NoCoverage") result.survived.push({ file: place.file, line: place.start, mutator: base.mutator, replacement: base.replacement, tests: base.tests })
    else result.review.push({ mutant: base, place, reason: head === undefined ? "no head mutant for the base mutant" : `the mutant is ${status} on the head commit` })
  }
  return result
}
