import { existsSync, realpathSync } from 'node:fs'
import { readFile } from 'node:fs/promises'
import { dirname, join } from 'node:path'

export function npmCli() {
  const candidates = [process.env.npm_execpath, join(dirname(process.execPath), 'node_modules/npm/bin/npm-cli.js'), join(dirname(process.execPath), '../lib/node_modules/npm/bin/npm-cli.js')]
  const found = candidates.find((path) => path && existsSync(path))
  if (!found) throw new Error('Cannot locate the installed npm CLI next to Node')
  return realpathSync(found)
}

export async function readFixtures(path) {
  return JSON.parse(await readFile(path, 'utf8'))
}
