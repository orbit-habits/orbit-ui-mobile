/** Reads the `lcov.info` text of a V8 coverage run. */

import { isAbsolute, resolve } from "node:path"

/**
 * `Map<absolute file, Map<line, hits>>`. The hits of a line are the sum of its statement and function hits, so one more call of a function
 * adds a hit to a line that the module load also ran. A relative `SF:` path is relative to `root`. The line of a function that ran counts as a
 * covered line: V8 reports the body lines only, and a mutant can replace the body from the line of the signature.
 */
export const parseLcov = (text, root) => {
  const files = new Map()
  let lines = null
  let functionLines = null
  for (const row of text.split("\n")) {
    if (row.startsWith("SF:")) {
      const path = row.slice(3).trim()
      lines = new Map()
      functionLines = new Map()
      files.set(isAbsolute(path) ? path : resolve(root, path), lines)
    } else if (row.startsWith("DA:") && lines !== null) {
      const [line, hits] = row.slice(3).split(",").map(Number)
      lines.set(line, (lines.get(line) ?? 0) + hits)
    } else if (row.startsWith("FN:") && functionLines !== null) {
      const comma = row.indexOf(",")
      functionLines.set(row.slice(comma + 1), Number(row.slice(3, comma)))
    } else if (row.startsWith("FNDA:") && lines !== null) {
      const comma = row.indexOf(",")
      const line = functionLines.get(row.slice(comma + 1))
      if (line !== undefined) lines.set(line, (lines.get(line) ?? 0) + Number(row.slice(5, comma)))
    } else if (row === "end_of_record") lines = null
  }
  return files
}

/**
 * The hits of one file, with 0 on each line that the test cases did not run. `idle` holds the hits of a run that loads the same modules
 * and runs no case: a line with no more hits than in that run proves nothing about a case.
 */
export const hitsOfCases = (lines, idle = new Map()) => new Map([...lines].map(([line, hits]) => [line, hits > (idle.get(line) ?? 0) ? hits : 0]))

/** The lines of one file with at least one hit. */
export const coveredLines = (lines) => [...lines].filter(([, hits]) => hits > 0).map(([line]) => line)

/**
 * The covered lines of a file plus the lines after them that hold no code (a closing bracket, a blank line, a comment), up to the
 * next line that holds code. A mutant can span a whole block, so the Stryker range must reach its closing line.
 */
export const mutationScope = (lines, lineCount) => {
  const scope = new Set(coveredLines(lines))
  for (const line of coveredLines(lines)) for (let next = line + 1; next <= lineCount && !lines.has(next); next++) scope.add(next)
  return [...scope].sort((first, second) => first - second)
}
