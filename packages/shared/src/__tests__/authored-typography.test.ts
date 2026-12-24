import { execFileSync } from 'node:child_process'
import { existsSync, mkdirSync, mkdtempSync, readFileSync, readdirSync, rmSync, writeFileSync } from 'node:fs'
import { createRequire } from 'node:module'
import { tmpdir } from 'node:os'
import { resolve, relative, dirname } from 'node:path'
import libCoverage from 'istanbul-lib-coverage'
import libReport from 'istanbul-lib-report'
import reports from 'istanbul-reports'
import ts from 'typescript'
import { describe, expect, it } from 'vitest'
import { repositoryRoot } from '../test-support/repository-root'

const root = repositoryRoot
const gitExecutable = resolve(createRequire(import.meta.url)('which').sync('git'))
const scale = new Set([12, 13, 14, 15, 16, 17, 20, 22, 23, 24, 27, 28, 32, 34, 44, 60])
const widgetScale = new Set([12, 14, 16, 17, 20, 22, 28, 34, 44, 60])
const kitFiles = new Set(['apps/web/app/kit.css', 'apps/mobile/lib/theme.ts'])
const widgetDirectory = 'apps/mobile/modules/orbit-widget/android/src/main'
const widgetCanonicalLayout = `${widgetDirectory}/res/layout/widget_layout.xml`
const exceptions = [
  { path: 'apps/web/components/command/command-habit-items.tsx', size: 18, element: 'habitLeading.span[1].className' },
  { path: 'apps/web/components/chat/chat.css', size: 36, element: '.cv-thread .k-band strong' },
  { path: 'apps/mobile/components/share/share-card.tsx', size: 132, element: 'createStyles.primaryValue.fontSize' },
  { path: 'apps/web/components/share/share-card.tsx', size: 132, element: 'share-card-figure[1].style.fontSize' },
  { path: 'apps/mobile/components/share/share-card.tsx', size: 104, element: 'createStyles.primaryValueLong.fontSize' },
  { path: 'apps/web/components/share/share-card.tsx', size: 104, element: 'share-card-figure[1].style.fontSize' },
  { path: 'apps/mobile/components/share/share-poster.tsx', size: 124, element: 'styles.figure.fontSize' },
  { path: 'apps/mobile/components/share/share-poster.tsx', size: 100, element: 'styles.figureLong.fontSize' },
  { path: 'apps/mobile/components/share/share-poster.tsx', size: 18, element: 'styles.value.fontSize' },
  { path: 'apps/web/components/share/share-poster.tsx', size: 100, element: 'share-card-figure[1].style.fontSize' },
  { path: 'apps/web/components/share/share-poster.tsx', size: 124, element: 'share-card-figure[1].style.fontSize' },
  { path: 'apps/web/components/share/share-poster.tsx', size: 18, element: 'share-card-figure[2].style.fontSize' },
  { path: 'apps/web/components/share/share-poster.tsx', size: 18, element: 'share-card-figure[3].style.fontSize' },
  { path: 'apps/mobile/modules/orbit-widget/android/src/main/res/layout/widget_item.xml', size: 15, element: '@+id/item_title' },
  { path: 'apps/mobile/modules/orbit-widget/android/src/main/res/layout/widget_item.xml', size: 13, element: '@+id/item_children_badge' },
  { path: 'apps/mobile/modules/orbit-widget/android/src/main/res/layout/widget_header.xml', size: 15, element: '@+id/widget_streak' },
  { path: 'apps/mobile/modules/orbit-widget/android/src/main/res/layout/widget_body.xml', size: 15, element: '@+id/widget_empty_text' },
]

type AuthoredSize = { size: number; element: string }

function scaleOf(path: string): ReadonlySet<number> {
  return path.startsWith(widgetDirectory) ? widgetScale : scale
}

function authoredFiles(directory: string): string[] {
  return execFileSync(gitExecutable, ['ls-files', '--cached', '--others', '--exclude-standard', '-z', '--', '.'], { cwd: directory, encoding: 'utf8' })
    .split('\0')
    .filter((path) => /\.(?:tsx?|jsx?|css|xml|svg)$/.test(path) && !/\.(?:test|type-test)\./.test(path))
    .filter((path) => !path.split('/').slice(0, -1).some((segment) => ['node_modules', '__tests__', 'test-mocks', 'test-support', 'e2e', '.next', '.expo', 'build', '.gradle'].includes(segment)))
    .map((path) => resolve(directory, path))
    .filter(existsSync)
}

function literalSizes(expression: ts.Expression): number[] {
  if (ts.isNumericLiteral(expression)) return [Number(expression.text)]
  if (ts.isStringLiteral(expression)) {
    const match = expression.text.match(/^([\d.]+)(px|rem)$/)
    return match ? [Number(match[1]) * (match[2] === 'rem' ? 16 : 1)] : []
  }
  if (ts.isConditionalExpression(expression)) return [...literalSizes(expression.whenTrue), ...literalSizes(expression.whenFalse)]
  return []
}

function* ancestors(node: ts.Node): Generator<ts.Node> {
  let current = node
  while (!ts.isSourceFile(current)) {
    yield current
    current = current.parent
  }
}

function jsxIdentity(node: ts.JsxOpeningElement | ts.JsxSelfClosingElement, syntax: ts.SourceFile): string {
  const testId = node.attributes.properties.find((attribute) => ts.isJsxAttribute(attribute) && attribute.name.getText(syntax) === 'data-testid')
  const preceding = syntax.text.slice(0, node.getStart(syntax))
  if (testId && ts.isJsxAttribute(testId) && testId.initializer && ts.isStringLiteral(testId.initializer)) {
    const identifier = testId.initializer.text
    const count = [...preceding.matchAll(/data-testid\s*=\s*["']([^"']+)["']/g)].filter((match) => match[1] === identifier).length
    return `${identifier}[${count + 1}]`
  }
  const tag = node.tagName.getText(syntax)
  const count = preceding.match(new RegExp(`<${tag}(?=[\\s>])`, 'g'))?.length ?? 0
  const owner = [...ancestors(node)].find((ancestor) => ts.isFunctionDeclaration(ancestor) || ts.isFunctionExpression(ancestor))
  const name = owner && (ts.isFunctionDeclaration(owner) || ts.isFunctionExpression(owner)) ? owner.name?.getText(syntax) : undefined
  return [name, `${tag}[${count + 1}]`].filter(Boolean).join('.')
}

function declarationIdentity(node: ts.Node, syntax: ts.SourceFile): string {
  const parts: string[] = []
  for (const ancestor of ancestors(node)) {
    if (ts.isPropertyAssignment(ancestor) || ts.isJsxAttribute(ancestor)) parts.unshift(ancestor.name.getText(syntax).replaceAll(/['"]/g, ''))
    if (ts.isJsxOpeningElement(ancestor) || ts.isJsxSelfClosingElement(ancestor)) return [jsxIdentity(ancestor, syntax), ...parts].join('.')
    if ((ts.isFunctionDeclaration(ancestor) || ts.isFunctionExpression(ancestor) || ts.isMethodDeclaration(ancestor)) && ancestor.name) {
      parts.unshift(ancestor.name.getText(syntax))
      break
    }
    if (ts.isVariableDeclaration(ancestor)) parts.unshift(ancestor.name.getText(syntax))
  }
  return parts.join('.')
}

function androidFontSize(path: string, name: string): number {
  const directory = resolve(dirname(resolve(root, path)), '../values')
  const dimensions = readdirSync(directory).filter((file) => file.endsWith('.xml')).flatMap((file) => {
    const source = readFileSync(resolve(directory, file), 'utf8')
    return [...source.matchAll(/<dimen name="([^"]+)">([\d.]+)sp<\/dimen>/g)]
  })
  const value = dimensions.find((dimension) => dimension[1] === name)?.[2]
  if (value === undefined) throw new Error(`Unresolved font dimension ${name} in ${path}`)
  return Number(value)
}

function markupSizes(source: string, path: string): AuthoredSize[] {
  const counts = new Map<string, number>()
  return [...source.matchAll(/<([\w:-]+)\b([^>]*?)>/g)].flatMap((tag) => {
    const ordinal = (counts.get(tag[1]!) ?? 0) + 1
    counts.set(tag[1]!, ordinal)
    const element = tag[2]!.match(/(?:android:id|id)=["']([^"']+)["']/)?.[1] ?? `${tag[1]!}[${ordinal}]`
    return [...tag[2]!.matchAll(/(?:font-size|android:textSize)=["']([^"']+)["']/g)].flatMap((match) => {
      const literal = match[1]!.match(/^([\d.]+)(?:sp|px)?$/)?.[1]
      if (literal !== undefined) return [{ size: Number(literal), element }]
      const dimension = match[1]!.match(/^@dimen\/(\w+)$/)?.[1]
      return dimension ? [{ size: androidFontSize(path, dimension), element }] : []
    })
  })
}

function authoredSizes(source: string, path: string): AuthoredSize[] {
  if (/\.(?:xml|svg)$/.test(path)) return markupSizes(source, path)
  if (/\.css$/.test(path)) {
    return [...source.matchAll(/([^{}]+)\{([^{}]*)\}/g)].flatMap((rule) => [...rule[2]!.matchAll(/font-size:\s*([\d.]+)(px|rem)/g)].map((match) => ({ size: Number(match[1]) * (match[2] === 'rem' ? 16 : 1), element: rule[1]!.trim() })))
  }
  const values = markupSizes(source, path)
  const syntax = ts.createSourceFile(path, source, ts.ScriptTarget.Latest, true, ts.ScriptKind.TSX)
  function visit(node: ts.Node) {
    if (ts.isPropertyAssignment(node) && node.name.getText(syntax).replaceAll(/['"]/g, '') === 'fontSize') {
      values.push(...literalSizes(node.initializer).map((size) => ({ size, element: declarationIdentity(node, syntax) })))
    }
    if (ts.isStringLiteral(node) || ts.isNoSubstitutionTemplateLiteral(node) || ts.isTemplateHead(node) || ts.isTemplateMiddle(node) || ts.isTemplateTail(node)) {
      values.push(...[...node.getText(syntax).matchAll(/(?:text-\[|font-size:\s*)([\d.]+)(px|rem)/g)].map((match) => ({ size: Number(match[1]) * (match[2] === 'rem' ? 16 : 1), element: declarationIdentity(node, syntax) })))
    }
    ts.forEachChild(node, visit)
  }
  visit(syntax)
  return values
}

function violations(source: string, path: string): AuthoredSize[] {
  return authoredSizes(source, path).filter(({ size, element }) => !scaleOf(path).has(size) && !kitFiles.has(path) && !exceptions.some((entry) => entry.path === path && entry.size === size && entry.element === element))
}

describe('authored app typography', () => {
  it.each(['mobile', 'web'])('excludes ignored %s reports produced by the coverage reporter while retaining authored files', (platform) => {
    const repository = mkdtempSync(resolve(tmpdir(), 'authored-typography-'))
    try {
      execFileSync(gitExecutable, ['init', '--quiet', repository])
      const directory = resolve(repository, 'apps', platform)
      mkdirSync(resolve(directory, 'components'), { recursive: true })
      const tracked = resolve(directory, 'components', 'label.tsx')
      const untracked = resolve(directory, 'components', 'new label.tsx')
      const deleted = resolve(directory, 'components', 'deleted.tsx')
      writeFileSync(tracked, 'export const style = { fontSize: 10 }')
      writeFileSync(deleted, 'export const style = { fontSize: 10 }')
      execFileSync(gitExecutable, ['add', '--', tracked, deleted], { cwd: repository })
      rmSync(deleted)
      writeFileSync(untracked, 'export const style = { fontSize: 11 }')
      mkdirSync(resolve(directory, '__tests__'))
      writeFileSync(resolve(directory, '__tests__', 'label.tsx'), 'export const style = { fontSize: 10 }')
      writeFileSync(resolve(repository, '.gitignore'), `${readFileSync(resolve(root, '.gitignore'), 'utf8')}\nlabel.tsx\n`)
      reports.create('lcov').execute(libReport.createContext({
        dir: resolve(directory, 'coverage'),
        coverageMap: libCoverage.createCoverageMap(),
      }))
      const stylesheet = resolve(directory, 'coverage', 'lcov-report', 'base.css')
      expect(violations(readFileSync(stylesheet, 'utf8'), stylesheet)).toContainEqual({ size: 10, element: '.fraction' })
      const files = authoredFiles(directory).sort((left, right) => left.localeCompare(right))
      expect(files).toEqual([tracked, untracked].sort((left, right) => left.localeCompare(right)))
      expect(files).not.toContain(stylesheet)
      expect(files.flatMap((file) => violations(readFileSync(file, 'utf8'), file))).toEqual([
        { size: 10, element: 'style.fontSize' },
        { size: 11, element: 'style.fontSize' },
      ])
    } finally {
      rmSync(repository, { recursive: true, force: true })
    }
  })

  it('reads named Android font dimensions from the shipped widget resources', () => {
    const path = 'apps/mobile/modules/orbit-widget/android/src/main/res/layout/widget_item.xml'
    const source = readFileSync(resolve(root, path), 'utf8')
    expect(authoredSizes(source, path)).toContainEqual({ size: 15, element: '@+id/item_title' })
    expect(authoredSizes(source, path)).toContainEqual({ size: 13, element: '@+id/item_children_badge' })
  })

  it('rejects a widget children badge at the habit title exception size', () => {
    const path = 'apps/mobile/modules/orbit-widget/android/src/main/res/layout/widget_item.xml'
    const source = readFileSync(resolve(root, path), 'utf8')
    const mutated = source.replace(/(android:id="@\+id\/item_children_badge"[\s\S]*?android:textSize=")@dimen\/widget_day_text_size"/, (_match, prefix: string) => `${prefix}15sp"`)
    expect(mutated).not.toBe(source)
    expect(violations(mutated, path)).toEqual([{ size: 15, element: '@+id/item_children_badge' }])
    expect(authoredSizes(mutated, path)).toContainEqual({ size: 15, element: '@+id/item_title' })
  })

  it('scans every widget layout resource, the canonical layout included', () => {
    const layoutDirectory = resolve(root, widgetDirectory, 'res/layout')
    const scanned = new Set(authoredFiles(resolve(root, 'apps', 'mobile')))
    expect(scanned).toContain(resolve(root, widgetCanonicalLayout))
    expect(readdirSync(layoutDirectory).filter((file) => !scanned.has(resolve(layoutDirectory, file)))).toEqual([])
  })

  it('rejects drawn header and streak sizes outside their owning resource files', () => {
    const path = `${widgetDirectory}/res/layout/widget_header.xml`
    const source = readFileSync(resolve(root, path), 'utf8')
    const drawn = authoredSizes(source, path).filter(({ size }) => !widgetScale.has(size))
    expect(drawn).toEqual([{ size: 15, element: '@+id/widget_streak' }])
    expect(violations(source, widgetCanonicalLayout)).toEqual(drawn)
    expect(violations(source, `${widgetDirectory}/res/layout/widget_body.xml`)).toEqual(drawn)
  })

  it('retains element boundaries for resource fonts in each widget header variant', () => {
    for (const header of ['widget_header']) {
      const path = `${widgetDirectory}/res/layout/${header}.xml`
      const source = readFileSync(resolve(root, path), 'utf8')
      expect(violations(source, path)).toEqual([])
      const mutated = source.replace(/(android:id="@\+id\/widget_subtitle"[\s\S]*?android:textSize=")@dimen\/widget_label_text_size"/,
        (_match, prefix: string) => `${prefix}@dimen/widget_title_text_size"`)
      expect(mutated).not.toBe(source)
      expect(violations(mutated, path)).toEqual([{ size: 15, element: '@+id/widget_subtitle' }])
    }
  })

  it('rejects the drawn empty message size on another body element', () => {
    const path = `${widgetDirectory}/res/layout/widget_body.xml`
    const source = readFileSync(resolve(root, path), 'utf8')
    expect(violations(source, path)).toEqual([])
    const mutated = source.replace('@+id/widget_empty_text', '@+id/widget_other_text')
    expect(mutated).not.toBe(source)
    expect(violations(mutated, path)).toEqual([{ size: 15, element: '@+id/widget_other_text' }])
  })

  it('rejects a secondary share figure at the primary figure exception size', () => {
    const path = 'apps/web/components/share/share-card.tsx'
    const source = readFileSync(resolve(root, path), 'utf8')
    const mutated = source.replace('fontSize: 34', 'fontSize: 132')
    expect(mutated).not.toBe(source)
    expect(violations(mutated, path)).toEqual([{ size: 132, element: 'share-card-figure[2].style.fontSize' }])
  })

  it.each(['mobile', 'web'])('keeps every authored %s size on the closed scale or its named element', (platform) => {
    const found = authoredFiles(resolve(root, 'apps', platform)).flatMap((file) => {
      const path = relative(root, file).replaceAll('\\', '/')
      return violations(readFileSync(file, 'utf8'), path).map((declaration) => ({ path, ...declaration }))
    })
    expect(found).toEqual([])
  })

  it('recognizes fractional pixels, rems, conditional branches and arbitrary text classes', () => {
    expect(authoredSizes(`const style = { fontSize: 10.5 }; const other = { fontSize: mono ? 13 : 14 }; const rem = { fontSize: '0.8125rem' }; const label = 'text-[15px]'`, 'sample.tsx').map(({ size }) => size)).toEqual([10.5, 13, 14, 13, 15])
    expect(authoredSizes('a { font-size: 0.8125rem } b { font-size: 18px }', 'sample.css')).toEqual([{ size: 13, element: 'a' }, { size: 18, element: 'b' }])
    expect(authoredSizes('<TextView android:textSize="11sp" /><text font-size="13" />', 'sample.xml')).toEqual([{ size: 11, element: 'TextView[1]' }, { size: 13, element: 'text[1]' }])
  })

  it.each(exceptions)('keeps the $path exception on its named element', ({ path, size, element }) => {
    const named = authoredSizes(readFileSync(resolve(root, path), 'utf8'), path).filter((declaration) => declaration.element === element)
    const allowed = exceptions.filter((entry) => entry.path === path && entry.element === element).map((entry) => entry.size)
    expect(named.map((declaration) => declaration.size)).toContain(size)
    expect(named.every((declaration) => allowed.includes(declaration.size))).toBe(true)
  })
})
