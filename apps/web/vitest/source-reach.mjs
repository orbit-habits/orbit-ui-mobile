import fs from 'node:fs'
import path from 'node:path'

const testSupportFile = /[\\/]__tests__[\\/].*\.[cm]?[jt]sx?$/
const readsDisk = /\b(?:readdirSync|readFileSync|execFileSync|spawnSync|execSync)\(/
const quoted = /(['"`])([^'"`\n$\\]{2,200})\1/g
const extensions = ['', '.ts', '.tsx', '.mjs']
const skippedTrees = ['**/node_modules/**', '**/__tests__/**']

/** Whether a test lists the web root itself (`const root = process.cwd()`), as a root of its own or as a member of a root list. */
function readsWebRoot(source) {
  const roots = [...source.matchAll(/\bconst (\w+) = process\.cwd\(\)\s*$/gm)].map((match) => match[1])
  return roots.some((root) => new RegExp(`(?:readdirSync\\(|\\[\\s*)${root}\\b`).test(source))
}

/** The existing files and directories that a test file names with a quoted path, resolved against the web root, the test directory and the repository root. */
export function pathsReadBy(source, file, webRoot) {
  const repoRoot = path.resolve(webRoot, '../..')
  const testRoot = path.join(webRoot, '__tests__')
  const found = new Set()
  for (const [, , literal] of source.matchAll(quoted)) {
    if (!/\w/.test(literal) || /^\w+:/.test(literal)) continue
    for (const base of [webRoot, path.dirname(file), repoRoot]) {
      const hit = extensions.map((extension) => path.resolve(base, literal + extension)).find((candidate) => fs.existsSync(candidate))
      if (!hit) continue
      const inside = hit.startsWith(repoRoot + path.sep) && hit !== webRoot && !hit.includes(`${path.sep}node_modules`) && hit !== testRoot && !hit.startsWith(testRoot + path.sep)
      if (inside) found.add(hit)
      break
    }
  }
  return [...found]
}

function globsFor(target, file) {
  const relative = path.relative(path.dirname(file), target).split(path.sep).join('/')
  const pattern = relative.startsWith('.') ? relative : `./${relative}`
  return fs.statSync(target).isDirectory() ? [`${pattern}/**/*`] : [pattern]
}

/**
 * Appends one lazy import.meta.glob to each `__tests__` file that reads files from disk, with an edge to each file or directory
 * tree the file names, so `vitest --changed` selects the test when one of them changes. The glob loads files as raw text, so a markdown or YAML file never goes through the JS parser. The glob is appended, so no line of the
 * test moves, and it is never called. webRoot is the absolute path of apps/web; the caller passes it because the config is also
 * imported by a test, where import.meta.url is no file URL.
 */
export function sourceReach(webRoot) {
  return {
    name: 'orbit:source-reach',
    enforce: 'pre',
    transform(code, id) {
      const file = id.split('?')[0]
      if (!testSupportFile.test(file) || !file.startsWith(path.join(webRoot, '__tests__') + path.sep) || !readsDisk.test(code)) return null
      const targets = readsWebRoot(code) ? [webRoot, ...pathsReadBy(code, file, webRoot)] : pathsReadBy(code, file, webRoot)
      if (targets.length === 0) return null
      const patterns = [...new Set(targets.flatMap((target) => globsFor(target, file))), ...skippedTrees.map((tree) => `!${tree}`)]
      return { code: `${code}\nconst __orbitSourceReach = import.meta.glob(${JSON.stringify(patterns)}, { query: '?raw' })\n`, map: null }
    },
  }
}
