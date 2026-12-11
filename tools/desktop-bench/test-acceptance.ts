import assert from 'node:assert/strict'
import { cpSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { createRequire } from 'node:module'
import { createHash } from 'node:crypto'
import * as files from 'node:fs/promises'
import { basename, join } from 'node:path'
import { fileURLToPath, pathToFileURL } from 'node:url'
import { spawnSync } from 'node:child_process'
import { runInNewContext } from 'node:vm'
import { createInterface } from 'node:readline'
import { Readable } from 'node:stream'
import { after, test } from 'node:test'
import { emailReply, acceptanceEmail, acceptanceCode } from './acceptance-mock'
import { artifactName, targets, verifyArtifact, type Manifest } from '../../apps/desktop/scripts/release'
import * as releaseModule from '../../apps/desktop/scripts/release'
import { assertAccessibleTree, corruptSignature } from './acceptance-contract.mjs'
import * as acceptanceContract from './acceptance-contract.mjs'
import { takeSigningMaterial } from './acceptance-platform.mjs'
import { runChild } from './child-limit.mjs'
import { start, stop } from './host.mjs'
import { button, inspectionContext } from './test-acceptance-support'

const vector = JSON.parse(readFileSync(new URL('../../apps/desktop/__fixtures__/signer-vector.json', import.meta.url), 'utf8')) as { payload: string; signature: string; publicKey: string; version: string }
const bytes = Buffer.from(vector.payload)
verifyArtifact(bytes, vector.signature, vector.publicKey, vector.version, 'payload')
assert.throws(() => verifyArtifact(bytes, corruptSignature(vector.signature), vector.publicKey, vector.version, 'payload'))
const require = createRequire(import.meta.url)
const repository = fileURLToPath(new URL('../../', import.meta.url))

// Each slice ends at the first end anchor after its own start, so an earlier copy of the anchor cannot empty it.
function sourceBlock(source: string, start: string, end: string) {
  const from = source.indexOf(start)
  assert.ok(from >= 0, `Source has no ${start}`)
  const to = source.indexOf(end, from + start.length)
  assert.ok(to > from, `Source has no ${end} after ${start}`)
  return source.slice(from, to)
}

function producerFunction(source: string, name: string, end: string, context: Record<string, unknown>) {
  const body = sourceBlock(source, `async function ${name}`, end)
    .replace("await import(pathToFileURL(join(repository, 'apps/desktop/scripts/release.ts')).href)", 'releaseModule')
  runInNewContext(`${body}\nglobalThis.producer = ${name}`, context)
  return (context as typeof context & { producer: (...args: unknown[]) => Promise<unknown> }).producer
}

for (const target of ['aarch64-apple-darwin', 'x86_64-apple-darwin', 'x86_64-pc-windows-msvc'] as const) {
  test(`acceptance signs and publishes the canonical package name for ${target}`, async () => {
    const directory = mkdtempSync(join(tmpdir(), 'orbit-acceptance-updater-'))
    try {
      const desktop = join(directory, 'apps/desktop')
      const output = join(directory, 'output')
      mkdirSync(output, { recursive: true })
      cpSync(join(repository, 'apps/desktop/scripts'), join(desktop, 'scripts'), { recursive: true })
      const windows = target.includes('windows')
      const bundle = join(desktop, 'src-tauri/target', target, 'release/bundle')
      for (const [folder, name] of windows ? [['nsis', 'fixture.exe']] : [['dmg', 'fixture.dmg'], ['macos', 'fixture.app.tar.gz']]) {
        mkdirSync(join(bundle, folder!), { recursive: true })
        writeFileSync(join(bundle, folder!, name!), vector.payload)
      }
      const execute = async (command: string, args: string[], options: { cwd?: string; env?: NodeJS.ProcessEnv } = {}) => {
        if (args[0] === 'native-build-fixture') return ''
        const result = runChild(command, args, { cwd: options.cwd, env: options.env })
        assert.equal(result.status, 0, result.stderr)
        return result.stdout
      }
      const buildSource = readFileSync(new URL('./acceptance-platform.mjs', import.meta.url), 'utf8')
      const build = producerFunction(buildSource, 'buildInstaller', 'export async function install(', {
        ...files, join, require, execute, artifactName, windows, npmCli: () => 'native-build-fixture',
        process: { execPath: process.execPath, env: process.env, arch: target.startsWith('aarch64') ? 'arm64' : 'x64' },
      })
      const shell = await build(directory, output) as { packagePath: string; signature: string; publicKey: string; target: string }
      const name = artifactName('staging', '2.0.0', target)
      assert.equal(basename(shell.packagePath), name)
      verifyArtifact(readFileSync(shell.packagePath), shell.signature, shell.publicKey, '2.0.0', name)
      const runnerSource = readFileSync(new URL('./acceptance-runner.mjs', import.meta.url), 'utf8')
      const updateContext: Record<string, unknown> = {
        ...files, Buffer, URL, basename, createHash, join, pathToFileURL, require, process, releaseModule, execute, structuredClone, corruptSignature,
        desktopOrigin: 'https://app-staging.useorbit.org',
      }
      updateContext.prepareUpdateManifest = producerFunction(runnerSource, 'prepareUpdateManifest', 'async function updateServer(', updateContext)
      const update = producerFunction(runnerSource, 'updateServer', 'async function inspectSurfaces(', updateContext)
      const updates = await update(repository, output, shell, { updateRequests: [] }) as {
        mode: (mode: string) => void; route: (request: unknown, response: unknown) => boolean
      }
      updates.mode('good')
      let status = 0
      let body: string | Buffer = ''
      const response = { writeHead(value: number) { status = value; return this }, end(value: string | Buffer) { body = value } }
      const request = (path: string) => updates.route({ headers: { host: 'github.com' }, url: path }, response)
      request('/thomasluizon/orbit-ui-mobile/releases/download/desktop-staging/latest.json')
      assert.equal(status, 200)
      const manifest = JSON.parse(String(body)) as Manifest
      assert.deepEqual(Object.keys(manifest.platforms).sort(), Object.values(targets).map(descriptor => descriptor.platform).sort())
      assert.equal(new URL(manifest.platforms[targets[target].platform]!.url).pathname.split('/').at(-1), name)
      for (const platform of Object.values(manifest.platforms)) {
        const filename = new URL(platform.url).pathname.split('/').at(-1)!
        request(new URL(platform.url).pathname)
        assert.equal(status, 200)
        verifyArtifact(Buffer.from(body), platform.signature, shell.publicKey, manifest.version, filename)
        assert.equal(platform.sha256, createHash('sha256').update(Buffer.from(body)).digest('hex'))
        assert.equal(platform.size, Buffer.byteLength(body))
      }
      verifyArtifact(readFileSync(join(output, 'latest.json')), readFileSync(join(output, 'latest.json.sig'), 'utf8'), shell.publicKey, manifest.version, 'latest.json')
      await assert.rejects(() => update(repository, output, { ...shell, signature: corruptSignature(shell.signature) }, { updateRequests: [] }), /signature verification failed/)
    } finally {
      rmSync(directory, { recursive: true, force: true })
    }
  })
}

const sending = { email: acceptanceEmail, language: 'en' }
assert.deepEqual(emailReply('/api/auth/send-code', sending, 'fixture-token'), { status: 200, body: {} })
const login = emailReply('/api/auth/verify-code', { ...sending, code: acceptanceCode }, 'fixture-token')
assert.equal(login.status, 200)
assert.equal('token' in login.body && login.body.token, 'fixture-token')
for (const body of [{ ...sending, code: 'wrong' }, { email: 'foreign@example.invalid', language: 'en', code: acceptanceCode }]) {
  const rejected = emailReply('/api/auth/verify-code', body, 'fixture-token')
  assert.equal(rejected.status, 400)
  assert.equal('token' in rejected.body, false)
}
assert.throws(() => emailReply('/api/auth/verify-code', { email: acceptanceEmail }, 'fixture-token'))

const tree = (controls = [button]) => ({ denied: false, error: null, nodes: [
  { id: '0', role: 'Document', name: 'Today', interactive: false, focused: false, selected: false }, ...controls,
] })

test('named page button passes and unnamed controls retain their complete diagnostic record', () => {
  assert.equal(assertAccessibleTree(tree(), 'win32').controls, 1)
  const unnamed = { ...button, name: '' }
  assert.throws(() => assertAccessibleTree(tree([unnamed]), 'win32'), error =>
    error instanceof Error && error.message.includes(JSON.stringify([unnamed])))
  for (const role of ['', 'Custom', 'AXUnknown']) {
    assert.throws(() => assertAccessibleTree(tree([{ ...button, role }]), 'win32'))
  }
})

function runtimeFixture(fixture: string) {
  const runtimeCapture = JSON.parse(readFileSync(new URL(`./__fixtures__/${fixture}`, import.meta.url), 'utf8')) as { nodes: (typeof button)[] }
  const runtimeRoot = runtimeCapture.nodes.at(-1)!
  const runtimeTree = () => ({ denied: false, error: null, nodes: [
    ...structuredClone(runtimeCapture.nodes),
    { ...button, id: `${runtimeRoot.id}/0`, role: 'Document', name: 'Today', interactive: false },
    { ...button, id: `${runtimeRoot.id}/0/0` },
  ] })
  return { runtimeCapture, runtimeRoot, runtimeTree }
}

const { runtimeTree } = runtimeFixture('uia-runtime-root.json')

for (const [state, fixture] of [['steady', 'uia-runtime-root.json'], ['startup', 'uia-runtime-root-startup.json']]) {
  const { runtimeCapture, runtimeRoot, runtimeTree: capturedTree } = runtimeFixture(fixture)

  test(`${state}: only the captured WebView2 runtime root is excluded while its page controls stay required`, () => {
    assert.equal(assertAccessibleTree(capturedTree(), 'win32').controls, 1)
    const unnamedPage = capturedTree()
    unnamedPage.nodes.at(-1)!.name = ''
    assert.throws(() => assertAccessibleTree(unnamedPage, 'win32'), /role and name/)
    const pane = capturedTree()
    Object.assign(pane.nodes.at(-1)!, { role: 'Pane', ClassName: 'app-region', name: '' })
    assert.throws(() => assertAccessibleTree(pane, 'win32'), /role and name/)
    assert.throws(() => assertAccessibleTree({ ...capturedTree(), nodes: runtimeCapture.nodes }, 'win32'), /no web content/)
    const emptyPage = capturedTree()
    emptyPage.nodes.pop()
    assert.throws(() => assertAccessibleTree(emptyPage, 'win32'), error =>
      error instanceof acceptanceContract.NativeTreePendingError && /no interactive controls/.test(error.message))
  })

  test(`${state}: runtime class and framework must match at every level of the native host ancestry`, () => {
    for (let index = 0; index < runtimeCapture.nodes.length; index++) {
      for (const property of ['FrameworkId', 'ClassName', 'role'] as const) {
        const snapshot = capturedTree()
        snapshot.nodes[index][property] = 'app-control'
        assert.throws(() => assertAccessibleTree(snapshot, 'win32'), /role and name/, `${index}.${property}`)
      }
    }
    const misplaced = capturedTree()
    misplaced.nodes[runtimeCapture.nodes.length - 1].id = `${runtimeRoot.id}/0/1`
    assert.throws(() => assertAccessibleTree(misplaced, 'win32'), /role and name/)
    const pageImpostor = capturedTree()
    Object.assign(pageImpostor.nodes.at(-1)!, { ...runtimeRoot, id: `${runtimeRoot.id}/0/0` })
    assert.throws(() => assertAccessibleTree(pageImpostor, 'win32'), /role and name/)
    const mac = capturedTree()
    mac.nodes[runtimeCapture.nodes.length].role = 'AXWebArea'
    assert.throws(() => assertAccessibleTree(mac, 'darwin'), /role and name/)
  })

  test(`${state}: the error of an invalid control names the id, framework, class and role of each ancestor`, () => {
    const unnamedPage = capturedTree()
    unnamedPage.nodes.at(-1)!.name = ''
    const ancestors = unnamedPage.nodes.slice(0, -1).reverse().map(({ id, FrameworkId, ClassName, role }) => ({ id, FrameworkId, ClassName, role }))
    assert.throws(() => assertAccessibleTree(unnamedPage, 'win32'), error =>
      error instanceof Error && error.message.includes(`"ancestry":${JSON.stringify(ancestors)}`))
  })
}

test('a root view class of the startup capture passes only at the root view level', () => {
  const { runtimeCapture, runtimeTree: startupTree } = runtimeFixture('uia-runtime-root-startup.json')
  const rootViewClass = runtimeCapture.nodes.find((node) => node.id.split('/').length === 5)!.ClassName
  const snapshot = startupTree()
  snapshot.nodes.find((node) => node.id.split('/').length === 6)!.ClassName = rootViewClass
  assert.throws(() => assertAccessibleTree(snapshot, 'win32'), /role and name/)
})

for (const role of ['Button', 'Pane']) {
  test(`raw-only ${role} is excluded only when both UIA view properties are explicitly false`, () => {
    const raw = { ...button, id: '1', role, name: '', IsControlElement: false, IsContentElement: false }
    assert.equal(assertAccessibleTree(tree([button, raw]), 'win32').controls, 1)
    for (const properties of [
      { IsControlElement: true }, { IsContentElement: true },
      { IsControlElement: undefined }, { IsContentElement: undefined },
    ]) {
      assert.throws(() => assertAccessibleTree(tree([button, { ...raw, ...properties }]), 'win32'))
    }
    assert.throws(() => assertAccessibleTree(tree([{ ...button, name: '', IsEnabled: false }]), 'win32'))
    assert.throws(() => assertAccessibleTree(tree([raw]), 'win32'))
    assert.throws(() => assertAccessibleTree({ ...tree([raw]), nodes: [
      { id: '0', role: 'AXWebArea', interactive: false }, { ...raw, id: '0/0' },
    ] }, 'darwin'))
  })
}

test('UIA offscreen state excludes an infinite rectangle without exempting visible unnamed controls', () => {
  const offscreen = { ...button, id: '0/1', name: '', IsOffscreen: true,
    BoundingRectangle: { X: Infinity, Y: Infinity, Width: -Infinity, Height: NaN } }
  const snapshot = JSON.parse(JSON.stringify(tree([button, offscreen])))
  assert.deepEqual(snapshot.nodes[2].BoundingRectangle, { X: null, Y: null, Width: null, Height: null })
  assert.equal(assertAccessibleTree(snapshot, 'win32').controls, 1)
  for (const IsOffscreen of [false, undefined]) {
    assert.throws(() => assertAccessibleTree(tree([button, { ...offscreen, IsOffscreen }]), 'win32'), /role and name/)
  }
  assert.equal(assertAccessibleTree(tree([button, { ...offscreen, BoundingRectangle: button.BoundingRectangle }]), 'win32').controls, 1)
  assert.throws(() => assertAccessibleTree(tree([offscreen]), 'win32'), /no interactive controls/)
  assert.throws(() => assertAccessibleTree({ ...tree([offscreen]), nodes: [
    { id: '0', role: 'AXWebArea', interactive: false }, offscreen,
  ] }, 'darwin'), /role and name/)
})

const uiaSource = readFileSync(new URL('./acceptance-uia.ps1', import.meta.url), 'utf8')

function powerShellProducerSlices(source: string) {
  const serialize = source.lastIndexOf('@{ denied =')
  assert.ok(serialize >= 0, 'PowerShell producer has no tree serialization')
  return {
    functions: sourceBlock(source, 'function ConvertTo-FiniteNumber', 'function Read-Element'),
    appendNode: sourceBlock(source, '  $nodes.Add(@{', '  $walker ='),
    serialize: source.slice(serialize),
  }
}

test('PowerShell producer slices hold the function and blocks the rectangle test runs', () => {
  const { functions, appendNode, serialize } = powerShellProducerSlices(uiaSource)
  assert.match(functions, /^function ConvertTo-FiniteNumber\(\[double\]\$value\) \{[\s\S]*\}\s*$/)
  assert.doesNotMatch(functions, /function Read-Element/)
  assert.match(appendNode, /^ {2}\$nodes\.Add\(@\{[\s\S]*BoundingRectangle = @\{[\s\S]*\}\)\s*$/)
  assert.doesNotMatch(appendNode, /\$walker/)
  assert.match(serialize, /^@\{ denied = \$false; error = \$failure; nodes = @\(\$nodes\.ToArray\(\)\) \} \| ConvertTo-Json/)
})

test('PowerShell producer writes finite JSON for every rectangle component', { skip: process.platform !== 'win32' }, () => {
  const { functions, appendNode, serialize } = powerShellProducerSlices(uiaSource)
  const script = `
$ErrorActionPreference = 'Stop'
${functions}
$nodes = New-Object 'System.Collections.Generic.List[object]'
$interactiveRoles = @('Button')
$current = '${JSON.stringify(button)}' | ConvertFrom-Json
$current | Add-Member -NotePropertyName HasKeyboardFocus -NotePropertyValue $false
$current.IsOffscreen = $true
$current.name = ''
$current.BoundingRectangle.X = [double]::PositiveInfinity
$current.BoundingRectangle.Y = [double]::NegativeInfinity
$current.BoundingRectangle.Width = [double]::NaN
$current.BoundingRectangle.Height = 40
$role = 'Button'; $path = '0/1'; $selection = $false; $failure = $null
${appendNode}
${serialize}`
  const capture = runChild('powershell.exe', ['-NoProfile', '-NonInteractive', '-Command', script])
  assert.equal(capture.status, 0, capture.stderr)
  const snapshot = JSON.parse(capture.stdout)
  assert.deepEqual(snapshot.nodes[0].BoundingRectangle, { X: null, Y: null, Width: null, Height: 40 })
  assert.equal(snapshot.nodes[0].IsOffscreen, true)
})

const probeSource = readFileSync(new URL('./acceptance-probe.js', import.meta.url), 'utf8')
  .replaceAll('__BENCH_EXPECT_AUTHENTICATED__', 'false')
  .replaceAll('__BENCH_REPORT_SIGN_IN__', 'false')
  .replace('run().catch', 'globalThis.completion = run().catch')
const safariStack = 'emailSignIn@https://app-staging.useorbit.org/_bench/probe.js:22:40'

test('email acceptance enters the production login flow instead of verifying and navigating directly to Hoje', async () => {
  const navigations: string[] = []
  const requests: string[] = []
  const browserWindow: { top?: unknown } = {}
  browserWindow.top = browserWindow
  const context = {
    URLSearchParams, window: browserWindow, document: { readyState: 'complete', cookie: '' },
    location: { pathname: '/onboarding', search: '', assign(url: string) { navigations.push(url) } },
    setTimeout,
    fetch: async (url: string) => {
      requests.push(url)
      return new Response('{}', { status: url === '/api/auth/session' ? 401 : 200 })
    },
  }
  runInNewContext(probeSource, context)
  await (context as typeof context & { completion: Promise<void> }).completion
  assert.equal(navigations.length, 1)
  const destination = new URL(navigations[0], 'https://app-staging.useorbit.org')
  assert.equal(destination.pathname, '/login')
  assert.equal(destination.searchParams.get('email'), acceptanceEmail)
  assert.equal(destination.searchParams.get('code'), acceptanceCode)
  assert.ok(!requests.includes('/api/auth/verify-code'))
})

for (const navigation of ['login-poll', 'page-load', 'session-request', 'failure']) {
  test(`the email link retains production completion and failure across ${navigation}`, async () => {
    const failure = navigation === 'failure'
    const requests: string[] = []
    const reports: { kind: string; message?: string }[] = []
    const browserWindow: { top?: unknown } = {}
    browserWindow.top = browserWindow
    const location = { pathname: '/login', search: '?email=desktop-vm%40example.invalid&code=741852',
      assign() { assert.fail('The production login flow owns this navigation') } }
    let finish!: () => void
    const completed = new Promise<void>(resolve => { finish = resolve })
    let resume!: () => void
    let resolveSession: ((response: Response) => void) | undefined
    const context = {
      URLSearchParams, window: browserWindow, location,
      document: { readyState: navigation === 'page-load' ? 'loading' : 'complete', cookie: '', querySelector(selector: string) {
        if (selector === '[role="alert"]') return failure ? { textContent: 'Verification code expired' } : null
        return {}
      } },
      setTimeout(callback: () => void) { resume = callback },
      fetch: async (url: string, options?: { body: string }) => {
        requests.push(url)
        if (url === '/_bench/events') {
          const event = JSON.parse(options!.body) as { kind: string }
          reports.push(event)
          if (event.kind === 'hoje' || event.kind === 'error') finish()
          return new Response(null, { status: 204 })
        }
        if (url === '/_bench/command') return new Promise<Response>(() => {})
        assert.equal(url, '/api/auth/session')
        if (navigation === 'session-request' && !resolveSession) return new Promise<Response>(resolve => { resolveSession = resolve })
        return new Response(null, { status: location.pathname === '/login' ? 401 : 200 })
      },
    }
    runInNewContext(probeSource, context)
    if (!failure) {
      for (let index = 0; index < 10 && !resume && !resolveSession; index++) await Promise.resolve()
      assert.ok(resume || resolveSession)
      assert.deepEqual(reports, [])
      location.pathname = '/'
      context.document.readyState = 'complete'
      if (resolveSession) resolveSession(new Response(null, { status: 200 }))
      else resume()
    }
    await completed
    assert.deepEqual(reports.map(event => event.kind), failure ? ['error'] : ['email-completed', 'hoje'])
    if (failure) assert.ok(reports[0].message?.includes('Verification code expired'))
    assert.ok(!requests.some(url => /send-code|verify-code/.test(url)))
  })
}

for (const path of ['send-code']) {
  test(`probe preserves ${path} status and response body separately from a frame-only Safari stack`, async () => {
    const reports: { kind: string; message: string; stack: string }[] = []
    const browserWindow: { top?: unknown } = {}
    browserWindow.top = browserWindow
    const failureBody = JSON.stringify({ error: 'Hermetic request refused', errorCode: 'HERMETIC_FAILURE' })
    const context = {
      Error: class extends Error { constructor(message: string) { super(message); this.stack = safariStack } },
      URLSearchParams, window: browserWindow, document: { readyState: 'complete', cookie: '' },
      location: { pathname: '/login', search: '', assign() { assert.fail('Failed email sign-in must not navigate') } },
      setTimeout,
      fetch: async (url: string, options: { body: string }) => {
        if (url === '/_bench/events') { reports.push(JSON.parse(options.body)); return new Response(null, { status: 204 }) }
        if (url === '/api/auth/session') return new Response(null, { status: 401 })
        return new Response(url === `/api/auth/${path}` ? failureBody : '{}', { status: url === `/api/auth/${path}` ? 403 : 200 })
      },
    }
    runInNewContext(probeSource, context)
    await (context as typeof context & { completion: Promise<void> }).completion
    assert.equal(reports.length, 1)
    assert.equal(reports[0].kind, 'error')
    assert.ok(reports[0].message.includes(`/api/auth/${path}`), reports[0].message)
    assert.ok(reports[0].message.includes('403'), reports[0].message)
    assert.ok(reports[0].message.includes(failureBody), reports[0].message)
    assert.equal(reports[0].stack, safariStack)
  })
}

test('proxy retains both the probe message and Safari stack when reporting acceptance failure', async () => {
  const source = readFileSync(new URL('./server.mjs', import.meta.url), 'utf8')
    .replace(/^import .*$/gm, '').replace('export async function startProxy', 'async function startProxy')
  let handle: (incoming: unknown, response: unknown) => Promise<void> = async () => { assert.fail('Proxy handler not registered') }
  const context = { Buffer, benchmarkViewport: [900, 600], readFile: async () => '',
    createServer: (callback: typeof handle) => { handle = callback; return { once() {}, listen(_port: number, _host: string, ready: () => void) { ready() } } },
  }
  runInNewContext(`${source}\nglobalThis.startProxy = startProxy`, context)
  const startProxy = (context as typeof context & { startProxy: (options: unknown) => Promise<{ read: (kind: string) => unknown }> }).startProxy
  const proxy = await startProxy({ probePath: 'probe', port: 3400, upstreamPort: 3401 })
  const message = 'Email /api/auth/send-code failed: HTTP 400; response {"error":"Invalid request"}'
  const incoming = Object.assign(Readable.from([Buffer.from(JSON.stringify({ kind: 'error', message, stack: safariStack }))]), { url: '/_bench/events' })
  await handle(incoming, { writeHead() { return { end() {} } } })
  assert.throws(() => proxy.read('email-completed'), (error: Error) => error.message.includes(message) && error.message.includes(safariStack))
})

test('browser chrome cannot substitute for interactive page content', () => {
  assert.throws(() => assertAccessibleTree(tree([{ ...button, id: '1' }]), 'win32'), /web content.*interactive controls/)
})

test('a failed capture remains a failure even when its partial tree has valid controls', () => {
  assert.throws(() => assertAccessibleTree({ ...tree(), error: 'AXButton at 0/0 became invalid twice' }, 'darwin'), /became invalid twice/)
})

test('surface inspection writes the entire capture before validating or failing the native command', async () => {
  const runner = readFileSync(new URL('./acceptance-runner.mjs', import.meta.url), 'utf8')
  const inspect = runner.slice(runner.indexOf('async function inspectSurfaces'), runner.indexOf('async function installedLaunch'))
  for (const failedCommand of [false, true]) {
    const snapshot = tree([{ ...button, name: '' }])
    const records: { path: string; value: unknown }[] = []
    const context = { Error, join, process: { platform: 'win32' }, ...acceptanceContract, waitFor: async (read: () => Promise<unknown>) => read(),
      record: async (path: string, value: unknown) => { records.push({ path, value }) },
      native: async () => { if (failedCommand) throw new Error('Native reader exited'); return snapshot },
    }
    runInNewContext(`${inspect}\nglobalThis.inspect = inspectSurfaces`, context)
    const operation = (context as typeof context & { inspect: (...args: unknown[]) => Promise<void> }).inspect
    await assert.rejects(() => operation({}, context.native, { child: { pid: 1 } }, 'output', { accessibility: {} }),
      failedCommand ? /Native reader exited/ : /Interactive controls require/)
    assert.equal(records.length, 1)
    assert.equal(records[0].path, join('output', 'trees', 'hoje.json'))
    assert.equal(failedCommand ? (records[0].value as { error: string }).error : records[0].value,
      failedCommand ? 'Native reader exited' : snapshot)
  }
})

test('surface inspection primes and polls the native web content without accepting browser chrome', async () => {
  for (const platform of ['win32', 'darwin']) {
    const first = platform === 'win32' ? runtimeTree() : { denied: false, error: null, nodes: [
      { ...button, id: '0', role: 'AXApplication', interactive: false },
      { ...button, id: '0/0', role: 'AXGroup', interactive: false },
    ] }
    if (platform === 'win32') first.nodes.pop()
    const ready = platform === 'win32' ? runtimeTree() : { ...tree(), nodes: [
      { ...button, id: '0', role: 'AXWebArea', interactive: false },
      { ...button, id: '0/0', role: 'AXButton' },
    ] }
    const context = inspectionContext(platform)
    let calls = 0
    const report = { accessibility: {} as Record<string, unknown> }
    const native = async () => ++calls < 3 ? first : ready
    const proxy = { send: (command: string) => { assert.equal(command, 'astra'); throw new Error('Hoje inspected') } }
    await assert.rejects(() => context.inspect(proxy, native, { child: { pid: 1 } }, 'output', report), /Hoje inspected/)
    assert.equal(calls, 3)
    assert.equal(context.elapsed(), 100)
    assert.equal(context.records.length, 3)
    assert.equal(context.records[0].value, first)
    assert.equal(context.records.at(-1)?.value, ready)
    assert.deepEqual(report.accessibility.hoje, { controls: 1 })
  }
})

test('native web readiness is bounded and keeps the final incomplete tree for diagnosis', async () => {
  for (const [snapshot, reason] of [
    [{ denied: false, error: null, nodes: [{ ...button, id: '0', role: 'AXGroup', interactive: false }] }, 'Native tree contains no web content'],
    [{ ...tree(), nodes: [{ ...button, id: '0', role: 'AXWebArea', interactive: false }] }, 'Native tree contains no interactive controls'],
  ] as const) {
    const context = inspectionContext('darwin')
    const report = { accessibility: {} }
    await assert.rejects(() => context.inspect({}, async () => snapshot, { child: { pid: 1 } }, 'output', report),
      (error: Error) => error.message === `Timed out waiting for hoje native web content; last pending reason: ${reason}`)
    assert.equal(context.elapsed(), 10000)
    assert.equal(context.records.length, 200)
    assert.equal(context.records.at(-1)?.value, snapshot)
    assert.deepEqual(report.accessibility, {})
  }
})

test('native capture failures and unnamed page controls fail immediately during readiness polling', async () => {
  for (const snapshot of [
    { ...tree(), error: 'AX read failed' },
    tree([{ ...button, name: '' }]),
  ]) {
    const context = inspectionContext('win32')
    await assert.rejects(() => context.inspect({}, async () => snapshot, { child: { pid: 1 } }, 'output', { accessibility: {} }),
      snapshot.error ? /AX read failed/ : /role and name/)
    assert.equal(context.elapsed(), 0)
    assert.equal(context.records.length, 1)
    assert.equal(context.records[0].value, snapshot)
  }
})

test('surface inspection dismisses Astra and waits for its modal focus owner before the native palette shortcut', async () => {
  const shortcuts = readFileSync(new URL('../../apps/web/hooks/use-keyboard-shortcuts.ts', import.meta.url), 'utf8')
  const keydown = shortcuts.slice(shortcuts.indexOf('    function onKeyDown('), shortcuts.indexOf("    document.addEventListener('keydown'"))
    .replace('event: KeyboardEvent', 'event')
  for (const platform of ['win32', 'darwin']) {
    for (const denied of platform === 'darwin' ? [false, true] : [false]) {
      const context = inspectionContext(platform)
      const commands: string[] = []
      let modal = false
      let closing = false
      let dismissalReads = 0
      let palette = false
      let selected = 0
      const keyboard = { paletteOpen: false, hasOpenModalFocusOwner: () => modal, togglePalette: () => { palette = !palette } }
      runInNewContext(`${keydown}\nglobalThis.keydown = onKeyDown`, keyboard)
      const openPalette = () => (keyboard as typeof keyboard & { keydown: (event: unknown) => void }).keydown({ ctrlKey: true, key: 'k', preventDefault() {} })
      const results = ['Today', 'Astra', 'All']
      const state = () => ({ inputFocused: true, inputName: 'Search commands', results, selected })
      const events: { kind: string; key?: string }[] = []
      const native = async (_pid: number, command: string) => {
        commands.push(command)
        // The page probe reports each keydown it receives; the runner waits for that receipt before it checks the app.
        if (command === 'escape') { events.push({ kind: modal ? 'astra-key' : 'palette-key', key: 'Escape' }); closing = modal; palette = false }
        if (command === 'palette') { openPalette(); events.push({ kind: 'palette-key', key: 'k', metaKey: true, ctrlKey: true }) }
        if (command === 'down' && palette) { selected++; events.push({ kind: 'palette-key', key: 'ArrowDown' }) }
        if (command !== 'dump') return { sent: command }
        if (denied) return { denied: true, error: 'AX API disabled', nodes: [] }
        return { denied: false, error: null, nodes: [
          { ...button, id: '0', role: platform === 'win32' ? 'Document' : 'AXWebArea', interactive: false },
          { ...button, id: '0/0', role: platform === 'win32' ? 'Edit' : 'AXTextField', name: 'Search commands', focused: palette },
          ...results.map((name, index) => ({ ...button, id: `0/${index + 1}`, name,
            role: platform === 'win32' ? 'ListItem' : 'AXButton', selected: palette && selected === index })),
        ] }
      }
      const proxy = {
        send(command: string) {
          commands.push(command)
          if (command === 'astra') modal = true
          if (command === 'astra-close') closing = true
          if (command === 'palette') openPalette()
          if (command.startsWith('focus-')) events.push({ kind: 'focus', ...state() })
        },
        read(surface: string) {
          if (surface === 'astra') return modal && {}
          if (surface === 'astra-closed' && closing && ++dismissalReads === 3) modal = false
          if (surface === 'astra-closed') return !modal && {}
          if (surface === 'palette') return palette && state()
          return false
        },
        events: () => events,
      }
      const report = { accessibility: {}, paletteFocus: undefined as unknown, keyDelivery: undefined as { key: string; attempts: { received: boolean }[] }[] | undefined }
      await context.inspect(proxy, native, { child: { pid: 1 } }, 'output', report)
      assert.equal(dismissalReads, 3)
      const keys = denied ? [] : ['escape', 'palette', 'down', 'down', 'escape']
      assert.deepEqual(JSON.parse(JSON.stringify(report.keyDelivery?.map((entry) => entry.key) ?? [])), keys)
      assert.ok(report.keyDelivery?.every((entry, index) => JSON.stringify(entry.attempts) ===
        JSON.stringify([{ post: 1, received: true, reply: { sent: keys[index] } }])) ?? denied)
      assert.deepEqual(context.logs, keys.map((key) => `Key ${key}: post 1 of 6: the page recorded the keydown in this window\n`))
      assert.ok(commands.indexOf(denied ? 'astra-close' : 'escape') < commands.indexOf(denied ? 'palette' : 'palette-ready'))
      if (denied) assert.equal((report.paletteFocus as { skipped: string }).skipped, 'AX API disabled')
      else assert.equal((report.paletteFocus as unknown[]).length, 2)
    }
  }
})

test('a timed-out Astra dismissal records the native tree after Escape and the page key receipts', async () => {
  const astra = { denied: false, error: null, nodes: [
    { ...button, id: '0', role: 'AXWebArea', interactive: false },
    { ...button, id: '0/0', role: 'AXTextArea', name: 'Message Astra', focused: true },
  ] }
  for (const scenario of ['received', 'lost', 'unreadable']) {
    const context = inspectionContext('darwin')
    const commands: string[] = []
    const escape = { kind: 'astra-key', key: 'Escape', keyCode: 27, trusted: true, targetComposer: true }
    const events: typeof escape[] = []
    const native = async (_pid: number, command: string) => {
      commands.push(command)
      if (command === 'escape' && scenario !== 'lost') events.push(escape)
      if (command !== 'dump') return { sent: command, delivery: 'process-event' }
      if (scenario === 'unreadable' && commands.filter((entry) => entry === 'dump').length === 3) throw new Error('AX read failed')
      return astra
    }
    const proxy = {
      send(command: string) { commands.push(command) },
      read(surface: string) { return surface === 'astra' && {} },
      events: () => events,
    }
    const report: Record<string, unknown> = { accessibility: {} }
    if (scenario === 'lost') {
      // A key the OS never delivered fails as OS delivery after the bounded posts, and the app's dismissal is never judged.
      await assert.rejects(() => context.inspect(proxy, native, { child: { pid: 1 } }, 'output', report),
        /^Error: OS key delivery failed: the page received no escape keydown after 6 posts 5 s apart;/)
      assert.deepEqual(commands, ['dump', 'astra', 'dump', ...Array(6).fill('escape')])
      assert.equal(context.elapsed(), 30000)
      assert.equal(report.astraKeys, undefined)
      continue
    }
    await assert.rejects(() => context.inspect(proxy, native, { child: { pid: 1 } }, 'output', report),
      /^Error: Timed out waiting for Astra dismissal; the page received 1 Escape keydown; see trees\/astra-after-escape\.json$/)
    assert.deepEqual(commands, ['dump', 'astra', 'dump', 'escape', 'astra-closed', 'dump'])
    assert.deepEqual(report.astraKeys, events)
    const capture = context.records.at(-1)!
    assert.equal(capture.path, join('output', 'trees', 'astra-after-escape.json'))
    assert.deepEqual(JSON.parse(JSON.stringify(capture.value)), scenario === 'unreadable' ? { denied: false, error: 'AX read failed', nodes: [] } : astra)
  }
})

test('the page probe waits for Astra removal before acknowledging dismissal', async () => {
  const until = probeSource.slice(probeSource.indexOf('  async function until('), probeSource.indexOf('  async function emailSignIn('))
  const screen = probeSource.slice(probeSource.indexOf('  async function screen('), probeSource.indexOf('  function paletteState('))
  for (const command of ['astra-closed', 'astra-close']) {
    let reads = 0
    let frames = 0
    const keys: string[] = []
    const reports: string[] = []
    const context = { Date, Error, delay: async () => {},
      document: {
        querySelector(selector: string) {
          assert.equal(selector, '[data-shell-conversation]')
          return ++reads < 3 ? {} : null
        },
        dispatchEvent(event: { key: string }) { keys.push(event.key) },
        // The runner posts Command+K as soon as it reads astra-closed, so the palette key listener must be in place first.
        addEventListener(type: string, listener: { name: string }, capture: boolean) {
          assert.ok(type === 'keydown' && listener.name === 'recordPaletteKey' && capture)
          reports.push('palette-key-listener')
        },
      },
      KeyboardEvent: class { key: string; constructor(_type: string, options: { key: string }) { this.key = options.key } },
      requestAnimationFrame(callback: () => void) { frames++; callback() },
      report: async (surface: string) => { reports.push(surface) },
    }
    runInNewContext(`${until}\n${screen}\nglobalThis.screen = screen`, context)
    await (context as typeof context & { screen: (surface: string) => Promise<void> }).screen(command)
    assert.equal(reads, 3)
    assert.equal(frames, 2)
    assert.deepEqual(keys, command === 'astra-close' ? ['Escape'] : [])
    assert.deepEqual(reports, ['palette-key-listener', 'astra-closed'])
  }
})

test('the page probe records each keydown while Astra is open, so a lost native Escape is visible', async () => {
  const until = probeSource.slice(probeSource.indexOf('  async function until('), probeSource.indexOf('  async function emailSignIn('))
  const screen = probeSource.slice(probeSource.indexOf('  async function screen('), probeSource.indexOf('  function paletteState('))
  const composer = { name: 'composer' }
  let conversation: { querySelector: (selector: string) => unknown } | null = null
  const listeners: [string, (event: unknown) => void, boolean][] = []
  const reports: { kind: string; details: Record<string, unknown> }[] = []
  const context = { Date, Error, delay: async () => {},
    document: {
      hasFocus: () => true,
      querySelector(selector: string) {
        if (selector === '[data-astra-button]:not([disabled])') return { click() { conversation = { querySelector: () => composer } } }
        if (selector === '[data-shell-conversation] [data-composer-input]') return conversation && composer
        if (selector === '[data-shell-conversation]') return conversation
        return null
      },
      addEventListener(type: string, listener: (event: unknown) => void, capture: boolean) { listeners.push([type, listener, capture]) },
    },
    report: async (kind: string, details: Record<string, unknown> = {}) => { reports.push({ kind, details }) },
  }
  runInNewContext(`${until}\n${screen}\nglobalThis.screen = screen`, context)
  await (context as typeof context & { screen: (surface: string) => Promise<void> }).screen('astra')
  const keydown = listeners.filter(([type, , capture]) => type === 'keydown' && capture)
  assert.equal(keydown.length, 1)
  keydown[0][1]({ key: 'Escape', code: 'Escape', keyCode: 27, isComposing: false, isTrusted: true, target: composer })
  conversation = null
  keydown[0][1]({ key: 'k', code: 'KeyK', keyCode: 75, isComposing: false, isTrusted: true, target: null })
  assert.deepEqual(JSON.parse(JSON.stringify(reports.filter((entry) => entry.kind === 'astra-key'))), [{ kind: 'astra-key', details: {
    key: 'Escape', code: 'Escape', keyCode: 27, composing: false, trusted: true, documentFocused: true, targetComposer: true } }])
  assert.deepEqual(reports.map((entry) => entry.kind), ['astra', 'astra-key'])
})

test('acceptance cleanup records failures without replacing the original acceptance error', async () => {
  const runner = readFileSync(new URL('./acceptance-runner.mjs', import.meta.url), 'utf8')
  const finalization = runner.slice(runner.indexOf('  } catch (error) {\n    report.error = error.stack'), runner.lastIndexOf('\n}'))
  for (const primary of [undefined, new Error('Native acceptance failed')]) {
    for (const cleanup of [undefined, new Error('Recording failed')]) {
      const records: { path: string; value: unknown }[] = []
      const report = { passed: !primary, cleanupErrors: undefined as string[] | undefined }
      const context = { Error, join, primary, report, output: 'output', proxy: undefined, finishRecording: undefined,
        isolation: undefined, builtWeb: false, stopAll: async () => { if (cleanup) throw cleanup },
        record: async (path: string, value: unknown) => { records.push({ path, value }) },
      }
      runInNewContext(`globalThis.finish = async () => { try { if (primary) throw primary\n${finalization}\n}`, context)
      const finish = (context as typeof context & { finish: () => Promise<void> }).finish
      if (primary || cleanup) await assert.rejects(finish, primary ? error => error === primary : /Acceptance cleanup failed:.*Recording failed/)
      else await finish()
      assert.equal(records.length, 1)
      assert.equal(records[0].path, join('output', 'report.json'))
      assert.equal(records[0].value, report)
      assert.equal(report.passed, !primary && !cleanup)
      assert.equal(report.cleanupErrors?.length ?? 0, cleanup ? 1 : 0)
    }
  }
})

const nativeFixture = `#import <AppKit/AppKit.h>
#import <ApplicationServices/ApplicationServices.h>
static int applicationReads = 0, invalidReads = 0;
static NSString *scenario;
static AXUIElementRef fixtureApplication(pid_t pid) {
    applicationReads++;
    NSMutableDictionary *button = [@{@"AXRole": @"AXButton", @"AXTitle": @"Today", @"AXIdentifier": @"today",
        @"AXDOMIdentifier": @"today-button", @"AXDOMClassList": @[@"action"], @"AXSubrole": @"AXTestButton",
        @"AXRoleDescription": @"button", @"AXHidden": @NO} mutableCopy];
    if ([scenario isEqual:@"unnamed-button"] || [scenario isEqual:@"description-button"] || [scenario isEqual:@"web-system-button"]) [button removeObjectForKey:@"AXTitle"];
    if ([scenario isEqual:@"description-button"]) button[@"AXDescription"] = @"Search habits";
    if ([scenario isEqual:@"unnamed-button"]) button[@"AXEnabled"] = @NO;
    if ([scenario isEqual:@"web-system-button"]) { button[@"AXSubrole"] = @"AXCloseButton"; button[@"AXRoleDescription"] = @"close button"; }
    NSMutableDictionary *web = [@{@"AXRole": @"AXWebArea", @"AXChildren": @[button]} mutableCopy];
    if ([scenario hasPrefix:@"alert-"]) {
        NSData *capture = [NSData dataWithContentsOfFile:@ANNOUNCER_FIXTURE];
        NSMutableDictionary *alert = [[NSJSONSerialization JSONObjectWithData:capture options:0 error:NULL] mutableCopy];
        alert[@"AXRole"] = alert[@"role"];
        alert[@"AXFocused"] = alert[@"focused"];
        alert[@"acceptsFocus"] = alert[@"focusable"];
        if ([scenario isEqual:@"alert-focusable"]) alert[@"acceptsFocus"] = @YES;
        if ([scenario isEqual:@"alert-focused"]) alert[@"AXFocused"] = @YES;
        if ([scenario isEqual:@"alert-named"]) alert[@"AXDescription"] = @"Today";
        if ([scenario isEqual:@"alert-children"]) alert[@"AXChildren"] = @[@{@"AXRole": @"AXStaticText", @"AXTitle": @"Today"}];
        if ([scenario isEqual:@"alert-controls"]) alert[@"AXChildren"] = @[@{@"AXRole": @"AXButton", @"AXTitle": @"Dismiss"}];
        if ([scenario isEqual:@"alert-unnamed-control"]) alert[@"AXChildren"] = @[@{@"AXRole": @"AXButton"}];
        if ([scenario isEqual:@"alert-button"]) alert[@"AXRole"] = @"AXButton";
        web[@"AXChildren"] = @[button, alert];
    }
    if ([scenario hasPrefix:@"empty-"]) {
        NSMutableDictionary *group = [@{@"AXRole": @"AXGroup", @"AXSubrole": @"AXEmptyGroup", @"AXRoleDescription": @"alert",
            @"AXDOMIdentifier": @"__next-route-announcer__", @"actions": @[@"AXPress", @"AXShowMenu", @"AXScrollToVisible"]} mutableCopy];
        if ([scenario isEqual:@"empty-focusable"]) group[@"acceptsFocus"] = @YES;
        if ([scenario isEqual:@"empty-focused"]) group[@"AXFocused"] = @YES;
        if ([scenario isEqual:@"empty-named"]) group[@"AXDescription"] = @"Action";
        if ([scenario isEqual:@"empty-children"]) group[@"AXChildren"] = @[@{@"AXRole": @"AXStaticText"}];
        if ([scenario isEqual:@"empty-generic"]) [group removeObjectForKey:@"AXSubrole"];
        web[@"AXChildren"] = @[button, group];
    }
    if ([scenario hasPrefix:@"system-"]) {
        NSMutableArray *children = [NSMutableArray arrayWithObject:web];
        for (NSString *subrole in @[@"AXCloseButton", @"AXFullScreenButton", @"AXMinimizeButton", @"AXZoomButton"]) {
            [children addObject:@{@"AXRole": @"AXButton", @"AXSubrole": subrole,
                @"AXRoleDescription": NSAccessibilityRoleDescription(@"AXButton", subrole)}];
        }
        if ([scenario isEqual:@"system-generic"]) [children addObject:@{@"AXRole": @"AXButton", @"AXRoleDescription": @"button"}];
        if ([scenario isEqual:@"system-no-description"]) [children addObject:@{@"AXRole": @"AXButton", @"AXSubrole": @"AXCloseButton"}];
        NSDictionary *extra = @{@"AXRole": @"AXMenuBarItem", @"AXSubrole": @"AXMenuExtra", @"AXRoleDescription": @"status menu", @"actions": @[@"AXPress"]};
        return (AXUIElementRef)CFBridgingRetain(@{@"AXRole": @"AXApplication", @"AXChildren": @[
            @{@"AXRole": @"AXWindow", @"AXChildren": children}, @{@"AXRole": @"AXMenuBar", @"AXChildren": @[extra]}]});
    }
    if ([scenario isEqual:@"separator"]) {
        return (AXUIElementRef)CFBridgingRetain(@{@"AXRole": @"AXApplication", @"AXChildren": @[web, [NSMenuItem separatorItem]]});
    }
    if ([scenario isEqual:@"unnamed-menu"]) web[@"AXChildren"] = @[button, @{@"AXRole": @"AXMenuItem", @"AXEnabled": @YES, @"actions": @[@"AXPress"]}];
    if ([scenario isEqual:@"disabled-unnamed-menu"]) web[@"AXChildren"] = @[button, @{@"AXRole": @"AXMenuItem", @"AXEnabled": @NO, @"actions": @[@"AXPress"]}];
    if ([scenario isEqual:@"no-web"]) {
        return (AXUIElementRef)CFBridgingRetain(@{@"AXRole": @"AXApplication", @"AXChildren": @[@{@"AXRole": @"AXGroup"}]});
    }
    if ([scenario hasPrefix:@"scroll-"]) {
        NSMutableDictionary *scroll = [@{@"AXRole": @"AXScrollArea"} mutableCopy];
        if (![scenario isEqual:@"scroll-contents"]) scroll[@"AXChildren"] = @[web];
        if (![scenario isEqual:@"scroll-children"]) scroll[@"AXContents"] = @[web];
        return (AXUIElementRef)CFBridgingRetain(@{@"AXRole": @"AXApplication", @"AXChildren": @[scroll]});
    }
    return (AXUIElementRef)CFBridgingRetain(@{@"AXRole": @"AXApplication", @"AXChildren": @[web]});
}
static BOOL shouldInvalidate(void) {
    return invalidReads++ < ([scenario isEqual:@"twice"] ? 2 : 1);
}
static AXError fixtureAttribute(AXUIElementRef element, CFStringRef key, CFTypeRef *value) {
    id object = (__bridge id)element;
    NSDictionary *attributes = [object isKindOfClass:[NSDictionary class]] ? object : nil;
    if ([scenario isEqual:@"attribute-once"] && [attributes[@"AXRole"] isEqual:@"AXButton"] &&
        CFEqual(key, CFSTR("AXHidden")) && shouldInvalidate()) return kAXErrorInvalidUIElement;
    if ([scenario isEqual:@"root-once"] && [attributes[@"AXRole"] isEqual:@"AXApplication"] &&
        CFEqual(key, kAXChildrenAttribute) && shouldInvalidate()) return kAXErrorInvalidUIElement;
    id result = attributes ? attributes[(__bridge NSString *)key] : [object accessibilityAttributeValue:(__bridge NSString *)key];
    if (!result) return kAXErrorAttributeUnsupported;
    *value = CFBridgingRetain(result);
    return kAXErrorSuccess;
}
static AXError fixtureActions(AXUIElementRef element, CFArrayRef *names) {
    id object = (__bridge id)element;
    if (![object isKindOfClass:[NSDictionary class]]) { *names = (CFArrayRef)CFBridgingRetain([object accessibilityActionNames]); return kAXErrorSuccess; }
    NSDictionary *attributes = object;
    if ([attributes[@"AXRole"] isEqual:@"AXButton"]) {
        if ([scenario isEqual:@"other"]) return kAXErrorCannotComplete;
        if (([scenario isEqual:@"once"] || [scenario isEqual:@"twice"]) && shouldInvalidate()) return kAXErrorInvalidUIElement;
        *names = (CFArrayRef)CFBridgingRetain(@[@"AXPress"]);
    } else *names = (CFArrayRef)CFBridgingRetain(attributes[@"actions"] ?: @[]);
    return kAXErrorSuccess;
}
static AXError fixtureSettable(AXUIElementRef element, CFStringRef key, Boolean *settable) {
    id object = (__bridge id)element;
    if ([scenario isEqual:@"focusable-once"] && [object[@"AXRole"] isEqual:@"AXButton"] && shouldInvalidate()) return kAXErrorInvalidUIElement;
    *settable = [object isKindOfClass:[NSDictionary class]] ? [object[@"acceptsFocus"] boolValue] : [object accessibilityIsAttributeSettable:(__bridge NSString *)key];
    return kAXErrorSuccess;
}
#define AXUIElementCreateApplication fixtureApplication
#define AXUIElementCopyAttributeValue fixtureAttribute
#define AXUIElementCopyActionNames fixtureActions
#define AXUIElementIsAttributeSettable fixtureSettable
#define main acceptanceMain
#include NATIVE_SOURCE
#undef main
int main(int argc, const char *argv[]) {
    @autoreleasepool {
        scenario = @(argv[1]);
        const char *arguments[] = {"acceptance", "1", "dump"};
        int status = acceptanceMain(3, arguments);
        fprintf(stderr, "applicationReads=%d", applicationReads);
        return status;
    }
}
`

if (process.platform === 'darwin') {
  const directory = mkdtempSync(join(tmpdir(), 'orbit-acceptance-ax-'))
  after(() => rmSync(directory, { recursive: true, force: true }))
  const source = join(directory, 'fixture.m')
  const executable = join(directory, 'fixture')
  writeFileSync(source, nativeFixture
    .replace('ANNOUNCER_FIXTURE', JSON.stringify(fileURLToPath(new URL('./__fixtures__/ax-route-announcer.json', import.meta.url))))
    .replace('NATIVE_SOURCE', JSON.stringify(fileURLToPath(new URL('./acceptance-ax.m', import.meta.url)))))
  const compilation = spawnSync('clang', ['-fobjc-arc', '-framework', 'AppKit', '-framework', 'ApplicationServices', source, '-o', executable], { encoding: 'utf8', timeout: 30000 })
  assert.equal(compilation.status, 0, compilation.stderr)
  for (const scenario of ['alert-live', 'alert-named', 'alert-children', 'alert-controls', 'empty-live', 'empty-named', 'description-button', 'system-controls', 'separator']) {
    test(`native AX semantics accept ${scenario} without exempting unnamed app controls`, () => {
      const capture = runChild(executable, [scenario])
      assert.equal(capture.status, 0, capture.stderr)
      const snapshot = JSON.parse(capture.stdout)
      assert.equal(snapshot.error, null, JSON.stringify(snapshot))
      assert.equal(assertAccessibleTree(snapshot, 'darwin').controls,
        scenario === 'system-controls' ? 6 : ['empty-named', 'alert-controls'].includes(scenario) ? 2 : 1)
      if (scenario === 'empty-live' || scenario.startsWith('alert-')) {
        const announcer = snapshot.nodes.find(node => node.AXDOMIdentifier === '__next-route-announcer__')
        assert.equal(Boolean(announcer.interactive), false)
      }
      if (scenario === 'description-button') assert.equal(snapshot.nodes.find(node => node.role === 'AXButton').name, 'Search habits')
      if (scenario === 'system-controls') {
        for (const node of snapshot.nodes.filter(node => node.AXSubrole && node.AXSubrole !== 'AXTestButton')) {
          assert.equal(Boolean(node.interactive), true)
          assert.equal(node.name, node.AXRoleDescription)
        }
      }
      if (scenario === 'separator') {
        const separator = snapshot.nodes.find(node => node.role === 'AXMenuItem')
        assert.equal(separator.AXEnabled, false)
        assert.equal(separator.AXTitle, '')
        assert.equal(separator.focusable, false)
        assert.equal(separator.interactive, false)
        assert.ok(separator.actions.includes('AXPress'))
      }
    })
  }
  for (const scenario of ['alert-focusable', 'alert-focused', 'alert-button', 'alert-unnamed-control', 'unnamed-button', 'web-system-button', 'empty-focusable', 'empty-focused', 'empty-children', 'empty-generic', 'system-generic', 'system-no-description', 'unnamed-menu', 'disabled-unnamed-menu']) {
    test(`native AX semantics keep ${scenario} failing role and name acceptance`, () => {
      const capture = runChild(executable, [scenario])
      assert.equal(capture.status, 0, capture.stderr)
      const snapshot = JSON.parse(capture.stdout)
      assert.equal(snapshot.error, null)
      assert.throws(() => assertAccessibleTree(snapshot, 'darwin'), /role and name/)
      if (scenario === 'disabled-unnamed-menu') {
        const menu = snapshot.nodes.find(node => node.role === 'AXMenuItem')
        assert.equal(menu.AXEnabled, false)
        assert.equal(menu.name, '')
        assert.equal(menu.focused, false)
        assert.equal(menu.focusable, false)
        assert.equal(menu.interactive, true)
      }
    })
  }
  for (const scenario of ['scroll-children', 'scroll-contents', 'scroll-duplicate']) {
    test(`native AX traversal follows ${scenario} to the web area exactly once`, () => {
      const capture = runChild(executable, [scenario])
      assert.equal(capture.status, 0, capture.stderr)
      const snapshot = JSON.parse(capture.stdout)
      assert.equal(snapshot.error, null)
      assert.equal(assertAccessibleTree(snapshot, 'darwin').controls, 1)
      assert.equal(snapshot.nodes.filter(node => node.role === 'AXWebArea').length, 1)
      assert.equal(snapshot.nodes.filter(node => node.role === 'AXButton').length, 1)
      const document = snapshot.nodes.find(node => node.role === 'AXWebArea')
      const control = snapshot.nodes.find(node => node.role === 'AXButton')
      assert.ok(control.id.startsWith(`${document.id}/`))
    })
  }
  test('native AX reader preserves an uninitialized WKWebView group until a later capture exposes its remote child', async () => {
    const context = inspectionContext('darwin')
    let calls = 0
    const native = async () => {
      const capture = runChild(executable, [++calls === 1 ? 'no-web' : 'scroll-contents'])
      assert.equal(capture.status, 0, capture.stderr)
      return JSON.parse(capture.stdout)
    }
    const proxy = { send: () => { throw new Error('Hoje inspected') } }
    const report = { accessibility: {} as Record<string, unknown> }
    await assert.rejects(() => context.inspect(proxy, native, { child: { pid: 1 } }, 'output', report), /Hoje inspected/)
    assert.equal(calls, 2)
    assert.deepEqual(report.accessibility.hoje, { controls: 1 })
    assert.equal(context.records.length, 2)
  })
  for (const scenario of ['success', 'once', 'twice', 'other', 'attribute-once', 'root-once', 'focusable-once']) {
    test(`native AX traversal ${scenario} preserves the tree and retries only invalid elements once`, () => {
      const capture = runChild(executable, [scenario])
      assert.equal(capture.status, 0, capture.stderr)
      const snapshot = JSON.parse(capture.stdout)
      const failed = scenario === 'twice' || scenario === 'other'
      assert.match(capture.stderr, new RegExp(`applicationReads=${scenario === 'success' || scenario === 'other' ? 1 : 2}$`))
      assert.equal(snapshot.denied, false)
      if (failed) {
        assert.match(snapshot.error, /AXButton.*0\/0\/0/)
        assert.throws(() => assertAccessibleTree(snapshot, 'darwin'), /AXButton.*0\/0\/0/)
        assert.equal(snapshot.nodes.at(-1).AXIdentifier, 'today')
      } else {
        assert.equal(snapshot.error, null)
        assert.equal(assertAccessibleTree(snapshot, 'darwin').controls, 1)
        const node = snapshot.nodes.find(node => node.role === 'AXButton')
        for (const key of ['AXIdentifier', 'AXDOMIdentifier', 'AXDOMClassList', 'AXSubrole', 'AXRoleDescription', 'AXHidden']) assert.ok(key in node, key)
        assert.equal(snapshot.attempts.length, scenario === 'success' ? 0 : 1)
        if (snapshot.attempts.length) {
          assert.match(snapshot.attempts[0].error, /-25202/)
          assert.ok(snapshot.attempts[0].nodes.length > 0)
        }
      }
    })
  }
}

// The focused application is always process 1, and no key leaves the fixture.
const keyboardFixture = `#import <AppKit/AppKit.h>
#import <ApplicationServices/ApplicationServices.h>
static AXError focusAttribute(AXUIElementRef element, CFStringRef key, CFTypeRef *value) { *value = CFBridgingRetain(@"application"); return kAXErrorSuccess; }
static AXError focusProcessId(AXUIElementRef element, pid_t *processId) { *processId = 1; return kAXErrorSuccess; }
static AXError ignoreAttribute(AXUIElementRef element, CFStringRef key, CFTypeRef value) { return kAXErrorSuccess; }
static void ignorePost(pid_t processId, CGEventRef event) {}
#define AXUIElementCopyAttributeValue focusAttribute
#define AXUIElementGetPid focusProcessId
#define AXUIElementSetAttributeValue ignoreAttribute
#define CGEventPostToPid ignorePost
#define usleep(microseconds) ((void)0)
#define main acceptanceMain
#include NATIVE_SOURCE
#undef main
int main(int argc, const char *argv[]) { return acceptanceMain(argc, argv); }
`

test('one macOS key sender posts every key of an app process and stays alive until the run stops it', { skip: process.platform !== 'darwin' }, async (context) => {
  const directory = mkdtempSync(join(tmpdir(), 'orbit-acceptance-keyboard-'))
  const senders: ReturnType<typeof start>[] = []
  context.after(async () => {
    for (const sender of senders) await stop(sender)
    rmSync(directory, { recursive: true, force: true })
  })
  const source = join(directory, 'keyboard.m')
  const executable = join(directory, 'keyboard')
  writeFileSync(source, keyboardFixture.replace('NATIVE_SOURCE', JSON.stringify(fileURLToPath(new URL('./acceptance-ax.m', import.meta.url)))))
  const compilation = spawnSync('clang', ['-fobjc-arc', '-framework', 'AppKit', '-framework', 'ApplicationServices', source, '-o', executable], { encoding: 'utf8', timeout: 30000 })
  assert.equal(compilation.status, 0, compilation.stderr)
  const runner = readFileSync(new URL('./acceptance-runner.mjs', import.meta.url), 'utf8')
  const adapter = runner.slice(runner.indexOf('async function nativeTool'), runner.indexOf('async function hermeticServices'))
  const sandbox: { nativeTool?: (output: string) => Promise<(pid: number, command: string) => Promise<{ sent: string; delivery: string }>> } & Record<string, unknown> = {
    windows: false, join, directory, createInterface, execute: async () => '',
    start: (_command: string, argumentsList: string[], options: Parameters<typeof start>[2]) => {
      senders.push(start(executable, argumentsList, options))
      return senders.at(-1)
    },
  }
  runInNewContext(`${adapter}\nglobalThis.nativeTool = nativeTool`, sandbox)
  const native = await sandbox.nativeTool!(directory)
  for (const key of ['escape', 'palette', 'down']) {
    const reply = await native(1, key)
    assert.deepEqual([reply.sent, reply.delivery], [key, 'process-event'])
  }
  assert.equal(senders.length, 1, 'every key of one app process leaves the same sender')
  assert.equal(senders[0].child.exitCode, null, 'the sender outlives its last post')
  await assert.rejects(native(2, 'down'), /exited 1: Process 2 did not receive keyboard focus for down; process 1 has it/)
  senders[0].child.stdin!.end()
  await senders[0].done
})

test('Developer ID signing material leaves the environment and is all or nothing on macOS', () => {
  const material = { MACOS_DEVELOPER_ID_CERTIFICATE_BASE64: 'certificate', MACOS_DEVELOPER_ID_CERTIFICATE_PASSWORD: 'password',
    MACOS_PROVISIONING_PROFILE_BASE64: 'profile', MACOS_SIGNING_IDENTITY: 'Developer ID Application: Fixture (BD7JH468F7)' }
  const environment: NodeJS.ProcessEnv = { PATH: '/bin', ...material }
  assert.deepEqual(takeSigningMaterial(environment, 'darwin'), { certificate: 'certificate', password: 'password', profile: 'profile',
    identity: 'Developer ID Application: Fixture (BD7JH468F7)' })
  assert.deepEqual(environment, { PATH: '/bin' })
  assert.equal(takeSigningMaterial({ PATH: '/bin' }, 'darwin'), null)
  const windowsEnvironment: NodeJS.ProcessEnv = { ...material }
  assert.equal(takeSigningMaterial(windowsEnvironment, 'win32'), null)
  assert.deepEqual(windowsEnvironment, {})
  const partial: NodeJS.ProcessEnv = { MACOS_SIGNING_IDENTITY: 'identity', MACOS_PROVISIONING_PROFILE_BASE64: '' }
  assert.throws(() => takeSigningMaterial(partial, 'darwin'), /^Error: Developer ID signing needs MACOS_DEVELOPER_ID_CERTIFICATE_BASE64, MACOS_DEVELOPER_ID_CERTIFICATE_PASSWORD, MACOS_PROVISIONING_PROFILE_BASE64;/)
  assert.deepEqual(partial, {})
})

test('a signed macOS acceptance build compiles without credentials and signs only the bundle with the profile and this run updater key', async () => {
  const directory = mkdtempSync(join(tmpdir(), 'orbit-acceptance-signing-'))
  try {
    const output = join(directory, 'output')
    mkdirSync(output, { recursive: true })
    const bundle = join(directory, 'apps/desktop/src-tauri/target/aarch64-apple-darwin/release/bundle')
    for (const [folder, name] of [['dmg', 'fixture.dmg'], ['macos', 'fixture.app.tar.gz']] as const) {
      mkdirSync(join(bundle, folder), { recursive: true })
      writeFileSync(join(bundle, folder, name), 'fixture')
    }
    const application = 'BD7JH468F7.org.useorbit.desktop.staging'
    const named = { profile: application }
    const calls: { command: string; args: string[]; env?: NodeJS.ProcessEnv }[] = []
    const execute = async (command: string, args: string[], options: { env?: NodeJS.ProcessEnv } = {}) => {
      calls.push({ command, args, env: options.env })
      if (args[1] === 'signer' && args[2] === 'generate') writeFileSync(`${args.at(-1)}.pub`, 'fixture-public-key')
      if (args[1] === 'signer' && args[2] === 'sign') writeFileSync(`${args.at(-1)}.sig`, 'fixture-signature')
      if (command === 'security') return '<plist/>'
      if (command === '/usr/libexec/PlistBuddy') return `${args[2]!.endsWith('Entitlements.staging.plist') ? application : named.profile}\n`
      return ''
    }
    const source = readFileSync(new URL('./acceptance-platform.mjs', import.meta.url), 'utf8')
    const build = producerFunction(source, 'buildInstaller', 'export async function install(', {
      ...files, Buffer, join, require, execute, artifactName, windows: false, npmCli: () => 'npm-cli',
      process: { execPath: 'node', env: { PATH: '/bin' }, arch: 'arm64' },
    })
    const signing = { certificate: 'fixture-certificate', password: 'fixture-password', profile: Buffer.from('fixture-profile').toString('base64'),
      identity: 'Developer ID Application: Fixture (BD7JH468F7)' }
    await build(directory, output, signing)
    const tauri = calls.filter(({ args }) => args[0] === 'npm-cli')
    assert.deepEqual(tauri.map(({ args }) => args[2]), ['build:staging', 'bundle:staging'])
    const [compile, sign] = tauri as [typeof tauri[0], typeof tauri[0]]
    assert.ok(compile.args.includes('--no-bundle') && !compile.args.includes('--no-sign') && compile.env === undefined)
    assert.ok(!sign.args.includes('--no-sign'))
    assert.equal(sign.args.slice(sign.args.indexOf('--bundles'), sign.args.indexOf('--bundles') + 2).join(' '), '--bundles app,dmg')
    assert.deepEqual({ APPLE_CERTIFICATE: sign.env!.APPLE_CERTIFICATE, APPLE_CERTIFICATE_PASSWORD: sign.env!.APPLE_CERTIFICATE_PASSWORD,
      APPLE_SIGNING_IDENTITY: sign.env!.APPLE_SIGNING_IDENTITY, TAURI_SIGNING_PRIVATE_KEY: sign.env!.TAURI_SIGNING_PRIVATE_KEY,
      TAURI_SIGNING_PRIVATE_KEY_PASSWORD: sign.env!.TAURI_SIGNING_PRIVATE_KEY_PASSWORD }, {
      APPLE_CERTIFICATE: 'fixture-certificate', APPLE_CERTIFICATE_PASSWORD: 'fixture-password', APPLE_SIGNING_IDENTITY: signing.identity,
      TAURI_SIGNING_PRIVATE_KEY: join(output, 'updater.key'), TAURI_SIGNING_PRIVATE_KEY_PASSWORD: '' })
    const configs = sign.args.flatMap((value, index) => sign.args[index - 1] === '--config' ? [value] : [])
    assert.equal(configs[0], join(output, 'release-config.json'))
    const signingConfig = JSON.parse(readFileSync(configs[1]!, 'utf8')) as { bundle: { macOS: { files: Record<string, string> } } }
    assert.deepEqual(Object.keys(signingConfig.bundle.macOS.files), ['embedded.provisionprofile'])
    assert.equal(readFileSync(signingConfig.bundle.macOS.files['embedded.provisionprofile']!, 'utf8'), 'fixture-profile')
    assert.ok(calls.every(({ env }) => !env || env.APPLE_CERTIFICATE === undefined || env === sign.env))
    named.profile = 'OTHERTEAM.org.useorbit.desktop.staging'
    await assert.rejects(() => build(directory, output, signing),
      /^Error: The provisioning profile names OTHERTEAM\.org\.useorbit\.desktop\.staging, not BD7JH468F7\.org\.useorbit\.desktop\.staging from Entitlements\.staging\.plist$/)
  } finally {
    rmSync(directory, { recursive: true, force: true })
  }
})
