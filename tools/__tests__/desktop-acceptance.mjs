import { spawnSync } from 'node:child_process'
import { EventEmitter } from 'node:events'
import { readdirSync, readFileSync } from 'node:fs'
import { dirname, join, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'
import { runInNewContext } from 'node:vm'
import { JSDOM } from 'jsdom'
import { assertAccessibleTree, assertCookieEvidence, assertPaletteFocus, claimedKey, deliverKey } from '../desktop-bench/acceptance-contract.mjs'
import { T, REPO_ROOT, check, configure, failureCount, root, stage } from './_harness.mjs'
import { keyDeliveryCases, paletteDeliveryCases } from './_desktop-acceptance-keys.mjs'
import { networkCases } from './_desktop-acceptance-network.mjs'
import { pushPhaseCases } from './_desktop-acceptance-push.mjs'
import { windowBarProbeCases } from './_desktop-acceptance-window-bar.mjs'
import { runChild } from '../desktop-bench/child-limit.mjs'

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

function macKeyboardEvents() {
  const source = readFileSync(join(REPO_ROOT, 'tools/desktop-bench/acceptance-ax.m'), 'utf8')
  const keyboard = source.slice(source.indexOf('static NSDictionary *key('), source.indexOf('int main('))
  const fixture = stage('palette-keyboard.m', `#import <AppKit/AppKit.h>
#import <ApplicationServices/ApplicationServices.h>
static NSMutableArray *events;
static NSMutableArray *raised;
static NSString *command;
static pid_t focused;
static BOOL raiseWorks;
static CGEventFlags inheritedFlags = kCGEventFlagMaskCommand | kCGEventFlagMaskShift;
static pid_t focusedProcess(void) { return focused; }
static void raiseProcess(pid_t pid) { [raised addObject:@(pid)]; if (raiseWorks) focused = pid; }
static CGEventRef inheritedKeyboardEvent(CGEventSourceRef source, CGKeyCode code, bool pressed) {
    CGEventRef event = CGEventCreateKeyboardEvent(source, code, pressed);
    CGEventSetFlags(event, inheritedFlags);
    return event;
}
static void captureKey(CGEventTapLocation tap, CGEventRef event) {
    inheritedFlags = CGEventGetFlags(event);
    [events addObject:@{@"command": command, @"tap": @(tap), @"focused": @(focused), @"pressed": @((BOOL)(CGEventGetType(event) == kCGEventKeyDown)),
        @"metaKey": @((BOOL)((inheritedFlags & kCGEventFlagMaskCommand) != 0)),
        @"shiftKey": @((BOOL)((inheritedFlags & kCGEventFlagMaskShift) != 0)),
        @"ctrlKey": @((BOOL)((inheritedFlags & kCGEventFlagMaskControl) != 0)),
        @"altKey": @((BOOL)((inheritedFlags & kCGEventFlagMaskAlternate) != 0))}];
}
static void captureTargetedKey(pid_t pid, CGEventRef event) {
    inheritedFlags = CGEventGetFlags(event);
    [events addObject:@{@"command": command, @"targeted": @(pid), @"focused": @(focused), @"pressed": @((BOOL)(CGEventGetType(event) == kCGEventKeyDown)),
        @"metaKey": @((BOOL)((inheritedFlags & kCGEventFlagMaskCommand) != 0)),
        @"shiftKey": @((BOOL)((inheritedFlags & kCGEventFlagMaskShift) != 0)),
        @"ctrlKey": @((BOOL)((inheritedFlags & kCGEventFlagMaskControl) != 0)),
        @"altKey": @((BOOL)((inheritedFlags & kCGEventFlagMaskAlternate) != 0))}];
}
#define CGEventCreateKeyboardEvent inheritedKeyboardEvent
#define CGEventPost captureKey
#define CGEventPostToPid captureTargetedKey
#define usleep(microseconds) ((void)0)
${keyboard}
int main(int argc, const char *argv[]) {
    @autoreleasepool {
        NSString *scenario = @(argv[1]);
        events = [NSMutableArray array];
        raised = [NSMutableArray array];
        focused = [scenario isEqual:@"focused"] ? 1 : 2;
        raiseWorks = [scenario isEqual:@"raised"];
        NSMutableArray *replies = [NSMutableArray array];
        NSMutableArray *errors = [NSMutableArray array];
        for (NSString *operation in @[@"palette", @"down", @"down", @"escape"]) {
            command = operation;
            @try { [replies addObject:key(1, operation)]; } @catch (NSException *exception) { [errors addObject:exception.reason]; }
        }
        NSData *encoded = [NSJSONSerialization dataWithJSONObject:@{@"events": events, @"replies": replies, @"errors": errors, @"raised": raised}
            options:0 error:NULL];
        fwrite(encoded.bytes, 1, encoded.length, stdout);
        return 0;
    }
}`)
  const executable = join(root, 'palette-keyboard')
  const compilation = spawnSync('clang', ['-fobjc-arc', '-framework', 'AppKit', '-framework', 'ApplicationServices', fixture, '-o', executable], { encoding: 'utf8', timeout: 30000 })
  T('macOS keyboard producer compiles with event posting and keyboard focus intercepted', compilation.status === 0, compilation.stderr)
  const run = (scenario) => {
    const capture = runChild(executable, [scenario])
    T(`macOS keyboard producer runs the ${scenario} scenario without opening an app`, capture.status === 0, capture.stderr)
    return JSON.parse(capture.stdout)
  }
  const focusedRun = run('focused')
  const { events } = focusedRun
  // The session routing behind the HID event tap lost whole keys on hosted runners while the shell held keyboard focus,
  // so every key phase enters the installed process's own event stream and none passes through that routing.
  T('macOS keyboard producer posts both key phases into the installed process, never at the HID event tap, while it has keyboard focus',
    events.length === 8 && events.every((event) => event.targeted === 1 && event.tap === undefined && event.focused === 1), JSON.stringify(events))
  T('macOS keyboard producer sets Command only for the palette shortcut and clears inherited modifiers on both key phases', events.length === 8 && events.every((event) =>
    event.metaKey === (event.command === 'palette') && !event.shiftKey && !event.ctrlKey && !event.altKey), JSON.stringify(events))
  T('macOS keyboard producer names the process delivery path and the focused process in every reply without raising a focused process',
    focusedRun.raised.length === 0 && focusedRun.errors.length === 0 && focusedRun.replies.length === 4 && focusedRun.replies.every((reply) =>
      reply.delivery === 'process-event' && reply.activation === 'focused' && reply.focusedProcess === 1), JSON.stringify(focusedRun))
  const raisedRun = run('raised')
  T('macOS keyboard producer raises an unfocused installed process once, then posts into that process',
    raisedRun.raised.join(',') === '1' && raisedRun.events.length === 8 && raisedRun.events.every((event) => event.targeted === 1 && event.focused === 1) &&
      raisedRun.replies[0].activation === 'raised' && raisedRun.replies.slice(1).every((reply) => reply.activation === 'focused'), JSON.stringify(raisedRun))
  const refusedRun = run('refused')
  T('macOS keyboard producer posts no key while another process keeps keyboard focus and names that process',
    refusedRun.events.length === 0 && refusedRun.replies.length === 0 && refusedRun.errors.length === 4 &&
      refusedRun.errors[0] === 'Process 1 did not receive keyboard focus for palette; process 2 has it', JSON.stringify(refusedRun))
  return events
}

async function paletteTimingCases(dom, readState, reports) {
  const source = readFileSync(join(REPO_ROOT, 'tools/desktop-bench/acceptance-runner.mjs'), 'utf8')
  const traversal = source.slice(source.indexOf('  const focus = []'), source.indexOf('\n  report.paletteFocus = focus') + '\n  report.paletteFocus = focus'.length)
  const pressKey = source.slice(source.indexOf('function pressKey('), source.indexOf('async function dismissOrbit'))
  const input = dom.window.document.querySelector('[cmdk-input]')
  const { flushSync } = await import('react-dom')
  const key = (name) => flushSync(() => input.dispatchEvent(new dom.window.KeyboardEvent('keydown', { key: name, bubbles: true })))
  for (const timing of ['during-input', 'after-input']) {
    key('Home')
    const start = reports.length
    const events = [{ kind: 'focus', ...readState() }]
    const report = {}
    const captures = []
    const context = { previous: readState(), handle: { child: { pid: 321 } }, report, Date, deliverKey, claimedKey, process: { stdout: { write() {} } },
      proxy: {
        events: () => [...events, ...reports.slice(start)],
        send: () => { if (timing === 'after-input') events.push({ kind: 'focus', ...readState() }) },
      },
      native: async () => { key('ArrowDown'); if (timing === 'during-input') events.push({ kind: 'focus', ...readState() }) },
      waitFor: async (read, label) => { const value = read(); if (!value) throw new Error(`Timed out waiting for ${label}`); return value },
      dump: async (surface) => { captures.push(surface) },
      assertPaletteFocus: (previous, current) => T(`runner ${timing} validates each real cmdk destination in order`,
        current.selected === previous.selected + 1 && current.inputFocused),
    }
    runInNewContext(`${pressKey}\nglobalThis.traverse = async () => {${traversal}\n}`, context)
    let failure
    try { await context.traverse() } catch (error) { failure = error }
    T(`runner retains focus delivered ${timing} without consuming a stale event or skipping either result`,
      !failure && report.paletteFocus?.map((event) => event.selected).join(',') === '1,2' &&
      captures.join(',') === 'palette-result-1,palette-result-2', failure?.message)
  }
}

async function pendingPaletteCases({ dom, context, reports, mount, Palette, createElement, flushSync }) {
  flushSync(() => mount.render(createElement(Palette, { key: 'pending', loading: true })))
  reports.length = 0
  const ready = context.screen('palette-ready')
  await Promise.resolve()
  T('busy command rows never publish palette readiness before habits settle', !reports.some(event => event.kind === 'palette'))
  const input = dom.window.document.querySelector('[cmdk-input]')
  flushSync(() => input.dispatchEvent(new dom.window.KeyboardEvent('keydown', { key: 'ArrowDown', code: 'ArrowDown', bubbles: true })))
  const delivered = reports.find(event => event.kind === 'palette-key')
  T('palette input receipts record the real key, target, document focus and pending selection before cmdk handles Down',
    delivered?.key === 'ArrowDown' && delivered.code === 'ArrowDown' && delivered.trusted === false && delivered.targetInput && delivered.documentFocused &&
      !delivered.metaKey && !delivered.ctrlKey && !delivered.altKey && !delivered.shiftKey &&
      delivered.before.busy && delivered.before.inputFocused && delivered.before.selected === 0 &&
      delivered.before.results.join(',') === 'Create habit,Log a habit,Skip a habit', JSON.stringify(delivered))
  flushSync(() => mount.render(createElement(Palette, { key: 'settled' })))
  await ready
  const settled = reports.filter(event => event.kind === 'palette').at(-1)
  T('palette readiness uses settled habit rows and the selected enabled result from the real cmdk producer',
    settled?.busy === false && settled.inputFocused && settled.selected === 0 && settled.results.join(',') === 'Habit 1,Habit 3,Habit 4', JSON.stringify(settled))
}

async function controlledPaletteCases() {
  const nativeDown = process.platform === 'darwin' ? macKeyboardEvents().filter((event) => event.command === 'down' && event.pressed) : undefined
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
  function Palette({ loading = false, disabledIndex = 2 }) {
    const [selected, setSelected] = useState(loading ? 'create' : 'habit-1')
    const items = loading
      ? [['create', 'Create habit'], ['log', 'Log a habit'], ['skip', 'Skip a habit']].map(([value, label]) => createElement(Command.Item, { key: value, value }, label))
      : [1, 2, 3, 4].map((index) => createElement(Command.Item, { key: index, value: `habit-${index}`, disabled: index === disabledIndex }, `Habit ${index}`))
    // Mirrors CommandMenu and CommandSearchField: the root label names the input through cmdk's aria-labelledby, never an input aria-label.
    return createElement(Command, { shouldFilter: false, value: selected, onValueChange: setSelected, label: 'Search or run' },
      createElement(Command.Input, { autoFocus: true }),
      createElement(Command.List, { 'aria-busy': loading }, items))
  }
  const reports = []
  const source = readFileSync(join(REPO_ROOT, 'tools/desktop-bench/acceptance-probe.js'), 'utf8')
    .replace('run().catch', 'globalThis.screen = screen; globalThis.paletteState = paletteState; Promise.resolve().catch')
  const context = { URLSearchParams, window: dom.window, location: dom.window.location, document: dom.window.document, setTimeout,
    fetch: async (url, options) => { reports.push(JSON.parse(options.body)) },
  }
  try {
    flushSync(() => mount.render(createElement(Palette)))
    const input = dom.window.document.querySelector('[cmdk-input]')
    const items = [...dom.window.document.querySelectorAll('[cmdk-item]')]
    T('the installed controlled cmdk producer selects its first item before publishing an active descendant',
      items[0].getAttribute('aria-selected') === 'true' && input.getAttribute('aria-activedescendant') === null)
    runInNewContext(source, context)
    await context.screen('palette-ready')
    let previous = reports.at(-1)
    T('palette readiness reports the controlled initial selection from the real cmdk producer',
      previous.selected === 0 && previous.inputFocused && previous.results.join(',') === 'Habit 1,Habit 3,Habit 4', JSON.stringify(previous))
    for (const expected of [1, 2]) {
      flushSync(() => input.dispatchEvent(new dom.window.KeyboardEvent('keydown', { ...nativeDown?.[expected - 1], key: 'ArrowDown', code: 'ArrowDown', bubbles: true })))
      const current = context.paletteState()
      T(`palette probe follows real ArrowDown to enabled result ${expected} without waiting for the wrong index`,
        current.selected === expected && current.selected === previous.selected + 1 && current.inputFocused, JSON.stringify({ previous, current }))
      T('palette probe reports the real controlled listbox and active descendant identifiers',
        current.listId === input.getAttribute('aria-controls') && Boolean(current.listId) &&
        current.activeDescendantId === input.getAttribute('aria-activedescendant') &&
        current.activeDescendantId === items[expected + 1].id, JSON.stringify(current))
      previous = current
    }
    await paletteTimingCases(dom, context.paletteState, reports)
    await paletteDeliveryCases(dom, context.paletteState, reports)
    await pendingPaletteCases({ dom, context, reports, mount, Palette, createElement, flushSync })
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
  const probeSource = await servedProbe(false)
  for (const scenario of ['success', 'send-failure', 'token-leak', 'readable-cookie']) {
    const requests = []
    const reports = []
    let destination
    const browserWindow = {}
    browserWindow.top = browserWindow
    const context = {
      URLSearchParams, window: browserWindow, document: { readyState: 'complete', cookie: scenario === 'readable-cookie' ? 'auth_token=readable' : '' },
      location: { pathname: '/login', search: '', assign: (path) => { destination = path } },
      setTimeout, navigator: { platform: 'MacIntel' },
      fetch: async (path, options) => {
        if (path === '/_bench/events') { reports.push(JSON.parse(options.body)); return { ok: true } }
        if (path === '/api/auth/session') return new Response(null, { status: 401 })
        requests.push({ path, body: JSON.parse(options.body) })
        return new Response(JSON.stringify(scenario === 'token-leak' ? { token: 'forbidden' } : {}), { status: scenario === 'send-failure' ? 400 : 200 })
      },
    }
    runInNewContext(probeSource, context)
    await context.completion
    T('installed page probe enters the real email login only after a successful protected code request', scenario === 'success'
      ? destination === '/login?email=desktop-vm%40example.invalid&code=741852' && requests.map((entry) => entry.path).join(',') === '/api/auth/send-code' && !reports.some((entry) => entry.kind === 'email-completed')
      : !destination && reports.some((entry) => entry.kind === 'error') && !reports.some((entry) => entry.kind === 'email-completed'))
  }
  const proxySource = readFileSync(join(REPO_ROOT, 'tools/desktop-bench/server.mjs'), 'utf8')
    .replace(/^import .*$/gm, '').replace('export async function startProxy', 'async function startProxy') + '\nglobalThis.startProxy = startProxy'
  {
    let handler
    let forwarded
    let returned
    const upstreamCookies = ['auth_token=bff-issued; HttpOnly; Secure; SameSite=Strict']
    const context = {
      readFile: async () => '',
      createServer: (callback) => { handler = callback; return { once() {}, listen(port, host, ready) { ready() } } },
      createSecureServer: (tls, callback) => { handler = callback; return { once() {}, listen(port, host, ready) { ready() } } },
      request: (options, callback) => {
        forwarded = options
        callback(Object.assign(new EventEmitter(), { headers: { 'content-type': 'application/json', 'set-cookie': upstreamCookies }, statusCode: 200, pipe() {} }))
        return { on() {} }
      },
    }
    runInNewContext(proxySource, context)
    const route = () => false
    route.observe = () => {}
    await context.startProxy({ probePath: 'probe', port: 443, upstreamPort: 3401, tls: {}, route })
    await handler({ url: '/api/auth/verify-code', method: 'POST', headers: { host: 'app-staging.useorbit.org', cookie: 'original=bff' }, pipe() {} },
      { writeHead(status, headers) { returned = headers; return this } })
    T('proxy preserves BFF cookies', forwarded.headers.cookie === 'original=bff' && returned['set-cookie'] === upstreamCookies)
    T('TLS proxy retains the exact origin and HTTPS forwarding', forwarded.headers.host === 'app-staging.useorbit.org' && forwarded.headers['x-forwarded-proto'] === 'https')
  }
  const buildScript = readFileSync(join(REPO_ROOT, 'apps/web/scripts/build-hermetic.mjs'), 'utf8')
    .replace(/^import .*$/gm, '').replaceAll('import.meta.url', JSON.stringify('file:///hermetic/build-hermetic.mjs'))
  for (const origin of [undefined, 'https://app-staging.useorbit.org']) {
    const builds = []
    runInNewContext(buildScript, {
      process: { execPath: process.execPath, env: origin ? { HERMETIC_DESKTOP_ORIGIN: origin } : {}, exit: () => { throw new Error('Build failed') } },
      createRequire: () => ({ resolve: (name) => name }), dirname: () => '/hermetic', resolve: (...parts) => parts.join('/'),
      fileURLToPath: (url) => url, LAYOUT_ORIGIN: 'http://127.0.0.1:3400',
      spawnSync: (command, argumentsList, options) => { builds.push(options); return { status: 0 } },
    })
    T('hermetic builder compiles matching site and event origins without changing the mock API', builds.length === 2 && builds.every(({ env }) =>
      env.API_BASE === 'http://127.0.0.1:5099' && env.NEXT_PUBLIC_SITE_URL === (origin ?? 'http://127.0.0.1:3400') &&
      env.NEXT_PUBLIC_EVENT_API_BASE === (origin ?? 'http://127.0.0.1:5099')))
  }
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  configure({ toolsDir: resolve(dirname(fileURLToPath(import.meta.url)), '..') })
  await cases()
  process.exitCode = failureCount() === 0 ? 0 : 1
}
