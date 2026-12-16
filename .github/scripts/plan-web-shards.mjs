#!/usr/bin/env node

import { readFileSync } from 'node:fs'
import { dirname, join } from 'node:path'
import { parseArgs } from 'node:util'
import { fileURLToPath, pathToFileURL } from 'node:url'

const usage = `usage: plan-web-shards.mjs --full
       plan-web-shards.mjs --list <file> [--timings <file>]

  Prints the matrix of the web unit shards as GITHUB_OUTPUT lines.

  --full     The whole suite: 16 chromium shards and 3 jsdom shards. Prints matrix=<json>.
  --list     The output of "vitest list --filesOnly --changed <base>", one "[project] path" line for each test file.
             Prints matrix=<json> and count=<n>: one "changed" group of ceil(recorded time / 300 s) shards, at least 1
             and at most 16. A list with no jsdom or chromium test file prints count=0, because Unit Tests runs the
             cross-app tests. A file without a recorded duration counts as the median of its project.
  --timings  The recorded durations. Default: apps/web/vitest/shard-timings.json.

exit codes: 0 plan printed, 1 unreadable input, 2 invalid arguments`

const chromiumShardCount = 16
const jsdomShardCount = 3
const maxChangedShards = 16
const shardBudgetMs = 300_000

const shardsOf = (project, total) => Array.from({ length: total }, (_, index) => ({ project, shard: index + 1, total }))

export const fullMatrix = () => ({ include: [...shardsOf('chromium', chromiumShardCount), ...shardsOf('jsdom', jsdomShardCount)] })

function median(values) {
  const sorted = values.toSorted((left, right) => left - right)
  return sorted.length ? sorted[Math.floor(sorted.length / 2)] : 0
}

/** The shard count for the listed test files, with their number and their recorded milliseconds. */
export function changedShards(listText, durationMsByFile) {
  const files = [...listText.matchAll(/^\[(jsdom|chromium)\] (\S.*)$/gm)]
  const medians = Object.fromEntries(Object.entries(durationMsByFile).map(([project, durations]) => [project, median(Object.values(durations))]))
  const milliseconds = files.reduce((sum, [, project, path]) => sum + (durationMsByFile[project]?.[path] ?? medians[project] ?? 0), 0)
  const count = files.length === 0 ? 0 : Math.min(maxChangedShards, Math.max(1, Math.ceil(milliseconds / shardBudgetMs)))
  return { count, files: files.length, milliseconds }
}

function main() {
  let values
  try {
    ({ values } = parseArgs({ options: { full: { type: 'boolean' }, list: { type: 'string' }, timings: { type: 'string' }, help: { type: 'boolean', short: 'h' } } }))
  } catch (error) {
    console.error(`${error.message}\n\n${usage}`)
    return 2
  }
  if (values.help) {
    console.log(usage)
    return 0
  }
  if (Boolean(values.full) === Boolean(values.list)) {
    console.error(usage)
    return 2
  }
  if (values.full) {
    console.log(`matrix=${JSON.stringify(fullMatrix())}`)
    return 0
  }
  try {
    const timings = values.timings ?? join(dirname(fileURLToPath(import.meta.url)), '../../apps/web/vitest/shard-timings.json')
    const { durationMsByFile } = JSON.parse(readFileSync(timings, 'utf8'))
    const { count, files, milliseconds } = changedShards(readFileSync(values.list, 'utf8'), durationMsByFile)
    console.error(`plan-web-shards: ${files} test files, ${Math.round(milliseconds / 1000)} s recorded, ${count} shards`)
    console.log(`matrix=${JSON.stringify({ include: shardsOf('changed', count) })}\ncount=${count}`)
    return 0
  } catch (error) {
    console.error(`plan-web-shards: ${error.message}`)
    return 1
  }
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) process.exitCode = main()
