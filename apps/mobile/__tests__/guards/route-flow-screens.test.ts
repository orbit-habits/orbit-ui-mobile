import { existsSync, readdirSync, readFileSync } from 'node:fs'
import path from 'node:path'
import { describe, expect, it } from 'vitest'

const mobileRoot = path.resolve(__dirname, '../..')
const appRoot = path.join(mobileRoot, 'app')

function routeFiles(directory: string): string[] {
  return readdirSync(directory, { withFileTypes: true }).flatMap((entry) => {
    const file = path.join(directory, entry.name)
    if (entry.isDirectory()) return entry.name.startsWith('_') ? [] : routeFiles(file)
    return /\.tsx$/.test(entry.name) && !entry.name.startsWith('_') && !entry.name.startsWith('+') ? [file] : []
  })
}

/** The files of the components that a route draws at its root, read from its `return <Name` lines and its imports from `@/components`. */
function rootComponentFiles(route: string): string[] {
  const source = readFileSync(route, 'utf8')
  const names = new Set([...source.matchAll(/return\s*\(?\s*<([A-Z]\w*)/g)].map((match) => match[1]!))
  return [...source.matchAll(/import\s*\{([^}]+)\}\s*from\s*'@\/(components\/[^']+)'/g)].flatMap(([, imported, module]) => {
    if (!imported!.split(',').some((name) => names.has(name.trim()))) return []
    const file = [`${module}.tsx`, `${module}/index.tsx`].map((candidate) => path.join(mobileRoot, candidate)).find(existsSync)
    return file ? [file] : []
  })
}

function overlayFlowScreens(file: string): string[] {
  return [...readFileSync(file, 'utf8').matchAll(/<FlowScreen\b[^>]*>/g)].map((match) => match[0]).filter((tag) => !/\bpresentation=/.test(tag))
}

// WHY: the default presentation of FlowScreen is a native Modal, and a Modal stands above each route, so a link or a notice opened its page behind it: https://reactnative.dev/docs/modal
describe('a route drawn by FlowScreen', () => {
  const routes = routeFiles(appRoot)

  it('finds the routes, Support among them', () => {
    expect(routes.map((file) => path.relative(appRoot, file))).toContain('support.tsx')
    expect(rootComponentFiles(path.join(appRoot, 'support.tsx')).map((file) => path.relative(mobileRoot, file))).toContain('components/support-flow.tsx')
  })

  it.each(routes.map((file) => [path.relative(appRoot, file), file]))('%s is a page, so a link opens over it', (_name, route) => {
    for (const file of [route, ...rootComponentFiles(route)]) {
      expect(overlayFlowScreens(file), path.relative(mobileRoot, file)).toEqual([])
    }
  })
})
