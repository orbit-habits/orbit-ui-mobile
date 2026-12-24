import { readFileSync } from 'node:fs'
import { resolve } from 'node:path'
import { describe, expect, it } from 'vitest'
import { typeRoles, type TypeRole } from '../theme/type-roles'
import { repositoryRoot } from '../test-support/repository-root'

const root = repositoryRoot
const web = readFileSync(resolve(root, 'apps/web/app/globals.css'), 'utf8')

function sizes(source: string): Record<string, number> {
  return Object.fromEntries([...source.matchAll(/(--fs-[\w-]+)\s*:\s*(\d+)px/g)].map((match) => [match[1]!, Number(match[2])]))
}

describe('granted typography', () => {
  it('keeps the complete web scale closed', () => {
    expect(Object.values(sizes(web)).sort((a, b) => a - b)).toEqual([12, 14, 16, 17, 20, 22, 28, 34, 44, 60])
  })

  it('keeps each role at its drawn size', () => {
    expect(Object.fromEntries(Object.entries<TypeRole>(typeRoles).map(([name, role]) => [name, role.size]))).toEqual({
      hero: 60, display: 44, h1: 32, h2: 22, row: 16, body: 16, secondary: 14, meta: 13, eyebrow: 13, num: undefined, numXl: 44,
    })
  })

  it.each([['h2', 'h2'], ['body', 'body'], ['meta', 'meta']] as const)('gives the web class of %s the size of its role', (webRole, sharedRole) => {
    const rule = web.match(new RegExp(`\\.t-${webRole}\\s*\\{([^}]+)\\}`))?.[1]
    const rem = rule?.match(/font-size:\s*([\d.]+)rem/)?.[1]
    expect(Number(rem) * 16).toBe(typeRoles[sharedRole].size)
  })
})
