import { readFileSync, readdirSync } from 'node:fs'
import path from 'node:path'
import { expect, it } from 'vitest'
import { repositoryRoot } from '../../test-support/repository-root'

const widgetMain = path.join(repositoryRoot, 'apps/mobile/modules/orbit-widget/android/src/main')
const layoutDirectory = path.join(widgetMain, 'res/layout')
const layouts = new Map(readdirSync(layoutDirectory)
  .map((file) => [path.basename(file, '.xml'), readFileSync(path.join(layoutDirectory, file), 'utf8')]))
const nativeCode = readdirSync(path.join(widgetMain, 'java'), { recursive: true, encoding: 'utf8' })
  .filter((file) => file.endsWith('.kt'))
  .map((file) => readFileSync(path.join(widgetMain, 'java', file), 'utf8'))

function layoutsThatNativeCodeReaches(): Set<string> {
  const reached = new Set(nativeCode.flatMap((source) => [...source.matchAll(/\bR\.layout\.(\w+)/g)].map((match) => match[1]!)))
  for (const layout of reached) {
    for (const match of (layouts.get(layout) ?? '').matchAll(/"@layout\/(\w+)"/g)) reached.add(match[1]!)
  }
  return reached
}

it('ships exactly the widget layouts that the native code selects or includes', () => {
  const sorted = (names: Iterable<string>) => [...names].sort((left, right) => left.localeCompare(right))
  expect(sorted(layoutsThatNativeCodeReaches())).toEqual(sorted(layouts.keys()))
})
