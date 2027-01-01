import { test } from 'node:test'
import assert from 'node:assert/strict'
import { execFileSync } from 'node:child_process'
import { mkdtempSync, mkdirSync, readFileSync, readdirSync, rmSync, statSync, writeFileSync } from 'node:fs'
import { randomBytes } from 'node:crypto'
import { tmpdir } from 'node:os'
import { dirname, join, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'

const root = resolve(dirname(fileURLToPath(import.meta.url)), '..')
const turbo = join(root, 'node_modules/.bin/turbo')

test('Turbo excludes existing Next dev files and restores production outputs', () => {
  const dir = mkdtempSync(join(tmpdir(), 'orbit-turbo-archive-'))
  try {
    const web = join(dir, 'apps/web')
    mkdirSync(join(web, '.next/dev'), { recursive: true })
    writeFileSync(join(dir, 'package.json'), JSON.stringify({ name: 'fixture', private: true, packageManager: 'npm@11.19.0', workspaces: ['apps/*'] }))
    writeFileSync(join(dir, 'package-lock.json'), JSON.stringify({ name: 'fixture', lockfileVersion: 3, packages: { '': { name: 'fixture', workspaces: ['apps/*'] }, 'apps/web': { name: '@orbit/web', version: '1.0.0' } } }))
    writeFileSync(join(dir, '.gitignore'), '.next\ncache\n.turbo\n')
    writeFileSync(join(dir, 'turbo.json'), readFileSync(join(root, 'turbo.json')))
    writeFileSync(join(web, 'package.json'), JSON.stringify({ name: '@orbit/web', version: '1.0.0', scripts: { build: 'node build.mjs' } }))
    writeFileSync(join(web, 'build.mjs'), "import { mkdirSync, writeFileSync } from 'node:fs'; mkdirSync('.next/static', {recursive:true}); mkdirSync('.next/standalone', {recursive:true}); writeFileSync('.next/static/app.js', 'production asset'); writeFileSync('.next/standalone/server.js', 'standalone server');")
    const dev = join(web, '.next/dev/sentinel')
    writeFileSync(dev, randomBytes(2 * 1024 * 1024))
    const run = () => execFileSync(turbo, ['run', 'build', '--filter=@orbit/web', '--cache-dir', join(dir, 'cache')], { cwd: dir, encoding: 'utf8', env: { ...process.env, TURBO_TELEMETRY_DISABLED: '1' } })
    run()
    const archive = readdirSync(join(dir, 'cache')).find(name => name.endsWith('.tar.zst'))
    assert.ok(archive, 'Turbo wrote an archive')
    console.log(`Turbo archive: ${statSync(join(dir, 'cache', archive)).size} bytes`)
    writeFileSync(dev, 'local dev survives')
    rmSync(join(web, '.next/static'), { recursive: true })
    rmSync(join(web, '.next/standalone'), { recursive: true })
    const output = run()
    assert.match(output, /cache hit/)
    assert.ok(readFileSync(dev).equals(Buffer.from('local dev survives')), 'restore keeps the local dev file')
    assert.equal(readFileSync(join(web, '.next/static/app.js'), 'utf8'), 'production asset')
    assert.equal(readFileSync(join(web, '.next/standalone/server.js'), 'utf8'), 'standalone server')
  } finally {
    rmSync(dir, { recursive: true, force: true })
  }
})

test('web artifact archives exclude Next dev files', () => {
  for (const workflow of ['ci.yml', 'suites.yml']) {
    const source = readFileSync(join(root, '.github/workflows', workflow), 'utf8')
    const command = source.split('\n').find(line => line.includes('tar -C apps/web') && line.includes(' .next'))
    assert.ok(command, `${workflow} archives the web build`)
    assert.match(command, /--exclude=['"]?\.next\/dev['"]?(?:\s|$)/, `${workflow} excludes dev`)
  }
})
