import { createRequire } from 'node:module'
import path from 'node:path'
import { expect, it, vi } from 'vitest'
import { draggableFlatListNativeAdapter } from '@/scripts/draggable-flatlist-resolver.js'

const loadConfig = createRequire(import.meta.url)
const config = loadConfig('../../metro.config.js')
const component = loadConfig.resolve('react-native-draggable-flatlist/src/components/DraggableFlatList.tsx')
const adapter = path.resolve(import.meta.dirname, '../../lib/draggable-flatlist-native.ts')

it.each(['android', 'ios'].flatMap((platform) => ['src', 'lib/module', 'lib/commonjs'].flatMap((tree) => [
  `${tree}/components/DraggableFlatList.${tree === 'src' ? 'tsx' : 'js'}`,
  `${tree}/components/NestableDraggableFlatList.${tree === 'src' ? 'tsx' : 'js'}`,
  `${tree}/components/CellRendererComponent.${tree === 'src' ? 'tsx' : 'js'}`,
  `${tree}/constants.${tree === 'src' ? 'ts' : 'js'}`,
  `${tree}/types.${tree === 'src' ? 'ts' : 'js'}`,
].map((entry) => ({ platform, entry })))))(
  'routes package React Native imports through the native adapter: $platform, $entry', ({ platform, entry }) => {
    const origin = component.replace('src/components/DraggableFlatList.tsx', entry)
    for (const originModulePath of [origin, origin.replace(/\//g, '\\')]) {
      const context = { originModulePath, resolveRequest: vi.fn() }
      expect(config.resolver.resolveRequest(context, 'react-native', platform)).toEqual({ type: 'sourceFile', filePath: adapter })
      expect(context.resolveRequest).not.toHaveBeenCalled()
    }
  },
)

it.each([
  { platform: 'ios', moduleName: 'react-native', origin: adapter },
  { platform: 'ios', moduleName: 'react-native-reanimated', origin: component },
  { platform: 'ios', moduleName: 'react-native', origin: component.replace('react-native-draggable-flatlist', 'another-package') },
  { platform: 'web', moduleName: 'react-native', origin: component },
  { platform: null, moduleName: 'react-native', origin: component },
  { platform: 'android', moduleName: 'react-native-reanimated', origin: component },
  { platform: 'android', moduleName: 'react-native', origin: adapter },
  { platform: 'android', moduleName: 'react-native/Libraries/Utilities/Platform', origin: component },
  { platform: 'android', moduleName: 'react-native', origin: component.replace('react-native-draggable-flatlist', 'another-package') },
  { platform: 'android', moduleName: 'react-native', origin: component.replace('react-native-draggable-flatlist', 'react-native-draggable-flatlist-extra') },
  { platform: 'android', moduleName: 'react-native', origin: component.replace('src/components/DraggableFlatList.tsx', 'package.json') },
  { platform: 'android', moduleName: 'react-native', origin: component.replace('src/components/DraggableFlatList.tsx', 'lib/typescript/components/DraggableFlatList.d.ts') },
])('delegates other requests to Metro: $platform, $moduleName, $origin', ({ platform, moduleName, origin }) => {
  const resolution = { type: 'sourceFile', filePath: loadConfig.resolve('react-native') }
  const context = { originModulePath: origin, resolveRequest: vi.fn(() => resolution) }
  expect(config.resolver.resolveRequest(context, moduleName, platform)).toBe(resolution)
  expect(context.resolveRequest).toHaveBeenCalledExactlyOnceWith(context, moduleName, platform)
  expect(draggableFlatListNativeAdapter(moduleName, origin, platform)).toBeUndefined()
})
