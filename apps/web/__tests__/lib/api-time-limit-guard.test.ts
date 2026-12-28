// @vitest-environment node
import { readdirSync, readFileSync, statSync } from 'node:fs'
import { join, relative } from 'node:path'
import { describe, expect, it } from 'vitest'

const ROOT = join(__dirname, '..', '..')
const SKIPPED_DIRECTORIES = new Set(['node_modules', '.next', '__tests__', 'e2e', 'public', 'out'])

/**
 * Each raw `fetch` that waits for the Orbit API with no limit of its own, and why it may.
 * WHY: a request with no limit waits for ever behind a dead connection, https://github.com/orbit-habits/orbit-tickets/issues/3167
 */
const WRITTEN_REASONS: Record<string, string> = {
  'app/ingest/[[...path]]/route.ts': 'forwards analytics, not the Orbit API',
  'app/monitoring/route.ts': 'forwards error reports, not the Orbit API',
  'components/scene/scene-runtime.ts': 'loads a scene file of the web app',
  'lib/desktop-chat-checkpoint.ts': 'the desktop shell',
  'lib/desktop-web-release.ts': 'the desktop shell',
  'lib/wake-upstream.ts': 'a wake call that nobody waits for',
  'app/api/chat/stream/route.ts': 'the conversation keeps its own limit, and the browser abort ends it',
  'app/api/auth/send-code/route.ts': 'sign-in: the browser call through fetchWithUpgradeGuidance ends at 15 seconds',
  'app/api/auth/google/code/route.ts': 'sign-in: the browser call through fetchWithUpgradeGuidance ends at 15 seconds',
  'app/api/auth/apple/start/route.ts': 'sign-in: ends with the signal of the browser request',
  'app/api/auth/apple/handoff/route.ts': 'sign-in: ends with the signal of the browser request',
  'app/api/auth/desktop/exchange/route.ts': 'sign-in: ends with the signal of the browser request',
  'app/api/auth/desktop/callback/route.ts': 'the desktop shell sign-in',
  'app/api/auth/verify-code/route.ts': 'sign-in: ends with the signal of the browser request',
  'app/api/subscriptions/plans/route.ts': 'the browser call through apiFetch ends at 15 seconds',
  'app/api/subscriptions/checkout/route.ts': 'the browser call through apiFetch ends at 15 seconds',
}

const HAS_A_LIMIT = /fetchWithTimeLimit|AbortSignal\.timeout\(|setTimeout\(\(\) => controller\.abort\(\)/

function sourceFiles(directory: string): string[] {
  return readdirSync(directory).flatMap((name) => {
    const path = join(directory, name)
    if (statSync(path).isDirectory()) return SKIPPED_DIRECTORIES.has(name) ? [] : sourceFiles(path)
    return /\.tsx?$/.test(name) && !/\.test\.tsx?$/.test(name) ? [path] : []
  })
}

describe('each raw fetch of the web app', () => {
  it('has a time limit or a written reason', () => {
    const unlimited = sourceFiles(ROOT)
      .map((path) => ({ file: relative(ROOT, path), source: readFileSync(path, 'utf8') }))
      .filter(({ source }) => /(?<![.\w])fetch\(/.test(source) && !HAS_A_LIMIT.test(source))
      .map(({ file }) => file)
      .filter((file) => !(file in WRITTEN_REASONS))
    expect(unlimited).toEqual([])
  })

  it('lists no file that has no raw fetch any more', () => {
    const gone = Object.keys(WRITTEN_REASONS).filter((file) => {
      try {
        return !/(?<![.\w])fetch\(/.test(readFileSync(join(ROOT, file), 'utf8'))
      } catch {
        return true
      }
    })
    expect(gone).toEqual([])
  })
})
