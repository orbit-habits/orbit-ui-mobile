import { spawnSync } from 'node:child_process'
import { EventEmitter } from 'node:events'
import { readdirSync, readFileSync } from 'node:fs'
import { dirname, join, resolve, win32 } from 'node:path'
import { createInterface } from 'node:readline'
import { PassThrough } from 'node:stream'
import { fileURLToPath, pathToFileURL } from 'node:url'
import { runInNewContext } from 'node:vm'
import { load } from 'js-yaml'
import { JSDOM } from 'jsdom'
import { NativeTreePendingError, assertAccessibleTree, assertCookieEvidence, assertPaletteFocus, claimedKey, deliverKey } from '../desktop-bench/acceptance-contract.mjs'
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

async function bindErrorCases() {
  const hostSource = readFileSync(join(REPO_ROOT, 'tools/desktop-bench/host.mjs'), 'utf8')
    .replace(/^import .*$/gm, '').replace(/^export \{.*$/gm, '').replaceAll('export ', '')
  const bindFailures = []
  for (const code of ['EACCES', 'EADDRINUSE']) {
    const original = Object.assign(new Error(`listen ${code}: 127.0.0.1:443`), { code })
    let onError
    const context = {
      Set, Error,
      createServer: () => ({ once(event, callback) { onError = callback }, listen() { onError(original) } }),
    }
    runInNewContext(`${hostSource}\nglobalThis.assertFree = assertFree`, context)
    try { await context.assertFree(443) } catch (error) { bindFailures.push(error) }
    T(`${code} preflight preserves its errno and original error`, bindFailures.at(-1)?.message.includes(code) && bindFailures.at(-1)?.cause === original)
  }
  T('permission failures never report an occupied port', !bindFailures[0]?.message.includes('occupied') && bindFailures[1]?.message.includes('occupied'))
}

async function releaseImportCases() {
  const runnerSource = readFileSync(join(REPO_ROOT, 'tools/desktop-bench/acceptance-runner.mjs'), 'utf8')
  const importExpression = /const \{[^}]+\} = await (import\(.+)/.exec(runnerSource)[1]
  for (const repository of [win32.join('d:\\runner workspace', 'orbit#checkout'), REPO_ROOT]) {
    const windowsPath = repository !== REPO_ROOT
    let imported
    const context = {
      join: windowsPath ? win32.join : join,
      pathToFileURL: (path) => pathToFileURL(path, { windows: windowsPath }),
      importModule: async (specifier) => { imported = specifier },
    }
    runInNewContext(`globalThis.loadRelease = async (repository) => ${importExpression.replace('import(', 'importModule(')}`, context)
    await context.loadRelease(repository)
    const expected = pathToFileURL(context.join(repository, 'apps/desktop/scripts/release.ts'), { windows: windowsPath }).href
    T('release import receives a file URL for platform paths, including spaces and fragments', imported === expected, imported)
  }
}

async function httpsForwarderCases() {
  const source = readFileSync(join(REPO_ROOT, 'tools/desktop-bench/https-forwarder.mjs'), 'utf8')
    .replace(/^import .*$/gm, '').replace('export async function', 'async function')
  for (const failure of [undefined, 'bind', 'bind-v6', 'groups', 'gid', 'uid']) {
    const calls = []
    const original = Object.assign(new Error('listen EACCES: 127.0.0.1:443'), { code: 'EACCES' })
    const servers = []
    const createListener = () => {
      const server = new EventEmitter()
      server.listen = (port, host, ready) => {
        calls.push(['bind', port, host])
        if (failure === 'bind' || failure === 'bind-v6' && host === '::1') server.emit('error', original)
        else ready()
      }
      server.close = () => calls.push(['close', server])
      servers.push(server)
      return server
    }
    const identity = new EventEmitter()
    const changeIdentity = (kind, value) => { calls.push([kind, value]); if (failure === kind) throw original }
    Object.assign(identity, {
      setgroups: (groups) => changeIdentity('groups', groups),
      setgid: (gid) => changeIdentity('gid', gid), setuid: (uid) => changeIdentity('uid', uid),
      stdin: Object.assign(new EventEmitter(), { resume() {} }),
      stdout: { write: (line) => calls.push(['ready', line]) },
    })
    const socket = () => Object.assign(new EventEmitter(), {
      pipe(peer) { calls.push(['pipe', this, peer]); return peer },
      destroy() { if (this.destroyed) return; this.destroyed = true; this.emit('close') },
    })
    const upstreams = []
    const context = { process: identity, Set, Number, Error, createServer: createListener,
      createConnection: (options) => { calls.push(['connect', options]); const upstream = socket(); upstreams.push(upstream); return upstream } }
    runInNewContext(`${source}\nglobalThis.forwardHttps = forwardHttps`, context)
    let rejected
    try { await context.forwardHttps(1001, 1002) } catch (error) { rejected = error }
    if (failure) {
      T(`listener ${failure} failure retains its cause, closes the socket and never reports readiness`,
        rejected === original && servers.every((server) => calls.some(([kind, closed]) => kind === 'close' && closed === server)) &&
        !calls.some(([kind]) => kind === 'ready'))
      continue
    }
    T('HTTPS listener binds both loopbacks on 443 before clearing groups and dropping its identity',
      JSON.stringify(calls) === JSON.stringify([['bind', 443, '127.0.0.1'], ['bind', 443, '::1'], ['groups', []], ['gid', 1002], ['uid', 1001], ['ready', 'listening\n']]))
    const first = socket()
    const second = socket()
    servers[0].emit('connection', first)
    const ipv6 = servers.find((server) => server !== servers[0])
    T('HTTPS forwarder installs a connection handler for IPv6 after dropping privileges', Boolean(ipv6?.listenerCount('connection')))
    const secondListener = ipv6 ?? servers[0]
    secondListener.emit('connection', second)
    T('listener forwards the encrypted stream in both directions to unprivileged loopback 3443',
      calls.filter(([kind]) => kind === 'connect').every(([, options]) => options.host === '127.0.0.1' && options.port === 3443) &&
      calls.some(([kind, from, to]) => kind === 'pipe' && from === first && to === upstreams[0]) &&
      calls.some(([kind, from, to]) => kind === 'pipe' && from === upstreams[0] && to === first))
    upstreams[0].emit('error', new Error('upstream disconnected'))
    T('relay errors close both halves of the affected stream', first.destroyed && upstreams[0].destroyed && !second.destroyed)
    identity.stdin.emit('end')
    T('closing the control pipe releases the listener and all remaining connections', calls.at(-1)[0] === 'close' && second.destroyed && upstreams[1].destroyed)
    calls.length = 0
    try { await context.forwardHttps(0, 1002) } catch (error) { rejected = error }
    T('the listener rejects a root target identity before binding', calls.length === 0 && rejected?.message.includes('unprivileged'))
  }
}

async function listenerStartupCases() {
  const source = readFileSync(join(REPO_ROOT, 'tools/desktop-bench/acceptance-platform.mjs'), 'utf8')
  const listener = source.slice(source.indexOf('export async function startHttpsListener'), source.indexOf('export async function buildInstaller'))
    .replace('export async function', 'async function').replaceAll('import.meta.url', JSON.stringify(pathToFileURL(join(REPO_ROOT, 'tools/desktop-bench/acceptance-platform.mjs')).href))
  for (const scenario of ['ready', 'bind-error', 'early-exit', 'unexpected-reply']) {
    const child = { stdin: new PassThrough(), stdout: new PassThrough() }
    let complete
    let fail
    const handle = { child, done: new Promise((resolve, reject) => { complete = resolve; fail = reject }) }
    const original = new Error('listen EADDRINUSE: 127.0.0.1:443')
    let launched
    let stopped = false
    const context = { URL, String, Number, Error, Promise, JSON, createInterface,
      process: { execPath: process.execPath, getuid: () => 1001, getgid: () => 1002 },
      start: (command, argumentsList, options) => {
        launched = { command, argumentsList, options }
        queueMicrotask(() => {
          if (scenario === 'bind-error') fail(original)
          else if (scenario === 'early-exit') complete()
          else child.stdout.write(scenario === 'ready' ? 'listening\n' : 'unexpected\n')
        })
        return handle
      },
      stop: async (listenerHandle) => { stopped = true; await listenerHandle.nativeRequest('stop') },
    }
    runInNewContext(`${listener}\nglobalThis.startHttpsListener = startHttpsListener`, context)
    let result
    let rejected
    try { result = await context.startHttpsListener() } catch (error) { rejected = error }
    if (scenario === 'ready') {
      T('only the listener starts with noninteractive sudo and the caller identity',
        result === handle && launched.command === 'sudo' && launched.argumentsList.slice(0, 4).join(',') === ['-n', process.execPath, '--input-type=module', '-e'].join(',') &&
        launched.argumentsList.slice(-2).join(',') === '1001,1002' && launched.options.stdio.join(',') === 'pipe,pipe,pipe')
      await result.nativeRequest('stop')
      T('listener shutdown closes its input without a privileged process kill', child.stdin.writableEnded && !stopped)
    } else {
      T(`listener startup handles ${scenario} without leaking its process`, stopped && child.stdin.writableEnded &&
        (scenario === 'bind-error' ? rejected === original : rejected?.message.includes(scenario === 'early-exit' ? 'before readiness' : 'Unexpected')))
    }
    child.stdout.destroy()
    child.stdin.destroy()
  }
}

async function installedLaunchCases() {
  const source = readFileSync(join(REPO_ROOT, 'tools/desktop-bench/acceptance-runner.mjs'), 'utf8')
  const launches = []
  const commands = []
  const pushCalls = []
  const builtWith = []
  const captions = []
  const launchCopies = []
  const events = [{ kind: 'hoje', nativeVersion: '1.0.0' }]
  let recorded
  let settings = {}
  const proxy = {
    reset(value) { settings = value },
    read(kind) { return kind === 'hoje' ? { nativeVersion: '1.0.0' } : { snapshot: {} } },
    events() { return events.slice() },
    send(command) { commands.push(command); if (command === 'reload') events.push({ kind: 'hoje', nativeVersion: '1.0.0' }) },
    stop() {},
  }
  const written = []
  const context = {
    join, directory: '/fixture', windows: true, process: { platform: 'win32', arch: 'x64', stdout: { write(line) { written.push(line) } } }, cpus: () => [{}, {}, {}],
    mkdir: async () => {}, existsSync: () => false, assertFree: async () => {}, startRecording: async () => Object.assign(() => {}, { startedAt: Date.now() }),
    buildInstaller: async (_repository, _output, signing) => { builtWith.push(signing); return {} }, hermeticServices: async () => {}, nativeTool: async () => () => {},
    updateServer: async () => ({ route() {}, mode() {}, cookieEvidence() {} }),
    isolateOrigins: async () => ({ restore() {} }), lookup: async () => [{ address: '127.0.0.1' }],
    startProxy: async () => proxy, install: async () => '/fixture/Orbit.app/Contents/MacOS/orbit-desktop', dirname,
    execute: async () => '',
    keepInstalledLaunchCopy: async (application, directories) => {
      launchCopies.push({ application, directories, launches: launches.length })
      return { identifier: 'org.useorbit.desktop.staging', removed: [], best: application }
    },
    installedLaunch: (_executable, _output, name) => { launches.push(settings.expectAuthenticated === true); return { name } },
    waitFor: async (read, label) => { const result = read(); if (!result) throw new Error(`Timed out waiting for ${label}`); return result },
    inspectSurfaces: async () => {}, inspectWindowBar: async (_proxy, _native, handle) => { captions.push(handle.name) }, quit: async () => {},
    pushPhase: async (options) => { pushCalls.push({ options, checks: options.report.launchChecks.map((checkpoint) => checkpoint.event) }) },
    readFile: async () => 'signature verification failed', record: async (_path, report) => { recorded = report }, rm: async () => {}, stopAll: async () => {},
  }
  runInNewContext(source.slice(source.indexOf('export async function acceptance')).replace('export ', '') + '\nglobalThis.acceptance = acceptance', context)
  const credentials = { ORBIT_WNS_CLIENT_SECRET: 'fixture-secret' }
  await context.acceptance({ repository: '/fixture', output: '/output', credentials })
  T('a Windows run builds unsigned, tells the push phase so and reports why',
    builtWith[0] === null && pushCalls[0].options.signed === false && recorded.signing.unsigned === 'Windows packages with --no-sign')
  T('a Windows run checks the window bar once, on the first signed-in launch', JSON.stringify(captions) === '["installed"]', JSON.stringify(captions))
  T('a Windows run names its vCPU count in report.json and the job log', recorded.runner.cpus === 3 && written.includes('Runner vCPUs: 3\n'), JSON.stringify(written))
  const signing = { certificate: 'fixture-certificate', password: 'fixture-password', profile: 'fixture-profile', identity: 'Developer ID Application: Fixture (TEAM)' }
  Object.assign(context, { windows: false, unsignedReason: 'fixture unsigned reason', startHttpsListener: async () => {}, cpus: () => [{}, {}, {}, {}, {}] })
  await context.acceptance({ repository: '/fixture', output: '/output', credentials, signing })
  T('a signed macOS run passes the material to the build, tells the push phase and reports only the public identity',
    builtWith[1] === signing && pushCalls[1].options.signed === true &&
      JSON.stringify(recorded.signing) === JSON.stringify({ identity: signing.identity, entitlements: 'Entitlements.staging.plist' }))
  await context.acceptance({ repository: '/fixture', output: '/output', credentials })
  T('an unsigned macOS run reports the missing signing material as its reason', builtWith[2] === null && recorded.signing.unsigned === 'fixture unsigned reason')
  T('a macOS run reads its vCPU count from os.cpus() into report.json and the job log', recorded.runner.cpus === 5 && written.includes('Runner vCPUs: 5\n'), JSON.stringify(written))
  T('a macOS run keeps its window out of the Windows window bar check', captions.length === 1, JSON.stringify(captions))
  T('each macOS run leaves only the installed app in LaunchServices before its first launch, and a Windows run never asks',
    launchCopies.map((call) => call.launches).join(',') === '3,6' && launchCopies.every((call) => call.application === '/fixture/Orbit.app' &&
      JSON.stringify(call.directories) === '["/fixture","/output"]') && recorded.install.launchServices.best === '/fixture/Orbit.app', JSON.stringify(launchCopies))
  Object.assign(context, { windows: true })
  pushCalls.length = 0
  launches.length = 0
  events.splice(1)
  commands.length = 0
  settings = {}
  await context.acceptance({ repository: '/fixture', output: '/output', credentials })
  T('installed acceptance runs the push phase once, after the valid update relaunch, with the acceptance credentials and that launch',
    pushCalls.length === 1 && pushCalls[0].checks.at(-1) === 'relaunched-hoje-valid' && pushCalls[0].options.credentials === credentials &&
      pushCalls[0].options.handle.name === 'update-valid' && pushCalls[0].options.output === '/output' && recorded.passed === true, JSON.stringify(pushCalls.map((call) => call.checks)))
  T('installed updater relaunches require the persisted session after the initial email launch', JSON.stringify(launches) === '[false,true,true]', JSON.stringify(launches))
  T('installed acceptance waits for a new Hoje event after requesting an authenticated reload',
    commands.filter(command => command === 'reload').length === 1 && events.length === 2)
  T('recording checkpoints locate first launch, sign-in, the window bar check, reload and both authenticated relaunches',
    recorded.launchChecks.map(checkpoint => checkpoint.event).join(',') ===
      'first-launch,email-completed,signed-in-hoje,window-bar,reload,reloaded-hoje,relaunch-bad,relaunched-hoje-bad,relaunch-valid,relaunched-hoje-valid' &&
      recorded.launchChecks.every(checkpoint => Number.isFinite(checkpoint.recordingSeconds) && checkpoint.recordingSeconds >= 0))
  const palette = { kind: 'palette', busy: false, inputFocused: true, selected: 0, results: ['Habit 1', 'Habit 3', 'Habit 4'] }
  const delivered = { kind: 'palette-key', key: 'ArrowDown', code: 'ArrowDown', trusted: true, targetInput: true,
    documentFocused: true, before: palette }
  const focus = { ...palette, kind: 'focus', selected: 1 }
  events.length = 0
  context.inspectSurfaces = async () => {
    events.push(palette, delivered, focus)
    throw new Error('Timed out waiting for palette result focus')
  }
  let failure
  try { await context.acceptance({ repository: '/fixture', output: '/output' }) } catch (error) { failure = error }
  T('a failed traversal retains its page readiness and key delivery receipts in the report',
    failure?.message.includes('palette result focus') && JSON.stringify(recorded.paletteInput) === JSON.stringify([palette, delivered]))
  T('a failed traversal retains completed palette focus steps for recording review',
    JSON.stringify(recorded.paletteFocus) === JSON.stringify([focus]))
  T('a failed earlier phase never starts the push phase', pushCalls.length === 1)
}

async function servedProbe(expectAuthenticated) {
  const source = readFileSync(join(REPO_ROOT, 'tools/desktop-bench/server.mjs'), 'utf8')
    .replace(/^import .*$/gm, '').replace('export async function startProxy', 'async function startProxy')
  let handler
  let probe
  const context = {
    benchmarkViewport: [900, 600],
    readFile: async () => readFileSync(join(REPO_ROOT, 'tools/desktop-bench/acceptance-probe.js'), 'utf8'),
    createServer: (callback) => { handler = callback; return { once() {}, listen(port, host, ready) { ready() } } },
  }
  runInNewContext(`${source}\nglobalThis.startProxy = startProxy`, context)
  const proxy = await context.startProxy({ probePath: 'probe', port: 3400, acceptance: true })
  if (expectAuthenticated !== undefined) proxy.reset({ expectAuthenticated })
  await handler({ url: '/_bench/probe.js' }, { writeHead() {}, end(value) { probe = value } })
  return probe.replace('run().catch', 'globalThis.completion = run().catch')
}

async function sessionProbeCases() {
  for (const [pathname, status, expectAuthenticated, expected] of [
    ['/login', 200, undefined, 'redirect'],
    ['/onboarding', 200, false, 'redirect'],
    ['/login', 200, true, 'redirect'],
    ['/onboarding', 200, true, 'redirect'],
    ['/', 200, true, 'hoje'],
    ['/login', 401, true, 'error'],
    ['/onboarding', 401, true, 'error'],
    ['/', 401, true, 'error'],
    ['/login', 500, false, 'error'],
    ['/login', 500, true, 'error'],
  ]) {
    const requests = []
    const reports = []
    let destination
    let reachedHoje
    const hoje = new Promise((resolve) => { reachedHoje = resolve })
    const browserWindow = { __ORBIT_DESKTOP_VERSION__: '1.0.0' }
    browserWindow.top = browserWindow
    const context = {
      URLSearchParams, window: browserWindow, document: { readyState: 'complete', cookie: '', querySelector: () => ({}) },
      location: { pathname, search: '', assign: (path) => { destination = path } }, setTimeout,
      fetch: async (path, options) => {
        if (path === '/_bench/events') {
          const event = JSON.parse(options.body)
          reports.push(event)
          if (event.kind === 'hoje') reachedHoje()
          return new Response(null, { status: 204 })
        }
        if (path === '/_bench/command') return new Promise(() => {})
        requests.push(path)
        if (path === '/api/auth/session') return new Response(null, { status })
        return new Response('{}')
      },
    }
    runInNewContext(await servedProbe(expectAuthenticated), context)
    await Promise.race([context.completion, hoje])
    const expectedError = status === 401 ? 'Authenticated installed relaunch lost its BFF session' : `BFF session check failed: HTTP ${status}`
    const accepted = expected === 'redirect' ? destination === '/' : reports.some((event) => event.kind === expected && (expected !== 'error' || event.message === expectedError))
    T(`session probe ${pathname} HTTP ${status} expected-auth=${expectAuthenticated} yields ${expected} without signing in`,
      accepted && requests.join(',') === '/api/auth/session' && !reports.some((event) => event.kind === 'email-completed') &&
      (expected === 'redirect' || destination === undefined), JSON.stringify({ requests, reports, destination }))
  }
}

async function compactHojeProbeCases() {
  const reports = []
  const keyListeners = []
  const commands = ['astra']
  let now = 0
  let conversation = null
  const composer = {}
  const astraButton = { click: () => { conversation = {} } }
  const browserWindow = { __ORBIT_DESKTOP_VERSION__: '1.0.0' }
  browserWindow.top = browserWindow
  let finished
  const done = new Promise((resolve) => { finished = resolve })
  const context = {
    URLSearchParams, window: browserWindow, Date: { now: () => now },
    setTimeout: (callback, milliseconds) => { now += milliseconds; setImmediate(callback) },
    requestAnimationFrame: (callback) => setImmediate(callback),
    location: { pathname: '/', search: '' },
    document: {
      readyState: 'complete', cookie: '',
      addEventListener: (type, _listener, capture) => { keyListeners.push({ type, capture }) },
      querySelector(selector) {
        if (selector === '[data-habit-id="bench-0000"]') return {}
        if (selector === '[data-astra-button]:not([disabled])') return conversation ? null : astraButton
        if (selector === '[data-shell-conversation]') return conversation
        if (selector === '[data-shell-conversation] [data-composer-input]') return conversation ? composer : null
        return null
      },
    },
    fetch: async (path, options) => {
      if (path === '/_bench/events') {
        const event = JSON.parse(options.body)
        reports.push(event)
        if (event.kind === 'astra' || event.kind === 'error') finished()
        return new Response(null, { status: 204 })
      }
      if (path === '/_bench/command') return commands.length ? new Response(commands.shift()) : new Promise(() => {})
      return new Response(null, { status: 200 })
    },
  }
  runInNewContext(await servedProbe(true), context)
  await done
  T('installed acceptance reaches compact Hoje through the habit row and the Astra button, without a Hoje composer',
    reports.map((event) => event.kind).join(',') === 'hoje,astra', JSON.stringify(reports))
  T('installed acceptance records Astra keydowns in the capture phase once Astra is open',
    JSON.stringify(keyListeners) === JSON.stringify([{ type: 'keydown', capture: true }]), JSON.stringify(keyListeners))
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
  // The session routing behind the HID event tap lost whole keys on hosted runners while the shell held keyboard focus (#1560),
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
  const pressKey = source.slice(source.indexOf('function pressKey('), source.indexOf('async function dismissAstra'))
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

async function installedQuitCases() {
  const runnerSource = readFileSync(join(REPO_ROOT, 'tools/desktop-bench/acceptance-runner.mjs'), 'utf8')
  const adapterSource = runnerSource.slice(runnerSource.indexOf('async function nativeTool'), runnerSource.indexOf('async function hermeticServices'))
  let invocation
  const adapterContext = { windows: true, join, directory: 'bench', execute: async (command, argumentsList) => {
    invocation = { command, argumentsList }
    return JSON.stringify({ sent: 'quit' })
  } }
  runInNewContext(`${adapterSource}\nglobalThis.nativeTool = nativeTool`, adapterContext)
  const adapter = await adapterContext.nativeTool('output')
  await adapter(321, 'quit', 73)
  T('native adapter passes the selected menu command ID and owning process to PowerShell', invocation.command === 'powershell.exe' &&
    invocation.argumentsList.slice(-6).join(',') === '-TargetProcessId,321,-Command,quit,-MenuCommandId,73')
  const source = runnerSource.slice(runnerSource.indexOf('async function quit('), runnerSource.indexOf('export async function acceptance'))
  for (const locale of ['en', 'pt-BR']) {
    const labels = JSON.parse(readFileSync(join(REPO_ROOT, `apps/desktop/locales/${locale}.json`), 'utf8'))
    for (const outcome of ['exit', 'still-running', 'crash', 'missing', 'disabled', 'duplicate', 'parent-disabled', 'invalid-id']) {
      const calls = []
      const item = { id: outcome === 'invalid-id' ? 0xffffffff : 73, text: `${labels.quitWindows}\tCtrl+Q`, enabled: outcome !== 'disabled', children: [] }
      const menu = { items: [{ id: 0, text: labels.file, enabled: outcome !== 'parent-disabled', children: outcome === 'missing' ? [] : [item, ...(outcome === 'duplicate' ? [{ ...item, id: 81 }] : [])] }] }
      let completed = false
      let settled = false
      const child = { pid: 321, exitCode: null }
      const handle = { child, get done() { settled = true; return outcome === 'crash' ? Promise.reject(new Error('exit 1')) : Promise.resolve() } }
      const context = { windows: true, readFile: async (path) => readFileSync(path, 'utf8'), join, directory: join(REPO_ROOT, 'tools/desktop-bench'),
        native: async (pid, command, id) => {
          calls.push({ pid, command, id })
          if (command === 'menu') return menu
          if (command === 'quit' && id === item.id && ['exit', 'crash'].includes(outcome)) child.exitCode = outcome === 'crash' ? 1 : 0
        },
        waitFor: async (read) => { if (!await read()) throw new Error('still running') },
      }
      runInNewContext(`${source}\nglobalThis.quit = quit`, context)
      try { await context.quit(context.native, handle); completed = true } catch { /* The exit verdict is asserted below. */ }
      T(`installed ${locale} quit ${outcome} invokes the unique enabled native Exit command and requires successful process completion`,
        outcome === 'exit' ? completed && settled && calls.length === 2 && calls[1].id === item.id && calls[1].pid === child.pid
          : !completed && (['missing', 'disabled', 'duplicate', 'parent-disabled', 'invalid-id'].includes(outcome) ? calls.length === 1 : outcome !== 'crash' || settled))
    }
  }
  const native = readFileSync(join(REPO_ROOT, 'tools/desktop-bench/acceptance-uia.ps1'), 'utf8')
  T('Windows quit dispatches a native menu command instead of sending Ctrl+Q to WebView2',
    native.includes('PostMessage') && native.includes('GetMenu') && !native.includes("quit = '^q'"))
  // The popup menu that the menu action opens is a top-level window of the same process in front of the app window, so a
  // lookup by process alone reads the popup as the app window and finds no window menu on it.
  const lookup = native.slice(native.indexOf('$condition = '), native.indexOf("if ($Command -eq 'menu')"))
  T('the Windows reader takes the Tauri window of the process, never the popup menu in front of it',
    lookup.includes('$automation::ProcessIdProperty, $TargetProcessId') && lookup.includes("$automation::ClassNameProperty, 'Tauri Window'") &&
      lookup.includes('RootElement.FindFirst([System.Windows.Automation.TreeScope]::Children, $condition)'), lookup)
}

export async function cases() {
  check('desktop-bench/acceptance.mjs', 'installed acceptance help is cwd safe', ['--help'], { status: 0, stdout: /Usage/ }, { cwd: root })
  check('desktop-bench/acceptance.mjs', 'installed acceptance rejects unknown flags before doing work', ['--unknown'], { status: 2 })
  check('desktop-bench/acceptance.mjs', 'installed acceptance rejects output inside repository', ['--output', REPO_ROOT], { status: 2 })
  await bindErrorCases()
  await releaseImportCases()
  await httpsForwarderCases()
  await listenerStartupCases()
  await networkCases()
  await installedQuitCases()
  await installedLaunchCases()
  await pushPhaseCases()
  await sessionProbeCases()
  await compactHojeProbeCases()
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
  // The startup capture of the WebView2 runtime root (root view class RootView) is pending, not a failure, until the page has controls.
  const startupChain = JSON.parse(readFileSync(join(REPO_ROOT, 'tools/desktop-bench/__fixtures__/uia-runtime-root-startup.json'), 'utf8')).nodes
  const startupRoot = startupChain.at(-1)
  const startup = (...page) => ({ denied: false, error: null, nodes: [...structuredClone(startupChain), ...page] })
  const startupDocument = { id: `${startupRoot.id}/0`, role: 'Document', name: '', interactive: false, focused: false, selected: false }
  const startupButton = { id: `${startupRoot.id}/0/0`, role: 'Button', name: 'Add habit', interactive: true, focused: false, selected: false }
  T('startup UIA tree with one named page button counts one control', assertAccessibleTree(startup(startupDocument, startupButton), 'win32').controls === 1)
  let pending
  try { assertAccessibleTree(startup(startupDocument), 'win32') } catch (error) { pending = error }
  T('startup UIA tree without page controls is pending, not a role and name failure', pending instanceof NativeTreePendingError && /no interactive controls/.test(pending.message))
  let unnamed
  try { assertAccessibleTree(startup(startupDocument, { ...startupButton, name: '' }), 'win32') } catch (error) { unnamed = error }
  T('startup UIA tree with an unnamed page control fails on role and name', unnamed && !(unnamed instanceof NativeTreePendingError) && /role and name/.test(unnamed.message))
  const denied = { denied: true, error: 'AXIsProcessTrusted=false; AXUIElementCopyAttributeValue(AXChildren) returned -25211', nodes: [] }
  T('an explicit macOS denial is retained exactly', assertAccessibleTree(denied, 'darwin').skipped === denied.error)
  rejects('Windows accessibility cannot be skipped', () => assertAccessibleTree(denied, 'win32'))
  rejects('an empty denial cannot be skipped', () => assertAccessibleTree({ ...denied, error: '' }, 'darwin'))
  const previous = { inputFocused: true, selected: -1, results: ['Today', 'Astra'], inputName: 'Search commands' }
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
  const fixtureLimit = 180000
  const fixture = spawnSync(process.execPath, ['--import', 'tsx', join(REPO_ROOT, 'tools/desktop-bench/test-acceptance.ts')], { cwd: REPO_ROOT, encoding: 'utf8', timeout: fixtureLimit })
  T('acceptance regressions exercise the email schema, signature verifier and native tree reader', fixture.status === 0, fixture.stderr || fixture.stdout)
  const windowBarFixture = spawnSync(process.execPath, ['--import', 'tsx', join(REPO_ROOT, 'tools/desktop-bench/test-acceptance-window-bar.ts')], { cwd: REPO_ROOT, encoding: 'utf8', timeout: fixtureLimit })
  T('window bar acceptance regressions exercise the Windows caption absence, canvas colour and window actions', windowBarFixture.status === 0, windowBarFixture.stderr || windowBarFixture.stdout)
  const pushFixture = spawnSync(process.execPath, ['--import', 'tsx', join(REPO_ROOT, 'tools/desktop-bench/test-acceptance-push.ts')], { cwd: REPO_ROOT, encoding: 'utf8', timeout: fixtureLimit })
  T('push acceptance regressions exercise the reminder producers, mock API and push phase', pushFixture.status === 0, pushFixture.stderr || pushFixture.stdout)
  const readerFixture = spawnSync(process.execPath, ['--import', 'tsx', join(REPO_ROOT, 'tools/desktop-bench/test-acceptance-readers.ts')], { cwd: REPO_ROOT, encoding: 'utf8', timeout: fixtureLimit })
  T('reader acceptance regressions exercise the native notification readers and the Windows Done activator', readerFixture.status === 0, readerFixture.stderr || readerFixture.stdout)
  const launchFixture = spawnSync(process.execPath, ['--import', 'tsx', join(REPO_ROOT, 'tools/desktop-bench/test-acceptance-launch.ts')], { cwd: REPO_ROOT, encoding: 'utf8', timeout: fixtureLimit })
  T('launch acceptance regressions exercise the Medium-integrity Windows launcher', launchFixture.status === 0, launchFixture.stderr || launchFixture.stdout)
  const keysFixture = spawnSync(process.execPath, ['--import', 'tsx', join(REPO_ROOT, 'tools/desktop-bench/test-acceptance-keys.ts')], { cwd: REPO_ROOT, encoding: 'utf8', timeout: fixtureLimit })
  T('key acceptance regressions post each native key on the runner path until the page records it', keysFixture.status === 0, keysFixture.stderr || keysFixture.stdout)
  const childLimitFixture = spawnSync(process.execPath, ['--import', 'tsx', join(REPO_ROOT, 'tools/desktop-bench/test-child-limit.ts')], { cwd: REPO_ROOT, encoding: 'utf8', timeout: fixtureLimit })
  T('child limit regressions let a harness child outlast the old 10 s limit and name the measured limit on a timeout', childLimitFixture.status === 0, childLimitFixture.stderr || childLimitFixture.stdout)
  if (process.platform === 'darwin') {
    const compilation = spawnSync('clang', ['-fsyntax-only', '-fobjc-arc', join(REPO_ROOT, 'tools/desktop-bench/acceptance-ax.m')], { encoding: 'utf8', timeout: 30000 })
    T('macOS accessibility reader compiles against the installed SDK without opening an app', compilation.status === 0, compilation.stderr)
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
  for (const authenticated of [false, true]) {
    let handler
    let forwarded
    let returned
    const upstreamCookies = ['auth_token=bff-issued; HttpOnly; Secure; SameSite=Strict']
    const context = {
      benchmarkViewport: [900, 600], readFile: async () => '',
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
    await context.startProxy({ token: authenticated ? 'benchmark-token' : undefined, probePath: 'probe', port: 443, upstreamPort: 3401, tls: {}, acceptance: !authenticated, route })
    await handler({ url: '/api/auth/verify-code', method: 'POST', headers: { host: 'app-staging.useorbit.org', cookie: 'original=bff' }, pipe() {} },
      { writeHead(status, headers) { returned = headers; return this } })
    T('proxy preserves BFF cookies in acceptance and retains benchmark cookie seeding', authenticated
      ? forwarded.headers.cookie === 'auth_token=benchmark-token; i18n_locale=en' && returned['set-cookie'][0].startsWith('auth_token=benchmark-token;')
      : forwarded.headers.cookie === 'original=bff' && returned['set-cookie'] === upstreamCookies)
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
  const workflow = readFileSync(join(REPO_ROOT, '.github/workflows/desktop-acceptance.yml'), 'utf8')
  const setup = readFileSync(join(REPO_ROOT, '.github/actions/desktop-acceptance-setup/action.yml'), 'utf8')
  const job = (name) => workflow.slice(workflow.indexOf(`\n  ${name}:\n`), workflow.indexOf('\n\n  ', workflow.indexOf(`\n  ${name}:\n`) + 1) >>> 0)
  const unsigned = job('installed')
  const signed = job('installed-signed')
  const mainOnly = "github.event_name != 'pull_request'"
  T('native acceptance retains both VMs, per-pull-request cancellation and always-uploaded evidence, including the Windows window captures',
    unsigned.includes('runs-on: windows-latest') && !unsigned.includes('matrix') &&
      signed.includes(`if: ${mainOnly}`) && signed.includes('runs-on: macos-latest') &&
      workflow.includes("desktop-acceptance-${{ github.event_name == 'workflow_dispatch' && github.sha || github.ref }}") &&
      workflow.includes("cancel-in-progress: ${{ github.event_name == 'pull_request' }}") && unsigned.includes('if: always()') && signed.includes('if: always()') &&
      unsigned.includes('${{ runner.temp }}/orbit-desktop-acceptance/window-*.png'))
  T('only the macOS job of a push to main or a dispatch takes desktop-staging, without a deployment, and passes its signing material to the harness',
    signed.includes('environment:\n      name: desktop-staging\n      deployment: false') && !unsigned.includes('environment:') && !workflow.includes('desktop-production') &&
      ['MACOS_DEVELOPER_ID_CERTIFICATE_BASE64', 'MACOS_DEVELOPER_ID_CERTIFICATE_PASSWORD', 'MACOS_PROVISIONING_PROFILE_BASE64'].every((name) => signed.includes(`${name}: \${{ secrets.${name} }}`)) &&
      signed.includes('MACOS_SIGNING_IDENTITY: ${{ vars.MACOS_SIGNING_IDENTITY }}') && !unsigned.includes('MACOS_') && !workflow.includes('TAURI_SIGNING_PRIVATE_KEY'))
  // An unsigned macOS shell skips APNs before it reads a credential (pushReadiness), so APNs values belong to the signed job alone.
  T('APNs values reach only the signed macOS job, and WNS values only the job that runs Windows',
    ['ORBIT_APPLE_TEAM_ID', 'ORBIT_APNS_KEY_ID', 'ORBIT_APNS_PRIVATE_KEY'].every((name) => signed.includes(`${name}: `) && !unsigned.includes(name)) &&
      ['ORBIT_DESKTOP_WNS_OBJECT_ID', 'ORBIT_WNS_TENANT_ID', 'ORBIT_WNS_CLIENT_ID', 'ORBIT_WNS_CLIENT_SECRET'].every((name) => unsigned.includes(`${name}: `) && !signed.includes(name)))
  // This suite runs every producer test file on Linux. The Windows job runs the platform-gated ones on Windows and
  // desktop-acceptance-producers.yml runs them on macOS, so the setup action and the macOS VM job repeat none of them.
  T('both jobs share the setup action, which runs no producer test, and both only read the Rust compile cache that Desktop Build saves',
    !setup.includes('tools/desktop-bench/test-') && !signed.includes('tools/desktop-bench/test-') &&
      [unsigned, signed].every((text) => text.includes('uses: ./.github/actions/desktop-acceptance-setup') &&
        text.includes('uses: Swatinem/rust-cache@') && text.includes('save-if: "false"')) &&
      workflow.includes("- '.github/actions/desktop-acceptance-setup/**'"))
  const producerWorkflow = load(readFileSync(join(REPO_ROOT, '.github/workflows/desktop-acceptance-producers.yml'), 'utf8'))
  const nativeProducers = producerWorkflow.jobs.native
  const nativeRuns = nativeProducers.steps.map((step) => step.run ?? '').join('\n')
  const gatedProducers = readdirSync(join(REPO_ROOT, 'tools/desktop-bench')).filter((file) => /^test-.*\.ts$/.test(file)).sort()
    .map((file) => ({ file, platforms: [...new Set([...readFileSync(join(REPO_ROOT, 'tools/desktop-bench', file), 'utf8')
      .matchAll(/process\.platform\s*[!=]==\s*'(\w+)'/g)].map((match) => match[1]))] }))
    .filter(({ platforms }) => platforms.length > 0)
  // A case moved into a new producer test file still runs only when this suite starts that file.
  const suite = readFileSync(fileURLToPath(import.meta.url), 'utf8')
  const producerTests = readdirSync(join(REPO_ROOT, 'tools/desktop-bench')).filter((file) => /^test-.*\.ts$/.test(file) &&
    readFileSync(join(REPO_ROOT, 'tools/desktop-bench', file), 'utf8').includes("from 'node:test'"))
  T('Tool Tests starts every producer test file in tools/desktop-bench', producerTests.length > 0 &&
    producerTests.every((file) => suite.includes(`join(REPO_ROOT, 'tools/desktop-bench/${file}')`)), JSON.stringify(producerTests))
  const producerFiles = (text) => [...text.matchAll(/node --import tsx tools\/desktop-bench\/(test-[\w-]+\.ts)/g)].map((match) => match[1]).sort()
  const nativeFiles = producerFiles(nativeRuns)
  const windowsFiles = producerFiles(load(workflow).jobs.installed.steps.map((step) => step.run ?? '').join('\n'))
  const gated = gatedProducers.map(({ file }) => file)
  // The macOS job of the producers workflow and the Windows job of desktop-acceptance.yml each run every gated file.
  T('every producer test file with a platform gate runs on the runner of each platform it names, and no other file runs there',
    gatedProducers.length > 0 && JSON.stringify(nativeFiles) === JSON.stringify(gated) && JSON.stringify(windowsFiles) === JSON.stringify(gated) &&
      gatedProducers.every(({ platforms }) => platforms.every((platform) => ['win32', 'darwin'].includes(platform))) &&
      JSON.stringify(nativeProducers.strategy.matrix.runner) === '["macos-latest"]' &&
      nativeProducers['runs-on'] === '${{ matrix.runner }}' && nativeProducers.strategy['fail-fast'] === false && nativeProducers.defaults.run.shell === 'bash',
    JSON.stringify({ gatedProducers, nativeFiles, windowsFiles, runners: nativeProducers.strategy.matrix.runner }))
  const producerPaths = producerWorkflow.on.push.paths
  T('the macOS producer job starts on a push to main that changes a producer test, a fixture, the harness or the release script, and the VM jobs skip a test-only change',
    ['tools/desktop-bench/**', 'apps/desktop/**', 'package-lock.json', '.github/workflows/desktop-acceptance-producers.yml'].every((path) => producerPaths.includes(path)) &&
      !producerPaths.some((path) => path.startsWith('!tools/desktop-bench/test-') || path.startsWith('!tools/desktop-bench/__fixtures__')) &&
      workflow.includes("- '!tools/desktop-bench/test-*.ts'") && workflow.includes("- '!tools/desktop-bench/__fixtures__/**'"),
    JSON.stringify(producerPaths))
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  configure({ toolsDir: resolve(dirname(fileURLToPath(import.meta.url)), '..') })
  await cases()
  process.exitCode = failureCount() === 0 ? 0 : 1
}
