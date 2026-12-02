import { readFileSync } from 'node:fs'
import { createRequire } from 'node:module'
import path from 'node:path'
import { describe, expect, it } from 'vitest'

const reanimatedRoot = path.dirname(createRequire(import.meta.url).resolve('react-native-reanimated/package.json'))
const nodesManager = readFileSync(
  path.join(reanimatedRoot, 'android/src/main/java/com/swmansion/reanimated/NodesManager.kt'),
  'utf8',
)
const rootManifest = JSON.parse(readFileSync(path.resolve(__dirname, '../../../package.json'), 'utf8')) as {
  scripts: Record<string, string>
  dependencies: Record<string, string>
}

function blockAfter(source: string, opening: string): string {
  const found = source.indexOf(opening)
  if (found < 0) throw new Error(`NodesManager.kt has no "${opening}"`)
  const start = found + opening.length
  let depth = 1
  for (let index = start; index < source.length; index++) {
    if (source[index] === '{') depth++
    if (source[index] === '}') depth--
    if (depth === 0) return source.slice(start, index)
  }
  throw new Error(`NodesManager.kt never closes "${opening}"`)
}

describe('Reanimated event flush patch', () => {
  const uiThreadBranch = blockAfter(
    blockAfter(nodesManager, 'override fun onEventDispatch(event: Event<*>) {'),
    'if (UiThreadUtil.isOnUiThread()) {',
  )

  it('flushes on the UI thread only when a worklet waits for the event', () => {
    expect(uiThreadBranch).toMatch(
      /if \(eventName != null && nativeProxy\.isAnyHandlerWaitingForEvent\(eventName, event\.viewTag\)\) \{\s*performOperationsRespectingDrawPass\(\)\s*\} else \{\s*startUpdatingOnAnimationFrame\(\)\s*\}/,
    )
    expect(uiThreadBranch.match(/perform\w*Operations\w*\(/g)).toHaveLength(1)
  })

  it('applies the patch on each install and fails the install when it does not apply', () => {
    expect(rootManifest.scripts.postinstall).toBe('patch-package --error-on-fail')
    expect(rootManifest.dependencies['patch-package']).toBe('8.0.1')
  })
})
