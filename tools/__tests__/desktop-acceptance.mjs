import { spawnSync } from 'node:child_process'
import { readdirSync, readFileSync } from 'node:fs'
import { dirname, join, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'
import { runInNewContext } from 'node:vm'
import { JSDOM } from 'jsdom'
import { assertAccessibleTree, assertCookieEvidence, assertPaletteFocus } from '../desktop-bench/acceptance-contract.mjs'
import { T, REPO_ROOT, check, configure, failureCount, root } from './_harness.mjs'
import { keyDeliveryCases, paletteDeliveryCases } from './_desktop-acceptance-keys.mjs'
import { networkCases } from './_desktop-acceptance-network.mjs'
import { pushPhaseCases } from './_desktop-acceptance-push.mjs'
import { windowBarProbeCases } from './_desktop-acceptance-window-bar.mjs'

function rejects(label, operation) {
  let failure
  try { operation() } catch (error) { failure = error }
  T(label, failure instanceof Error)
}

async function servedProbe(expectAuthenticated) {
  const source = readFileSync(join(REPO_ROOT, 'tools/desktop-bench/server.mjs'), 'utf8')
    .replace(/^import .*$/gm, '').replace('export async function startProxy', 'async function startProxy')
  let handler
  let probe
  const context = {
    readFile: async () => readFileSync(join(REPO_ROOT, 'tools/desktop-bench/acceptance-probe.js'), 'utf8'),
    createServer: (callback) => { handler = callback; return { once() {}, listen(port, host, ready) { ready() } } },
  }
  runInNewContext(`${source}\nglobalThis.startProxy = startProxy`, context)
  const proxy = await context.startProxy({ probePath: 'probe', port: 3400 })
  if (expectAuthenticated !== undefined) proxy.reset({ expectAuthenticated })
  await handler({ url: '/_bench/probe.js' }, { writeHead() {}, end(value) { probe = value } })
  return probe.replace('run().catch', 'globalThis.completion = run().catch')
}

async function controlledPaletteCases() {
  const dom = new JSDOM('<div id="palette"></div>', { pretendToBeVisual: true })
  const properties = ['window', 'document', 'HTMLElement', 'Element', 'MutationObserver', 'getComputedStyle', 'ResizeObserver', 'requestAnimationFrame', 'cancelAnimationFrame']
  const previousGlobals = properties.map((key) => [key, Object.getOwnPropertyDescriptor(globalThis, key)])
  for (const key of properties) {
    const value = key === 'ResizeObserver' ? class { observe() {} unobserve() {} }
      : typeof dom.window[key] === 'function' && ['getComputedStyle', 'requestAnimationFrame', 'cancelAnimationFrame'].includes(key)
        ? dom.window[key].bind(dom.window) : dom.window[key]
    Object.defineProperty(globalThis, key, { configurable: true, writable: true, value })
  }
  dom.window.HTMLElement.prototype.scrollIntoView = () => {}
  const { createElement, useState } = await import('react')
  const { createRoot } = await import('react-dom/client')
  const { flushSync } = await import('react-dom')
  const { Command } = await import('cmdk')
  const mount = createRoot(dom.window.document.getElementById('palette'))
  function Palette({ disabledIndex = 2 }) {
    const [selected, setSelected] = useState('habit-1')
    const items = [1, 2, 3, 4].map((index) => createElement(Command.Item, { key: index, value: `habit-${index}`, disabled: index === disabledIndex }, `Habit ${index}`))
    // Mirrors CommandMenu and CommandSearchField: the root label names the input through cmdk's aria-labelledby, never an input aria-label.
    return createElement(Command, { shouldFilter: false, value: selected, onValueChange: setSelected, label: 'Search or run' },
      createElement(Command.Input, { autoFocus: true }),
      createElement(Command.List, null, items))
  }
  const reports = []
  const source = readFileSync(join(REPO_ROOT, 'tools/desktop-bench/acceptance-probe.js'), 'utf8')
    .replace('run().catch', 'globalThis.screen = screen; globalThis.paletteState = paletteState; Promise.resolve().catch')
  const context = { URLSearchParams, window: dom.window, location: dom.window.location, document: dom.window.document, setTimeout,
    fetch: async (url, options) => { reports.push(JSON.parse(options.body)) },
  }
  try {
    flushSync(() => mount.render(createElement(Palette)))
    runInNewContext(source, context)
    await context.screen('palette-ready')
    await paletteDeliveryCases(dom, context.paletteState, reports)
    macPaletteFocusCases({ dom, context, mount, Palette, createElement, flushSync })
  } finally {
    flushSync(() => mount.unmount())
    await new Promise((resolve) => setImmediate(resolve))
    dom.window.close()
    for (const [key, descriptor] of previousGlobals) {
      if (descriptor) Object.defineProperty(globalThis, key, descriptor)
      else delete globalThis[key]
    }
  }
}

function macPaletteFocusCases({ dom, context, mount, Palette, createElement, flushSync }) {
  const captured = JSON.parse(readFileSync(join(REPO_ROOT, 'tools/desktop-bench/__fixtures__/ax-palette-focus.json'), 'utf8'))
  const nativeInput = captured.nodes.find((node) => node.role === 'AXComboBox')
  flushSync(() => mount.render(createElement(Palette, { key: 'native-mac', disabledIndex: 0 })))
  const previous = context.paletteState()
  T('palette probe reports the input name cmdk assigns through its label, as the macOS tree exposes it',
    previous.inputName === nativeInput.name, JSON.stringify({ probe: previous.inputName, native: nativeInput.name }))
  const input = dom.window.document.querySelector('[cmdk-input]')
  flushSync(() => input.dispatchEvent(new dom.window.KeyboardEvent('keydown', { key: 'ArrowDown', code: 'ArrowDown', bubbles: true })))
  const current = context.paletteState()
  let failure
  try { assertPaletteFocus(previous, current, captured) } catch (error) { failure = error }
  T('captured macOS AX focus on the labelled palette input passes with the real cmdk probe state', !failure, failure?.message)
  const renamed = structuredClone(captured)
  renamed.nodes.find((node) => node.role === 'AXComboBox').name = 'Another field'
  rejects('palette rejects macOS focus on an input with another name', () => assertPaletteFocus(previous, current, renamed))
}

function nativePaletteFocusCases() {
  const captured = JSON.parse(readFileSync(join(REPO_ROOT, 'tools/desktop-bench/__fixtures__/uia-palette-focus.json'), 'utf8'))
  const input = captured.nodes.find((node) => node.role === 'ComboBox')
  const listbox = captured.nodes.find((node) => node.role === 'List')
  const options = captured.nodes.filter((node) => node.role === 'ListItem')
  const selected = options.findIndex((node) => node.selected)
  const current = { inputFocused: true, inputName: input.name, selected, results: options.map((node) => node.name),
    listId: listbox.AutomationId, activeDescendantId: options[selected].AutomationId }
  const previous = { ...current, selected: selected - 1 }
  let failure
  try { assertPaletteFocus(previous, current, captured) } catch (error) { failure = error }
  T('captured UIA focus on the selected palette active descendant passes', !failure, failure?.message)
  const inputFocus = structuredClone(captured)
  inputFocus.nodes.forEach((node) => { node.focused = node.role === 'ComboBox' })
  assertPaletteFocus(previous, current, inputFocus)
  T('captured UIA palette also accepts focus on its input', true)
  for (const mutation of ['unrelated', 'wrong-result', 'outside-listbox', 'wrong-listbox', 'wrong-descendant', 'unselected', 'wrong-role']) {
    const tree = structuredClone(captured)
    const state = { ...current }
    const option = tree.nodes.find((node) => node.AutomationId === current.activeDescendantId)
    if (mutation === 'unrelated') {
      option.focused = false
      tree.nodes.push({ ...input, id: '0/unrelated', role: 'Button', focused: true })
    }
    if (mutation === 'wrong-result') {
      option.focused = false
      tree.nodes.find((node) => node.name === current.results[0]).focused = true
    }
    if (mutation === 'outside-listbox') option.id = `${listbox.id}0/0`
    if (mutation === 'wrong-listbox') state.listId = 'another-listbox'
    if (mutation === 'wrong-descendant') state.activeDescendantId = options[0].AutomationId
    if (mutation === 'unselected') option.selected = false
    if (mutation === 'wrong-role') option.role = 'Button'
    rejects(`palette rejects platform focus ${mutation}`, () => assertPaletteFocus(previous, state, tree))
  }
}

export async function cases() {
  check('desktop-bench/acceptance.mjs', 'installed acceptance help is cwd safe', ['--help'], { status: 0, stdout: /Usage/ }, { cwd: root })
  check('desktop-bench/acceptance.mjs', 'installed acceptance rejects unknown flags before doing work', ['--unknown'], { status: 2 })
  check('desktop-bench/acceptance.mjs', 'installed acceptance rejects output inside repository', ['--output', REPO_ROOT], { status: 2 })
  await networkCases()
  await pushPhaseCases()
  await windowBarProbeCases(servedProbe)
  await controlledPaletteCases()
  await keyDeliveryCases()
  nativePaletteFocusCases()
  const native = { denied: false, error: null, nodes: [
    { id: '0', role: 'Document', name: '', interactive: false, focused: false, selected: false },
    { id: '0/1', role: 'Edit', name: 'Search commands', interactive: true, focused: true, selected: false },
    { id: '0/2', role: 'ListItem', name: 'Today', interactive: true, focused: false, selected: true },
  ] }
  T('native web tree counts every interactive control', assertAccessibleTree(native, 'win32').controls === 2)
  for (const change of [
    (tree) => { tree.nodes[1].name = ' ' },
    (tree) => { tree.nodes[1].role = 'Custom' },
    (tree) => { tree.nodes = [] },
    (tree) => { tree.nodes = tree.nodes.slice(1) },
    (tree) => { tree.nodes.forEach((node) => { node.interactive = false }) },
  ]) {
    const tree = structuredClone(native)
    change(tree)
    rejects('missing web content, controls, roles or names fail native acceptance', () => assertAccessibleTree(tree, 'win32'))
  }
  const denied = { denied: true, error: 'AXIsProcessTrusted=false; AXUIElementCopyAttributeValue(AXChildren) returned -25211', nodes: [] }
  T('an explicit macOS denial is retained exactly', assertAccessibleTree(denied, 'darwin').skipped === denied.error)
  rejects('Windows accessibility cannot be skipped', () => assertAccessibleTree(denied, 'win32'))
  rejects('an empty denial cannot be skipped', () => assertAccessibleTree({ ...denied, error: '' }, 'darwin'))
  const previous = { inputFocused: true, selected: -1, results: ['Today', 'Orbit'], inputName: 'Search commands' }
  const current = { ...previous, selected: 0 }
  assertPaletteFocus(previous, current, native)
  T('palette traversal accepts input focus plus native selection in result order', true)
  rejects('palette cannot skip a result', () => assertPaletteFocus(previous, { ...current, selected: 1 }, native))
  rejects('palette cannot lose input focus', () => assertPaletteFocus(previous, { ...current, inputFocused: false }, native))
  const noSelection = structuredClone(native)
  noSelection.nodes[2].selected = false
  rejects('DOM selection cannot substitute for native selection', () => assertPaletteFocus(previous, current, noSelection))
  const noFocus = structuredClone(native)
  noFocus.nodes[1].focused = false
  rejects('DOM focus cannot substitute for native focus', () => assertPaletteFocus(previous, current, noFocus))
  const cookies = ['auth_token=fixture; HttpOnly; Secure; SameSite=Strict', 'refresh_token=fixture; HttpOnly; Secure; SameSite=Strict']
  assertCookieEvidence(cookies, true)
  T('cookie acceptance requires both protected BFF cookies and authenticated traffic', true)
  for (const attribute of ['HttpOnly', 'Secure', 'SameSite=Strict']) {
    rejects('each BFF cookie protection is required', () => assertCookieEvidence(cookies.map((cookie) => cookie.replace(attribute, '')), true))
  }
  rejects('a set cookie alone cannot prove an authenticated request', () => assertCookieEvidence(cookies, false))
  // WHY: the parallel suite slows a fixture child several times over, so the limit is three times its slowest measured pass there.
  const fixtures = readdirSync(join(REPO_ROOT, 'tools/desktop-bench')).filter((file) => /^test-(?!acceptance-support).*\.ts$/.test(file))
  for (const file of fixtures) {
    const fixture = spawnSync(process.execPath, ['--import', 'tsx', '--test', join(REPO_ROOT, 'tools/desktop-bench', file)], { cwd: REPO_ROOT, encoding: 'utf8', timeout: 180000 })
    T(`${file} passes`, fixture.status === 0, fixture.stderr || fixture.stdout)
  }
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  configure({ toolsDir: resolve(dirname(fileURLToPath(import.meta.url)), '..') })
  await cases()
  process.exitCode = failureCount() === 0 ? 0 : 1
}
