import { readdirSync, readFileSync, statSync } from 'node:fs'
import path from 'node:path'
import { fileURLToPath } from 'node:url'
import { describe, expect, it } from 'vitest'

const webRoot = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../../..')
const roots = ['app', 'components'].map((name) => path.join(webRoot, name))

function sourceFiles(directory: string): string[] {
  return readdirSync(directory).flatMap((name) => {
    const file = path.join(directory, name)
    if (statSync(file).isDirectory()) return sourceFiles(file)
    return file.endsWith('.tsx') ? [file] : []
  })
}

function openingTags(source: string): { tag: string; text: string; line: number }[] {
  const tags: { tag: string; text: string; line: number }[] = []
  for (const match of source.matchAll(/<([a-z][a-z0-9]*)(?=[\s/>])/g)) {
    let depth = 0
    let end = match.index
    for (; end < source.length; end += 1) {
      const character = source[end]
      if (character === '{') depth += 1
      else if (character === '}') depth -= 1
      else if (character === '>' && depth === 0 && source[end - 1] !== '=') break
    }
    tags.push({ tag: match[1]!, text: source.slice(match.index, end + 1), line: source.slice(0, match.index).split('\n').length })
  }
  return tags
}

function interpolatedClassText(text: string, source: string): string {
  const names = [...text.matchAll(/\$\{(\w+)\}/g)].map((match) => match[1]!)
  return names.flatMap((name) => source.match(new RegExp(`const ${name} = .*`))?.[0] ?? []).join(' ')
}

function isCentringRowBox(text: string, source: string): boolean {
  const classText = `${text} ${interpolatedClassText(text, source)}`
  return /(?:^|[\s"'`:])min-h-/.test(classText) || /\bminHeight\b/.test(text) ? /(?:^|[\s"'`:])items-center\b/.test(classText) : false
}

function groupRoleViolations(file: string, source: string): { roleOnNonFieldset: string[]; centringFieldset: string[] } {
  const roleOnNonFieldset: string[] = []
  const centringFieldset: string[] = []
  for (const { tag, text, line } of openingTags(source)) {
    const where = `${file}:${line}`
    const centres = isCentringRowBox(text, source)
    if (tag === 'fieldset' && centres) centringFieldset.push(where)
    if (tag !== 'fieldset' && !centres && /\brole=(?:"group"|\{[^}]*'group'[^}]*\})/.test(text)) roleOnNonFieldset.push(where)
  }
  return { roleOnNonFieldset, centringFieldset }
}

function scanSources(): { roleOnNonFieldset: string[]; centringFieldset: string[] } {
  const found = { roleOnNonFieldset: [] as string[], centringFieldset: [] as string[] }
  for (const file of roots.flatMap(sourceFiles)) {
    const result = groupRoleViolations(path.relative(webRoot, file), readFileSync(file, 'utf8'))
    found.roleOnNonFieldset.push(...result.roleOnNonFieldset)
    found.centringFieldset.push(...result.centringFieldset)
  }
  return found
}

describe('the group role', () => {
  it('names a set of related controls with a fieldset, never with role="group" on another element', () => {
    expect(scanSources().roleOnNonFieldset).toEqual([])
  })

  it('allows role="group" on a div row box that has a minimum height and centres its content', () => {
    const source = '<div role="group" className="flex min-h-[48px] items-center">x</div>'
    expect(groupRoleViolations('row.tsx', source)).toEqual({ roleOnNonFieldset: [], centringFieldset: [] })
  })

  it('keeps the habit row passing through the same rule', () => {
    const source = "const layout = 'items-center gap-0'\n<div data-testid=\"habit-row\" role=\"group\" className={`flex ${layout}`} style={{ minHeight }}>x</div>"
    expect(groupRoleViolations('habit-row.tsx', source).roleOnNonFieldset).toEqual([])
  })

  it('rejects role="group" on a div without a minimum height class', () => {
    const source = 'a\n<div role="group" className="flex items-center">x</div>'
    expect(groupRoleViolations('row.tsx', source).roleOnNonFieldset).toEqual(['row.tsx:2'])
  })

  it('rejects a fieldset that has a minimum height and centres its content, because its anonymous box does not grow', () => {
    const source = 'a\n<fieldset className="flex min-h-[48px] items-center">x</fieldset>'
    expect(groupRoleViolations('row.tsx', source).centringFieldset).toEqual(['row.tsx:2'])
  })

  it('has no fieldset that has a minimum height and centres its content', () => {
    expect(scanSources().centringFieldset).toEqual([])
  })
})
