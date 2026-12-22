#!/usr/bin/env node
// The capture of the raw store screens: it seeds the demo accounts, then drives each device through the store screens.
import { execFileSync } from "node:child_process"
import { existsSync, mkdirSync } from "node:fs"
import { dirname, join, resolve } from "node:path"
import { setTimeout } from "node:timers/promises"
import { fileURLToPath, pathToFileURL } from "node:url"

import { androidDevice, iosDevice } from "./lib/store-capture-devices.mjs"
import { addDays, getDemoAccounts, sqlLit } from "./lib/store-demo-accounts.mjs"
import { dockerPsql, httpApi, parseArgs as parseSeedArgs, proactiveSql, seedAccount } from "./store-demo-seed.mjs"

const USAGE = `usage: store-capture.mjs --raw <dir> [--apk <file>] [--app <dir>] [--device <iphone|ipad>] [--api <url>] [--today <YYYY-MM-DD>] [--time-zone <zone>] [--locale <locale>]

  Seeds the demo accounts (as store-demo-seed.mjs does), then captures the raw screens of each account to
  <raw>/<android-phone|iphone|ipad>/<locale>/<slug>.png, the app screens inside the store images. It needs --apk, --app or both.

  --raw <dir>       output directory (required)
  --apk <file>      production APK: captures android-phone on the emulator Orbit_Store_API_35
  --app <dir>       production Orbit.app of the simulator: captures iphone (a Pro Max) and ipad (a 13 inch iPad Pro).
                    Needs Xcode and AXe. DEVELOPER_DIR selects Xcode. Each simulator shuts down after its capture.
  --device <name>   with --app, captures only iphone or only ipad
  --help, -h        print this usage and exit 0
  The other options and STORE_SEED_ENCRYPTION_KEY are those of store-demo-seed.mjs.

  Before the run: each build has EXPO_PUBLIC_API_BASE equal to --api, and an API runs there on the
  orbit_store_capture database with the demo accounts in TEST_ACCOUNTS and bot protection off.

exit codes: 0 captured, 1 the seed or a capture failed, 2 usage error`

const CHALLENGE_RESET = `DELETE FROM "EmailChallenges"; DELETE FROM "DistributedRateLimitBuckets"; DELETE FROM "Notifications";`

// [slug, route of the marker that a capture build draws on each screen, link]
const BEFORE_CHAT = [
  ["02-today", "tabs-index", () => "orbit:///"],
  ["04-calendar", "calendar", ({ today }) => `orbit:///calendar?date=${addDays(today, -3)}`],
  ["05-progress", "progress", () => "orbit:///progress"],
  ["03-create", "habits-new", ({ account }) => `orbit:///habits/new?title=${encodeURIComponent(account.createTitle)}`],
]

/** Tells why the screen of a route is not ready, or null: it must be open, loaded and equal in two reads. */
const screenProblem = (route) => {
  let previous
  return ({ nodes }) => {
    const marker = `capture-route-${route}`
    if (!nodes.some((node) => node.id === marker || node.label === marker)) return `the screen ${route} is not open`
    if (nodes.some((node) => /^(Loading|Carregando)/.test(node.label))) return `the screen ${route} is not loaded`
    const now = JSON.stringify(nodes.filter((node) => node.label).map((node) => [node.label, node.top]))
    const still = now === previous
    previous = now
    return still ? null : `the screen ${route} still changes`
  }
}

/** Why the screen is not the conversation with the message of the person and its habit cards, or null. */
const conversationProblem = ({ keyboard, nodes }, { chat, habits }) => {
  if (keyboard) return "the keyboard is open"
  const thread = nodes.find((node) => node.scroll && node.label === chat.userPrompt)?.scroll
  // WHY: Android cuts the box of a part that is half hidden to the box of its scroll view, so an equal edge is hidden.
  const shown = new Set(nodes.filter((node) => thread && node.scroll === thread && node.top > thread.top && node.bottom < thread.bottom).map((node) => node.label))
  const titles = [chat.walkIndex, chat.readIndex, chat.journalIndex].map((index) => habits[index].title)
  const hidden = [chat.userPrompt, ...titles].find((label) => !shown.has(label))
  return hidden ? `"${hidden}" is not in view` : null
}

/** Why the screen is not the All tab of Today, or null. */
const allProblem = ({ nodes }) => {
  if (nodes.some((node) => node.id === "shell-conversation")) return "the chat is open"
  return nodes.some((node) => node.id.startsWith("segment-all-selected")) ? null : "the All tab is not selected"
}

/** Signs a seeded account in on a prepared device and captures its screens into `outDir`. Returns the slugs. */
export const captureAccount = async (device, account, userId, { psql, api, today, outDir, sleep }) => {
  const taken = []
  const shoot = async (slug) => {
    await device.screenshot(join(outDir, `${slug}.png`))
    taken.push(slug)
  }
  // WHY: a busy Mac draws a screen after a fixed wait, so each checked state is waited for, as a UI test does.
  const waitFor = async (slug, problemOf, settle) => {
    for (let tries = 1; ; tries++) {
      // WHY: the reader of the screen can fail while a device still starts, so a failed read is one more wait.
      const problem = await (async () => {
        await settle?.()
        return problemOf(await device.read(), account)
      })().catch((error) => error.message)
      if (!problem) return
      if (tries === 12) throw new Error(`${device.name} ${account.locale} ${slug}: ${problem}`)
      await sleep(3000)
    }
  }
  await device.reset()
  psql(CHALLENGE_RESET)
  await api("POST", "/api/auth/send-code", null, { email: account.email, language: account.apiLang })
  // WHY: an app that still starts drops the link, so the link opens again while Today is not there.
  let reads = 0
  await waitFor("sign-in", screenProblem("tabs-index"), async () => {
    if (reads++ % 4) return
    await device.open(`orbit:///login?email=${encodeURIComponent(account.email)}&code=${account.code}`)
    await sleep(7500)
  })
  psql(proactiveSql(userId, today, account.proactive))
  for (const [slug, route, link] of BEFORE_CHAT) {
    await device.open(link({ account, today }))
    await sleep(3500)
    await waitFor(slug, screenProblem(route))
    await shoot(slug)
  }
  // The banner of the day ends before the chat, so the conversation is the whole screen.
  psql(`UPDATE "ProactiveItems" SET "EndedAtUtc" = NOW(), "OpenedAtUtc" = NOW() WHERE "UserId" = ${sqlLit(userId)};`)
  await device.open("orbit:///chat")
  await sleep(4500)
  await waitFor("01-conversation", conversationProblem, () => device.showConversation(account.chat.userPrompt))
  await shoot("01-conversation")
  await device.showAll()
  await waitFor("06-routine", allProblem)
  await shoot("06-routine")
  return taken
}

const runCommand = (command, args, options) => execFileSync(command, args, { encoding: "utf8", maxBuffer: 32 * 1024 * 1024, ...options })

/** Boots the emulator of the store and returns its adapter. */
const openEmulator = ({ apk, apiPort, exec, sleep }) => {
  const boot = join(dirname(fileURLToPath(import.meta.url)), "android-emulator.mjs")
  const { serial, sdk } = JSON.parse(exec(process.execPath, [boot, "--avd", "Orbit_Store_API_35", "--port", "5562", "--json"]))
  return androidDevice({ adbPath: join(sdk, "platform-tools", "adb"), serial, apk, apiPort, exec, sleep })
}

/** One function for each device of the given builds. Each call opens its device. */
const deviceOpeners = ({ apk, app, device, api, exec, sleep }) => [
  ...(apk ? [() => openEmulator({ apk, apiPort: new URL(api).port || "80", exec, sleep })] : []),
  ...(app ? ["iphone", "ipad"].filter((name) => !device || name === device).map((name) => () => iosDevice({ name, app, exec, sleep })) : []),
]

export const parseArgs = (argv, env = {}) => {
  const own = { "--raw": "raw", "--apk": "apk", "--app": "app", "--device": "device" }
  const paths = {}
  const rest = []
  for (let i = 0; i < argv.length; i++) {
    const key = own[argv[i]]
    if (!key) rest.push(argv[i])
    else if (argv[i + 1] === undefined) return { error: `${argv[i]} needs a value` }
    else paths[key] = key === "device" ? argv[++i] : resolve(argv[++i])
  }
  const seed = parseSeedArgs(rest, env)
  if (seed.error) return seed
  if (!paths.raw) return { error: "--raw is required" }
  if (!paths.apk && !paths.app) return { error: "--apk or --app is required" }
  if (paths.device && !["iphone", "ipad"].includes(paths.device)) return { error: `--device must be iphone or ipad, got ${paths.device}` }
  if (paths.apk && !existsSync(paths.apk)) return { error: `no APK at ${paths.apk}` }
  if (paths.app && !existsSync(paths.app)) return { error: `no app at ${paths.app}` }
  return { options: { ...seed.options, ...paths }, key: seed.key }
}

/** The command with its seams injected. Returns the exit code. */
export const run = async (argv, env, seams = {}) => {
  const { psql = dockerPsql, exec = runCommand, sleep = setTimeout, out = console.log, err = console.error } = seams
  if (argv.includes("--help") || argv.includes("-h")) {
    out(USAGE)
    return 0
  }
  const parsed = parseArgs(argv, env)
  if (parsed.error) {
    err(`store-capture: ${parsed.error}`)
    return 2
  }
  const { options, key } = parsed
  const timeZone = options.timeZone ?? (Intl.DateTimeFormat().resolvedOptions().timeZone || "America/Sao_Paulo")
  const today = options.today ?? new Intl.DateTimeFormat("en-CA", { timeZone }).format(new Date())
  const api = seams.api ?? httpApi(options.api)
  let device
  try {
    const seeded = []
    for (const account of getDemoAccounts().filter((a) => options.locale === null || a.locale === options.locale)) {
      psql(CHALLENGE_RESET)
      seeded.push([account, await seedAccount(account, { psql, api, key, today, timeZone })])
    }
    let count = 0
    for (const open of deviceOpeners({ ...options, exec, sleep })) {
      device = open()
      await device.prepare()
      for (const [account, userId] of seeded) {
        err(`store-capture: ${device.name} ${account.locale}`)
        const outDir = join(options.raw, device.name, account.locale)
        mkdirSync(outDir, { recursive: true })
        count += (await captureAccount(device, account, userId, { psql, api, today, outDir, sleep })).length
      }
      device.close()
      device = undefined
    }
    out(`store-capture: ${count} screens in ${options.raw}`)
    return 0
  } catch (error) {
    err(`store-capture: ${error.message}`)
    return 1
  } finally {
    device?.close()
  }
}

if (process.argv[1] && import.meta.url === pathToFileURL(resolve(process.argv[1])).href) process.exit(await run(process.argv.slice(2), process.env))
