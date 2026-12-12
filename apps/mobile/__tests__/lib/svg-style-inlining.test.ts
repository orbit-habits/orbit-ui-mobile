import { createRequire } from 'node:module'
import { describe, expect, it } from 'vitest'

const nodeRequire = createRequire(import.meta.url)

interface TestNode {
  tag: string
  props: Record<string, unknown>
  children: (TestNode | string)[]
  parent: TestNode | null
  style?: Record<string, string>
}

function node(tag: string, props: Record<string, unknown>, children: (TestNode | string)[] = []): TestNode {
  const created: TestNode = { tag, props, children, parent: null }
  for (const child of children) {
    if (typeof child === 'object') child.parent = created
  }
  return created
}

function loadInlineStyles(): (document: TestNode) => TestNode {
  const entryPath = nodeRequire.resolve('react-native-svg')
  const camelCase = (value: string) => value.replace(/-([a-z])/g, (_match, letter: string) => letter.toUpperCase())
  nodeRequire.cache[entryPath] = {
    id: entryPath,
    filename: entryPath,
    loaded: true,
    exports: { camelCase, fetchText: () => Promise.resolve(''), parse: () => null, SvgAst: () => null },
  } as unknown as NodeJS.Module
  const cssPath = nodeRequire.resolve('react-native-svg/lib/commonjs/css/css.js')
  delete nodeRequire.cache[cssPath]
  return (nodeRequire(cssPath) as { inlineStyles: (document: TestNode) => TestNode }).inlineStyles
}

describe('react-native-svg style inlining with css-what 8.1.0', () => {
  it('rejects the advisory selectors through the css-what that css-select loads', () => {
    const { parse, stringify } = createRequire(nodeRequire.resolve('css-select'))('css-what') as {
      parse: (selector: string) => unknown
      stringify: (selector: unknown) => string
    }
    expect(stringify(parse('.scope\\{\\} body'))).toBe('.scope\\{\\} body')
    expect(() => parse('.scope }body{color:red}x')).toThrow('Unmatched selector: }body{color:red}x')
  })

  it('applies a <style> rule to the matching element only', () => {
    const inlineStyles = loadInlineStyles()
    const matching = node('path', { class: 'a', d: 'M0 0' })
    const other = node('path', { class: 'b', d: 'M1 1' })
    const root = node('svg', {}, [node('style', {}, ['.a { fill: red }']), node('g', {}, [matching, other])])

    inlineStyles(root)

    expect(matching.style).toEqual({ fill: 'red' })
    expect(other.style).toBeUndefined()
  })

  it('applies combinator, id and attribute selectors', () => {
    const inlineStyles = loadInlineStyles()
    const child = node('path', { id: 'p', fill: 'red' })
    const skipped = node('path', { fill: 'blue' })
    const root = node('svg', {}, [
      node('style', {}, ['g.a > path#p { stroke-width: 2 } path[fill="red"] { stroke: green }']),
      node('g', { class: 'a' }, [child]),
      node('g', { class: 'z' }, [skipped]),
    ])

    inlineStyles(root)

    expect(child.style).toEqual({ strokeWidth: '2', stroke: 'green' })
    expect(skipped.style).toBeUndefined()
  })
})
