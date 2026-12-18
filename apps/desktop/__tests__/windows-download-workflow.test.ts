import { readFileSync } from 'node:fs'
import { createRequire } from 'node:module'
import { expect, it } from 'vitest'

interface Step { name?: string; uses?: string; if?: string; shell?: string; run?: string; with?: Record<string, string> }
interface Workflow { jobs: Record<string, { uses?: string; steps?: Step[] }> }
const require = createRequire(import.meta.url)
const { load } = require('js-yaml') as { load: (source: string) => Workflow }
const workflow = (name: string) => load(readFileSync(new URL(`../../../.github/workflows/${name}.yml`, import.meta.url), 'utf8'))

it.each(['desktop-build', 'desktop-release'])('%s restores verified downloads before native compilation', name => {
  const build = workflow(name).jobs.build!
  const steps = build.steps!
  const cache = steps.find(step => step.name === 'Cache Windows App SDK downloads')!
  expect(cache.uses).toBe('actions/cache/restore@v6')
  const saves = steps.filter(step => step.uses === 'actions/cache/save@v6' && step.with?.path === cache.with?.path)
  expect(saves, 'Desktop Build is the only writer: a release entry of another hash makes the cache sweep delete the build entry')
    .toHaveLength(name === 'desktop-build' ? 1 : 0)
  if (name === 'desktop-build') {
    expect(saves[0]!.if).toContain("github.ref == 'refs/heads/main'")
    expect(steps.indexOf(saves[0]!)).toBeGreaterThan(steps.findIndex(step => step.name === 'Package unsigned staging shell'))
  }
  expect(cache.if).toBe("runner.os == 'Windows'")
  const location = steps.find(step => step.name === 'Point the Windows App SDK download cache')!
  expect(location.if).toBe("runner.os == 'Windows'")
  expect(location.run).toBe('echo "ORBIT_WINDOWS_DOWNLOAD_CACHE=$RUNNER_TEMP/windows-app-sdk-downloads" >> "$GITHUB_ENV"')
  expect(steps.indexOf(location)).toBeLessThan(steps.indexOf(cache))
  expect(cache.with?.path).toBe('${{ env.ORBIT_WINDOWS_DOWNLOAD_CACHE }}')
  expect(cache.with?.key).toContain('matrix.target')
  expect(cache.with?.key).toContain("hashFiles('apps/desktop/src-tauri/native/windows/downloads.json')")
  expect(cache.with?.['restore-keys']).toBeUndefined()
  const nativeStep = steps.findIndex(step => step.run?.includes('cargo '))
  expect(steps.indexOf(cache)).toBeLessThan(nativeStep)
})

it('keeps web releases on the reusable desktop publication path without a second desktop build', () => {
  const release = workflow('release')
  expect(release.jobs['desktop-test']).toBeUndefined()
  expect(release.jobs['desktop-release']?.uses).toBe('./.github/workflows/desktop-release.yml')
})
