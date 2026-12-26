// @vitest-environment node
import { readdirSync } from 'node:fs'
import { join, resolve } from 'node:path'
import { build } from 'esbuild'
import { expect, it } from 'vitest'
import { delayLazyModules, LAZY_COMPONENT_MODULES } from '../../support/delay-lazy-modules.mjs'

const WEB_ROOT = resolve(__dirname, '../../..')
const PRODUCT_ROOTS = ['app', 'components', 'hooks', 'lib', 'stores']

const EXEMPT_WHILE_STATICALLY_IMPORTED: Record<string, string> = {
  'components/chat/message-bubble.tsx': 'the conversation imports it statically, and the warm load of a touch only runs it first. The conversation itself is delayed',
  'components/goals/goal-page-overlay.tsx': 'the conversation imports it statically, and the warm load of a touch only runs it first. The conversation itself is delayed',
  'components/ui/sheet.tsx': 'many components import Sheet statically, so it loads at collection time and not inside a test wait',
  'components/ui/virtual-rows.tsx': 'the setup of each test brings it before the test starts, so it never loads inside a test wait',
}

async function componentImports() {
  const entryPoints = PRODUCT_ROOTS.flatMap((root) =>
    readdirSync(join(WEB_ROOT, root), { recursive: true, encoding: 'utf8' })
      .filter((file) => /\.tsx?$/.test(file))
      .map((file) => join(root, file)))
  const { metafile } = await build({
    absWorkingDir: WEB_ROOT,
    entryPoints,
    outdir: 'unwritten',
    bundle: true,
    splitting: true,
    write: false,
    metafile: true,
    format: 'esm',
    jsx: 'automatic',
    packages: 'external',
    logLevel: 'silent',
  })
  const lazy = new Set<string>()
  const eager = new Set<string>()
  for (const { path, kind } of Object.values(metafile.inputs).flatMap((input) => input.imports)) {
    // WHY: an `@/` specifier that esbuild cannot resolve counts as a package, so it stays raw with no error. https://esbuild.github.io/api/#packages
    const target = path.replace(/^@\//, '')
    if (!target.startsWith('components/') || !target.endsWith('.tsx')) continue
    if (kind === 'dynamic-import') lazy.add(target)
    else eager.add(target)
  }
  return { lazy, eager }
}

function undelayedModules(lazy: Set<string>, eager: Set<string>) {
  const plugin = delayLazyModules()
  return [...lazy].filter((path) =>
    plugin.transform('', join(WEB_ROOT, path)) === undefined && !(path in EXEMPT_WHILE_STATICALLY_IMPORTED && eager.has(path)))
}

it('delays every component module that product code loads lazily', async () => {
  const { lazy, eager } = await componentImports()
  expect(undelayedModules(lazy, eager), 'delayLazyModules() leaves each module undelayed: it delays only the components/<name>.tsx files of LAZY_COMPONENT_MODULES').toEqual([])
  expect(LAZY_COMPONENT_MODULES.filter((name) => !lazy.has(`components/${name}.tsx`)), 'remove each module that no import() loads').toEqual([])
}, 60_000)

it('reports a lazy module that the plugin cannot delay, even when the list names it', () => {
  const unmatched = ['app/scratch/heavy.tsx', 'components/habits/helper.ts']
  const added = ['ui/scratch-sheet', 'app/scratch/heavy', 'habits/helper.ts']
  LAZY_COMPONENT_MODULES.push(...added)
  try {
    expect(undelayedModules(new Set(['components/ui/scratch-sheet.tsx', ...unmatched]), new Set())).toEqual(unmatched)
  } finally {
    LAZY_COMPONENT_MODULES.splice(-added.length)
  }
})
