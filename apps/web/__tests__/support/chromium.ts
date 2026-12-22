import { chromium, type Browser, type BrowserServer, type Page } from '@playwright/test'

export type { Browser }
export type BrowserLaunch = Promise<Browser> & { close: () => Promise<void> }
export type HookRegistrar = (hook: () => Promise<void> | void, timeout?: number) => void

export const CHROME_LAUNCH_HOOK_TIMEOUT_MS = 45_000

// WHY: the headless shell rounds text widths to whole pixels on Linux (Today measures 38 against 33.08), which fails the geometry suites. Chrome for Testing keeps the unrounded widths and is its own bundle in the Playwright cache, never Google Chrome.app. https://playwright.dev/docs/browsers#chromium-new-headless-mode
const CHROME_CHANNEL = 'chromium'

const CHROME_LAUNCH_TIMEOUT_MS = 30_000
export const CHROME_WARM_START_TIMEOUT_MS = 120_000
const CHROME_CONNECT_TIMEOUT_MS = 10_000
const CHROME_GRACEFUL_CLOSE_TIMEOUT_MS = 5_000

async function closeChromeServer(server: BrowserServer): Promise<void> {
  let shutdownTimer: ReturnType<typeof setTimeout> | undefined
  let gracefullyClosed: boolean
  try {
    gracefullyClosed = await Promise.race([
      server.close().then(() => true),
      new Promise<boolean>((resolve) => {
        shutdownTimer = setTimeout(() => { resolve(false) }, CHROME_GRACEFUL_CLOSE_TIMEOUT_MS)
      }),
    ])
  } catch (cause) {
    await server.kill()
    throw cause
  } finally {
    clearTimeout(shutdownTimer)
  }
  if (!gracefullyClosed) await server.kill()
}

function withinLaunchBudget(serverLaunch: Promise<BrowserServer>): Promise<BrowserServer> {
  let launchTimer: ReturnType<typeof setTimeout> | undefined
  let expired = false
  const budget = new Promise<never>((_, reject) => {
    launchTimer = setTimeout(() => {
      expired = true
      reject(new Error(`Chrome server launch exceeded ${CHROME_LAUNCH_TIMEOUT_MS}ms.`))
    }, CHROME_LAUNCH_TIMEOUT_MS)
  })
  void serverLaunch.then(async (server) => { if (expired) await server.kill() }, () => {
    // WHY: a failed launch reaches the caller through the race below, so this branch only closes a server that arrives after the deadline. https://github.com/thomasluizon/orbit-tickets/issues/2704
  })
  return Promise.race([serverLaunch, budget]).finally(() => { clearTimeout(launchTimer) })
}

type ChromeLaunchOptions = Parameters<typeof chromium.launchServer>[0]
type ChromeSession = { server: BrowserServer; browser: Browser }

// WHY: Chrome for Testing can exit mid-suite on Linux while a Playwright command is in flight, closing the shared server socket with one of Playwright's target-closed errors. https://github.com/orbit-habits/orbit-tickets/issues/3050
export const CHROME_CLOSED_ERROR_PATTERN = /\b(?:Browser closed|Target page, context or browser has been closed|Page crashed|Target crashed|Pipe has been closed)\b/

function isBrowserClosedError(error: unknown): boolean {
  return error instanceof Error && CHROME_CLOSED_ERROR_PATTERN.test(error.message)
}

async function closeChromeSession(session: ChromeSession): Promise<void> {
  try {
    await closeChromeServer(session.server)
  } finally {
    await session.browser.close()
  }
}

async function discardDeadSession(session: ChromeSession): Promise<void> {
  try {
    await session.server.kill()
  } catch {
    // WHY: a crashed Chrome server can already be gone before cleanup runs. https://github.com/orbit-habits/orbit-tickets/issues/3050
  }
  try {
    await session.browser.close()
  } catch {
    // WHY: closing a disconnected Playwright client after its server died can reject with TargetClosedError. https://github.com/orbit-habits/orbit-tickets/issues/3050
  }
}

function startChromeSession(options?: ChromeLaunchOptions): Promise<ChromeSession> {
  // WHY: launchServer runs its launch without a deadline and ignores this timeout. https://github.com/thomasluizon/orbit-tickets/issues/315
  const serverLaunch = withinLaunchBudget(chromium.launchServer({
    ...options,
    channel: CHROME_CHANNEL,
    host: '127.0.0.1',
    timeout: CHROME_LAUNCH_TIMEOUT_MS,
  }))
  return serverLaunch.then(async (server) => {
    try {
      const browser = await chromium.connect(server.wsEndpoint(), {
        timeout: CHROME_CONNECT_TIMEOUT_MS,
      })
      return { server, browser }
    } catch (cause) {
      await server.kill()
      throw cause
    }
  }).catch((cause: unknown) => {
    throw new Error('Chrome launch failed.', { cause })
  })
}

function createManagedBrowser(
  initialBrowser: Browser,
  currentBrowser: () => Browser,
  withConnectedBrowser: <Result>(operation: (browser: Browser) => Promise<Result>) => Promise<Result>,
): Browser {
  const newPage: Browser['newPage'] = (options) => withConnectedBrowser((browser) => browser.newPage(options))
  const newContext: Browser['newContext'] = (options) => withConnectedBrowser((browser) => browser.newContext(options))
  return new Proxy(initialBrowser, {
    get(_target, property) {
      if (property === 'then') return undefined
      if (property === 'newPage') return newPage
      if (property === 'newContext') return newContext
      const active = currentBrowser()
      const value: unknown = Reflect.get(active, property, active)
      return typeof value === 'function' ? value.bind(active) : value
    },
  })
}

export function launchChrome(options?: ChromeLaunchOptions): BrowserLaunch {
  const state: {
    activeSession?: ChromeSession
    latestBrowser?: Browser
    relaunchPending: boolean
    closing: boolean
  } = { relaunchPending: false, closing: false }
  let sessionLaunch = startChromeSession(options).then((session) => {
    state.activeSession = session
    state.latestBrowser = session.browser
    return session
  })

  function relaunch(failedSession?: ChromeSession): Promise<ChromeSession> {
    if (state.closing) return Promise.reject(new Error('Browser closed'))
    if (!state.relaunchPending && (failedSession === undefined || state.activeSession === failedSession)) {
      const previous = state.activeSession
      state.activeSession = undefined
      state.relaunchPending = true
      sessionLaunch = (async () => {
        try {
          if (previous) await discardDeadSession(previous)
          if (state.closing) throw new Error('Browser closed')
          const next = await startChromeSession(options)
          state.activeSession = next
          state.latestBrowser = next.browser
          return next
        } finally {
          state.relaunchPending = false
        }
      })()
    }
    return sessionLaunch
  }

  async function withConnectedBrowser<Result>(operation: (browser: Browser) => Promise<Result>): Promise<Result> {
    let session = state.activeSession ?? await (state.relaunchPending ? sessionLaunch : relaunch())
    if (!state.closing && !session.browser.isConnected()) {
      session = await relaunch(session)
    }
    try {
      return await operation(session.browser)
    } catch (error) {
      if (state.closing || (session.browser.isConnected() && !isBrowserClosedError(error))) throw error
      const recovered = await relaunch(session)
      return await operation(recovered.browser)
    }
  }

  const browserLaunch = sessionLaunch.then((initial) => createManagedBrowser(
    initial.browser,
    () => state.latestBrowser ?? initial.browser,
    withConnectedBrowser,
  ))
  let shutdown: Promise<void> | undefined
  return Object.assign(browserLaunch, {
    close: () => {
      state.closing = true
      shutdown ??= sessionLaunch.then(
        (session) => closeChromeSession(session),
        () => {
          // WHY: a failed launch already rejected browserLaunch for its caller, and no browser or server exists to close. https://github.com/thomasluizon/orbit-tickets/issues/2704
        },
      )
      return shutdown
    },
  })
}

type WarmStartStep = 'launch' | 'first page' | 'first content' | 'close'

// WHY: a fresh runner pays its first Chrome start and first page inside the first case's timer unless that cost is paid before suites start. https://github.com/thomasluizon/orbit-tickets/issues/2074
export async function warmChrome(): Promise<void> {
  let step: WarmStartStep = 'launch'
  let deadlineTimer: ReturnType<typeof setTimeout> | undefined
  // WHY: global setup runs with no Vitest timer, and Playwright opens a page and closes the browser with no timeout of its own. https://github.com/thomasluizon/orbit-tickets/issues/2074
  const deadline = new Promise<never>((_, reject) => {
    deadlineTimer = setTimeout(() => {
      reject(new Error(`Chrome warm start exceeded ${CHROME_WARM_START_TIMEOUT_MS}ms in the ${step} step.`))
    }, CHROME_WARM_START_TIMEOUT_MS)
  })
  const browserLaunch = chromium.launch({ channel: CHROME_CHANNEL, timeout: CHROME_WARM_START_TIMEOUT_MS })
  try {
    const browser = await Promise.race([browserLaunch, deadline])
    try {
      step = 'first page'
      const page = await Promise.race([browser.newPage(), deadline])
      step = 'first content'
      await Promise.race([page.setContent('<p>Orbit</p>', { timeout: CHROME_WARM_START_TIMEOUT_MS }), deadline])
    } finally {
      step = 'close'
      await Promise.race([browser.close(), deadline])
    }
  } catch (cause) {
    if (step === 'launch') {
      void browserLaunch.then((lateBrowser) => lateBrowser.close(), () => {
        // WHY: the deadline already failed this warm start, and a launch that fails later leaves no browser to close. https://github.com/thomasluizon/orbit-tickets/issues/2704
      })
    }
    throw new Error('Chrome warm start failed.', { cause })
  } finally {
    clearTimeout(deadlineTimer)
  }
}

export function registerChromeLaunchHook(
  registerHook: HookRegistrar,
  useBrowserLaunch: (browserLaunch: BrowserLaunch) => Promise<void> | void,
  options?: Parameters<typeof chromium.launchServer>[0],
): void {
  registerHook(async () => { await useBrowserLaunch(launchChrome(options)) }, CHROME_LAUNCH_HOOK_TIMEOUT_MS)
}

// WHY: page.goto and page.setContent take the page default timeout; CI job 132852684001 loaded the sweep page past 3000 ms, and a CPU-starved local render took 10.9 s for all its steps, so each setup step gets 10 s, under the 15 s case limit. https://github.com/thomasluizon/orbit-ui-mobile/actions/runs/43727552146/job/132852684001
export const PAGE_SETUP_TIMEOUT_MS = 10_000

export async function setUpPage<Result>(page: Page, interactionTimeout: number, setup: () => Promise<Result>): Promise<Result> {
  page.setDefaultTimeout(PAGE_SETUP_TIMEOUT_MS)
  try { return await setup() } finally { page.setDefaultTimeout(interactionTimeout) }
}

export async function closeChrome(browserLaunch: BrowserLaunch | undefined): Promise<void> {
  await browserLaunch?.close()
}
