import { execFileSync, spawnSync } from 'node:child_process'
import { copyFileSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join, resolve } from 'node:path'
import { parse } from 'yaml'
import { describe, expect, it } from 'vitest'
import { declaredStepEnvironment, deploymentRecord, writeGitHubStub } from './support/release-step-environment'

interface Workflow<Job extends string> {
  on: Record<string, { branches?: string[]; paths?: string[] } | null>
  jobs: Record<Job, {
    'runs-on': string
    'timeout-minutes': number
    env: Record<string, string>
    steps: { id?: string; name?: string; run?: string; uses?: string; if?: string; env?: Record<string, string>; with?: Record<string, string> }[]
  }>
}

const readWorkflow = <Job extends string>(name: string) => parse(readFileSync(resolve(`../../.github/workflows/${name}.yml`), 'utf8')) as Workflow<Job>

const XCODE_27_HOSTED_RUNNER = 'xcode-27'

const iosReleaseEnvironment = {
  PATH: process.env.PATH ?? '', NODE_ENV: 'test', ORBIT_APP_VARIANT: 'staging', GITHUB_REF: 'refs/heads/feature/release',
  ORBIT_APPLE_TEAM_ID: 'TESTTEAM01', ORBIT_IOS_APP_STORE_ID: '1234567890',
  IOS_PROVISIONING_PROFILE_NAME: 'Orbit Distribution', EXPO_PUBLIC_GOOGLE_CLIENT_ID: 'client',
  IOS_WIDGET_PROVISIONING_PROFILE_NAME: 'Orbit Widget Distribution',
  EXPO_PUBLIC_APPLE_CLIENT_ID: 'org.useorbit.app.staging',
  EXPO_PUBLIC_TURNSTILE_SITE_KEY: 'site', EXPO_PUBLIC_SENTRY_DSN: 'dsn',
  SENTRY_AUTH_TOKEN: 'test-token', APP_STORE_CONNECT_API_KEY_ID: 'test-key',
  APP_STORE_CONNECT_API_ISSUER_ID: 'test-issuer', APP_VERSION: '2.0.0', IOS_BUILD_NUMBER: '42',
} as const

describe('iOS build and release boundaries', () => {
  it('signs the containing app and widget with separate provisioning profiles', () => {
    const workflow = readWorkflow<'release'>('ios-release')
    expect(workflow.jobs.release.env.IOS_WIDGET_PROVISIONING_PROFILE_NAME).toBeDefined()
    expect(workflow.jobs.release.env.EXPO_PUBLIC_SENTRY_ENVIRONMENT).toBe('${{ inputs.variant }}')
    const archive = workflow.jobs.release.steps.find((step) => step.name === 'Archive the embedded app')?.run
    expect(archive).not.toContain('PROVISIONING_PROFILE_SPECIFIER=')
    const install = workflow.jobs.release.steps.find((step) => step.name === 'Install signing credentials')?.run
    expect(install).toContain('IOS_WIDGET_PROVISIONING_PROFILE_BASE64')
    const exportArchive = workflow.jobs.release.steps.find((step) => step.name === 'Export the App Store package')?.run
    expect(exportArchive).toContain("bundle_id + '.widget'")
  })
  it.each(['ios-build', 'ios-release'])('%s resolves the updates entry against the configured Metro root', (name) => {
    const workflow = readWorkflow<string>(name)
    const job = Object.values(workflow.jobs).find((candidate) => candidate['runs-on'] === XCODE_27_HOSTED_RUNNER)!
    const entry = execFileSync(process.execPath, ['-e', `
      const { convertEntryPointToRelative, resolveEntryPoint } = require('expo/config/paths')
      const root = process.cwd()
      process.stdout.write(convertEntryPointToRelative(root, resolveEntryPoint(root, { platform: 'ios' }), null))
    `], { cwd: resolve('.'), env: { ...process.env, EXPO_NO_METRO_WORKSPACE_ROOT: 'false', ...job.env }, encoding: 'utf8' })
    expect(resolve(entry)).toBe(resolve('index.js'))
  })

  it('compiles native mobile pull requests on macOS without signing, bundling or launching a simulator', () => {
    const workflow = readWorkflow<'compile'>('ios-build')
    const paths = workflow.on.pull_request?.paths ?? []
    for (const input of ['package-lock.json', 'apps/mobile/app.config.js', 'apps/mobile/plugins/**', 'apps/mobile/modules/**', 'apps/mobile/__tests__/lib/ios-widget-native.test.ts', 'apps/mobile/__tests__/lib/ios-widget-render.test.ts']) {
      expect(paths).toContain(input)
    }
    expect(paths).not.toContain('apps/mobile/**')
    expect(paths).not.toContain('packages/shared/**')
    expect(workflow.jobs.compile['runs-on']).toBe(XCODE_27_HOSTED_RUNNER)
    const commands = workflow.jobs.compile.steps.map((step) => step.run ?? '').join('\n')
    expect(commands).toContain('expo prebuild --platform ios')
    expect(commands).toContain("-destination 'generic/platform=iOS Simulator'")
    expect(commands).toContain(' ARCHS=arm64 ')
    expect(commands).toContain('CODE_SIGNING_ALLOWED=NO')
    expect(commands).not.toMatch(/simctl|expo start/)
    expect(commands).toContain('-workspace ios/OrbitStaging.xcworkspace -scheme OrbitStaging')
    expect(commands).toContain('-configuration Release -sdk iphonesimulator')
    expect(workflow.jobs.compile.steps.find((step) => step.id === 'compile')?.env?.SKIP_BUNDLING).toBe('1')
    expect(workflow.jobs.compile['timeout-minutes']).toBe(40)
  })

  it('runs, triggers on and hashes every darwin-gated mobile test in the macOS compile workflow', () => {
    const workflow = readWorkflow<'plan' | 'compile'>('ios-build')
    const darwinTests = readdirSync(resolve('__tests__'), { encoding: 'utf8', recursive: true })
      .map((entry) => entry.replaceAll('\\', '/'))
      .filter((entry) => /\.test\.tsx?$/.test(entry) && /process\.platform\s*[!=]==\s*['"]darwin['"]/.test(readFileSync(resolve('__tests__', entry), 'utf8')))
      .map((entry) => `__tests__/${entry}`)
      .sort((left, right) => left.localeCompare(right))
    expect(darwinTests).toEqual(['__tests__/lib/ios-widget-native.test.ts', '__tests__/lib/ios-widget-render.test.ts'])
    const key = workflow.jobs.plan.steps.find((step) => step.id === 'key')?.run ?? ''
    const vitestRun = workflow.jobs.compile.steps.find((step) => step.run?.includes('vitest run'))?.run ?? ''
    for (const file of darwinTests) {
      expect(workflow.on.pull_request?.paths).toContain(`apps/mobile/${file}`)
      expect(workflow.on.push?.paths).toContain(`apps/mobile/${file}`)
      expect(key).toContain(`'apps/mobile/${file}'`)
      expect(vitestRun).toContain(file)
    }
  })

  it('skips the macOS compile when a pass exists for the same native inputs', () => {
    const workflow = parse(readFileSync(resolve('../../.github/workflows/ios-build.yml'), 'utf8')) as {
      jobs: Record<string, { needs?: string[] | string; if?: string; outputs?: Record<string, string>; steps: { id?: string; uses?: string; run?: string; with?: Record<string, string> }[] }>
    }
    const { plan, compile, record } = workflow.jobs
    const lookup = plan!.steps.find((step) => step.id === 'pass')!
    expect(lookup.uses).toBe('actions/cache/restore@v6')
    expect(lookup.with?.['lookup-only']).toBe(true)
    expect(compile!.needs).toBe('plan')
    expect(compile!.if).toBe("needs.plan.outputs.compile == 'true'")
    expect(record!.needs).toEqual(['plan', 'compile'])
    const save = record!.steps.find((step) => step.uses === 'actions/cache/save@v6')!
    expect(save.with).toEqual({ path: lookup.with?.path, key: '${{ needs.plan.outputs.pass-key }}' })
  })

  it('reuses compiler outputs while regenerating and compiling every source revision', () => {
    const workflow = readWorkflow<'compile'>('ios-build')
    const { steps, env } = workflow.jobs.compile
    const cacheIndex = steps.findIndex((step) => step.uses === 'actions/cache/restore@v6')
    expect(cacheIndex).toBeGreaterThanOrEqual(0)
    const cache = steps[cacheIndex]!
    expect(cache.id).toBeTypeOf('string')
    expect(cache.with?.path).toBe('${{ env.CCACHE_DIR }}')
    expect(env.USE_CCACHE).toBe('1')
    expect(env.CCACHE_DIR).toBe('${{ github.workspace }}/.cache/ios-ccache')
    for (const input of ['runner.arch', 'package-lock.json', 'apps/mobile/app.json', 'apps/mobile/app.config.js', 'apps/mobile/plugins/**', 'apps/mobile/modules/**']) {
      expect(cache.with?.key).toContain(input)
    }
    expect(cache.with?.key).not.toMatch(/run_id|run_attempt/)
    const { key = '', 'restore-keys': restoreKeys = '' } = cache.with ?? {}
    expect(restoreKeys.trim()).not.toBe('')
    expect(key.startsWith(restoreKeys.trim())).toBe(true)
    expect(steps.some((step) => step.uses === 'actions/cache@v6')).toBe(false)
    const installIndex = steps.findIndex((step) => step.run?.includes('brew install ccache'))
    const prebuildIndex = steps.findIndex((step) => step.run?.includes('expo prebuild --platform ios'))
    const compileIndex = steps.findIndex((step) => step.run?.includes('xcodebuild -workspace'))
    expect(installIndex).toBeGreaterThanOrEqual(0)
    expect(installIndex).toBeLessThan(prebuildIndex)
    expect(cacheIndex).toBeLessThan(prebuildIndex)
    expect(prebuildIndex).toBeLessThan(compileIndex)
    expect(steps[prebuildIndex]?.if).toBeUndefined()
    expect(steps[compileIndex]?.if).toBeUndefined()
    const compileId = steps[compileIndex]?.id
    expect(compileId).toBeTypeOf('string')
    const saveIndex = steps.findIndex((step) => step.uses === 'actions/cache/save@v6')
    expect(saveIndex).toBeGreaterThan(compileIndex)
    const cleanBeforeSave = steps[saveIndex - 1]
    expect(cleanBeforeSave?.id).toBe('evict')
    expect(cleanBeforeSave?.if).toBe(`\${{ always() && steps.${compileId}.outcome != 'skipped' && github.ref == 'refs/heads/main' && steps.${cache.id}.outputs.cache-hit != 'true' }}`)
    expect(steps[saveIndex]?.if).toBe('${{ always() && steps.evict.outcome == \'success\' }}')
    const primaryKey = `steps.${cache.id}.outputs.cache-primary-key`
    expect(steps[saveIndex]?.with).toEqual({
      path: cache.with?.path,
      key: `\${{ steps.${compileId}.outcome == 'success' && ${primaryKey} || format('{0}-partial-{1}-{2}', ${primaryKey}, github.run_id, github.run_attempt) }}`,
    })
    expect(steps.some((step) => step.run?.includes('ccache --zero-stats'))).toBe(true)
    expect(steps.some((step) => step.run?.includes('ccache --show-stats'))).toBe(true)
    expect(workflow.on.push?.branches).toEqual(['main'])
    expect(workflow.on.push?.paths).toEqual(workflow.on.pull_request?.paths)
  })

  it('keeps credentialed TestFlight publishing manual', () => {
    const workflow = readWorkflow<'release'>('ios-release')
    expect(Object.keys(workflow.on)).toEqual(['workflow_dispatch'])
    expect(workflow.jobs.release['runs-on']).toBe(XCODE_27_HOSTED_RUNNER)
  })

  it.each([['ios-build', 'compile'], ['ios-release', 'release']] as const)('%s selects an Xcode 27 of its image and names the image and that Xcode in the compiler cache key', (name, jobName) => {
    const job = readWorkflow<typeof jobName>(name).jobs[jobName]
    expect(job['runs-on']).toBe(XCODE_27_HOSTED_RUNNER)
    const select = job.steps.find((step) => step.name === 'Select Xcode')?.run ?? ''
    const version = /xcode-select --switch \/Applications\/Xcode_(27\.\d+)\.app\/Contents\/Developer\n/.exec(select)?.[1]
    expect(version).toBeDefined()
    const prefix = `${XCODE_27_HOSTED_RUNNER}-\${{ runner.arch }}-xcode-${version}-ios-`
    const cache = job.steps.find((step) => step.id === 'compiler-cache')!
    expect(cache.with?.key?.startsWith(prefix)).toBe(true)
    expect(cache.with?.['restore-keys']?.trim().startsWith(prefix)).toBe(true)
    expect(cache.with?.key?.startsWith(cache.with['restore-keys']!.trim())).toBe(true)
  })

  it('exports the installed cache executable to compiler subprocesses', () => {
    const workflow = readWorkflow<'compile'>('ios-build')
    const script = workflow.jobs.compile.steps.find((step) => step.run?.includes('xcodebuild -workspace'))?.run
    expect(script).toBeTypeOf('string')
    const directory = mkdtempSync(join(tmpdir(), 'orbit-ios-compiler-'))
    writeFileSync(join(directory, 'ccache'), '#!/bin/sh\nexit 0\n', { mode: 0o755 })
    writeFileSync(join(directory, 'xcodebuild'), `#!/bin/sh
      : "\${CCACHE_BINARY:?Compiler subprocess must receive CCACHE_BINARY}"
      test "$CCACHE_BINARY" = "$EXPECTED_CCACHE_BINARY"
    `, { mode: 0o755 })
    try {
      expect(() => execFileSync('/bin/bash', ['-c', script!], {
        env: {
          ...process.env, PATH: `${directory}:${process.env.PATH}`, RUNNER_TEMP: directory,
          CCACHE_BINARY: '', EXPECTED_CCACHE_BINARY: join(directory, 'ccache'),
        },
        stdio: 'pipe',
      })).not.toThrow()
    } finally {
      rmSync(directory, { recursive: true, force: true })
    }
  })

  it.each(['ios-build', 'ios-release'])('%s fails the install step when every pod install attempt fails', (name) => {
    const job = Object.values(readWorkflow<string>(name).jobs).find((candidate) => candidate['runs-on'] === XCODE_27_HOSTED_RUNNER)!
    const script = job.steps.find((step) => step.name === 'Generate the iOS project and install pods')!.run!
    const directory = mkdtempSync(join(tmpdir(), 'orbit-ios-pods-'))
    const appDirectory = join(directory, 'apps/mobile')
    mkdirSync(appDirectory, { recursive: true })
    mkdirSync(join(directory, 'node_modules/.bin'), { recursive: true })
    const calls = join(directory, 'calls')
    writeFileSync(join(directory, 'node_modules/.bin/expo'), '#!/bin/sh\necho "expo $*" >> "$CALLS"\nmkdir -p ios\n', { mode: 0o755 })
    writeFileSync(join(directory, 'sleep'), '#!/bin/sh\necho "sleep $*" >> "$CALLS"\n', { mode: 0o755 })
    writeFileSync(join(directory, 'pod'), `#!/bin/sh
      echo "pod $*" >> "$CALLS"
      test "$(grep -c '^pod ' "$CALLS")" -gt "$FAILURES"
    `, { mode: 0o755 })
    const install = (failures: number) => {
      rmSync(calls, { force: true })
      const { status } = spawnSync('/bin/bash', ['-e', '-c', script], {
        cwd: appDirectory, env: { ...process.env, PATH: `${directory}:${process.env.PATH}`, CALLS: calls, FAILURES: String(failures) },
      })
      return { passed: status === 0, calls: readFileSync(calls, 'utf8').trim().split('\n') }
    }
    const prebuild = 'expo prebuild --platform ios --no-install'
    const retries = ['sleep 60', 'pod install --repo-update', 'sleep 180', 'pod install --repo-update']
    try {
      expect(install(0)).toEqual({ passed: true, calls: [prebuild, 'pod install'] })
      expect(install(2)).toEqual({ passed: true, calls: [prebuild, 'pod install', ...retries] })
      expect(install(3)).toEqual({ passed: false, calls: [prebuild, 'pod install', ...retries] })
    } finally {
      rmSync(directory, { recursive: true, force: true })
    }
  })

  it.each([
    ['no compiler calls', 0, 0, 0, 0, false],
    ['only uncacheable calls', 0, 0, 0, 4, false],
    ['cold cache misses', 1, 0, 0, 0, true],
    ['direct cache hits', 0, 1, 0, 0, true],
    ['preprocessed cache hits', 0, 0, 1, 0, true],
  ] as const)('checks cache activity with %s', (_name, misses, directHits, preprocessedHits, links, accepted) => {
    const workflow = readWorkflow<'compile'>('ios-build')
    const step = workflow.jobs.compile.steps.find((candidate) => candidate.name === 'Report compiler cache statistics')
    expect(step?.if).toBe('${{ !cancelled() }}')
    expect(step?.run).toBeTypeOf('string')
    const directory = mkdtempSync(join(tmpdir(), 'orbit-ios-cache-stats-'))
    writeFileSync(join(directory, 'ccache'), `#!/bin/sh
      case "$1" in
        --show-stats) printf 'Local storage:\n  Cache size (GB): 0.0 / 2.0 ( 0.00%%)\n' ;;
        --print-stats) printf 'cache_miss\t${misses}\ndirect_cache_hit\t${directHits}\npreprocessed_cache_hit\t${preprocessedHits}\ncalled_for_link\t${links}\n' ;;
        *) exit 2 ;;
      esac
    `, { mode: 0o755 })
    const report = () => execFileSync('/bin/bash', ['-c', step!.run!], {
      env: { ...process.env, PATH: `${directory}:${process.env.PATH}` }, stdio: 'pipe',
    })
    try {
      if (accepted) expect(report).not.toThrow()
      else expect(report).toThrow('::error::ccache recorded zero cacheable compiler calls')
    } finally {
      rmSync(directory, { recursive: true, force: true })
    }
  })

  const androidCommit = 'a'.repeat(40)

  const validateRelease = (options: {
    variant: 'staging' | 'production'; ref: string; androidVersion: string | null; platformOnlyReason?: string
    commit?: string; recordedCommit?: string | null
  }) => {
    const recorded = options.recordedCommit === null ? { sha: undefined } : { sha: options.recordedCommit ?? androidCommit }
    const workflow = readWorkflow<'release'>('ios-release')
    const step = workflow.jobs.release.steps.find((candidate) => candidate.name === 'Validate the release configuration')!
    expect(step.run).toBeTypeOf('string')
    const directory = mkdtempSync(join(tmpdir(), 'orbit-ios-dispatch-'))
    const appDirectory = join(directory, 'apps/mobile')
    mkdirSync(join(appDirectory, 'scripts'), { recursive: true })
    copyFileSync(resolve('app.json'), join(appDirectory, 'app.json'))
    for (const script of ['set-app-version.js', 'mobile-version-pair.js']) copyFileSync(resolve('scripts', script), join(appDirectory, 'scripts', script))
    writeGitHubStub(directory, {
      [options.variant]: { android: options.androidVersion ? [deploymentRecord(options.androidVersion, 'android-release', recorded)] : [], ios: [] },
      [options.variant === 'staging' ? 'production' : 'staging']: { android: [deploymentRecord('1.0.0')], ios: [] },
    })
    const run = () => execFileSync('/bin/bash', ['-c', step.run!], {
      cwd: directory, stdio: 'pipe',
      env: {
        ...iosReleaseEnvironment,
        PATH: `${directory}:${process.env.PATH ?? ''}`, ORBIT_APP_VARIANT: options.variant, GITHUB_REF: options.ref,
        GITHUB_REPOSITORY: 'owner/repository',
        ...declaredStepEnvironment(step, {
          APP_VERSION: iosReleaseEnvironment.APP_VERSION, IOS_BUILD_NUMBER: iosReleaseEnvironment.IOS_BUILD_NUMBER,
          PLATFORM_ONLY_REASON: options.platformOnlyReason ?? '', GH_TOKEN: 'test-token', SOURCE_SHA: options.commit ?? androidCommit,
        }),
      },
    })
    const buildNumber = () => {
      const config: { expo: { ios: { buildNumber: string } } } = JSON.parse(readFileSync(join(appDirectory, 'app.json'), 'utf8'))
      return config.expo.ios.buildNumber
    }
    return { run, buildNumber, cleanup: () => rmSync(directory, { recursive: true, force: true }) }
  }

  it.each([
    ['production', 'refs/heads/feature/release', false],
    ['production', 'refs/heads/main', true],
    ['staging', 'refs/heads/feature/release', true],
  ] as const)('validates %s releases from %s before signing', (variant, ref, accepted) => {
    const release = validateRelease({ variant, ref, androidVersion: '2.0.0' })
    try {
      if (accepted) {
        expect(release.run).not.toThrow()
        expect(release.buildNumber()).toBe('42')
      } else {
        expect(release.run).toThrow('Production iOS releases must run from main')
      }
    } finally {
      release.cleanup()
    }
  })

  it.each([
    ['refuses a staging version that differs from the newest Android internal version', 'staging', '1.9.0', '', 'differs from the newest Android version 1.9.0'],
    ['refuses a production version that differs from the newest Android open version', 'production', '1.9.0', '', 'differs from the newest Android version 1.9.0'],
    ['refuses when Android has no release to mirror in that environment', 'staging', null, '', 'No Android release exists to mirror'],
    ['allows the mismatch with a platform-only reason', 'staging', '1.9.0', 'iOS only crash', null],
  ] as const)('%s before it writes the version', (_name, variant, androidVersion, platformOnlyReason, refusal) => {
    const release = validateRelease({ variant, ref: 'refs/heads/main', androidVersion, platformOnlyReason })
    try {
      if (refusal === null) {
        expect(release.run).not.toThrow()
        expect(release.buildNumber()).toBe('42')
      } else {
        expect(release.run).toThrow(refusal)
        expect(release.buildNumber()).not.toBe('42')
      }
    } finally {
      release.cleanup()
    }
  })

  it.each([
    ['refuses an iOS build of another commit at the Android version', 'production', '2.0.0', '', 'b'.repeat(40), androidCommit,
      `Android 2.0.0 is built from ${androidCommit}, and this release builds ${'b'.repeat(40)}.`],
    ['allows an iOS build of the commit Android built', 'production', '2.0.0', '', androidCommit, androidCommit, null],
    ['refuses a version whose Android record names no commit', 'staging', '2.0.0', '', androidCommit, null,
      'The newest Android record of 2.0.0 names no commit'],
    ['allows an iOS-only release at a new version from any commit', 'production', '1.9.0', 'iOS only crash', 'b'.repeat(40), androidCommit, null],
  ] as const)('%s before it writes the version', (_name, variant, androidVersion, platformOnlyReason, commit, recordedCommit, refusal) => {
    const release = validateRelease({ variant, ref: 'refs/heads/main', androidVersion, platformOnlyReason, commit, recordedCommit })
    try {
      if (refusal === null) {
        expect(release.run).not.toThrow()
        expect(release.buildNumber()).toBe('42')
      } else {
        expect(release.run).toThrow(refusal)
        expect(release.buildNumber()).not.toBe('42')
      }
    } finally {
      release.cleanup()
    }
  })

  it.each(['', ' \t'])('rejects the empty Apple client ID %j before signing', (value) => {
    const workflow = readWorkflow<'release'>('ios-release')
    const script = workflow.jobs.release.steps.find((step) => step.name === 'Validate the release configuration')?.run
    expect(script).toBeTypeOf('string')
    const result = spawnSync('/bin/bash', ['-c', script!], {
      cwd: tmpdir(), encoding: 'utf8',
      env: { ...iosReleaseEnvironment, EXPO_PUBLIC_APPLE_CLIENT_ID: value },
    })
    expect(result.status).toBe(1)
    expect(result.stdout + result.stderr).toContain('::error::Missing EXPO_PUBLIC_APPLE_CLIENT_ID')
  })
})
