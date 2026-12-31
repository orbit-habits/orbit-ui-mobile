import { test } from 'node:test'
import { execFileSync } from 'node:child_process'
import { fileURLToPath } from 'node:url'

const mobile = fileURLToPath(new URL('../apps/mobile/', import.meta.url))

test('mobile tab focus tests pass in sequence', { timeout: 720000 }, () => {
  for (let run = 0; run < 4; run++) {
    execFileSync('npx', ['vitest', 'run', '__tests__/screens/tab-focus-refresh.test.tsx'], {
      cwd: mobile,
      stdio: 'pipe',
      timeout: 170000,
    })
  }
})
