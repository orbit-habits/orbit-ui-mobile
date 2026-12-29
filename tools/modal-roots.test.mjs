import { readFileSync, readdirSync } from 'node:fs'
import { dirname, join, relative } from 'node:path'
import { fileURLToPath } from 'node:url'
import assert from 'node:assert/strict'
import { it } from 'node:test'

const web = join(dirname(fileURLToPath(import.meta.url)), '../apps/web')
const overlayRoots = new Set([
  'components/ui/moment-overlay.tsx',
  'components/command/command-palette-dialog.tsx',
  'components/pro/prompt-moment-page.tsx',
  'components/shell/shell-wide.tsx',
  'app/(app)/wrapped/_components/wrapped-player.tsx',
])

it('assigns modal semantics only in the overlay roots that manage focus', () => {
  const stray = ['app', 'components'].flatMap((directory) =>
    readdirSync(join(web, directory), { recursive: true, withFileTypes: true })
      .filter((entry) => entry.isFile() && entry.name.endsWith('.tsx'))
      .map((entry) => join(entry.parentPath, entry.name))
      .filter((file) => !overlayRoots.has(relative(web, file)) && /\baria-modal\s*=/.test(readFileSync(file, 'utf8')))
      .map((file) => relative(web, file)),
  )
  assert.deepEqual(stray, [])
})
