import { spawnSync } from 'node:child_process'
import { copyFileSync, existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join, resolve } from 'node:path'
import { fileURLToPath, URL } from 'node:url'
import { parse } from 'yaml'
import { afterEach, describe, expect, it } from 'vitest'
import { createRequire } from 'node:module'
import { declaredStepEnvironment, deploymentRecord as record, readStubWrites, writeGitHubStub } from '../support/release-step-environment'
import type { StubDeployments, StubRun } from '../support/release-step-environment'

const require = createRequire(import.meta.url)
const script = fileURLToPath(new URL('../../scripts/mobile-version-pair.js', import.meta.url))
const pair = require('../../scripts/mobile-version-pair.js') as {
  bumpPatch: (version: string) => string
  checkVersionPair: (input: Record<string, unknown>) => { allowed: boolean; platformOnly: boolean; message: string }
  compareVersions: (left: string, right: string) => number
  newestVersion: (deployments: unknown) => string | null
  planVersions: (newest: { android: string | null; ios: string | null }) => Record<string, unknown>
  recordIosDeployment: (input: Record<string, unknown>) => number
  awaitsAndroid: (input: Record<string, unknown>) => boolean
  androidReleaseRunning: (runs: unknown, release: { appVersion: string; environment: string; sha: string }) => boolean
  waitForAndroid: (input: { decide: () => Record<string, unknown>; waitMinutes: number; pause: (milliseconds: number) => void; now: () => number }) => { allowed: boolean; message: string }
}

const sha = 'a'.repeat(40)
const otherSha = 'b'.repeat(40)

const check = ({ platformNewest = '1.3.152', siblingNewest = '1.3.153', ...overrides }: Record<string, unknown> & { platformNewest?: string | null; siblingNewest?: string | null }) =>
  pair.checkVersionPair({
    platform: 'ios',
    appVersion: '1.3.153',
    sha,
    platformOnlyReason: '',
    platformRecords: platformNewest ? [record(platformNewest)] : [],
    siblingRecords: siblingNewest ? [record(siblingNewest)] : [],
    ...overrides,
  })

describe('version arithmetic', () => {
  it('compares each numeric segment, not text', () => {
    expect(pair.compareVersions('1.3.152', '1.3.9')).toBe(1)
    expect(pair.compareVersions('1.3.9', '1.4.0')).toBe(-1)
    expect(pair.compareVersions('1.3.152', '1.3.152')).toBe(0)
  })

  it('rejects a version that is not major.minor.patch', () => {
    expect(() => pair.compareVersions('1.3', '1.3.1')).toThrow('Invalid version')
  })

  it('bumps the last segment by one', () => {
    expect(pair.bumpPatch('1.3.152')).toBe('1.3.153')
  })

  it('reads the highest recorded version from real deployment records', () => {
    expect(pair.newestVersion([record('1.3.9'), record('1.3.152'), record('1.3.151')])).toBe('1.3.152')
    expect(pair.newestVersion([])).toBeNull()
  })

  it('fails closed on a record without a version', () => {
    expect(() => pair.newestVersion([{ ...record('1.3.152'), payload: {} }])).toThrow('Invalid version')
    expect(() => pair.newestVersion({})).toThrow('unexpected deployments response')
  })
})

describe('version pair rules', () => {
  it('lets iOS mirror the newest Android version', () => {
    expect(check({})).toMatchObject({ allowed: true, platformOnly: false })
  })

  it.each(['1.3.152', '1.3.154', '1.4.0'])('refuses iOS %s when Android is at 1.3.153', (appVersion) => {
    const decision = check({ appVersion, platformNewest: '1.3.151' })
    expect(decision.allowed).toBe(false)
    expect(decision.message).toContain('differs from the newest Android version 1.3.153')
  })

  it('refuses iOS when no Android release exists to mirror', () => {
    expect(check({ siblingNewest: null }).allowed).toBe(false)
  })

  it('lets Android start a new shared version above both platforms', () => {
    expect(check({ platform: 'android', appVersion: '1.3.154', platformNewest: '1.3.153', siblingNewest: '1.3.153' }).allowed).toBe(true)
  })

  it('lets Android release before any iOS record exists', () => {
    expect(check({ platform: 'android', appVersion: '1.3.153', platformNewest: '1.3.152', siblingNewest: null }).allowed).toBe(true)
  })

  it('refuses Android below the newest iOS version without a reason', () => {
    const decision = check({ platform: 'android', appVersion: '1.3.153', platformNewest: '1.3.152', siblingNewest: '1.3.154' })
    expect(decision.allowed).toBe(false)
    expect(decision.message).toContain('not above the newest iOS version 1.3.154')
  })

  it.each(['', 'crash on Android 9'])('refuses Android at the version iOS shipped alone, with reason "%s"', (platformOnlyReason) => {
    const decision = check({ platform: 'android', appVersion: '1.3.154', platformNewest: '1.3.153', siblingNewest: '1.3.154', platformOnlyReason })
    expect(decision.allowed).toBe(false)
    expect(decision.message).toContain('not above the newest iOS version 1.3.154')
    expect(decision.message).toContain('nextVersion 1.3.155')
  })

  it('lets Android rebuild the shared version that both platforms carry', () => {
    expect(check({ platform: 'android', appVersion: '1.3.153', platformNewest: '1.3.153', siblingNewest: '1.3.153' }).allowed).toBe(true)
  })

  it.each([
    ['ios', '1.3.153', '1.3.152', '1.3.153'],
    ['ios', '1.3.153', '1.3.153', '1.3.153'],
    ['android', '1.3.153', '1.3.153', '1.3.153'],
    ['android', '1.3.153', '1.3.152', '1.3.153'],
  ] as const)('refuses a %s only release at %s when its newest is %s and the other platform carries %s', (platform, appVersion, platformNewest, siblingNewest) => {
    const decision = check({ platform, appVersion, platformNewest, siblingNewest, platformOnlyReason: 'platform defect' })
    expect(decision.allowed).toBe(false)
    expect(decision.message).toContain(`not above the newest ${platform === 'ios' ? 'Android' : 'iOS'} version ${siblingNewest}`)
    expect(decision.message).toContain('nextVersion 1.3.154')
  })

  it.each([
    { android: '1.3.153', ios: '1.3.153' },
    { android: '1.3.153', ios: '1.3.152' },
    { android: '1.3.153', ios: '1.3.154' },
    { android: '1.3.153', ios: null },
    { android: null, ios: '1.3.154' },
  ])('allows the plan nextVersion for each kind of release when Android is at $android and iOS at $ios', (newest) => {
    const nextVersion = pair.planVersions(newest).nextVersion as string
    const decide = (platform: 'android' | 'ios', platformOnlyReason: string) => check({
      platform, appVersion: nextVersion, platformOnlyReason,
      platformNewest: platform === 'android' ? newest.android : newest.ios,
      siblingNewest: platform === 'android' ? newest.ios : newest.android,
    })
    expect(decide('android', '')).toMatchObject({ allowed: true, platformOnly: false })
    expect(decide('android', 'Android defect')).toMatchObject({ allowed: true, platformOnly: true })
    expect(decide('ios', 'iOS defect')).toMatchObject({ allowed: true, platformOnly: true })
  })

  it('refuses a platform that moves below its own newest release, even with a reason', () => {
    const decision = check({ platform: 'android', appVersion: '1.3.150', platformNewest: '1.3.152', platformOnlyReason: 'crash on Android 9' })
    expect(decision.allowed).toBe(false)
    expect(decision.message).toContain('older than its newest release')
  })

  it('allows a version that differs only with a platform-only reason, and records it', () => {
    const decision = check({ appVersion: '1.3.155', platformOnlyReason: 'Keychain defect on iOS 18' })
    expect(decision).toMatchObject({ allowed: true, platformOnly: true })
    expect(decision.message).toContain('Keychain defect on iOS 18')
  })

  it('treats a blank reason as no reason', () => {
    expect(check({ appVersion: '1.3.155', platformOnlyReason: '   ' }).allowed).toBe(false)
  })
})

describe('one code state per version', () => {
  const at = (version: string, commit: string | undefined, createdAt = '2026-11-10T00:00:00Z') =>
    record(version, 'android-release', { sha: commit, created_at: createdAt })

  it('lets iOS take the Android version from the commit Android built', () => {
    expect(check({ siblingRecords: [at('1.3.153', sha)] })).toMatchObject({ allowed: true, platformOnly: false })
  })

  it('refuses iOS at the Android version from another commit, and names both commits and the way out', () => {
    const decision = check({ sha: otherSha, siblingRecords: [at('1.3.153', sha)] })
    expect(decision.allowed).toBe(false)
    expect(decision.message).toContain(`Android 1.3.153 is built from ${sha}, and this release builds ${otherSha}.`)
    expect(decision.message).toContain(`build ${sha}, or release Android at the plan's nextVersion 1.3.154 from this commit, then iOS.`)
  })

  it('compares with the newest record of the version, whatever the list order', () => {
    const siblingRecords = [at('1.3.153', otherSha, '2026-11-10T23:22:07Z'), at('1.3.153', sha, '2026-11-11T22:11:34Z'), at('1.3.152', otherSha, '2026-11-12T00:00:00Z')]
    expect(check({ siblingRecords }).allowed).toBe(true)
    expect(check({ sha: otherSha, siblingRecords }).message).toContain(`Android 1.3.153 is built from ${sha}`)
  })

  it('refuses a version whose newest record names no commit, and does not guess one', () => {
    for (const commit of [sha, otherSha]) {
      const decision = check({ sha: commit, siblingRecords: [at('1.3.153', undefined)] })
      expect(decision.allowed).toBe(false)
      expect(decision.message).toContain('The newest Android record of 1.3.153 names no commit, so the check cannot prove one code state.')
    }
  })

  it('ignores a record without a commit at another version', () => {
    expect(check({ siblingRecords: [at('1.3.152', undefined), at('1.3.153', sha)] }).allowed).toBe(true)
  })

  it.each([
    ['the same commit', sha, true],
    ['another commit', otherSha, false],
  ])('lets Android rebuild a version it carries only from the commit of that version: %s', (_name, commit, allowed) => {
    for (const siblingRecords of [[], [at('1.3.153', sha)]]) {
      const decision = check({ platform: 'android', sha: commit, platformRecords: [at('1.3.153', sha)], siblingRecords })
      expect(decision.allowed).toBe(allowed)
      if (!allowed) expect(decision.message).toContain(`Android 1.3.153 is built from ${sha}, and this release builds ${otherSha}.`)
    }
  })

  it('refuses a new iOS build of a version iOS carries from another commit', () => {
    const decision = check({ sha: otherSha, platformRecords: [at('1.3.153', sha)], siblingRecords: [at('1.3.153', otherSha)] })
    expect(decision.allowed).toBe(false)
    expect(decision.message).toContain(`iOS 1.3.153 is built from ${sha}, and this release builds ${otherSha}.`)
  })

  it.each([
    ['the same commit', sha, true, 'Reason: Keychain defect on iOS 18'],
    ['another commit', otherSha, false, `build ${sha}, or take the plan's nextVersion 1.3.156.`],
  ])('lets a platform-only release repeat its version only from the commit of that version: %s', (_name, commit, allowed, message) => {
    const decision = check({
      appVersion: '1.3.155', sha: commit, platformOnlyReason: 'Keychain defect on iOS 18',
      platformRecords: [at('1.3.155', sha)], siblingRecords: [at('1.3.153', sha)],
    })
    expect(decision.allowed).toBe(allowed)
    expect(decision.message).toContain(message)
  })

  it('lets a platform-only release take a new version from any commit', () => {
    const decision = check({ appVersion: '1.3.154', sha: otherSha, platformOnlyReason: 'iOS widget defect', siblingRecords: [at('1.3.153', sha)] })
    expect(decision).toMatchObject({ allowed: true, platformOnly: true })
  })
})

describe('shared release plan', () => {
  it('names the lagging platform and the next shared version', () => {
    expect(pair.planVersions({ android: '1.3.153', ios: '1.3.152' })).toMatchObject({
      inStep: false, laggingPlatform: 'ios', nextVersion: '1.3.154',
    })
    expect(pair.planVersions({ android: '1.3.152', ios: '1.3.153' })).toMatchObject({ laggingPlatform: 'android', nextVersion: '1.3.154' })
    expect(pair.planVersions({ android: '1.3.152', ios: '1.3.152' })).toMatchObject({ inStep: true, laggingPlatform: null, nextVersion: '1.3.153' })
    expect(pair.planVersions({ android: '1.3.152', ios: null })).toMatchObject({ laggingPlatform: 'ios', nextVersion: '1.3.153' })
    expect(pair.planVersions({ android: null, ios: null })).toMatchObject({ nextVersion: null })
  })
})

describe('iOS deployment record', () => {
  const upload = {
    environment: 'production', appVersion: '1.3.153', buildNumber: '2', variant: 'production', sha,
    platformOnlyReason: ' ', repository: 'owner/repository', logUrl: 'https://example.invalid/run',
  }
  const recorded = { id: 41, payload: { app_version: '1.3.153', ios_build_number: '2', variant: 'production' } }
  const otherBuild = { id: 40, payload: { ...recorded.payload, ios_build_number: '1' } }

  function fakeGitHub(options: { existing?: unknown; created?: unknown; failAt?: number[]; loseResponseAt?: number[] } = {}) {
    const calls: { kind: 'read' | 'create' | 'status'; path: string; payload?: Record<string, unknown> }[] = []
    const pauses: number[] = []
    let stored = options.existing ?? []
    const statuses: { state: string }[] = []
    const settle = (effect: () => unknown) => {
      const position = calls.length - 1
      if (options.failAt?.includes(position)) throw new Error('gh: Bad Gateway (HTTP 502)')
      const result = effect()
      if (options.loseResponseAt?.includes(position)) throw new Error('gh: connection reset')
      return result
    }
    const github = {
      read: (path: string) => { calls.push({ kind: 'read', path }); return settle(() => path.includes('/statuses?') ? statuses : stored) },
      write: (path: string, payload: Record<string, unknown>) => {
        const kind = path.endsWith('/statuses') ? 'status' : 'create'
        calls.push({ kind, path, payload })
        return settle(() => {
          // The order and states GitHub returned for deployment 8637609260: newest first, `inactive` above `success`.
          if (kind === 'status') { statuses.unshift({ state: 'inactive' }, { state: 'success' }); return { id: 1 } }
          const created = options.created ?? { id: 77, payload: payload.payload }
          if (Array.isArray(stored)) stored = [...stored, created]
          return created
        })
      },
    }
    return {
      calls, pauses, kinds: () => calls.map((call) => call.kind),
      input: { ...upload, github, pause: (milliseconds: number) => { pauses.push(milliseconds) } },
    }
  }

  it('looks for the record of this upload on the commit, then creates it and marks it successful', () => {
    const fake = fakeGitHub()
    expect(pair.recordIosDeployment(fake.input)).toBe(77)
    expect(fake.calls.map((call) => call.path)).toEqual([
      `repos/owner/repository/deployments?sha=${sha}&task=ios-release&environment=production&per_page=100`,
      'repos/owner/repository/deployments',
      'repos/owner/repository/deployments/77/statuses',
    ])
    expect(fake.calls[1]!.payload).toMatchObject({ task: 'ios-release', environment: 'production', ref: sha, required_contexts: [] })
    expect(fake.calls[1]!.payload!.payload).toEqual({ app_version: '1.3.153', ios_build_number: '2', variant: 'production' })
    expect(fake.calls[2]!.payload).toMatchObject({ state: 'success' })
    expect(fake.pauses).toEqual([])
  })

  it('keeps the platform-only reason in the record', () => {
    const fake = fakeGitHub()
    pair.recordIosDeployment({ ...fake.input, environment: 'staging', variant: 'staging', platformOnlyReason: 'iOS widget defect' })
    expect(fake.calls[1]!.payload!.payload).toMatchObject({ variant: 'staging', platform_only_reason: 'iOS widget defect' })
  })

  it('reuses the record of the same upload, so a rerun does not record twice', () => {
    const fake = fakeGitHub({ existing: [otherBuild, recorded] })
    expect(pair.recordIosDeployment(fake.input)).toBe(41)
    expect(fake.kinds()).toEqual(['read', 'status'])
    expect(fake.calls[1]!.path).toBe('repos/owner/repository/deployments/41/statuses')
  })

  it('creates a record when the commit holds only another build number', () => {
    const fake = fakeGitHub({ existing: [otherBuild] })
    expect(pair.recordIosDeployment(fake.input)).toBe(77)
    expect(fake.kinds()).toEqual(['read', 'create', 'status'])
  })

  it.each([
    ['the lookup fails', { failAt: [0] }, ['read', 'read', 'create', 'status']],
    ['the creation fails', { failAt: [1] }, ['read', 'create', 'read', 'read', 'create', 'status']],
    ['the status fails', { failAt: [2] }, ['read', 'create', 'status', 'read', 'read', 'status']],
  ])('repeats the record once when %s, and creates one deployment', (_name, failure, kinds) => {
    const fake = fakeGitHub(failure)
    expect(pair.recordIosDeployment(fake.input)).toBe(77)
    expect(fake.kinds()).toEqual(kinds)
    expect(fake.pauses).toEqual([2000])
  })

  it.each([
    ['the creation', { loseResponseAt: [1] }, ['read', 'create', 'read', 'status']],
    ['the status', { loseResponseAt: [2] }, ['read', 'create', 'status', 'read']],
  ])('reads %s back when GitHub saves it and answers with an error, and writes it once', (_name, failure, kinds) => {
    const fake = fakeGitHub(failure)
    expect(pair.recordIosDeployment(fake.input)).toBe(77)
    expect(fake.kinds()).toEqual(kinds)
    expect(fake.pauses).toEqual([])
  })

  it('counts a status that GitHub saved on the last attempt', () => {
    const fake = fakeGitHub({ failAt: [0, 1], loseResponseAt: [4] })
    expect(pair.recordIosDeployment(fake.input)).toBe(77)
    expect(fake.kinds()).toEqual(['read', 'read', 'read', 'create', 'status', 'read'])
    expect(fake.calls.at(-1)!.path).toBe('repos/owner/repository/deployments/77/statuses?per_page=100')
  })

  it('stops after three failed attempts and raises the last error', () => {
    const fake = fakeGitHub({ failAt: [0, 1, 2] })
    expect(() => pair.recordIosDeployment(fake.input)).toThrow('HTTP 502')
    expect(fake.kinds()).toEqual(['read', 'read', 'read'])
    expect(fake.pauses).toEqual([2000, 4000])
  })

  it('stops when GitHub returns no numeric id', () => {
    expect(() => pair.recordIosDeployment(fakeGitHub({ created: {} }).input)).toThrow('numeric id')
  })

  it('fails closed on a lookup response that is not a list', () => {
    expect(() => pair.recordIosDeployment(fakeGitHub({ existing: {} }).input)).toThrow('unexpected deployments response')
  })
})

const androidRun = (title: string, overrides: Partial<StubRun> = {}): StubRun =>
  ({ display_title: title, head_sha: sha, status: 'in_progress', conclusion: null, ...overrides })

describe('an iOS build beside the Android release', () => {
  const records = { platformRecords: [record('1.3.153', 'ios-release')], siblingRecords: [record('1.3.153')] }

  it('waits only for an iOS version above both platforms without a platform-only reason', () => {
    expect(pair.awaitsAndroid({ platform: 'ios', appVersion: '1.3.154', platformOnlyReason: '', ...records })).toBe(true)
    expect(pair.awaitsAndroid({ platform: 'ios', appVersion: '1.3.153', platformOnlyReason: '', ...records })).toBe(false)
    expect(pair.awaitsAndroid({ platform: 'ios', appVersion: '1.3.154', platformOnlyReason: 'iOS only crash', ...records })).toBe(false)
    expect(pair.awaitsAndroid({ platform: 'android', appVersion: '1.3.154', platformOnlyReason: '', ...records })).toBe(false)
    expect(pair.awaitsAndroid({ platform: 'ios', appVersion: '1.3.154', platformOnlyReason: '', platformRecords: [], siblingRecords: [] })).toBe(true)
  })

  it.each([
    ['an unfinished run of the version on the commit for the environment', androidRun('Android Release 1.3.154 (216) to open on main'), true],
    ['a queued run', androidRun('Android Release 1.3.154 (216) to production on main', { status: 'queued' }), true],
    ['a completed run', androidRun('Android Release 1.3.154 (216) to open on main', { status: 'completed', conclusion: 'failure' }), false],
    ['a run of another version', androidRun('Android Release 1.3.155 (216) to open on main'), false],
    ['a run on another commit', androidRun('Android Release 1.3.154 (216) to open on main', { head_sha: otherSha }), false],
    ['a run of the commit through source_sha while its dispatch ref is another commit', androidRun(`Android Release 1.3.154 (216) to open on main at ${sha}`, { head_sha: otherSha }), true],
    ['a run of another commit through source_sha while its dispatch ref is this commit', androidRun(`Android Release 1.3.154 (216) to open on main at ${otherSha}`), false],
    ['a run for the other environment', androidRun('Android Release 1.3.154 (216) to internal on main'), false],
    ['a run with another title', androidRun('Android Release'), false],
  ] as const)('counts %s as %s', (_name, run, running) => {
    expect(pair.androidReleaseRunning({ total_count: 1, workflow_runs: [run] }, { appVersion: '1.3.154', environment: 'production', sha })).toBe(running)
  })

  it('fails closed on a runs response without a list', () => {
    expect(() => pair.androidReleaseRunning({}, { appVersion: '1.3.154', environment: 'production', sha })).toThrow('unexpected workflow runs response')
  })

  it('reads again every 30 seconds while Android runs, and allows once Android records the version', () => {
    const decisions = [{ pending: true, message: 'pending' }, { pending: true, message: 'pending' }, { allowed: true, message: 'allowed' }]
    const pauses: number[] = []
    let clock = 0
    const decision = pair.waitForAndroid({
      decide: () => decisions.shift()!, waitMinutes: 45, pause: (milliseconds) => { pauses.push(milliseconds); clock += milliseconds }, now: () => clock,
    })
    expect(decision.allowed).toBe(true)
    expect(pauses).toEqual([30_000, 30_000])
  })

  it('refuses without an upload when the wait ends first', () => {
    let clock = 0
    const decision = pair.waitForAndroid({
      decide: () => ({ allowed: false, pending: true, message: 'Android 1.3.154 runs.' }), waitMinutes: 1,
      pause: (milliseconds) => { clock += milliseconds }, now: () => clock,
    })
    expect(decision.allowed).toBe(false)
    expect(decision.message).toBe('Android 1.3.154 runs. The upload waited 1 minutes, so it stops without uploading.')
  })
})

describe('command line', () => {
  const directories: string[] = []
  afterEach(() => {
    for (const directory of directories.splice(0)) rmSync(directory, { recursive: true, force: true })
  })

  function run(args: string[], deployments: StubDeployments, reason = '', runs: StubRun[] = []) {
    const directory = mkdtempSync(join(tmpdir(), 'mobile-version-pair-'))
    directories.push(directory)
    writeGitHubStub(directory, deployments, runs)
    const summary = join(directory, 'summary.md')
    const result = spawnSync(process.execPath, [script, ...args, ...(reason ? ['--platform-only-reason', reason] : [])], {
      encoding: 'utf8',
      env: { ...process.env, PATH: `${directory}:${process.env.PATH}`, GITHUB_REPOSITORY: 'owner/repository', GITHUB_STEP_SUMMARY: summary },
    })
    return {
      ...result,
      summary: (() => { try { return readFileSync(summary, 'utf8') } catch { return '' } })(),
      writes: readStubWrites(directory),
    }
  }

  const iosAt153 = (environment: string, commit = sha) =>
    ['check', '--platform', 'ios', '--environment', environment, '--app-version', '1.3.153', '--sha', commit]
  const stagingBehind: StubDeployments = {
    production: { android: [record('1.3.152'), record('1.3.153')], ios: [record('1.3.152', 'ios-release')] },
    staging: { android: [record('1.3.139')], ios: [] },
  }

  it('allows iOS at the newest Android version from the commit Android built', () => {
    const result = run(iosAt153('production'), stagingBehind)
    expect(result.status).toBe(0)
    expect(result.summary).toContain('allowed')
    expect(result.summary).toContain('| Environment | `production` |')
    expect(result.summary).toContain(`| Commit | \`${sha}\` |`)
  })

  it('refuses iOS at the newest Android version from another commit, and names both commits', () => {
    const result = run(iosAt153('production', otherSha), stagingBehind)
    expect(result.status).toBe(1)
    expect(result.stderr).toContain(`Android 1.3.153 is built from ${sha}, and this release builds ${otherSha}.`)
    expect(result.summary).toContain('| Verdict | refused |')
    expect(result.summary).toContain(`| Commit | \`${otherSha}\` |`)
  })

  it('refuses a version whose newest Android record names no commit', () => {
    const result = run(iosAt153('production'), { production: { android: [record('1.3.153', 'android-release', { sha: undefined })], ios: [] } })
    expect(result.status).toBe(1)
    expect(result.stderr).toContain('The newest Android record of 1.3.153 names no commit')
  })

  it.each([
    ['without a commit', []],
    ['with a commit that is not 40 hexadecimal characters', ['--sha', 'main']],
  ])('refuses a check %s as an invalid argument', (_name, commit) => {
    const result = run(['check', '--platform', 'ios', '--environment', 'production', '--app-version', '1.3.153', ...commit], stagingBehind)
    expect(result.status).toBe(2)
    expect(result.summary).toBe('')
  })

  it('refuses iOS at a version Android does not carry', () => {
    const result = run(iosAt153('production'), { production: { android: [record('1.3.152')], ios: [record('1.3.152', 'ios-release')] } })
    expect(result.status).toBe(1)
    expect(result.stderr).toContain('differs from the newest Android version 1.3.152')
    expect(result.summary).toContain('refused')
  })

  it('reads only the records of the named environment, and a refusal names that environment and the pairs', () => {
    const result = run(iosAt153('staging'), stagingBehind)
    expect(result.status).toBe(1)
    expect(result.stderr).toContain('differs from the newest Android version 1.3.139')
    expect(result.stderr).toContain('The check read the staging environment.')
    expect(result.stderr).toContain('Android open and production pair with iOS production. Android internal pairs with iOS staging.')
    expect(result.summary).toContain('| Environment | `staging` |')
  })

  const iosAt154 = (stage: string, ...extra: string[]) =>
    ['check', '--platform', 'ios', '--environment', 'production', '--app-version', '1.3.154', '--sha', sha, '--stage', stage, ...extra]
  const androidAt153: StubDeployments = { production: { android: [record('1.3.153')], ios: [record('1.3.153', 'ios-release')] } }
  const androidRunning = [androidRun('Android Release 1.3.154 (216) to open on main')]

  it('lets the iOS build start while the Android release of the next version runs on the same commit', () => {
    const result = run(iosAt154('build'), androidAt153, '', androidRunning)
    expect(result.status).toBe(0)
    expect(result.stdout).toContain(`Android 1.3.154 runs on ${sha} and has not recorded its upload yet. The upload step waits for that record.`)
  })

  it('lets the iOS build start while the Android release of a recorded commit runs behind a moved main', () => {
    const result = run(iosAt154('build'), androidAt153, '', [androidRun(`Android Release 1.3.154 (216) to open on main at ${sha}`, { head_sha: otherSha })])
    expect(result.status).toBe(0)
    expect(result.stdout).toContain(`Android 1.3.154 runs on ${sha} and has not recorded its upload yet. The upload step waits for that record.`)
  })

  it('refuses the iOS build at once when no Android release of the version runs on the commit', () => {
    const result = run(iosAt154('build'), androidAt153, '', [androidRun('Android Release 1.3.154 (216) to open on main', { head_sha: otherSha })])
    expect(result.status).toBe(1)
    expect(result.stderr).toContain('differs from the newest Android version 1.3.153')
    expect(result.stderr).toContain(`No Android release of 1.3.154 runs on ${sha}: release Android first, or start iOS while it runs.`)
  })

  it('refuses the iOS upload while Android has not recorded the version when the wait ends', () => {
    const result = run(iosAt154('upload', '--wait-minutes', '0'), androidAt153, '', androidRunning)
    expect(result.status).toBe(1)
    expect(result.stderr).toContain('The upload waited 0 minutes, so it stops without uploading.')
    expect(result.summary).toContain('| Verdict | refused |')
  })

  it('allows the iOS upload once Android recorded the version from the same commit', () => {
    const recorded: StubDeployments = { production: { android: [record('1.3.153'), record('1.3.154')], ios: [record('1.3.153', 'ios-release')] } }
    const result = run(iosAt154('upload', '--wait-minutes', '45'), recorded, '', androidRunning)
    expect(result.status).toBe(0)
    expect(result.summary).toContain('| Verdict | allowed |')
  })

  it.each([['an unknown stage', ['--stage', 'later']], ['a wait above two hours', ['--wait-minutes', '121']], ['a wait that is not a number', ['--wait-minutes', 'ten']]])(
    'refuses %s as an invalid argument', (_name, extra) => {
      const result = run([...iosAt153('production'), ...extra], stagingBehind)
      expect(result.status).toBe(2)
    })

  it('allows the mismatch with a platform-only reason and records it in the summary', () => {
    const result = run(iosAt153('production'), { production: { android: [record('1.3.152')], ios: [] } }, 'iOS only crash')
    expect(result.status).toBe(0)
    expect(result.summary).toContain('`true`')
    expect(result.stdout).toContain('iOS only crash')
  })

  it.each([
    ['production', { android: '1.3.153', ios: '1.3.152', laggingPlatform: 'ios', nextVersion: '1.3.154' }],
    ['staging', { android: '1.3.139', ios: null, laggingPlatform: 'ios', nextVersion: '1.3.140' }],
  ] as const)('prints the %s plan as JSON', (environment, plan) => {
    const result = run(['plan', '--environment', environment], stagingBehind)
    expect(result.status).toBe(0)
    expect(JSON.parse(result.stdout)).toMatchObject({ environment, ...plan })
  })

  it('records an iOS upload through gh and prints the deployment', () => {
    const result = run(['record-ios', '--environment', 'staging', '--variant', 'staging', '--app-version', '1.3.153', '--build-number', '5', '--sha', sha], stagingBehind)
    expect(result.status).toBe(0)
    expect(result.stdout).toContain('iOS deployment 77: staging, 1.3.153 (5)')
  })

  it('fails closed when GitHub cannot be read', () => {
    const result = spawnSync(process.execPath, [script, ...iosAt153('production')], {
      encoding: 'utf8', env: { ...process.env, PATH: '/nonexistent', GITHUB_REPOSITORY: 'owner/repository' },
    })
    expect(result.status).toBe(1)
  })

  it('exits 0 for help and 2 for an unknown or incomplete argument', () => {
    expect(spawnSync(process.execPath, [script, '--help'], { encoding: 'utf8' }).status).toBe(0)
    expect(spawnSync(process.execPath, [script, 'check', '--orbit-not-a-flag', 'x'], { encoding: 'utf8' }).status).toBe(2)
    expect(spawnSync(process.execPath, [script, 'check', '--platform', 'ios'], { encoding: 'utf8' }).status).toBe(2)
  })

  it.each([
    [['-h']],
    [['check', '--help']],
    [['record-ios', '--environment', 'staging', '-h']],
  ])('prints the usage for a help flag where a command or a flag belongs: %j', (args) => {
    const result = spawnSync(process.execPath, [script, ...args], { encoding: 'utf8' })
    expect(result.status).toBe(0)
    expect(result.stdout).toContain('Usage: node scripts/mobile-version-pair.js')
  })

  it('treats a help flag in the place of a flag value as that value', () => {
    const result = spawnSync(process.execPath, [script, 'check', '--platform', '-h', '--environment', 'production', '--app-version', '1.3.153'], { encoding: 'utf8' })
    expect(result.status).toBe(2)
    expect(result.stdout).toBe('')
  })

  it.each(['-h', '--help'])('runs the check when the platform-only reason is %s', (reason) => {
    const result = run(['check', '--platform', 'ios', '--environment', 'production', '--app-version', '1.3.151', '--sha', sha], stagingBehind, reason)
    expect(result.status).toBe(1)
    expect(result.stderr).toContain('ios 1.3.151 is older than its newest release 1.3.152')
    expect(result.summary).toContain('| Verdict | refused |')
  })

  it.each(['-h', '--help'])('records the iOS upload when the platform-only reason is %s', (reason) => {
    const result = run(['record-ios', '--environment', 'staging', '--variant', 'staging', '--app-version', '1.3.153', '--build-number', '5', '--sha', sha], stagingBehind, reason)
    expect(result.status).toBe(0)
    expect(result.stdout).toContain('iOS deployment 77: staging, 1.3.153 (5)')
    expect(result.writes[0]!.payload).toMatchObject({ task: 'ios-release', payload: { platform_only_reason: reason } })
  })
})

describe('release workflows', () => {
  interface Step { name?: string; run?: string; uses?: string; if?: string; env?: Record<string, string>; with?: Record<string, string> }
  interface Workflow {
    on: { workflow_dispatch: { inputs: Record<string, { required?: boolean; type: string; default?: string }> } }
    permissions: Record<string, string>
    jobs: Record<string, { needs?: string; 'runs-on': string; permissions?: Record<string, string>; steps: Step[] }>
  }
  const read = (name: string) => parse(readFileSync(resolve(`../../.github/workflows/${name}.yml`), 'utf8')) as Workflow
  const android = read('android-release')
  const ios = read('ios-release')
  const index = (steps: Step[], predicate: (step: Step) => boolean) => steps.findIndex(predicate)
  const ahead = '1.3.160'

  function runStep(step: Step, deployments: StubDeployments, values: Record<string, string>, runner: Record<string, string> = {}, runs: StubRun[] = []) {
    const directory = mkdtempSync(join(tmpdir(), 'orbit-release-step-'))
    try {
      mkdirSync(join(directory, 'apps/mobile/scripts'), { recursive: true })
      copyFileSync(script, join(directory, 'apps/mobile/scripts/mobile-version-pair.js'))
      writeGitHubStub(directory, deployments, runs)
      const result = spawnSync('/bin/bash', ['-c', step.run!], {
        cwd: directory, encoding: 'utf8',
        env: {
          PATH: `${directory}:${process.env.PATH ?? ''}`, NODE_ENV: 'test', GITHUB_REPOSITORY: 'owner/repository', ...runner,
          ...declaredStepEnvironment(step, values),
        },
      })
      return { ...result, writes: readStubWrites(directory) }
    } finally {
      rmSync(directory, { recursive: true, force: true })
    }
  }

  it.each([['android-release', android], ['ios-release', ios]] as const)('%s accepts an optional platform-only reason', (_name, workflow) => {
    expect(workflow.on.workflow_dispatch.inputs.platform_only_reason).toMatchObject({ type: 'string', required: false })
  })

  it('checks the Android version after checkout and before the build installs anything', () => {
    const steps = android.jobs['release-android']!.steps
    const guard = index(steps, (step) => step.name === 'Require one mobile version')
    expect(guard).toBeGreaterThan(index(steps, (step) => step.uses === 'actions/checkout@v7'))
    expect(guard).toBeLessThan(index(steps, (step) => step.name === 'Install dependencies from the lockfile'))
    expect(steps[guard]!.run).toContain('mobile-version-pair.js check --platform android')
    expect(steps[guard]!.run).toContain('--sha "$SOURCE_SHA"')
    expect(steps[guard]!.run).toContain('--platform-only-reason "$PLATFORM_ONLY_REASON"')
  })

  it('checks the iOS version and commit before it writes the version into the project', () => {
    const steps = ios.jobs.release!.steps
    const validate = steps.find((step) => step.name === 'Validate the release configuration')!.run!
    expect(validate).toContain('mobile-version-pair.js check --platform ios')
    expect(validate).toContain('--sha "$SOURCE_SHA"')
    expect(validate).toContain('--stage build')
    expect(validate.indexOf('mobile-version-pair.js check')).toBeLessThan(validate.indexOf('set-app-version.js'))
  })

  it('uploads iOS only after the full check finds the Android record of this version and commit', () => {
    const steps = ios.jobs.release!.steps
    const wait = index(steps, (step) => step.name === 'Wait for the Android upload of this version')
    const archive = index(steps, (step) => step.name === 'Archive the embedded app')
    const upload = index(steps, (step) => step.name === 'Upload to TestFlight with the App Store Connect API key')
    expect(archive).toBeLessThan(wait)
    expect(wait).toBe(upload - 1)
    const step = steps[wait]!
    expect(step.if).toBeUndefined()
    expect(step.run).toContain('mobile-version-pair.js check --platform ios')
    expect(step.run).toContain('--sha "$SOURCE_SHA"')
    expect(step.run).toContain('--stage upload --wait-minutes 45')
  })

  it.each([
    ['refuses while Android has not recorded the version', [record('1.3.153')], 1, 'stops without uploading'],
    ['allows once Android recorded the version', [record('1.3.153'), record('1.3.154')], 0, 'keeps both platforms on one version'],
  ] as const)('runs the iOS upload gate: it %s', (_name, androidRecords, status, output) => {
    const step = ios.jobs.release!.steps.find((candidate) => candidate.name === 'Wait for the Android upload of this version')!
    const quick = { ...step, run: step.run!.replace('--wait-minutes 45', '--wait-minutes 0') }
    const result = runStep(quick, { production: { android: [...androidRecords], ios: [record('1.3.153', 'ios-release')] } }, {
      GH_TOKEN: 'test-token', APP_VERSION: '1.3.154', PLATFORM_ONLY_REASON: '', SOURCE_SHA: sha,
    }, { ORBIT_APP_VARIANT: 'production' }, [androidRun('Android Release 1.3.154 (216) to open on main')])
    expect(result.stdout + result.stderr).toContain(output)
    expect(result.status).toBe(status)
  })

  it('defaults the iOS variant to production, the pair of the default Android open track', () => {
    expect(ios.on.workflow_dispatch.inputs.variant).toMatchObject({ type: 'choice', default: 'production' })
  })

  it('records the iOS upload in a job of its own, so a rerun of the record never uploads again', () => {
    const record = ios.jobs['record-upload']!
    expect(record.needs).toBe('release')
    expect(record['runs-on']).toBe('ubuntu-latest')
    expect(record.permissions).toEqual({ contents: 'read', deployments: 'write' })
    expect(record.steps.map((step) => step.run ?? '').join('\n')).toContain('mobile-version-pair.js record-ios')
    expect(ios.jobs.release!.steps.map((step) => step.run ?? '').join('\n')).not.toContain('record-ios')
  })

  it('gives write access to deployments only to the record job, and keeps the tester job independent of it', () => {
    expect(ios.permissions).toEqual({ contents: 'read' })
    expect(ios.jobs.release!.permissions).toEqual({ contents: 'read', deployments: 'read', actions: 'read' })
    expect(ios.jobs['testflight-access']!.permissions).toBeUndefined()
    expect(ios.jobs['testflight-access']!.needs).toBe('release')
  })

  it.each(['staging', 'production'] as const)('records a %s upload in the environment of the same name', (variant) => {
    const step = ios.jobs['record-upload']!.steps.find((candidate) => candidate.name === 'Record the iOS upload')!
    const result = runStep(step, { [variant]: { android: [record('1.3.153')], ios: [] } }, {
      GH_TOKEN: 'test-token', ORBIT_APP_VARIANT: variant, APP_VERSION: '1.3.153', IOS_BUILD_NUMBER: '7', PLATFORM_ONLY_REASON: '', SOURCE_SHA: 'b'.repeat(40),
    }, { GITHUB_RUN_ID: '1' })
    expect(result.stderr).toBe('')
    expect(result.status).toBe(0)
    const [created, status] = result.writes
    expect(created).toMatchObject({
      path: 'repos/owner/repository/deployments',
      payload: { environment: variant, task: 'ios-release', ref: 'b'.repeat(40), payload: { app_version: '1.3.153', ios_build_number: '7', variant } },
    })
    expect(status).toMatchObject({ path: 'repos/owner/repository/deployments/77/statuses', payload: { state: 'success' } })
  })

  const runAndroidGuard = (options: { track: string; androidVersion: string; productionIos: string | null; stagingIos: string | null; platformOnlyReason?: string; commit?: string }) => {
    const step = android.jobs['release-android']!.steps.find((candidate) => candidate.name === 'Require one mobile version')!
    const iosRecords = (version: string | null) => (version ? [record(version, 'ios-release')] : [])
    return runStep(step, {
      production: { android: [record('1.3.152')], ios: iosRecords(options.productionIos) },
      staging: { android: [record('1.3.139')], ios: iosRecords(options.stagingIos) },
    }, {
      GH_TOKEN: 'test-token', APP_VERSION: options.androidVersion,
      PLATFORM_ONLY_REASON: options.platformOnlyReason ?? '', RELEASE_TRACK: options.track, SOURCE_SHA: options.commit ?? sha,
    })
  }

  it.each([
    ['open', '1.3.152', sha, 0, 'keeps both platforms on one version'],
    ['open', '1.3.152', otherSha, 1, `Android 1.3.152 is built from ${sha}, and this release builds ${otherSha}.`],
    ['internal', '1.3.139', otherSha, 1, `Android 1.3.139 is built from ${sha}, and this release builds ${otherSha}.`],
    ['open', '1.3.153', otherSha, 0, 'keeps both platforms on one version'],
  ] as const)('runs the Android guard on the %s track at %s from commit %s against the commit Android recorded', (track, androidVersion, commit, status, output) => {
    const result = runAndroidGuard({ track, androidVersion, productionIos: null, stagingIos: null, commit })
    expect(result.stdout + result.stderr).toContain(output)
    expect(result.status).toBe(status)
  })

  it.each([
    ['open', '1.3.153', '1.3.152', ahead, '', 0, 'keeps both platforms on one version'],
    ['production', '1.3.153', '1.3.152', ahead, '', 0, 'keeps both platforms on one version'],
    ['internal', '1.3.141', ahead, '1.3.140', '', 0, 'keeps both platforms on one version'],
    ['internal', '1.3.140', ahead, '1.3.140', '', 1, 'not above the newest iOS version 1.3.140'],
    ['open', '1.3.152', '1.3.153', null, '', 1, 'not above the newest iOS version 1.3.153'],
    ['open', '1.3.153', '1.3.153', null, '', 1, 'not above the newest iOS version 1.3.153'],
    ['internal', '1.3.139', null, '1.3.140', '', 1, 'not above the newest iOS version 1.3.140'],
    ['open', '1.3.154', '1.3.153', null, 'Android only crash', 0, 'Android only crash'],
    ['open', '1.3.153', '1.3.153', null, 'Android only crash', 1, 'not above the newest iOS version 1.3.153'],
  ] as const)('runs the Android guard on the %s track at %s against production iOS %s and staging iOS %s with reason "%s"', (track, androidVersion, productionIos, stagingIos, platformOnlyReason, status, output) => {
    const result = runAndroidGuard({ track, androidVersion, productionIos, stagingIos, platformOnlyReason })
    expect(result.stdout + result.stderr).toContain(output)
    expect(result.status).toBe(status)
  })

  it('keeps the Android run title format the release skills parse', () => {
    const raw = readFileSync(resolve('../../.github/workflows/android-release.yml'), 'utf8')
    expect(raw).toContain('run-name: Android Release ${{ inputs.app_version }} (${{ inputs.android_version_code }}) to ${{ inputs.track }} on ${{ github.ref_name }}${{ inputs.source_sha && format(\' at {0}\', inputs.source_sha) || \'\' }}')
  })

  it.each([['android-release', android], ['ios-release', ios]] as const)('%s accepts an optional source commit and builds that commit', (name, workflow) => {
    expect(workflow.on.workflow_dispatch.inputs.source_sha).toMatchObject({ type: 'string', required: false })
    const job = Object.values(workflow.jobs).find((candidate) => candidate.steps.some((step) => step.uses === 'actions/checkout@v7' && step.with?.ref))!
    const checkouts = job.steps.filter((step) => step.uses === 'actions/checkout@v7')
    expect(checkouts.map((step) => step.with?.ref), name).toEqual(['${{ inputs.source_sha || github.sha }}'])
    const readsDispatchRef = Object.values(workflow.jobs).flatMap((candidate) => candidate.steps).filter((step) => (step.run ?? '').includes('GITHUB_SHA')).map((step) => step.name)
    expect(readsDispatchRef, name).toEqual(name === 'android-release' ? ['Show release parameters'] : [])
  })

  describe.each([['android-release', android, 'release-android'], ['ios-release', ios, 'release']] as const)('%s source commit check', (_name, workflow, jobName) => {
    const step = workflow.jobs[jobName]!.steps.find((candidate) => candidate.name === 'Validate the source commit')!
    const validate = (source: string, relation: string) => {
      const directory = mkdtempSync(join(tmpdir(), 'orbit-source-check-'))
      try {
        writeFileSync(join(directory, 'gh'), '#!/bin/sh\necho "$@" > "$(dirname "$0")/arguments.txt"\necho "$RELATION"\n', { mode: 0o755 })
        const result = spawnSync('/bin/bash', ['-c', step.run!], {
          cwd: directory, encoding: 'utf8',
          env: { PATH: `${directory}:${process.env.PATH ?? ''}`, NODE_ENV: 'test', GITHUB_REPOSITORY: 'owner/repository', RELATION: relation, ...declaredStepEnvironment(step, { GH_TOKEN: 'test-token', SOURCE_SHA: source }) },
        })
        const called = existsSync(join(directory, 'arguments.txt')) ? readFileSync(join(directory, 'arguments.txt'), 'utf8').trim() : null
        return { status: result.status, text: result.stdout + result.stderr, called }
      } finally {
        rmSync(directory, { recursive: true, force: true })
      }
    }

    it('runs only when the dispatch sets source_sha, and runs first', () => {
      expect(step.if).toBe("${{ inputs.source_sha != '' }}")
      expect(workflow.jobs[jobName]!.steps[0]).toBe(step)
    })

    it.each(['ahead', 'identical'])('accepts a commit of main that the compare reports as %s', (relation) => {
      const result = validate(sha, relation)
      expect(result.status).toBe(0)
      expect(result.called).toBe(`api repos/owner/repository/compare/${sha}...main --jq .status`)
    })

    it.each(['behind', 'diverged'])('refuses a commit that the compare reports as %s', (relation) => {
      const result = validate(sha, relation)
      expect(result.status).toBe(1)
      expect(result.text).toContain('source_sha must be a commit of main')
    })

    it.each(['abc1234', 'A'.repeat(40), `${sha}0`, 'main'])('refuses %j before any GitHub call', (source) => {
      const result = validate(source, 'ahead')
      expect(result.status).toBe(1)
      expect(result.text).toContain('source_sha must be a full 40 character commit SHA')
      expect(result.called).toBeNull()
    })
  })
})
