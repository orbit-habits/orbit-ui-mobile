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

describe('Calendário loading boundary imports', () => {
  it('loads the skeleton and no calendar grid code, so `/` does not pay for it', async () => {
    const sources = await sourcesLoadedBy('app/(app)/calendar/loading.tsx')

    expect(sources.filter((file) => file.startsWith('app/(app)/calendar/_components/')).sort((a, b) => a.localeCompare(b))).toEqual([
      'app/(app)/calendar/_components/calendar-header-frame.tsx',
      'app/(app)/calendar/_components/calendar-loading-skeleton.tsx',
      'app/(app)/calendar/_components/calendar-options-row.tsx',
      'app/(app)/calendar/_components/calendar-page-layout.tsx',
    ])
    expect(sources.filter((file) => /components\/calendar\/|components\/dates\/|hooks\/use-date-format|components\/ui\/segmented-control/.test(file))).toEqual([])
  })
})
