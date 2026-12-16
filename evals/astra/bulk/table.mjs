import { pathToFileURL } from 'node:url'
import { readAttempts } from './attempts.mjs'
import { tableOf } from './evidence.mjs'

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
