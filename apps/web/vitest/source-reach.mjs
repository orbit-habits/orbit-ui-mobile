import { fileURLToPath } from 'node:url'

const graphFile = fileURLToPath(new URL('./source-reach-graph.mjs', import.meta.url))
const testFile = /[\\/]__tests__[\\/].*\.test\.tsx?$/

/**
 * Whether a test lists a web source directory (app, components, hooks, lib or stores) with readdirSync. Such a test reads the
 * files it scans from disk, so the import graph never reaches them.
 */
export function readsWebSource(source) {
  return /\breaddirSync\(/.test(source) && /['"](?:\.\.\/)*(?:app|components|hooks|lib|stores)['"/]/.test(source)
}

/**
 * Appends an import of the source graph to each test that readsWebSource, so `vitest --changed` selects the test when any
 * web source file changes. The import is appended, so no line of the test moves.
 */
export function sourceReach() {
  return {
    name: 'orbit:source-reach',
    enforce: 'pre',
    transform(code, id) {
      const file = id.split('?')[0]
      if (!testFile.test(file) || !readsWebSource(code)) return null
      return { code: `${code}\nimport ${JSON.stringify(graphFile)}\n`, map: null }
    },
  }
}
