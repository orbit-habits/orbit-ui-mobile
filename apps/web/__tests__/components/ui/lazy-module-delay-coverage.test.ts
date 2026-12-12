// @vitest-environment node
import { readdirSync } from 'node:fs'
import { join, resolve } from 'node:path'
import { build } from 'esbuild'
import { expect, it } from 'vitest'
import { LAZY_COMPONENT_MODULES } from '../../support/delay-lazy-modules.mjs'

const WEB_ROOT = resolve(__dirname, '../../..')
const PRODUCT_ROOTS = ['app', 'components', 'hooks', 'lib', 'stores']

const EXEMPT_WHILE_STATICALLY_IMPORTED: Record<string, string> = {
  'ui/sheet': 'many components import Sheet statically, so it loads at collection time and not inside a test wait',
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
    if (!target.startsWith('components/') && !target.endsWith('.tsx')) continue
    const name = target.replace(/^components\//, '').replace(/\.tsx$/, '')
    if (kind === 'dynamic-import') lazy.add(name)
    else eager.add(name)
  }
  return { lazy, eager }
}

it('delays every component module that product code loads lazily', async () => {
  const { lazy, eager } = await componentImports()
  const undelayed = [...lazy].filter((name) =>
    !LAZY_COMPONENT_MODULES.includes(name) && !(name in EXEMPT_WHILE_STATICALLY_IMPORTED && eager.has(name)))
  expect(undelayed, 'add each module to LAZY_COMPONENT_MODULES in __tests__/support/delay-lazy-modules.mjs').toEqual([])
  expect(LAZY_COMPONENT_MODULES.filter((name) => !lazy.has(name)), 'remove each module that no import() loads').toEqual([])
}, 60_000)
