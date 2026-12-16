import { randomUUID } from 'node:crypto'
import { mkdirSync, readdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { fileURLToPath } from 'node:url'
import { kinds } from './kinds.mjs'

const DIRECTORY = fileURLToPath(new URL('../reports/bulk-80/attempts', import.meta.url))

// A run starts with no attempt of an earlier run, so the table counts one run at one API commit.
export function startAttempts(directory = DIRECTORY) {
  rmSync(directory, { recursive: true, force: true })
  mkdirSync(directory, { recursive: true })
}

export function writeAttempt(attempt, directory = DIRECTORY) {
  writeFileSync(join(directory, `${attempt.kind}-${randomUUID().slice(0, 8)}.json`), `${JSON.stringify(attempt, null, 2)}\n`)
}

// The attempts that the run recorded, in the order of the kinds.
export function readAttempts(directory = DIRECTORY) {
  const attempts = readdirSync(directory).filter((name) => name.endsWith('.json')).map((name) => JSON.parse(readFileSync(join(directory, name), 'utf8')))
  return kinds.flatMap((kind) => attempts.filter((attempt) => attempt.kind === kind.id))
}
