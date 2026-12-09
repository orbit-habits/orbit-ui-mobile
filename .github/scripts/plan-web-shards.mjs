#!/usr/bin/env node

import { readFileSync } from 'node:fs'
import { dirname, join } from 'node:path'
import { parseArgs } from 'node:util'
import { fileURLToPath, pathToFileURL } from 'node:url'

const usage = `usage: plan-web-shards.mjs --full
       plan-web-shards.mjs --list <file> [--timings <file>] [--shard-seconds <n>]

  Prints the matrix of the web unit shards as GITHUB_OUTPUT lines.

  --full   The whole suite: 16 chromium shards and 3 jsdom shards. Prints matrix=<json>.
  --list   The test files that "vitest list --filesOnly --changed <base>" printed, one "[project] path" line each.
           Prints matrix=<json> and count=<n>: one project-less "changed" group of the fewest shards that keep each
           shard under --shard-seconds (default 300) of recorded test time, 16 at most. A list with no test file prints count=0.
           A file without a recorded duration counts as the median of its project.

exit codes: 0 plan printed, 1 unreadable input, 2 invalid arguments`

export const chromiumShardCount = 16
export const jsdomShardCount = 3
export const maxChangedShards = 16

export function fullMatrix() {
  const shards = (project, total) => Array.from({ length: total }, (_, index) => ({ project, shard: index + 1, total }))
  return { include: [...shards('chromium', chromiumShardCount), ...shards('jsdom', jsdomShardCount)] }
}

function median(values) {
  const sorted = values.toSorted((left, right) => left - right)
  return sorted.length ? sorted[Math.floor(sorted.length / 2)] : 0
}

/** The shard count for the listed test files, and the recorded milliseconds that they hold. */
export function changedShards(listText, durationMsByFile, shardSeconds = 300) {
  const files = [...listText.matchAll(/^\[(\w+)\] (\S.*)$/gm)].map(([, project, path]) => ({ project, path }))
  const fallback = (project) => median(Object.values(durationMsByFile[project] ?? {}))
  const milliseconds = files.reduce((sum, { project, path }) => sum + (durationMsByFile[project]?.[path] ?? fallback(project)), 0)
  const count = files.length === 0 ? 0 : Math.min(maxChangedShards, Math.max(1, Math.ceil(milliseconds / (shardSeconds * 1000))))
  return { count, files: files.length, milliseconds }
}

export function changedMatrix(count) {
  return { include: Array.from({ length: count }, (_, index) => ({ project: 'changed', shard: index + 1, total: count })) }
}

function main() {
  let values
  try {
    ({ values } = parseArgs({ options: { full: { type: 'boolean' }, list: { type: 'string' }, timings: { type: 'string' }, 'shard-seconds': { type: 'string' }, help: { type: 'boolean', short: 'h' } } }))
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
    const { count, files, milliseconds } = changedShards(readFileSync(values.list, 'utf8'), durationMsByFile, Number(values['shard-seconds'] ?? 300))
    console.error(`plan-web-shards: ${files} test files, ${Math.round(milliseconds / 1000)} s recorded, ${count} shards`)
    console.log(`matrix=${JSON.stringify(changedMatrix(count))}\ncount=${count}`)
    return 0
  } catch (error) {
    console.error(`plan-web-shards: ${error.message}`)
    return 1
  }
}

if (import.meta.url === pathToFileURL(process.argv[1]).href) process.exitCode = main()
