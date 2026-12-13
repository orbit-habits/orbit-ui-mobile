import fs from 'node:fs'
import path from 'node:path'

const codeFile = /\.[cm]?[jt]sx?$/
const testOrSpecFile = /\.(?:test|spec)\.[^\\/]+$/
const readsDisk = /\b(?:readdirSync|readFileSync|execFileSync|spawnSync|execSync)\(/
const quoted = /(['"`])([^'"`\n$\\]{2,200})\1/g
const extensions = ['', '.ts', '.tsx', '.mjs']
// Vite parses these or loads them as assets. Any other file a glob reaches (Markdown, Rust, Kotlin, XML) gets an empty module, because Vitest transforms each edge to build the graph and the JS parser rejects them.
const loadableFile = /\.(?:[cm]?[jt]sx?|json|css|svg|png|jpe?g|gif|webp|avif|ico|woff2?|ttf|otf)$/
const skippedTrees = ['**/node_modules/**', '**/__tests__/**']

/** Whether a test lists the web root itself (`const root = process.cwd()`), as a root of its own or as a member of a root list. */
function readsWebRoot(source) {
  const roots = [...source.matchAll(/\bconst (\w+) = process\.cwd\(\)\s*$/gm)].map((match) => match[1])
  return roots.some((root) => new RegExp(`(?:readdirSync\\(|\\[\\s*)${root}\\b`).test(source))
}

function isSupportFile(hit) {
  return fs.statSync(hit).isFile() && !testOrSpecFile.test(hit)
}

/** The existing files and directories that a test file names with a quoted path, resolved against the web root, the test directory and the repository root. */
export function pathsReadBy(source, file, webRoot) {
  const repoRoot = path.resolve(webRoot, '../..')
  const testRoot = path.join(webRoot, '__tests__')
  const found = new Set()
  for (const [, , literal] of source.matchAll(quoted)) {
    if (!/\w/.test(literal) || /^\w+:/.test(literal)) continue
    const bases = literal.startsWith('../') ? [path.dirname(file), webRoot, repoRoot] : [webRoot, path.dirname(file), repoRoot]
    for (const base of bases) {
      const hits = extensions.map((extension) => path.resolve(base, literal + extension)).filter((candidate) => fs.existsSync(candidate))
      if (hits.length === 0) continue
      for (const hit of hits) {
        const inRepo = hit.startsWith(repoRoot + path.sep) && hit !== webRoot && !hit.includes(`${path.sep}node_modules`)
        const inTests = hit === testRoot || hit.startsWith(testRoot + path.sep)
        if (inRepo && (!inTests || isSupportFile(hit))) found.add(hit)
      }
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

function globDeclaration(name, targets, file, excluded) {
  const patterns = [...new Set(targets.flatMap((target) => globsFor(target, file))), ...excluded.map((tree) => `!${tree}`)]
  return `const ${name} = import.meta.glob(${JSON.stringify(patterns)})`
}

/**
 * Appends lazy import.meta.glob declarations to each `__tests__` file (and `e2e` support file) that reads files from disk,
 * with an edge to each file or directory tree the file names, so `vitest --changed` selects the test when one of them changes.
 * The globs are appended, so no line of the test moves, and they are never called. webRoot is the absolute path of apps/web;
 * the caller passes it because the config is also imported by a test, where import.meta.url is no file URL.
 */
export function sourceReach(webRoot) {
  const repoRoot = path.resolve(webRoot, '../..')
  const testRoot = path.join(webRoot, '__tests__')
  const e2eRoot = path.join(webRoot, 'e2e')
  return {
    name: 'orbit:source-reach',
    enforce: 'pre',
    transform(code, id) {
      const reachedFile = !id.includes('?') && !id.includes('node_modules') && id.startsWith(repoRoot + path.sep)
      if (reachedFile && !loadableFile.test(id)) return { code: 'export default \'\'', map: null }
      // A shebang line breaks the import helper that Vite prepends to a script with a dynamic import. The comment keeps each line number.
      if (reachedFile && code.startsWith('#!')) return { code: `//${code.slice(2)}`, map: null }
      const file = id.split('?')[0]
      const inTests = file.startsWith(testRoot + path.sep)
      const inE2eSupport = file.startsWith(e2eRoot + path.sep) && !testOrSpecFile.test(file)
      if (!codeFile.test(file) || (!inTests && !inE2eSupport) || !readsDisk.test(code)) return null
      const rawTargets = readsWebRoot(code) ? [webRoot, ...pathsReadBy(code, file, webRoot)] : pathsReadBy(code, file, webRoot)
      const targets = rawTargets.filter((target) => target !== file)
      if (targets.length === 0) return null
      const supportTargets = targets.filter((target) => target.startsWith(testRoot + path.sep))
      const outsideTargets = targets.filter((target) => !target.startsWith(testRoot + path.sep))
      const declarations = []
      if (outsideTargets.length > 0) declarations.push(globDeclaration('__orbitSourceReach', outsideTargets, file, skippedTrees))
      if (supportTargets.length > 0) {
        declarations.push(globDeclaration('__orbitSupportReach', supportTargets, file, skippedTrees.filter((tree) => tree !== '**/__tests__/**')))
      }
      return { code: `${code}\n${declarations.join('\n')}\n`, map: null }
    },
  }
}
