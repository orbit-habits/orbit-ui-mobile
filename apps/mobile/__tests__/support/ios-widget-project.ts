import { execFileSync } from 'node:child_process'
import { mkdtempSync, rmSync } from 'node:fs'
import { createRequire } from 'node:module'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import type { ConfigPlugin } from '@expo/config-plugins'
import { compileModsAsync } from '@expo/config-plugins'
import { loadPreviewInputs } from '../../scripts/generate-widget-preview'

const require = createRequire(import.meta.url)
const withWidget = require('../../plugins/with-ios-widget') as ConfigPlugin

export interface GeneratedIosWidgetTarget {
  targetRoot: string
  cleanup: () => void
}

export async function generateIosWidgetTarget(): Promise<GeneratedIosWidgetTarget> {
  const directory = mkdtempSync(join(tmpdir(), 'orbit-ios-widget-'))
  execFileSync('/usr/bin/tar', ['-xzf', require.resolve('expo/template.tgz'), '-C', directory, 'package/ios'])
  const projectRoot = join(directory, 'package')
  const configured = withWidget({
    name: 'HelloWorld', slug: 'orbit', scheme: 'orbit', version: '1.2.3',
    ios: { bundleIdentifier: 'org.useorbit.app', buildNumber: '42', supportsTablet: true },
  })
  await compileModsAsync(configured, { projectRoot, platforms: ['ios'] })
  return {
    targetRoot: join(projectRoot, 'ios/OrbitWidgetExtension'),
    cleanup: () => rmSync(directory, { recursive: true, force: true }),
  }
}

export async function androidWidgetDimension(): Promise<(name: string) => number> {
  const { dimensions } = await loadPreviewInputs('en', 'light')
  return (name) => {
    const value = Number.parseFloat(dimensions.get(name) ?? '')
    if (Number.isNaN(value)) throw new Error(`Android widget_dimens.xml has no ${name}`)
    return value
  }
}
