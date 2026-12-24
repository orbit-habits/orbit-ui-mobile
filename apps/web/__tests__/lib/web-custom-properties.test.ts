import { readFileSync, readdirSync } from 'node:fs'
import { dirname, extname, relative, resolve } from 'node:path'
import ts from 'typescript'
import { afterAll, afterEach, beforeAll, describe, expect, it } from 'vitest'
import { applyThemeTokensToDOM, resolveWebThemeVariables } from '@/lib/theme-dom'
import { closeChrome, registerChromeLaunchHook, type Browser, type BrowserLaunch } from '@/__tests__/support/chromium'

const WEB_SOURCE_DIRECTORIES = ['app', 'components', 'hooks', 'lib', 'stores']
const SHARED_SOURCE_DIRECTORY = resolve(process.cwd(), '../../packages/shared/src')
const SOURCE_EXTENSIONS = new Set(['.css', '.ts', '.tsx'])
const CUSTOM_PROPERTY_REFERENCE = /var\(\s*(--[a-z0-9-]+)/g
const CSS_DECLARATION = /(--[a-z0-9-]+)\s*:/g
const LOCAL_RUNTIME_DECLARATION = /['"](--[a-z0-9-]+)['"]\s*:/g
const LAYOUTS = ['phone', 'small', 'wide']
const LAYOUT_DECLARATION = /forEachLayout\(\s*['"]([a-z0-9-]+)['"]/g
const NEXT_FONT_DECLARATION = /\bvariable\s*:\s*['"](--[a-z0-9-]+)['"]/g
const DEPENDENCY_RUNTIME_DECLARATIONS = ['--radix-dropdown-menu-content-transform-origin', '--radix-dropdown-menu-content-available-height', '--radix-select-trigger-width', '--radix-select-content-available-height', '--radix-select-content-transform-origin']

type ScannedSource = {
  path: string
  contents: string
}

function matchingValues(source: string, pattern: RegExp): string[] {
  return [...source.matchAll(pattern)].flatMap((match) => match[1] ? [match[1]] : [])
}

function sourceFiles(directory: string): ScannedSource[] {
  return readdirSync(directory, { withFileTypes: true }).flatMap((entry) => {
    const entryPath = resolve(directory, entry.name)
    if (entry.isDirectory()) return sourceFiles(entryPath)
    if (!SOURCE_EXTENSIONS.has(extname(entry.name))) return []
    return [{
      path: relative(process.cwd(), entryPath).replaceAll('\\', '/'),
      contents: readFileSync(entryPath, 'utf8'),
    }]
  })
}

function isSharedSource(sourceFile: ts.SourceFile): boolean {
  const pathFromSharedRoot = relative(SHARED_SOURCE_DIRECTORY, sourceFile.fileName)
  return pathFromSharedRoot !== '' && !pathFromSharedRoot.startsWith('..')
}

function runtimeImportBindings(importDeclaration: ts.ImportDeclaration): ts.Identifier[] {
  const clause = importDeclaration.importClause
  if (!clause || clause.isTypeOnly) return []

  const bindings = clause.name ? [clause.name] : []
  if (!clause.namedBindings) return bindings
  if (ts.isNamespaceImport(clause.namedBindings)) return [...bindings, clause.namedBindings.name]

  return [
    ...bindings,
    ...clause.namedBindings.elements
      .filter((specifier) => !specifier.isTypeOnly)
      .map((specifier) => specifier.name),
  ]
}

function sharedImports(
  sourceFile: ts.SourceFile,
  checker: ts.TypeChecker,
): ts.SourceFile[] {
  return sourceFile.statements.flatMap((statement) => {
    if (!ts.isImportDeclaration(statement)) return []

    const sharedModules = runtimeImportBindings(statement).flatMap((binding) => {
      const symbol = checker.getSymbolAtLocation(binding)
      if (!symbol) return []
      const target = checker.getAliasedSymbol(symbol)
      return (target.declarations ?? [])
        .map((declaration) => declaration.getSourceFile())
        .filter(isSharedSource)
    })

    if (
      statement.importClause?.namedBindings &&
      ts.isNamespaceImport(statement.importClause.namedBindings) &&
      sharedModules.length > 0
    ) {
      throw new Error(
        `Namespace imports cannot define the web/shared scan boundary: ${sourceFile.fileName}`,
      )
    }

    if (statement.importClause) return sharedModules
    const moduleSymbol = checker.getSymbolAtLocation(statement.moduleSpecifier)
    return (moduleSymbol?.declarations ?? [])
      .map((declaration) => declaration.getSourceFile())
      .filter(isSharedSource)
  })
}

function webReachableSharedSources(webFiles: ScannedSource[]): ScannedSource[] {
  const configPath = resolve(process.cwd(), 'tsconfig.json')
  const config = ts.getParsedCommandLineOfConfigFile(configPath, {}, {
    ...ts.sys,
    onUnRecoverableConfigFileDiagnostic(diagnostic) {
      throw new Error(ts.flattenDiagnosticMessageText(diagnostic.messageText, '\n'))
    },
  })
  if (!config) throw new Error(`Could not parse ${configPath}`)

  const program = ts.createProgram(config.fileNames, config.options)
  const checker = program.getTypeChecker()
  const pending = webFiles.flatMap(({ path }) => {
    const sourceFile = program.getSourceFile(resolve(process.cwd(), path))
    return sourceFile ? [sourceFile] : []
  })
  const sharedFiles = new Map<string, ts.SourceFile>()

  for (const sourceFile of pending) {
    for (const importedSource of sharedImports(sourceFile, checker)) {
      if (sharedFiles.has(importedSource.fileName)) continue
      sharedFiles.set(importedSource.fileName, importedSource)
      pending.push(importedSource)
    }
  }

  return [...sharedFiles.values()].map((sourceFile) => ({
    path: relative(process.cwd(), sourceFile.fileName).replaceAll('\\', '/'),
    contents: sourceFile.text,
  }))
}

function productionSources(): ScannedSource[] {
  const webFiles = WEB_SOURCE_DIRECTORIES.flatMap((directory) =>
    sourceFiles(resolve(process.cwd(), directory)),
  )
  const importedStylesheets = webFiles.filter(({ path }) => extname(path) === '.css').flatMap((file) =>
    [...file.contents.matchAll(/@import\s+["'](\.[^"']+\.css)["']/g)].map((match) => {
      const filename = resolve(process.cwd(), dirname(file.path), match[1]!)
      return { path: relative(process.cwd(), filename).replaceAll('\\', '/'), contents: readFileSync(filename, 'utf8') }
    }),
  )
  return [...webFiles, ...importedStylesheets, ...webReachableSharedSources(webFiles)]
}

function globalsStylesheet(files: ScannedSource[]): string {
  const globals = files.find(({ path }) => path === 'app/globals.css')
  if (!globals) throw new Error('app/globals.css was not scanned')
  return globals.contents
}

function declaredCustomProperties(files: ScannedSource[]): Set<string> {
  const declarations = new Set([...DEPENDENCY_RUNTIME_DECLARATIONS, ...matchingValues(globalsStylesheet(files), CSS_DECLARATION)])
  for (const mode of ['dark', 'light'] as const) {
    for (const property of Object.keys(resolveWebThemeVariables('purple', mode))) {
      declarations.add(property)
    }
  }
  for (const { path, contents } of files) {
    const found = [
      ...(extname(path) === '.css' ? matchingValues(contents, CSS_DECLARATION) : []),
      ...matchingValues(contents, LOCAL_RUNTIME_DECLARATION),
      ...matchingValues(contents, LAYOUT_DECLARATION).flatMap((name) => LAYOUTS.map((layout) => `--${name}-${layout}`)),
      ...matchingValues(contents, NEXT_FONT_DECLARATION),
    ]
    for (const property of found) declarations.add(property)
  }
  return declarations
}

function unresolvedReferences(files: ScannedSource[]): string[] {
  const declarations = declaredCustomProperties(files)
  const references = new Map<string, string[]>()
  for (const { path, contents } of files) {
    for (const property of matchingValues(contents, CUSTOM_PROPERTY_REFERENCE)) {
      const paths = references.get(property) ?? []
      if (!paths.includes(path)) paths.push(path)
      references.set(property, paths)
    }
  }

  return [...references]
    .filter(([property]) => !declarations.has(property))
    .map(([property, paths]) => `${property}: ${paths.join(', ')}`)
    .sort((left, right) => left.localeCompare(right))
}

const productionSourceFiles = productionSources()

describe('web custom properties', () => {
  let browserLaunch: BrowserLaunch | undefined
  let browser: Browser
  registerChromeLaunchHook(beforeAll, async (launch) => { browserLaunch = launch; browser = await launch })
  afterAll(async () => { await closeChrome(browserLaunch) }, 30_000)
  afterEach(() => {
    document.documentElement.className = ''
    document.documentElement.removeAttribute('style')
    document.head.innerHTML = ''
  })

  for (const mode of ['dark', 'light'] as const) {
    it(`resolves shape and shadow tokens in ${mode} mode`, async () => {
      const rootBlock = globalsStylesheet(productionSourceFiles).match(/:root\s*{([^}]+)}/)?.[1]
      if (!rootBlock) throw new Error('The :root token block was not found')
      document.head.innerHTML = `<style>:root {${rootBlock}}</style>`
      applyThemeTokensToDOM('purple', mode)

      const computed = getComputedStyle(document.documentElement)
      expect(computed.getPropertyValue('--r-card').trim()).toBe('20px')
      expect(computed.getPropertyValue('--r-well').trim()).toBe('12px')
      const page = await browser.newPage()
      try {
        await page.setContent(`${document.head.innerHTML}<div style="box-shadow:var(--sh-2)"></div><div style="box-shadow:var(--sh-3)"></div>`)
        await page.evaluate(({ className, style }) => {
          document.documentElement.className = className
          document.documentElement.style.cssText = style
        }, { className: document.documentElement.className, style: document.documentElement.style.cssText })
        const shadows = await page.locator('body > div').evaluateAll((elements) => elements.map((element) => getComputedStyle(element).boxShadow))
        expect(shadows).toEqual([
          'rgba(0, 0, 0, 0.28) 0px 4px 16px 0px',
          'rgba(0, 0, 0, 0.45) 0px 12px 40px 0px',
        ])
      } finally { await page.close() }
    })
  }

  it('declares every custom property referenced by production source', () => {
    expect(unresolvedReferences(productionSourceFiles)).toEqual([])
  })

  it('keeps undeclared tokens visible beside the known dependency runtime property', () => {
    expect(unresolvedReferences([{ path: 'app/globals.css', contents: `
      .menu { transform-origin: var(--radix-dropdown-menu-content-transform-origin); }
      .control { color: var(--orbit-undeclared); width: var(--radix-undeclared); }
    ` }])).toEqual(['--orbit-undeclared: app/globals.css', '--radix-undeclared: app/globals.css'])
  })
})
