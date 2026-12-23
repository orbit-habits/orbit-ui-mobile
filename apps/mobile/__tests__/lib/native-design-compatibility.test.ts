import { createHash } from 'node:crypto'
import { readFileSync } from 'node:fs'
import { createRequire } from 'node:module'
import { resolve } from 'node:path'
import ts from 'typescript'
import { describe, expect, it } from 'vitest'
import unionSources from '../fixtures/native-designs/union-source-inventory.json'
import unionPackages from '../fixtures/native-designs/union-package-inventory.json'
import unionPlugins from '../fixtures/native-designs/union-plugin-inventory.json'

const mobileRoot = resolve(import.meta.dirname, '../..')
const read = (path: string) => readFileSync(resolve(mobileRoot, path), 'utf8')
const widgetNative = read('modules/orbit-widget/android/src/main/java/org/useorbit/app/widget/OrbitWidgetModule.kt')
const widgetTypes = read('modules/orbit-widget/src/OrbitWidget.types.ts')
const callers = [
  ['legacy', '__tests__/fixtures/native-designs/legacy-widget-caller.fixture'],
  ['redesign', '__tests__/fixtures/native-designs/redesign-widget-caller.fixture'],
  ['running redesign', 'lib/orbit-widget.ts'],
] as const
const lock = JSON.parse(read('../../package-lock.json')) as {
  packages: Record<string, { version?: string }>
}
const legacyPackages = Object.fromEntries(Object.entries(unionPackages).map(([path, version]) => [path, { version }]))
const require = createRequire(import.meta.url)
const currentConfig = require('../../app.config.js')() as { runtimeVersion: string; updates: { enabled: boolean } }

function requireNativePackages(packages: typeof lock.packages) {
  for (const [path, version] of Object.entries(unionPackages)) {
    if (packages[path]?.version !== version) throw new Error(`Native version mismatch: ${path}`)
  }
}

function nativeParameters(method: string, source = widgetNative) {
  const declaration = new RegExp(`AsyncFunction\\("${method}"\\) \\{([^\\n]*?)(?:->|\\n)`).exec(source)
  if (!declaration) throw new Error(`Missing native method: ${method}`)
  return [...(declaration[1] ?? '').matchAll(/\w+:\s*(String\??|Map<String, String>)/g)].map(match => match[1]!)
}

function requireCallerArguments(path: string, source = widgetNative) {
  const caller = ts.createSourceFile(path, read(path), ts.ScriptTarget.Latest, true)
  const calls: string[] = []
  function visit(node: ts.Node) {
    if (ts.isCallExpression(node) && ts.isPropertyAccessExpression(node.expression)) {
      const method = node.expression.name.text
      const receiver = node.expression.expression.getText(caller)
      if (receiver === 'widgetModule' || receiver === 'getOrbitWidgetModule()') {
        const parameters = nativeParameters(method, source)
        const required = parameters.reduce((count, parameter, index) => parameter.endsWith('?') ? count : index + 1, 0)
        if (node.arguments.length < required || node.arguments.length > parameters.length) {
          throw new Error(`Unsupported ${method} argument count: ${node.arguments.length}`)
        }
        calls.push(method)
      }
    }
    ts.forEachChild(node, visit)
  }
  visit(caller)
  return calls.sort((left, right) => left.localeCompare(right))
}

function themeKeySets(source: string) {
  const path = resolve(mobileRoot, 'widget-contract.ts')
  const host = ts.createCompilerHost({})
  const originalRead = host.getSourceFile.bind(host)
  host.getSourceFile = (name, languageVersion, onError, shouldCreateNewSourceFile) => name === path
    ? ts.createSourceFile(name, source, ts.ScriptTarget.Latest, true)
    : originalRead(name, languageVersion, onError, shouldCreateNewSourceFile)
  const program = ts.createProgram([path], { types: [], skipLibCheck: true }, host)
  const contract = program.getSourceFile(path)!
  const checker = program.getTypeChecker()
  const declaration = contract.statements.find(statement =>
    ts.isInterfaceDeclaration(statement) && statement.name.text === 'OrbitWidgetModuleType',
  )
  if (!declaration || !ts.isInterfaceDeclaration(declaration)) throw new Error('Missing widget interface')
  const method = declaration.members.find(member => ts.isMethodSignature(member) && member.name.getText(contract) === 'syncTheme')
  if (!method || !ts.isMethodSignature(method) || !method.parameters[0]) throw new Error('Missing syncTheme colors')
  const colors = checker.getTypeAtLocation(method.parameters[0])
  return (colors.isUnion() ? colors.types : [colors]).map(type => checker.getPropertiesOfType(type).map(property => property.name).sort((left, right) => left.localeCompare(right)))
}

function callerThemeKeys(path: string) {
  const source = ts.createSourceFile(path, read(path), ts.ScriptTarget.Latest, true)
  const declaration = source.statements.find(statement => ts.isFunctionDeclaration(statement) && statement.name?.text === 'toWidgetColors')
  if (!declaration || !ts.isFunctionDeclaration(declaration)) throw new Error('Missing widget color producer')
  const result = declaration.body?.statements.find(ts.isReturnStatement)?.expression
  if (!result || !ts.isObjectLiteralExpression(result)) throw new Error('Missing widget color object')
  return result.properties.map(property => property.name!.getText(source)).sort((left, right) => left.localeCompare(right))
}

const expectedThemeKeys = [
  callerThemeKeys(callers[0][1]),
  themeKeySets(read('__tests__/fixtures/native-designs/redesign-widget-contract.fixture'))[0]!,
]
function requireThemeKeys(source: string) {
  const accepted = themeKeySets(source)
  for (const keys of expectedThemeKeys) {
    if (!accepted.some(candidate => JSON.stringify(candidate) === JSON.stringify(keys))) {
      throw new Error('Missing widget theme key form')
    }
  }
}

const iosOnlyPlugins = new Set(['./plugins/with-ios-widget'])

function auditedAppUpdateSource(source: string) {
  const unavailableCodes = `error.errorCode in setOf(
              InstallErrorCode.ERROR_API_NOT_AVAILABLE,
              InstallErrorCode.ERROR_INSTALL_UNAVAILABLE,
              InstallErrorCode.ERROR_INSTALL_NOT_ALLOWED,
              -8,
              InstallErrorCode.ERROR_PLAY_STORE_NOT_FOUND,
              InstallErrorCode.ERROR_APP_NOT_OWNED,
            )`
  expect(source).toContain(unavailableCodes)
  return source.replace(unavailableCodes, `error.errorCode == InstallErrorCode.ERROR_API_NOT_AVAILABLE ||
              error.errorCode == InstallErrorCode.ERROR_PLAY_STORE_NOT_FOUND`)
}

describe('native union accepts both widget callers', () => {
  it('enables the billing library BuildConfig used by its Android logger', () => {
    const billingGradle = readFileSync(require.resolve('expo-iap/android/build.gradle'), 'utf8')
    expect(billingGradle).toMatch(/buildFeatures\s*\{\s*buildConfig\s*=\s*true\s*\}/)
  })
  it('keeps the SDK 58 binary separate from the audited native union runtime', () => {
    requireNativePackages(legacyPackages)
    expect(() => requireNativePackages(lock.packages)).toThrow('Native version mismatch')
    expect(currentConfig.runtimeVersion).toBe('orbit-sdk-58')
    expect(currentConfig.updates.enabled).toBe(false)
  })
  it('rejects a dropped native package', () => {
    const packages = { ...legacyPackages }
    delete packages['node_modules/expo-linear-gradient']
    expect(() => requireNativePackages(packages)).toThrow('expo-linear-gradient')
  })
  it('rejects a changed native package version', () => {
    const packages = { ...legacyPackages, 'node_modules/react-native': { version: 'incompatible' } }
    expect(() => requireNativePackages(packages)).toThrow('react-native')
  })
  it('matches audited Android bridges, registrations and config plugin sources', () => {
    for (const [path, hash] of Object.entries(unionSources)) {
      const contents = readFileSync(resolve(mobileRoot, '../..', path))
      if (path === 'apps/mobile/modules/orbit-widget/expo-module.config.json') {
        const registration = JSON.parse(contents.toString()) as { platforms: string[]; android: { modules: string[] }; apple: { modules: string[] } }
        expect(registration.apple).toEqual({ modules: ['OrbitWidgetModule'] })
        expect(registration.platforms.filter((platform) => platform !== 'apple')).toEqual(['android'])
        expect(registration.android).toEqual({ modules: ['org.useorbit.app.widget.OrbitWidgetModule'] })
        expect(Object.keys(registration).sort((left, right) => left.localeCompare(right))).toEqual(['android', 'apple', 'platforms'])
      } else if (path === 'apps/mobile/modules/orbit-app-update/android/build.gradle') {
        const publication = "\ngroup = 'org.useorbit.app.update'\nversion = '1.0.0'\n"
        expect(contents.toString()).toContain(publication)
        expect(createHash('sha256').update(contents.toString().replace(publication, '')).digest('hex'), path).toBe(hash)
      } else if (path === 'apps/mobile/modules/orbit-app-update/android/src/main/java/org/useorbit/app/update/OrbitAppUpdateModule.kt') {
        expect(createHash('sha256').update(auditedAppUpdateSource(contents.toString())).digest('hex'), path).toBe(hash)
      } else {
        expect(createHash('sha256').update(contents).digest('hex'), path).toBe(hash)
      }
    }
  })
  it('rejects a native Play classifier that omits the device-state code', () => {
    const source = read('modules/orbit-app-update/android/src/main/java/org/useorbit/app/update/OrbitAppUpdateModule.kt')
    expect(() => auditedAppUpdateSource(source.replace('InstallErrorCode.ERROR_INSTALL_NOT_ALLOWED,', ''))).toThrow()
  })
  it('registers the audited config plugins', () => {
    const require = createRequire(import.meta.url)
    const config = require('../../app.config.js')() as { plugins: (string | [string, unknown])[] }
    expect(config.plugins.map(plugin => Array.isArray(plugin) ? plugin[0] : plugin).filter(plugin => !iosOnlyPlugins.has(plugin))).toEqual([
      ...unionPlugins.slice(0, -2),
      'expo-font', 'expo-secure-store', 'expo-splash-screen', 'expo-status-bar', 'expo-web-browser',
      ...unionPlugins.slice(-2),
      './plugins/with-android-widget',
    ])
  })
  for (const [design, path] of callers) {
    it(`accepts every ${design} widget call with its real argument count`, () => {
      expect(requireCallerArguments(path)).toEqual(['clearToken', 'saveToken', 'syncTheme', 'syncWidgetData'])
    })
  }
  it('rejects losing the legacy one-argument payload call', () => {
    const requiredToken = widgetNative.replace('json: String, token: String?', 'json: String, token: String')
    expect(() => requireCallerArguments(callers[0][1], requiredToken)).toThrow('syncWidgetData argument count: 1')
  })
  it('rejects losing the redesign two-argument payload call', () => {
    const noToken = widgetNative.replace('json: String, token: String?', 'json: String')
    expect(() => requireCallerArguments(callers[1][1], noToken)).toThrow('syncWidgetData argument count: 2')
  })
  it('rejects a removed widget method', () => {
    expect(() => requireCallerArguments(callers[0][1], widgetNative.replace('AsyncFunction("syncTheme")', 'AsyncFunction("removed")'))).toThrow('Missing native method: syncTheme')
  })
  for (const path of [
    'modules/orbit-widget/src/OrbitWidget.types.ts',
    '__tests__/fixtures/native-designs/redesign-widget-contract.fixture',
  ]) {
    it(`accepts the parameter types declared by ${path}`, () => {
      const contract = ts.createSourceFile(path, read(path), ts.ScriptTarget.Latest, true)
      const declaration = contract.statements.find(statement =>
        ts.isInterfaceDeclaration(statement) && statement.name.text === 'OrbitWidgetModuleType',
      )
      if (!declaration || !ts.isInterfaceDeclaration(declaration)) throw new Error('Missing widget interface')
      for (const method of declaration.members) {
        if (!ts.isMethodSignature(method)) continue
        const name = method.name.getText(contract)
        const parameters = nativeParameters(name)
        for (const [index, parameter] of method.parameters.entries()) {
          const expected = parameter.type?.kind === ts.SyntaxKind.StringKeyword ? 'String' : 'Map<String, String>'
          expect(parameters[index]?.replace('?', ''), `${name} argument ${index}`).toBe(expected)
        }
      }
    })
  }
  it('accepts the complete legacy and mode-qualified theme key sets', () => {
    requireThemeKeys(widgetTypes)
    expect(nativeParameters('syncTheme')).toEqual(['Map<String, String>'])
    expect(widgetNative).toContain('for ((token, value) in colors)')
    expect(widgetNative).toContain('editor.putString("$COLOR_KEY_PREFIX$token", value)')
  })
  it.each(['WidgetThemeColors | ', ' | WidgetThemePreferences'])('rejects losing the %s theme form', removed => {
    expect(() => requireThemeKeys(widgetTypes.replace(removed, ''))).toThrow('Missing widget theme key form')
  })
})
