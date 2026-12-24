import { execFileSync } from 'node:child_process'
import { mkdtempSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join, resolve } from 'node:path'
import { afterAll, beforeAll, describe, expect, it } from 'vitest'

interface SkeletonRowRender { markHex: string; gapAlpha: number; barWidth: number; barHeight: number; trailingPixels: number }
interface Render { width: number; height: number; insetPixels: number; skeletonRows: SkeletonRowRender[]; fitExact: [number, number]; fitOverflow: [number, number] }

// iPhone SE, iPhone Pro Max and iPad small family sizes, https://developer.apple.com/design/human-interface-guidelines/widgets
const smallFamilies = [[148, 148], [170, 170], [155, 155]] as const

describe.skipIf(process.platform !== 'darwin')('compiled WidgetKit render of the loading skeleton', () => {
  let directory: string
  let executable: string
  beforeAll(() => {
    directory = mkdtempSync(join(tmpdir(), 'orbit-widget-render-'))
    executable = join(directory, 'widget-render')
    const library = join(directory, 'libOrbitWidgetExtension.dylib')
    const shared = ['WidgetState', 'WidgetStore', 'WidgetTimeline', 'WidgetColors.generated'].map((name) =>
      resolve('modules/orbit-widget/ios/Shared', `${name}.swift`),
    )
    execFileSync('/usr/bin/xcrun', [
      'swiftc', '-parse-as-library', '-enable-testing', '-module-name', 'OrbitWidgetExtension',
      '-emit-module', '-emit-module-path', join(directory, 'OrbitWidgetExtension.swiftmodule'),
      '-emit-library', '-o', library,
      ...shared, resolve('modules/orbit-widget/ios/Extension/OrbitWidget.swift'),
    ], { encoding: 'utf8', timeout: 240000 })
    execFileSync('/usr/bin/xcrun', [
      'swiftc', '-parse-as-library', '-I', directory, '-L', directory, '-lOrbitWidgetExtension',
      '-Xlinker', '-rpath', '-Xlinker', directory,
      '-o', executable, resolve('__tests__/support/ios-widget-render-driver.swift'),
    ], { encoding: 'utf8', timeout: 120000 })
  }, 290000)
  afterAll(() => { if (directory) rmSync(directory, { recursive: true, force: true }) })

  it.each(smallFamilies.flatMap(([width, height]) => (['light', 'dark'] as const).map((scheme) => [width, height, scheme] as const)))(
    'keeps the 12 point insets of the skeleton rows empty at %ix%i (%s)',
    (width, height, scheme) => {
      const render = JSON.parse(execFileSync(executable, [String(width), String(height), scheme], { encoding: 'utf8', timeout: 20000 })) as Render
      expect([render.width, render.height]).toEqual([width, height])
      expect(render.insetPixels).toBe(0)
    },
  )

  it.each([
    ['light', '#DEDEE3'],
    ['dark', '#2A2A2F'],
  ] as const)('renders five skeleton bars in the %s well colour, and the footer states the habits that the list leaves out', (scheme, wellHex) => {
    const render = JSON.parse(execFileSync(executable, ['336', '300', scheme], { encoding: 'utf8', timeout: 20000 })) as Render
    expect(render.insetPixels).toBe(0)
    expect(render.fitExact).toEqual([3, 0])
    expect(render.fitOverflow).toEqual([3, 2])
    expect(render.skeletonRows).toEqual([150, 126, 102, 78, 54].map((barWidth) => ({
      markHex: wellHex,
      gapAlpha: 0,
      barWidth,
      barHeight: 12,
      trailingPixels: 0,
    })))
  })
})
