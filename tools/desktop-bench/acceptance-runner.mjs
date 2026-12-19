import { createRequire } from 'node:module'
import { cpus } from 'node:os'
import { existsSync } from 'node:fs'
import { appendFile, cp, mkdir, readFile, writeFile, rm } from 'node:fs/promises'
import { basename, dirname, join } from 'node:path'
import { fileURLToPath, pathToFileURL } from 'node:url'
import { request as requestHttp } from 'node:http'
import { createInterface } from 'node:readline'
import { readFixtures } from './build.mjs'
import { startProxy } from './server.mjs'
import { assertFree, delay, execute, start, stop, stopAll, waitFor, waitForHttp } from './host.mjs'
import { activateUnelevated, apsdReceipt, buildInstaller, capturePushDiagnostics, desktopOrigin, install, isolateOrigins, keepInstalledLaunchCopy, launchContext, launchUnelevated, startHttpsListener, startPushServices, startRecording } from './acceptance-platform.mjs'
import { NativeTreePendingError, assertAccessibleTree, assertCookieEvidence, assertPaletteFocus, claimedKey, corruptSignature, deliverKey } from './acceptance-contract.mjs'
import { exercisePush, pushSender, signedApsEnvironment, unsignedReason } from './acceptance-push.mjs'

const require = createRequire(import.meta.url)
const directory = dirname(fileURLToPath(import.meta.url))
const windows = process.platform === 'win32'
const record = (path, value) => writeFile(path, `${JSON.stringify(value, null, 2)}\n`)

async function nativeTool(output) {
  const executable = join(output, 'accessibility')
  if (!windows) await execute('clang', ['-fobjc-arc', '-framework', 'AppKit', '-framework', 'ApplicationServices', join(directory, 'acceptance-ax.m'), '-o', executable])
  const senders = new Map()
  return async (pid, command, menuCommandId, { title, label, action, invoke = false, openCenter = false, executable: target, capture, bundle } = {}) => {
    if (!windows && ['down', 'escape', 'palette'].includes(command)) {
      if (!senders.has(pid)) senders.set(pid, keySender(executable, pid))
      return senders.get(pid)(command)
    }
    const reply = windows
      ? await execute('powershell.exe', ['-NoProfile', '-NonInteractive', '-File', join(directory, 'acceptance-uia.ps1'), '-TargetProcessId', String(pid), '-Command', command,
        ...(menuCommandId === undefined ? [] : ['-MenuCommandId', String(menuCommandId)]),
        ...(title === undefined ? [] : ['-Title', title, '-Label', label]), ...(action === undefined ? [] : ['-Action', action, ...(label === undefined ? [] : ['-Label', label])]), ...(invoke ? ['-Invoke'] : []), ...(openCenter ? ['-OpenCenter'] : []),
        ...(target === undefined ? [] : ['-Executable', target]), ...(capture === undefined ? [] : ['-Capture', capture])])
      : await execute(executable, [String(pid), command, ...(title === undefined ? [] : [title, label, invoke ? '1' : '0', openCenter ? '1' : '0']),
        ...(bundle === undefined ? [] : [bundle])])
    return reply.trim() ? JSON.parse(reply) : null
  }
}

// One macOS sender posts every key of an app process. It outlives each post, and the run cleanup stops it.
function keySender(executable, pid) {
  const handle = start(executable, [String(pid), 'keyboard'], { stdio: ['pipe', 'pipe', 'pipe'] })
  const replies = createInterface({ input: handle.child.stdout })[Symbol.asyncIterator]()
  return async (command) => {
    handle.child.stdin.write(`${command}\n`)
    const reply = await replies.next()
    if (reply.done) {
      await handle.done
      throw new Error(`The macOS key sender closed before it replied to ${command}`)
    }
    return JSON.parse(reply.value)
  }
}

function buildHermeticWeb(repository, work, environment) {
  return execute(process.execPath, ['--import', 'tsx', join(repository, 'apps/web/scripts/build-hermetic.mjs')], {
    cwd: repository,
    env: { ...environment, NODE_OPTIONS: `${environment.NODE_OPTIONS ? `${environment.NODE_OPTIONS} ` : ''}--max-old-space-size=4096` },
    log: join(work, 'web-build.log'),
  })
}

async function hermeticServices(repository, output) {
  const environment = { ...process.env, API_BASE: 'http://127.0.0.1:5099', NEXT_PUBLIC_EVENT_API_BASE: desktopOrigin, NEXT_PUBLIC_SITE_URL: desktopOrigin, HERMETIC_DESKTOP_ORIGIN: desktopOrigin, LAYOUT_PORT: '3400', NEXT_TELEMETRY_DISABLED: '1' }
  await buildHermeticWeb(repository, output, environment)
  const fixturesPath = join(output, 'fixtures.json')
  await execute(process.execPath, ['--import', 'tsx', join(directory, 'fixtures.ts'), fixturesPath], { cwd: repository, env: environment })
  const fixtures = await readFixtures(fixturesPath)
  const mock = start(process.execPath, ['--import', 'tsx', join(directory, 'acceptance-mock.ts'), fixturesPath], { cwd: repository, env: environment, log: join(output, 'mock.log') })
  await waitForHttp('http://127.0.0.1:5099/health', mock)
  const seed = await fetch('http://127.0.0.1:5099/_test/session-fixtures', { method: 'PUT', headers: { Authorization: `Bearer ${fixtures.token}`, 'content-type': 'application/json' }, body: JSON.stringify({ fixtures: fixtures.fixtures }) })
  if (!seed.ok) throw new Error(`Hermetic seed failed: ${seed.status}`)
  const webDirectory = join(repository, 'apps/web')
  const standalone = join(webDirectory, '.next/standalone/apps/web')
  await cp(join(webDirectory, 'public'), join(standalone, 'public'), { recursive: true })
  await cp(join(webDirectory, '.next/static'), join(standalone, '.next/static'), { recursive: true })
  const web = start(process.execPath, [join(standalone, 'server.js')], {
    cwd: webDirectory, env: { ...environment, PORT: '3401', HOSTNAME: '127.0.0.1' }, log: join(output, 'web.log'),
  })
  await waitForHttp('http://127.0.0.1:3401/api/health', web)
}

async function prepareUpdateManifest(repository, output, shell) {
  const { artifactName, targets, verifyArtifact, writeManifest } = await import(pathToFileURL(join(repository, 'apps/desktop/scripts/release.ts')).href)
  const name = artifactName('staging', '2.0.0', shell.target)
  if (basename(shell.packagePath) !== name) throw new Error('Acceptance package must use its published artifact name')
  const bytes = await readFile(shell.packagePath)
  verifyArtifact(bytes, shell.signature, shell.publicKey, '2.0.0', name)
  // WHY: The native validator requires every target; acceptance installs only its host package (#1964).
  for (const target of Object.keys(targets)) {
    const path = join(output, artifactName('staging', '2.0.0', target))
    if (path === shell.packagePath) continue
    await cp(shell.packagePath, path)
    await execute(process.execPath, [require.resolve('@tauri-apps/cli/tauri.js'), 'signer', 'sign', '--app-version', '2.0.0', path], {
      env: { ...process.env, TAURI_SIGNING_PRIVATE_KEY_PATH: join(output, 'updater.key'), TAURI_SIGNING_PRIVATE_KEY_PASSWORD: '' }, log: join(output, 'artifact-signing.log'),
    })
  }
  const valid = writeManifest('staging', '2.0.0', output, shell.publicKey)
  const manifest = join(output, 'latest.json')
  await execute(process.execPath, [require.resolve('@tauri-apps/cli/tauri.js'), 'signer', 'sign', '--app-version', '2.0.0', manifest], {
    env: { ...process.env, TAURI_SIGNING_PRIVATE_KEY_PATH: join(output, 'updater.key'), TAURI_SIGNING_PRIVATE_KEY_PASSWORD: '' }, log: join(output, 'manifest-signing.log'),
  })
  const manifestSignature = (await readFile(`${manifest}.sig`, 'utf8')).trim()
  verifyArtifact(await readFile(manifest), manifestSignature, shell.publicKey, '2.0.0', 'latest.json')
  return { valid, bytes, manifestSignature }
}

async function updateServer(repository, output, shell, report) {
  const { valid, bytes, manifestSignature } = await prepareUpdateManifest(repository, output, shell)
  const bad = structuredClone(valid)
  for (const platform of Object.values(bad.platforms)) platform.signature = corruptSignature(platform.signature)
  let mode = 'off'
  const cookies = []
  let authenticated = false
  const route = (request, response) => {
    const hostname = request.headers.host
    if (hostname === 'github.com') {
      report.updateRequests.push({ mode, path: request.url })
      if (request.url === '/thomasluizon/orbit-ui-mobile/releases/download/desktop-staging/latest.json') {
        if (mode === 'off') response.writeHead(204).end()
        else response.writeHead(200, { 'content-type': 'application/json' }).end(JSON.stringify(mode === 'bad' ? bad : valid))
      } else if (request.url === '/thomasluizon/orbit-ui-mobile/releases/download/desktop-staging/latest.json.sig') {
        response.writeHead(200).end(manifestSignature)
      } else if (Object.values(valid.platforms).some((platform) => new URL(platform.url).pathname === request.url)) {
        response.writeHead(200, { 'content-type': 'application/octet-stream', 'content-length': bytes.length }).end(bytes)
      } else response.writeHead(404).end()
      return true
    }
    if (hostname !== new URL(desktopOrigin).hostname) { response.writeHead(421).end(); return true }
    if (request.url.startsWith('/api/events?')) {
      const events = requestHttp({ host: '127.0.0.1', port: 5099, path: request.url, method: 'GET' }, (upstream) => {
        response.writeHead(upstream.statusCode, upstream.headers)
        upstream.pipe(response)
        response.on('close', () => upstream.destroy())
      })
      events.on('error', (error) => response.destroy(error))
      events.end()
      return true
    }
    if (request.headers.cookie?.includes('auth_token=') && !request.url.startsWith('/_bench/')) authenticated = true
    return false
  }
  route.observe = (request, upstream) => {
    if (request.url === '/api/auth/verify-code' && upstream.statusCode === 200) cookies.push(...(upstream.headers['set-cookie'] ?? []))
  }
  return { route, mode(value) { mode = value }, cookieEvidence() { assertCookieEvidence(cookies, authenticated); return { httpOnly: true, secure: true, sameSite: 'strict', authenticatedRequest: true } } }
}

async function inspectSurfaces(proxy, native, handle, output, report) {
  const dump = async (surface) => {
    // WebKit initializes remote AX children on demand: https://github.com/WebKit/WebKit/blob/main/Source/WebKit/UIProcess/mac/WebViewImpl.mm
    let pending = 'no tree captured'
    let captured
    try {
      captured = await waitFor(async () => {
        let tree
        try {
          tree = await native(handle.child.pid, 'dump')
        } catch (error) {
          await record(join(output, 'trees', `${surface}.json`), { denied: false, error: error.message, nodes: [] })
          throw error
        }
        await record(join(output, 'trees', `${surface}.json`), tree)
        try {
          return { tree, verdict: assertAccessibleTree(tree, process.platform) }
        } catch (error) {
          if (error instanceof NativeTreePendingError) { pending = error.message; return false }
          throw error
        }
      }, `${surface} native web content`, 10000)
    } catch (error) {
      // A stuck tree reports why it stayed pending, not a bare timeout.
      if (error.message.startsWith('Timed out waiting for ')) error.message += `; last pending reason: ${pending}`
      throw error
    }
    report.accessibility[surface] = captured.verdict
    return captured.tree
  }
  await dump('hoje')
  proxy.send('astra')
  await waitFor(() => proxy.read('astra'), 'Astra surface')
  const astraTree = await dump('astra')
  if (astraTree.denied) {
    proxy.send('astra-close')
    await waitFor(() => proxy.read('astra-closed'), 'Astra dismissal')
  } else await dismissAstra(proxy, native, handle, output, report)
  if (astraTree.denied) proxy.send('palette')
  else {
    // The probe records palette keys from the Astra close on, so the Command+K that opens the palette has a receipt too.
    const modifier = process.platform === 'win32' ? 'ctrlKey' : 'metaKey'
    await pressKey(proxy, native, handle, report, 'palette', 'palette-key', (event) => event.key.toLowerCase() === 'k' && event[modifier])
    proxy.send('palette-ready')
  }
  const previous = await waitFor(() => proxy.read('palette'), 'palette surface')
  const tree = await dump('palette')
  if (tree.denied) { report.paletteFocus = { skipped: tree.error }; return }
  await traversePalette(proxy, native, handle, dump, previous, report)
  await pressKey(proxy, native, handle, report, 'escape', 'palette-key', (event) => event.key === 'Escape')
}

// Every native key waits for its page keydown receipt. report.json keyDelivery keeps each post with its native reply and,
// for a post with no receipt, every key event of that probe kind; the job log prints one line per post.
function pressKey(proxy, native, handle, report, command, kind, matches) {
  return deliverKey({ name: command, post: () => native(handle.child.pid, command), events: () => proxy.events().filter((event) => event.kind === kind),
    matches, waitFor, now: () => Date.now(), record: report.keyDelivery ??= [], log: (line) => process.stdout.write(`${line}\n`) })
}

async function dismissAstra(proxy, native, handle, output, report) {
  await pressKey(proxy, native, handle, report, 'escape', 'astra-key', (event) => event.key === 'Escape')
  proxy.send('astra-closed')
  try {
    await waitFor(() => proxy.read('astra-closed'), 'Astra dismissal')
  } catch (error) {
    // The Escape reached the page, so a timeout is the app's; the page's Astra keydowns show what it received.
    report.astraKeys = proxy.events().filter((event) => event.kind === 'astra-key')
    let tree
    try { tree = await native(handle.child.pid, 'dump') } catch (dumpError) { tree = { denied: false, error: dumpError.message, nodes: [] } }
    await record(join(output, 'trees', 'astra-after-escape.json'), tree)
    const escapes = report.astraKeys.filter((event) => event.key === 'Escape').length
    throw new Error(`${error.message}; the page received ${escapes} Escape keydown${escapes === 1 ? '' : 's'}; see trees/astra-after-escape.json`)
  }
}

async function traversePalette(proxy, native, handle, dump, previous, report) {
  const focus = []
  for (let index = 0; index < 2; index++) {
    const before = proxy.events().filter((event) => event.kind === 'focus').length
    // cmdk ignores a claimed Down (keyCode 229 or composing), so only an unclaimed Down counts as received and a claimed one posts again.
    await pressKey(proxy, native, handle, report, 'down', 'palette-key', (event) => event.key === 'ArrowDown' && !claimedKey(event))
    proxy.send(`focus-${previous.selected + 1}`)
    const current = await waitFor(() => proxy.events().filter((event) => event.kind === 'focus')[before], 'palette result focus')
    const selectedTree = await dump(`palette-result-${index + 1}`)
    assertPaletteFocus(previous, current, selectedTree)
    focus.push(current)
    previous = current
  }
  report.paletteFocus = focus
}

// The DESIGN.md canvas tokens, which the Orbit window bar paints for each page mode (#2132).
const barCanvas = { light: [250, 250, 250], dark: [9, 9, 11] }
const barActions = ['menu', 'minimize', 'maximize', 'close']

// The least glyph extent of each 20px icon, as [width, height] in CSS pixels: the menu dots stand tall, the minimize line
// lies wide, and the maximize square and the close cross take both directions.
const glyphExtent = { menu: [0, 8], minimize: [8, 0], maximize: [8, 8], close: [8, 8] }

// The longest time, in milliseconds, between the press on the bar and the window move loop. The bar is page content, so the
// press crosses the page and the shell before the window follows the pointer, and pointer travel before the loop moves
// nothing. Source: windowBar.actions.drag in the report.json of the desktop-installed-Windows-X64 artifact of eight Desktop
// Acceptance runs, where the pointer left the press point in ten steps of 30 ms. The slowest run lost four steps (a 96 pixel
// window travel for a 160 pixel pointer travel), so its loop started 120 to 150 ms after the press. The limit keeps about
// seven times that for a loaded runner, and it fails a bar that stays still for more than one second under a moving pointer.
const moveLoopLimit = 1000

// An action area shows its glyph on the canvas, as the minimize and close areas do: most of its middle is canvas, and the
// pixels that stand apart from the canvas have the extent of its icon. A blank area has no glyph, a window painted over the
// area has little canvas, and a stray line has the wrong extent. The snap region over the maximize action blends 1/255 of
// black, so a canvas pixel may differ by a few levels. The reader samples the middle half of the 44px action, 22px wide.
function glyphVisible(area, canvas) {
  const scale = area.width / 22
  let flat = 0
  const rows = []
  const columns = []
  area.pixels.forEach((pixel, index) => {
    if (pixel < 0) return
    const distance = Math.max(...[16, 8, 0].map((shift, channel) => Math.abs(((pixel >> shift) & 255) - canvas[channel])))
    if (distance <= 4) flat++
    if (distance >= 64) {
      rows.push(Math.floor(index / area.width))
      columns.push(index % area.width)
    }
  })
  const [width, height] = glyphExtent[area.name]
  const extent = (values) => values.length ? Math.max(...values) - Math.min(...values) + 1 : 0
  return rows.length > 0 && flat >= area.pixels.length * 0.6 &&
    extent(columns) >= width * scale && extent(rows) >= height * scale
}

const glyphsVisible = (bar, canvas) => bar.actions?.map(({ name }) => name).join() === barActions.join() &&
  bar.actions.every((area) => glyphVisible(area, canvas))

async function inspectWindowBar(proxy, native, handle, output, report) {
  const names = await catalogValue('../../packages/shared/src/i18n', (catalogue) => catalogue.desktopWindow)
  const named = (key) => names.map((catalogue) => catalogue[key])
  // Only the two mode reads keep their screenshot, so the later reads write to a scratch capture.
  const read = (action = 'read', label, capture = 'window-action') => native(handle.child.pid, 'windowbar', undefined, { action, label, capture: join(output, `${capture}.png`) })
  // UI Automation reads the bar's buttons left to right: the menu action, then minimize, maximize or restore, and close.
  const hasActions = (bar, middle) => bar.buttons.length === 4 && named('menu').includes(bar.buttons[0]) && named('minimize').includes(bar.buttons[1]) &&
    named(middle).includes(bar.buttons[2]) && named('close').includes(bar.buttons[3])
  report.windowBar = {}
  for (const mode of ['light', 'dark']) {
    proxy.send(`appearance-${mode}`)
    // The probe reports the canvas token the page paints with, so a wrong bar colour tells a page that kept its mode from a shell
    // fault. It also reports prefers-color-scheme, the WebView2 colour scheme that the shell sets with the window theme of the mode.
    const page = await waitFor(() => proxy.read(`appearance-${mode}`), `${mode} page appearance`)
    const expected = barCanvas[mode]
    let bar
    try {
      // The shell applies a reported mode asynchronously, so the reader polls until the bar shows the canvas of the page mode.
      await waitFor(async () => {
        bar = await read('read', undefined, `window-${mode}`)
        const [dominant] = bar.bar.colors
        return page.prefersDark === (mode === 'dark') && bar.bar.captionHeight === 0 && !bar.bar.menuBar && dominant?.color.join() === expected.join() &&
          dominant.count >= bar.bar.sampled * 0.9 && glyphsVisible(bar.bar, expected)
      }, `${mode} window bar in the Orbit canvas colour with no native caption, a glyph on every action and the ${mode} WebView2 colour scheme`, 30000)
    } finally {
      report.windowBar[mode] = { expected, pageCanvas: page.canvas, prefersDark: page.prefersDark, ...bar }
    }
  }
  const actions = report.windowBar.actions = {}
  const settled = (description, ready) => waitFor(async () => { const bar = await read(); return ready(bar) ? bar : undefined }, description, 15000)
  const initial = await settled('the menu, minimize, maximize and close actions of the window bar', (bar) => hasActions(bar, 'maximize'))
  actions.buttons = initial.buttons
  await inspectMenuAction(proxy, read, actions)
  const dragged = await read('drag')
  actions.drag = { before: initial.state.rect, after: dragged.state.rect, ...dragged.drag }
  // The reader moves the pointer only once the window is in its move loop, so the window travels exactly as far as the
  // pointer, with its size and its top edge unchanged.
  const travelled = dragged.state.rect.map((edge, index) => edge - initial.state.rect[index])
  if (!(dragged.drag?.distance >= 100) || travelled.join() !== [dragged.drag.distance, 0, dragged.drag.distance, 0].join()) {
    throw new Error(`Dragging the window bar did not move the window with the pointer: ${JSON.stringify(actions.drag)}`)
  }
  // The reader waits up to 5000 ms for the move loop, so the exact travel alone passes a window that started late. The
  // reader writes the wait as an int; <= alone reads null, '', false and [] as 0, so a value that is not a whole number
  // from 0 up is no measure.
  const wait = dragged.drag.moveLoopWait
  if (!Number.isInteger(wait) || wait < 0) {
    throw new Error(`The reader reported no drag start wait in whole milliseconds from 0 up (moveLoopWait ${JSON.stringify(wait) ?? 'missing'}): ${JSON.stringify(actions.drag)}`)
  }
  if (wait > moveLoopLimit) {
    throw new Error(`The window started to follow the pointer ${wait} ms after the press on the window bar, above the limit of ${moveLoopLimit} ms: ${JSON.stringify(actions.drag)}`)
  }
  actions.systemMenu = await inspectSystemMenu(read, false)
  // A pointer on the maximize action lands on the native snap region (caption.cpp), not on the page button, so the reader
  // presses it with the pointer. UI Automation Invoke would run the page button and never reach the snap region.
  await read('click')
  actions.maximize = (await settled('a pointer press on the maximize action maximizing the window, with the restore action', (bar) => bar.state.zoomed && hasActions(bar, 'restore'))).state
  actions.systemMenuMaximized = await inspectSystemMenu(read, true)
  await read('click')
  actions.restore = (await settled('a pointer press on the restore action restoring the window, with the maximize action', (bar) => !bar.state.zoomed && hasActions(bar, 'maximize'))).state
  await read('doubleclick')
  actions.doubleClickMaximize = (await settled('a double click on the bar maximizing the window', (bar) => bar.state.zoomed)).state
  await read('doubleclick')
  actions.doubleClickRestore = (await settled('a double click on the bar restoring the window', (bar) => !bar.state.zoomed)).state
  await read('invoke', initial.buttons[1])
  actions.minimize = (await settled('the minimized window', (bar) => bar.state.iconic)).state
  await read('restore')
  actions.restoreFromMinimize = (await settled('the window restored from minimize', (bar) => !bar.state.iconic && bar.state.visible)).state
}

// The probe presses the menu action as a person does; the shell then holds its native menu open as a popup until Escape.
async function inspectMenuAction(proxy, read, actions) {
  proxy.send('window-menu')
  await waitFor(() => proxy.read('window-menu'), 'the probe pressing the menu action')
  const { popup } = await read('popup')
  actions.menu = popup
  if (!popup.closed) throw new Error(`Escape did not close the native popup menu: ${JSON.stringify(popup.rect)}`)
  if (!popup.items.length || JSON.stringify(popup.items) !== JSON.stringify(popup.windowMenu)) {
    throw new Error(`The menu action did not open the window menu: ${JSON.stringify({ items: popup.items, windowMenu: popup.windowMenu })}`)
  }
  // TrackPopupMenu puts the top left corner of the menu at the anchor, here the start of the menu action under the bar.
  if (Math.abs(popup.rect[0] - popup.anchor[0]) > 8 || Math.abs(popup.rect[1] - popup.anchor[1]) > 8) {
    throw new Error(`The native popup menu did not open under the menu action: ${JSON.stringify({ rect: popup.rect, anchor: popup.anchor })}`)
  }
}

// The commands of the window menu (WinUser.h SC_RESTORE, SC_MOVE, SC_SIZE, SC_MINIMIZE, SC_MAXIMIZE and SC_CLOSE), each
// with the enabled state that the caption of a restored or a maximized window gives it.
const systemCommands = { restore: 0xF120, move: 0xF010, size: 0xF000, minimize: 0xF020, maximize: 0xF030, close: 0xF060 }
const systemCommandStates = (zoomed) => ({ restore: zoomed, move: !zoomed, size: !zoomed, minimize: true, maximize: !zoomed, close: true })

// The reader right-clicks the empty bar as a person does; the shell then holds the window menu open at the pointer until Escape.
async function inspectSystemMenu(read, zoomed) {
  const { popup } = await read('systemmenu')
  const window = zoomed ? 'maximized' : 'restored'
  if (!popup.closed) throw new Error(`Escape did not close the window menu of the ${window} window: ${JSON.stringify(popup.rect)}`)
  const expected = systemCommandStates(zoomed)
  const found = Object.fromEntries(Object.entries(systemCommands).map(([name, id]) => [name, popup.items.find((item) => item.id === id)?.enabled]))
  if (JSON.stringify(found) !== JSON.stringify(expected)) {
    throw new Error(`A right-click on the bar of the ${window} window did not open the window menu with the command states of that window: ${JSON.stringify({ expected, found, items: popup.items })}`)
  }
  // TrackPopupMenu puts the top left corner of the menu at the pointer.
  if (Math.abs(popup.rect[0] - popup.pointer[0]) > 8 || Math.abs(popup.rect[1] - popup.pointer[1]) > 8) {
    throw new Error(`The window menu of the ${window} window did not open at the pointer: ${JSON.stringify({ rect: popup.rect, pointer: popup.pointer })}`)
  }
  return popup
}

async function installedLaunch(executable, output, name, report) {
  let handle
  if (windows) handle = await launchUnelevated(executable, output, name)
  else {
    const environment = { ...process.env }
    for (const key of ['HTTP_PROXY', 'HTTPS_PROXY', 'ALL_PROXY', 'http_proxy', 'https_proxy', 'all_proxy']) delete environment[key]
    handle = start(executable, [], { env: environment, log: join(output, `${name}.log`) })
  }
  report.launchContexts[name] = launchContext(handle)
  return handle
}

const unsupportedLine = 'Desktop push: native push unsupported:'

// Each launch reports its first unsupported push answer once, so push.log and the report gather every launch's line.
export async function collectUnsupportedPush(output, report, read = readFile, append = appendFile) {
  const found = []
  for (const name of Object.keys(report.launchContexts)) {
    let text
    try { text = await read(join(output, `${name}.log`), 'utf8') } catch (error) { if (error.code === 'ENOENT') continue; throw error }
    for (const line of text.split(/\r?\n/)) if (line.startsWith(unsupportedLine)) found.push({ log: `${name}.log`, line })
  }
  if (!found.length) return
  report.push = { ...report.push, nativeUnsupported: found }
  await append(join(output, 'push.log'), found.filter(({ log }) => log !== 'push.log').map(({ log, line }) => `[${log}] ${line}\n`).join(''))
}

async function quit(native, handle) {
  if (windows) {
    const menu = await native(handle.child.pid, 'menu')
    const labels = await Promise.all(['en', 'pt-BR'].map(async (locale) =>
      JSON.parse(await readFile(join(directory, '../../apps/desktop/locales', `${locale}.json`), 'utf8')).quitWindows))
    const commands = menuCommands(menu.items).filter((item) => labels.includes(item.text.split('\t')[0]))
    if (commands.length !== 1 || !commands[0].enabled || commands[0].id < 1 || commands[0].id > 65535) {
      throw new Error(`Expected one enabled native Exit menu command: ${JSON.stringify(menu)}`)
    }
    await native(handle.child.pid, 'quit', commands[0].id)
  } else await native(handle.child.pid, 'terminate')
  await waitFor(() => handle.child.exitCode !== null, 'clean installed app exit', 30000)
  await handle.done
}

async function mockApi(method, path, body) {
  const response = await fetch(`http://127.0.0.1:5099${path}`, { method,
    ...(body === undefined ? {} : { headers: { 'content-type': 'application/json' }, body: JSON.stringify(body) }) })
  if (!response.ok) throw new Error(`Mock API ${method} ${path} failed: HTTP ${response.status}`)
  return response.status === 204 ? null : response.json()
}

async function catalogValue(path, read) {
  return Promise.all(['en', 'pt-BR'].map(async (locale) => read(JSON.parse(await readFile(join(directory, path, `${locale}.json`), 'utf8')))))
}

async function pushPhase({ proxy, native, updates, handle, executable, output, report, credentials, signed, checkpoint }) {
  // The valid-update launch waits on its restart prompt; stop it and serve no update so the push launch starts clean.
  updates.mode('off')
  await stop(handle)
  checkpoint('push')
  const adopted = new Set()
  const application = windows ? null : dirname(dirname(dirname(executable)))
  let environment = null
  const io = {
    platform: process.platform, report, credentials, signed, executable, timeZone: Intl.DateTimeFormat().resolvedOptions().timeZone,
    labels: await catalogValue('../../packages/shared/src/i18n', (catalog) => catalog.profile.settingsRows.alertsOnThisDevice),
    doneLabel: (await catalogValue('../../apps/desktop/locales', (catalog) => catalog.reminderDone))[0],
    // The system authorization alert follows the VM language, which is English on GitHub macOS runners.
    allowLabel: 'Allow', appName: 'Orbit Staging',
    async apsEnvironment() {
      const { signature, environment: signed } = await signedApsEnvironment(application, output)
      if (signature.status !== 0) report.pushCodeSignature = signature.stderr.slice(0, 500)
      environment = signed
      return environment
    },
    mock: {
      registrations: () => mockApi('GET', '/_test/push-registrations'),
      mintReminder: async (habitId) => (await mockApi('POST', '/_test/repeat-reminders', { habitId })).doneToken,
      logs: () => mockApi('GET', '/_test/habit-logs'),
      sessionMode: (mode) => mockApi('PUT', '/_test/session-mode', { mode }),
    },
    proxy, now: Date.now, delay, waitFor,
    async launch() {
      proxy.reset({ expectAuthenticated: true })
      const shell = await installedLaunch(executable, output, 'push', report)
      await waitFor(() => proxy.read('hoje'), 'authenticated push launch')
      checkpoint('push-hoje')
      return shell
    },
    stop,
    async startPushServices() { report.pushServices = await startPushServices() },
    apsdReceipt: (topic) => apsdReceipt(topic),
    native: (pid, command, options) => native(pid, command, undefined, options),
    activate: ({ name, title, label }) => activateUnelevated({ executable, output, name, title, label }),
    async findProcesses() {
      if (windows) return (await native(0, 'process', undefined, { executable })).processIds
      try {
        return (await execute('pgrep', ['-f', executable])).trim().split(/\s+/).filter(Boolean).map(Number)
      } catch (error) {
        report.pushProcessLookup = error.message.slice(0, 500)
        return []
      }
    },
    adopt(pid) { adopted.add(pid) },
    sender: (transport, registration) => pushSender(transport, registration, credentials, environment),
    record: (name, value) => record(join(output, 'trees', `${name}.json`), value),
    warn(message) { process.stdout.write(`::warning title=Desktop push acceptance::${message}\n`) },
  }
  const since = new Date()
  let failure
  try { await exercisePush(io) } catch (error) { failure = error }
  try { await collectUnsupportedPush(output, report) } catch (error) { failure ??= error }
  if (!windows && report.push?.registration) {
    try { report.pushDiagnostics = await capturePushDiagnostics(output, { topic: report.push.registration.apnsTopic, since }) } catch (error) { failure ??= error }
  }
  // A notification launch starts the shell outside the process host, so this phase stops it.
  const cleanup = []
  for (const pid of adopted) {
    try {
      process.kill(pid, 0)
    } catch (error) {
      if (error.code !== 'ESRCH') cleanup.push(error.message)
      continue
    }
    try {
      if (windows) await execute('taskkill.exe', ['/PID', String(pid), '/T', '/F'])
      else process.kill(pid, 'SIGKILL')
    } catch (error) {
      cleanup.push(error.message)
    }
  }
  if (cleanup.length) report.pushCleanupErrors = cleanup
  if (failure) throw failure
  if (cleanup.length) throw new Error(`Push acceptance cleanup failed: ${cleanup.join('; ')}`)
}

function menuCommands(items, enabled = true) {
  return items.flatMap((item) => item.children.length
    ? menuCommands(item.children, enabled && item.enabled)
    : [{ ...item, enabled: enabled && item.enabled }])
}

export async function acceptance({ repository, output, credentials = {}, signing = null }) {
  await mkdir(join(output, 'trees'), { recursive: true })
  const report = { platform: process.platform, architecture: process.arch, accessibility: {}, updateRequests: [], launchChecks: [], launchContexts: {}, passed: false,
    signing: signing ? { identity: signing.identity, entitlements: 'Entitlements.staging.plist' }
      : { unsigned: windows ? 'Windows packages with --no-sign' : unsignedReason } }
  const nextOutput = join(repository, 'apps/web/.next')
  let finishRecording
  let isolation
  let proxy
  let builtWeb = false
  try {
    if (existsSync(nextOutput)) throw new Error('Acceptance requires a fresh hermetic web build')
    const proxyPort = windows ? 443 : 3443
    for (const port of [proxyPort, 5099, 3401]) await assertFree(port)
    if (!windows) await startHttpsListener()
    // The runner class decides how often a native key is lost (#2074), so every run names its vCPU count.
    report.runner = { cpus: cpus().length }
    process.stdout.write(`Runner vCPUs: ${report.runner.cpus}\n`)
    finishRecording = await startRecording(output)
    const checkpoint = (event) => report.launchChecks.push({ event, recordingSeconds: (Date.now() - finishRecording.startedAt) / 1000 })
    process.stdout.write('Building release-shaped installer and hermetic web application\n')
    const shell = await buildInstaller(repository, output, signing)
    builtWeb = true
    await hermeticServices(repository, output)
    const native = await nativeTool(output)
    const updates = await updateServer(repository, output, shell, report)
    isolation = await isolateOrigins(output)
    proxy = await startProxy({ probePath: join(directory, 'acceptance-probe.js'), port: proxyPort, upstreamPort: 3401, tls: isolation, route: updates.route })
    const executable = await install(shell.installer, output)
    report.install = { source: shell.installer, executable, target: shell.target, version: '1.0.0', optionalFeatures: [] }
    if (!windows) {
      report.install.launchServices = await keepInstalledLaunchCopy(dirname(dirname(dirname(executable))), [repository, output], {
        execute, exists: existsSync, remove: (path) => rm(path, { recursive: true, force: true }),
        bundles: (identifier) => native(0, 'bundles', undefined, { bundle: identifier }),
      })
    }
    checkpoint('first-launch')
    let handle = await installedLaunch(executable, output, 'installed', report)
    await waitFor(() => proxy.read('email-completed'), 'email sign-in through the BFF')
    checkpoint('email-completed')
    const hoje = await waitFor(() => proxy.read('hoje'), 'Hoje in installed shell')
    checkpoint('signed-in-hoje')
    if (hoje.nativeVersion !== '1.0.0') throw new Error('Installed shell has the wrong version')
    report.email = updates.cookieEvidence()
    try { await inspectSurfaces(proxy, native, handle, output, report) }
    finally {
      report.paletteInput = proxy.events().filter((event) => ['palette', 'palette-key'].includes(event.kind))
      report.paletteFocus ??= proxy.events().filter((event) => event.kind === 'focus')
    }
    if (windows) {
      checkpoint('window-bar')
      await inspectWindowBar(proxy, native, handle, output, report)
    }
    const beforeReload = proxy.events().filter((event) => event.kind === 'hoje').length
    checkpoint('reload')
    proxy.send('reload')
    await waitFor(() => proxy.read('hoje') && proxy.events().filter((event) => event.kind === 'hoje')[beforeReload], 'authenticated reload')
    checkpoint('reloaded-hoje')
    await quit(native, handle)
    report.cleanQuit = true
    for (const [mode, phase] of [['bad', 'failed'], ['valid', 'downloaded']]) {
      proxy.reset({ expectAuthenticated: true })
      updates.mode(mode)
      checkpoint(`relaunch-${mode}`)
      handle = await installedLaunch(executable, output, `update-${mode}`, report)
      await waitFor(() => proxy.read('hoje'), 'authenticated installed relaunch')
      checkpoint(`relaunched-hoje-${mode}`)
      proxy.send(`update-${phase}`)
      const result = await waitFor(() => proxy.read(`update-${phase}`), `${mode} native updater result`, 200000)
      report[`update-${mode}`] = result.snapshot
      if (mode === 'bad') {
        await quit(native, handle)
        const stderr = await readFile(join(output, 'update-bad.log'), 'utf8')
        if (!/signature/i.test(stderr)) throw new Error('Bad update failed without signature verification evidence')
      }
    }
    // A verified download opens the native restart prompt; installation is a separate acceptance concern.
    await pushPhase({ proxy, native, updates, handle, executable, output, report, credentials, signed: Boolean(signing), checkpoint })
    report.passed = true
  } catch (error) {
    report.error = error.stack
    throw error
  } finally {
    const cleanups = [() => proxy?.stop(), () => finishRecording?.(), () => stopAll(), () => isolation?.restore(), () => builtWeb ? rm(nextOutput, { recursive: true, force: true }) : undefined]
    const failures = []
    for (const cleanup of cleanups) {
      try { await cleanup() } catch (error) { failures.push(error.stack) }
    }
    if (failures.length) { report.passed = false; report.cleanupErrors = failures }
    await record(join(output, 'report.json'), report)
  }
  if (report.cleanupErrors?.length) throw new Error(`Acceptance cleanup failed: ${report.cleanupErrors.join('\n')}`)
}
