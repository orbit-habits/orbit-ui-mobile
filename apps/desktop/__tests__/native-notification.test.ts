import { mkdtempSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { fileURLToPath } from 'node:url'
import { expect, it } from 'vitest'
import { noVitestTimeout, runNative } from './support/cpp-compiler.ts'

it.skipIf(process.platform !== 'darwin')('registers localized background Done actions and routes native body, Done and dismiss callbacks', () => {
  const directory = mkdtempSync(join(tmpdir(), 'orbit-notification-'))
  try {
    const executable = join(directory, 'notification')
    const compiled = runNative('clang', ['-fobjc-arc', '-fblocks', '-framework', 'AppKit', '-framework', 'UserNotifications', '-framework', 'Security', fileURLToPath(new URL('./native-notification.m', import.meta.url)), '-o', executable], directory)
    expect(compiled.error, compiled.output).toBeUndefined()
    expect(compiled.status, compiled.output).toBe(0)
    const result = runNative(executable, [], directory)
    expect(result.error, result.output).toBeUndefined()
    expect(result.status, result.output).toBe(0)
  } finally {
    rmSync(directory, { recursive: true, force: true })
  }
}, noVitestTimeout)
