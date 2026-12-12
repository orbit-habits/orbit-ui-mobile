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
 * web source file changes. The import is appended, so no line of the test moves. graphFile is the absolute path of
 * source-reach-graph.mjs; the caller passes it because the config is also imported by a test, where import.meta.url is no file URL.
 */
export function sourceReach(graphFile) {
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
