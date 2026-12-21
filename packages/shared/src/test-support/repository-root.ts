import { existsSync, readFileSync } from 'node:fs'
import { dirname, join } from 'node:path'
import { fileURLToPath } from 'node:url'

function findRepositoryRoot(directory: string): string {
  const manifest = join(directory, 'package.json')
  if (existsSync(manifest) && 'workspaces' in (JSON.parse(readFileSync(manifest, 'utf8')) as object)) return directory
  const parent = dirname(directory)
  if (parent === directory) throw new Error(`No package.json with workspaces above ${directory}`)
  return findRepositoryRoot(parent)
}

/** The repository root, found by its `workspaces` manifest, so no test depends on a fixed `../` depth. */
export const repositoryRoot = findRepositoryRoot(dirname(fileURLToPath(import.meta.url)))
