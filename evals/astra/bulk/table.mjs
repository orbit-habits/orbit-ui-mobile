import { readdirSync, readFileSync } from 'node:fs'
import { pathToFileURL } from 'node:url'
import { tableOf } from './evidence.mjs'
import { kinds } from './kinds.mjs'

const DIRECTORY = new URL('../reports/bulk-80/attempts', import.meta.url).pathname

// The attempts that a run recorded, in the order of the kinds.
export function readAttempts(directory = DIRECTORY) {
  const attempts = readdirSync(directory).filter((name) => name.endsWith('.json')).map((name) => JSON.parse(readFileSync(`${directory}/${name}`, 'utf8')))
  return kinds.flatMap((kind) => attempts.filter((attempt) => attempt.kind === kind.id))
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  const attempts = readAttempts(process.argv[2])
  process.stdout.write(`${tableOf(attempts)}\n`)
  for (const attempt of attempts.filter((entry) => !entry.pass)) {
    const reasons = [attempt.error, ...attempt.verdict?.reasons ?? [], ...attempt.readbackVerdict?.reasons ?? []].filter(Boolean)
    process.stdout.write(`${attempt.kind}: ${reasons.join(' ') || 'no reason recorded'}\n`)
    for (const question of attempt.measure?.asked ?? []) process.stdout.write(`  the model asked: ${question}\n`)
  }
  for (const attempt of attempts.filter((entry) => entry.cleanupError)) process.stdout.write(`${attempt.kind}: cleanup failed: ${attempt.cleanupError}\n`)
}
