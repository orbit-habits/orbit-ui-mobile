/** The head run of the guard: each mutant that a lost test killed on the base commit must be killed on the head commit. */

import { copyFileSync } from "node:fs"
import { join } from "node:path"
import { judgeMutants, mutantKey, reportKey } from "./compare.mjs"
import { mapLine, toRanges } from "./diff.mjs"
import { readMutants, runStryker } from "./stryker.mjs"

/**
 * Runs the base mutants (`killed`) against the head tests, in the head checkout. `changed` is `Map<base path, diff entry>`.
 * `kept` holds the lost test files that stay on the head commit, `lostTests` the lost test files of the group. A mutant that no test killed
 * (a timeout) belongs to all of them. Returns `{ survived, review, changed }`.
 *
 * Two runs, because the Stryker differ reuses a killed mutant while one of its killing tests is unchanged, and it sees no edit outside the
 * range of a test (a `beforeEach`, a top-level `vi.mock`, a shared variable, a helper):
 * - A mutant that a kept lost test file killed runs with `--force`. This includes each mutant whose killing test imports or loads a changed helper.
 * - The other mutants run with `--incremental` and the base report. A deleted killing test makes the differ run its mutants again.
 */
export const headMutants = async ({ checkout, workspace, project, killed, changed, kept, lostTests, headTests, baseIncrementalFile, workDirectory, name, timeoutMs }) => {
  const live = killed.filter((mutant) => changed.get(mutant.file)?.newPath !== null)
  const owners = (mutant) => mutant.tests.length > 0 ? mutant.tests : lostTests
  const placeOf = (mutant) => {
    const entry = changed.get(mutant.file)
    const lines = Array.from({ length: mutant.end - mutant.start + 1 }, (_, index) => mapLine(entry?.hunks ?? [], mutant.start + index))
    return lines.includes(null) ? null : { file: entry?.newPath ?? mutant.file, start: lines[0], end: lines.at(-1) }
  }
  const headByKey = new Map()
  if (headTests.length === 0) {
    // No head test runs the sources: no test can kill a mutant.
    for (const mutant of live) {
      const place = placeOf(mutant)
      if (place !== null) headByKey.set(mutantKey({ ...mutant, ...place }), { status: "NoCoverage" })
    }
  } else {
    const forced = live.filter((mutant) => mutant.tests.some((test) => kept.has(test)))
    const incrementalFile = join(workDirectory, `${name}-incremental.json`)
    copyFileSync(baseIncrementalFile, incrementalFile)
    for (const [suffix, mutants, force] of [["forced", forced, true], ["incremental", live.filter((mutant) => !forced.includes(mutant)), false]]) {
      const lines = new Map()
      for (const mutant of mutants) {
        const place = placeOf(mutant)
        if (place !== null) lines.set(place.file, [...(lines.get(place.file) ?? []), ...Array.from({ length: place.end - place.start + 1 }, (_, index) => place.start + index)])
      }
      if (lines.size === 0) continue
      const mutate = new Map([...lines].map(([file, list]) => [file, toRanges(list)]))
      const run = await runStryker({ checkout, workspace, project, tests: headTests, mutate, workDirectory, name: `${name}-${suffix}`, incrementalFile, force, timeoutMs })
      if (run.report === null) return { survived: [], changed: [], review: [...new Set(mutants.flatMap(owners))].map((test) => ({ test, reason: `the head mutant run failed: ${run.output}` })) }
      for (const mutant of readMutants(run.report).mutants) headByKey.set(reportKey(mutant), mutant)
    }
  }
  const judged = judgeMutants({ killed: live, placeOf, headByKey })
  return {
    survived: judged.survived.map((entry) => ({ ...entry, tests: entry.tests.length > 0 ? entry.tests : lostTests })),
    review: judged.review.flatMap(({ mutant, place, reason }) => owners(mutant).map((test) => ({ test, file: place.file, start: place.start, end: place.end, reason }))),
    changed: judged.changed.flatMap((mutant) => owners(mutant).map((test) => ({ test, file: mutant.file, start: mutant.start, end: mutant.end }))),
  }
}
