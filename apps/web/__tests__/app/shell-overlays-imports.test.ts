// @vitest-environment node
import path from 'node:path'
import { fileURLToPath } from 'node:url'
import { build } from 'esbuild'
import { describe, expect, it } from 'vitest'

const webRoot = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..')
const firstLoadEntries = ['app/(app)/layout.tsx', 'app/(app)/today-page-client.tsx']

async function graphOfToday() {
  const { metafile } = await build({
    absWorkingDir: webRoot,
    entryPoints: firstLoadEntries,
    bundle: true,
    write: false,
    metafile: true,
    splitting: true,
    format: 'esm',
    outdir: 'shell-overlays-bundle',
    jsx: 'automatic',
    packages: 'external',
    tsconfig: 'tsconfig.json',
    logLevel: 'silent',
  })
  const outputs = metafile.outputs
  const initial = new Set(Object.keys(outputs).filter((file) => firstLoadEntries.includes(outputs[file]!.entryPoint ?? '')))
  for (const file of initial) {
    for (const dependency of outputs[file]!.imports) {
      if (dependency.kind !== 'dynamic-import' && outputs[dependency.path]) initial.add(dependency.path)
    }
  }
  return {
    initial: [...initial].flatMap((file) => Object.keys(outputs[file]!.inputs)),
    all: Object.values(outputs).flatMap((output) => Object.keys(output.inputs)),
  }
}

describe('Shell overlay imports', () => {
  it('loads no closed overlay with `/` and keeps each one in a later chunk', async () => {
    const overlays = [
      'components/ui/trial-expired-modal.tsx',
      'components/ui/prompt-sheet.tsx',
      'components/gamification/celebration-panel.tsx',
    ]
    const graph = await graphOfToday()

    expect(overlays.filter((file) => graph.initial.includes(file))).toEqual([])
    expect(overlays.filter((file) => graph.all.includes(file))).toEqual(overlays)
  })
})
