import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { chromium, type BrowserServer } from '@playwright/test'
import { once } from 'node:events'
import { existsSync } from 'node:fs'
import { closeChrome, launchChrome } from './chromium'

describe('Chrome process lifecycle', () => {
  let server: BrowserServer | undefined
  let launchedServers: BrowserServer[] = []

  beforeEach(() => {
    server = undefined
    launchedServers = []
    const launchServer = chromium.launchServer.bind(chromium)
    vi.spyOn(chromium, 'launchServer').mockImplementation(async (options) => {
      server = await launchServer(options)
      launchedServers.push(server)
      return server
    })
  })

  afterEach(async () => {
    vi.restoreAllMocks()
    for (const launched of launchedServers) await launched.kill()
  })

  it.each(['pass', 'fail'])('releases an open page and profile after cases %s', async (outcome) => {
    const browserLaunch = launchChrome()
    const browser = await browserLaunch
    if (!server) throw new Error('Chrome must have an owned process')
    const chromeProcess = server.process()
    const profileArgument = chromeProcess.spawnargs.find((argument) => argument.startsWith('--user-data-dir='))
    if (!profileArgument) throw new Error('Chrome must own a temporary profile')
    const profileDirectory = profileArgument.slice('--user-data-dir='.length)
    const processClosed = once(chromeProcess, 'close')
    expect(existsSync(profileDirectory)).toBe(true)

    const runCase = async () => {
      try {
        const page = await browser.newPage()
        await page.setContent('<button>Continue</button>')
        expect(await page.locator('button').textContent()).toBe('Continue')
        if (outcome === 'fail') throw new Error('geometry assertion failed')
      } finally {
        await closeChrome(browserLaunch)
      }
    }

    if (outcome === 'fail') await expect(runCase()).rejects.toThrow('geometry assertion failed')
    else await runCase()

    await processClosed
    expect(browser.isConnected()).toBe(false)
    expect(existsSync(profileDirectory)).toBe(false)
  })

  it('kills a process whose graceful close never completes', async () => {
    const browserLaunch = launchChrome()
    const browser = await browserLaunch
    if (!server) throw new Error('Chrome must have an owned process')
    const chromeProcess = server.process()
    const processClosed = once(chromeProcess, 'close')
    const kill = vi.spyOn(server, 'kill')
    vi.spyOn(server, 'close').mockImplementation(() => new Promise(() => undefined))

    const shutdownStartedAt = performance.now()
    await closeChrome(browserLaunch)

    await processClosed
    expect(kill).toHaveBeenCalledOnce()
    expect(browser.isConnected()).toBe(false)
    expect(performance.now() - shutdownStartedAt).toBeLessThan(30_000)
  })

  it('replaces an unexpectedly killed Chrome process and cleans up both profiles', async () => {
    const browserLaunch = launchChrome()
    const browser = await browserLaunch
    const firstServer = server
    if (!firstServer) throw new Error('Chrome must have an initial process')
    const firstProcess = firstServer.process()
    const firstProfile = firstProcess.spawnargs.find((argument) => argument.startsWith('--user-data-dir='))?.slice('--user-data-dir='.length)
    if (!firstProfile || !firstProcess.pid) throw new Error('Initial Chrome must own a PID and temporary profile')
    const firstClosed = once(firstProcess, 'close')

    const initialPage = await browser.newPage()
    await initialPage.setContent('<button>Before crash</button>')
    try {
      process.kill(-firstProcess.pid, 'SIGKILL')
    } catch {
      // WHY: falls back to the direct PID when the child has no separate process group. https://github.com/orbit-habits/orbit-tickets/issues/3050
      process.kill(firstProcess.pid, 'SIGKILL')
    }
    await firstClosed
    await vi.waitFor(() => { expect(browser.isConnected()).toBe(false) })

    const recoveredPage = await browser.newPage()
    await recoveredPage.setContent('<button>After crash</button>')
    expect(await recoveredPage.locator('button').textContent()).toBe('After crash')
    expect(browser.isConnected()).toBe(true)

    const secondServer = server
    if (!secondServer || secondServer === firstServer) throw new Error('Chrome must have a replacement process')
    const secondProcess = secondServer.process()
    const secondProfile = secondProcess.spawnargs.find((argument) => argument.startsWith('--user-data-dir='))?.slice('--user-data-dir='.length)
    if (!secondProfile) throw new Error('Replacement Chrome must own a temporary profile')
    const secondClosed = once(secondProcess, 'close')
    expect(secondProfile).not.toBe(firstProfile)
    expect(existsSync(firstProfile)).toBe(false)

    await closeChrome(browserLaunch)
    await secondClosed
    expect(browser.isConnected()).toBe(false)
    expect(existsSync(secondProfile)).toBe(false)
  })
})
