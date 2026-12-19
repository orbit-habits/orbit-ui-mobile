import { spawnSync } from 'node:child_process'

// Three times the slowest passing harness child, a cold powershell.exe start of about 10 s.
export const childLimit = 30000

export function runChild(command, argumentsList, options = {}) {
  const result = spawnSync(command, argumentsList, { encoding: 'utf8', timeout: childLimit, ...options })
  if (result.error?.code === 'ETIMEDOUT') {
    throw new Error(`${command} ran past the ${options.timeout ?? childLimit} ms child limit; ` +
      'the limit is three times the slowest passing harness child of the 30 measured Desktop Installed Acceptance runs')
  }
  return result
}
