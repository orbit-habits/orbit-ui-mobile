import { readdirSync, readFileSync } from 'node:fs'
import { join, relative, resolve } from 'node:path'
import { expect, it } from 'vitest'

const root = resolve(__dirname, '../..')
const allowed = new Set([
  'components/ui/failure-screen.tsx',
  'components/ui/update-available-banner.tsx',
  'hooks/use-app-toast.ts',
  'lib/client-action.ts',
  'lib/desktop-updates.ts',
  'lib/stale-build-recovery.ts',
])
const reload = /\blocation\s*(?:\?\.|\.)\s*reload\s*\(/

it('reserves document reloads for recovery and application updates', () => {
  const violations: string[] = []
  for (const directory of ['app', 'components', 'hooks', 'lib', 'stores']) {
    for (const file of readdirSync(join(root, directory), { recursive: true, withFileTypes: true })) {
      if (!file.isFile() || !/\.[jt]sx?$/.test(file.name)) continue
      const path = join(file.parentPath, file.name)
      const source = relative(root, path)
      if (!allowed.has(source) && reload.test(readFileSync(path, 'utf8'))) violations.push(source)
    }
  }
  expect(violations).toEqual([])
})
