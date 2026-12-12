import path from 'node:path'

const testFile = /[\\/]__tests__[\\/].*\.test\.tsx?$/

/**
 * Whether a test lists a web source directory (app, components, hooks, lib or stores) with readdirSync. Such a test reads the
 * files it scans from disk, so the import graph never reaches them.
 */
export function readsWebSource(source) {
  return /\breaddirSync\(/.test(source) && /['"](?:\.\.\/)*(?:app|components|hooks|lib|stores)['"/]/.test(source)
}

/** Whether a test lists the web root itself, as a root of its own or as a member of a root list. */
function readsWebRoot(source) {
  const roots = [...source.matchAll(/\bconst (\w+) = process\.cwd\(\)\s*$/gm)].map((match) => match[1])
  return roots.some((root) => new RegExp(`(?:readdirSync\\(|\\[\\s*)${root}\\b`).test(source))
}

const graphs = [
  { file: 'source-reach-graph.mjs', reads: readsWebSource },
  { file: 'source-reach-e2e-layout-graph.mjs', reads: (source) => /['"](?:\.\.\/)*e2e\/layout['"/]/.test(source) },
  { file: 'source-reach-web-graph.mjs', reads: readsWebRoot },
  { file: 'source-reach-shared-graph.mjs', reads: (source) => /['"/]packages\/shared\/src['"/]/.test(source) },
]

/**
 * Appends an import of each source graph whose root a test lists with readdirSync, so `vitest --changed` selects the test when
 * a file under that root changes. The import is appended, so no line of the test moves. graphDirectory is the absolute path of
 * the directory of the graphs; the caller passes it because the config is also imported by a test, where import.meta.url is no file URL.
 */
export function sourceReach(graphDirectory) {
  return {
    name: 'orbit:source-reach',
    enforce: 'pre',
    transform(code, id) {
      const file = id.split('?')[0]
      if (!testFile.test(file) || !/\breaddirSync\(/.test(code)) return null
      const imports = graphs.filter(({ reads }) => reads(code)).map(({ file: graph }) => `import ${JSON.stringify(path.join(graphDirectory, graph))}\n`)
      return imports.length === 0 ? null : { code: `${code}\n${imports.join('')}`, map: null }
    },
  }
}
