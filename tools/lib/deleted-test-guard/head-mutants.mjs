/** The head run of the guard: each mutant that a lost test killed on the base commit must be killed on the head commit. */

import { copyFileSync } from "node:fs"
import { join } from "node:path"
import { judgeMutants, mutantKey, reportKey } from "./compare.mjs"
import { mapLine, toRanges } from "./diff.mjs"
import { readMutants, runStryker } from "./stryker.mjs"

/**
 * Runs the base mutants (`killed`) against the head tests, in the head checkout. `changed` is `Map<base path, diff entry>`.
 * `lostTests` holds the lost test files of the group. A mutant that no test killed (a timeout) belongs to all of them.
 * Returns `{ survived, review, changed }`.
 *
 * One run with `--force` on the head lines of every base kill that has a head place. Without `--force`, the Stryker differ reuses a base result.
 * It reuses a `Killed` result when no head test covers the lines, and it sees no edit outside the range of a test (a `beforeEach`, a helper).
 * The report also holds the base mutants outside the `mutate` ranges, which Stryker copies from the base report and does not run.
 * So a head verdict comes only from a mutant inside those ranges. A run that fails puts the tests of its mutants in `review` with the failure.
 */
export const headMutants = async ({ checkout, workspace, project, killed, changed, lostTests, headTests, baseIncrementalFile, workDirectory, name, timeoutMs, run: stryker = runStryker }) => {
  const live = killed.filter((mutant) => changed.get(mutant.file)?.newPath !== null)
  const owners = (mutant) => mutant.tests.length > 0 ? mutant.tests : lostTests
  const placeOf = (mutant) => {
    const entry = changed.get(mutant.file)
    const lines = Array.from({ length: mutant.end - mutant.start + 1 }, (_, index) => mapLine(entry?.hunks ?? [], mutant.start + index))
    return lines.includes(null) ? null : { file: entry?.newPath ?? mutant.file, start: lines[0], end: lines.at(-1) }
  }
  const placed = live.filter((mutant) => placeOf(mutant) !== null)
  const headByKey = new Map()
  const failed = []
  let judgeable = live
  if (headTests.length === 0) {
    // No head test runs the sources: no test can kill a mutant.
    for (const mutant of placed) headByKey.set(mutantKey({ ...mutant, ...placeOf(mutant) }), { status: "NoCoverage" })
  } else if (placed.length > 0) {
    const lines = new Map()
    for (const mutant of placed) {
      const place = placeOf(mutant)
      lines.set(place.file, [...(lines.get(place.file) ?? []), ...Array.from({ length: place.end - place.start + 1 }, (_, index) => place.start + index)])
    }
    const mutate = new Map([...lines].map(([file, list]) => [file, toRanges(list)]))
    const incrementalFile = join(workDirectory, `${name}-incremental.json`)
    copyFileSync(baseIncrementalFile, incrementalFile)
    const run = await stryker({ checkout, workspace, project, tests: headTests, mutate, workDirectory, name, incrementalFile, force: true, timeoutMs })
    if (run.report === null) {
      // No head result: the lost tests that killed these mutants go to review.
      judgeable = live.filter((mutant) => !placed.includes(mutant))
      failed.push(...[...new Set(placed.flatMap(owners))].map((test) => ({ test, reason: `the head mutant run failed: ${run.output}` })))
    } else {
      const ran = ({ file, location }) => mutate.get(file)?.some(({ start, end }) => location.start.line >= start && location.end.line <= end)
      for (const mutant of readMutants(run.report).mutants.filter(ran)) headByKey.set(reportKey(mutant), mutant)
    }
  }
  const judged = judgeMutants({ killed: judgeable, placeOf, headByKey })
  return {
    survived: judged.survived.map((entry) => ({ ...entry, tests: entry.tests.length > 0 ? entry.tests : lostTests })),
    review: [...failed, ...judged.review.flatMap(({ mutant, place, reason }) => owners(mutant).map((test) => ({ test, file: place.file, start: place.start, end: place.end, reason })))],
    changed: judged.changed.flatMap((mutant) => owners(mutant).map((test) => ({ test, file: mutant.file, start: mutant.start, end: mutant.end }))),
  }
}
