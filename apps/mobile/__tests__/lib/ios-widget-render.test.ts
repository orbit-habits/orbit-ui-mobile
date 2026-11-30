import { execFileSync } from 'node:child_process'
import { copyFileSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join, resolve } from 'node:path'
import { afterAll, beforeAll, describe, expect, it } from 'vitest'

interface Render { width: number; height: number; insetPixels: number }

// iPhone SE, iPhone Pro Max and iPad small family sizes, https://developer.apple.com/design/human-interface-guidelines/widgets
const smallFamilies = [[148, 148], [170, 170], [155, 155]] as const

describe.skipIf(process.platform !== 'darwin')('compiled WidgetKit render of the loading skeleton', () => {
  let directory: string
  let executable: string
  beforeAll(() => {
    directory = mkdtempSync(join(tmpdir(), 'orbit-widget-render-'))
    executable = join(directory, 'widget-render')
    const source = readFileSync(resolve('modules/orbit-widget/ios/Extension/OrbitWidget.swift'), 'utf8')
    const extension = join(directory, 'OrbitWidget.swift')
    writeFileSync(extension, source.replace(/^@main$/m, ''))
    const shared = ['WidgetState', 'WidgetStore', 'WidgetTimeline', 'WidgetColors.generated'].map((name) => {
      const copy = join(directory, name + '.swift')
      copyFileSync(resolve('modules/orbit-widget/ios/Shared', name + '.swift'), copy)
      return copy
    })
    execFileSync('/usr/bin/xcrun', ['swiftc', '-parse-as-library', '-o', executable, ...shared,
      extension, resolve('__tests__/support/ios-widget-render-driver.swift')], { encoding: 'utf8', timeout: 280000 })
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
})
