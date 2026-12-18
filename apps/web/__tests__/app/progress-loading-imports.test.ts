// @vitest-environment node
import path from 'node:path'
import { fileURLToPath } from 'node:url'
import { build } from 'esbuild'
import { describe, expect, it } from 'vitest'

const webRoot = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..')

async function sourcesLoadedBy(entry: string): Promise<string[]> {
  const result = await build({
    absWorkingDir: webRoot,
    entryPoints: [entry],
    bundle: true,
    write: false,
    metafile: true,
    format: 'esm',
    jsx: 'automatic',
    packages: 'external',
    tsconfig: 'tsconfig.json',
    logLevel: 'silent',
  })
  return Object.keys(result.metafile.inputs)
}

describe('Progresso loading boundary imports', () => {
  it('loads the skeleton and no Progresso screen code, so `/` does not pay for it', async () => {
    const sources = await sourcesLoadedBy('app/(app)/progress/(overview)/loading.tsx')

    expect(sources.filter((file) => file.startsWith('app/(app)/progress/_components/'))).toEqual(['app/(app)/progress/_components/progress-window-skeleton.tsx'])
    expect(sources.filter((file) => /components\/share\/|components\/ui\/bar-chart|hooks\/use-retrospective/.test(file))).toEqual([])
  })
})
