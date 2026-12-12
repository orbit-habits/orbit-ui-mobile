import { readFileSync, readdirSync, writeFileSync } from "node:fs"
import { join } from "node:path"

import { run } from "../store-capture.mjs"
import { T, check, root, same, stage } from "./_harness.mjs"

const ENV = { STORE_SEED_ENCRYPTION_KEY: Buffer.alloc(32, 9).toString("base64") }

const SIMULATORS = JSON.stringify({ devices: { "iOS-27-0": [
  { udid: "PHONE", name: "iPhone 18 Pro Max", state: "Shutdown" },
  { udid: "SMALL", name: "iPhone 18 Pro", state: "Booted" },
  { udid: "PAD", name: "iPad Pro 13-inch (M5)", state: "Shutdown" },
] } })
// The keys and the value shape of the manifest that AsyncStorage wrote on the store simulator.
const storedView = (activeView) => JSON.stringify({ state: { activeFilters: {}, activeView }, version: 9 })
const manifest = (account) => JSON.stringify({ ...(account && { "orbit-ui-store:0d9a3955": storedView("today") }), "orbit-ui-store:signed-out": storedView("today") })
const MANIFEST = "capture/data/Library/Application Support/org.useorbit.app/RCTAsyncLocalStorage_V1/manifest.json"

/** The devices, the database and the API as one recorder: `log` holds each command and SQL text in its order. */
const fakeSeams = (dump, failing, onLine) => {
  const log = []
  let habits = 0
  const exec = (command, args) => {
    const line = args.join(" ")
    log.push(line)
    onLine?.(line)
    if (failing && line.includes(failing)) throw new Error(`adb failed: ${line}`)
    if (line.includes("android-emulator.mjs")) return JSON.stringify({ serial: "emulator-5562", sdk: "/sdk" })
    if (line.includes("shell cat")) return dump
    if (line.includes("simctl list")) return SIMULATORS
    if (line.includes("get_app_container")) return `${join(root, "capture", "data")}\n`
    if (line.startsWith("simctl io")) writeFileSync(args.at(-1), "png")
    return line.includes("screencap") ? Buffer.from("png") : ""
  }
  const api = async (method, path, token, body) => {
    if (path === "/api/auth/verify-code") return { token: "t", userId: `user-${body.email}` }
    if (path === "/api/habits") return { id: `habit-${habits++}` }
    return path.startsWith("/api/chat/conversations/latest") ? { turns: [{}, {}] } : null
  }
  const errors = []
  return { log, errors, exec, api, psql: (sql) => log.push(`sql ${sql}`), sleep: async () => {}, out: () => {}, err: (line) => errors.push(line) }
}

export const cases = async () => {
  const apk = stage("capture/app.apk", "apk")
  const raw = join(root, "capture", "raw")
  const args = ["--today", "2026-12-12", "--time-zone", "America/Sao_Paulo", "--locale", "en-US", "--raw", raw, "--apk", apk]

  const ok = fakeSeams(`<node text="All" class="x" bounds="[100,200][300,260]" />`)
  const at = (text) => ok.log.findIndex((line) => line.includes(text))
  same("store-capture: the run exits 0", await run(args, ENV, ok), 0)
  same("store-capture: the screens land under device and locale", readdirSync(join(raw, "android-phone", "en-US")).sort(), ["01-conversation.png", "02-today.png", "03-create.png", "04-calendar.png", "05-progress.png", "06-routine.png"])
  T("store-capture: the emulator of the store boots and the app reaches the API through adb reverse", at("--avd Orbit_Store_API_35 --port 5562") >= 0 && at("reverse tcp:5055 tcp:5055") >= 0)
  const login = at("orbit:///login?email=demo-en%40useorbit.org&code=111111")
  const banner = ok.log.findLastIndex((line) => line.includes(`SET "Text"`))
  const ended = at(`SET "EndedAtUtc" = NOW()`)
  T("store-capture: the banner is set after the sign-in and ends before the chat", login >= 0 && login < banner && banner < ended && ended < at("'orbit:///chat'"))
  T("store-capture: the calendar opens 3 days back", at("orbit:///calendar?date=2026-12-09") >= 0)
  T("store-capture: the All view is tapped at the middle of its bounds", at("shell input tap 200 230") >= 0)
  T("store-capture: the emulator stops at the end", ok.log.at(-1).endsWith("emu kill"), ok.log.at(-1))

  const stale = fakeSeams("<node />")
  same("store-capture: a screen without the All view exits 1", await run(args, ENV, stale), 1)
  T("store-capture: it names the missing view and still stops the emulator", stale.errors.some((line) => line.includes(`no "All"`)) && stale.log.at(-1).endsWith("emu kill"), stale.errors.join("\n"))

  const denied = fakeSeams(`<node text="All" class="x" bounds="[100,200][300,260]" />`, "pm grant")
  same("store-capture: a failed notification permission grant exits 1", await run(args, ENV, denied), 1)
  T("store-capture: it names the failed grant and still stops the emulator", denied.errors.some((line) => line.includes("pm grant")) && denied.log.at(-1).endsWith("emu kill"), denied.errors.join("\n"))

  const app = join(stage("capture/Orbit.app/Info.plist", "plist"), "..")
  const iosRaw = join(root, "capture", "ios-raw")
  const iosArgs = [...args.slice(0, -4), "--raw", iosRaw, "--app", app]
  const stored = stage(MANIFEST, manifest(true))
  // A fresh install holds the manifest of the first launch only. The run reads it when it signs in.
  const asked = []
  const ios = fakeSeams("", undefined, (line) => {
    if (line.startsWith("simctl install")) writeFileSync(stored, manifest(true))
    if (/^simctl openurl \S+ orbit:\/\/\/login/.test(line)) asked.push(JSON.parse(readFileSync(stored, "utf8"))["orbit:push-permission-asked"])
  })
  const commands = (udid) => ios.log.filter((line) => line.includes(` ${udid}`))
  same("store-capture: the simulator run exits 0", await run(iosArgs, ENV, ios), 0)
  for (const device of ["iphone", "ipad"]) same(`store-capture: the ${device} screens land under device and locale`, readdirSync(join(iosRaw, device, "en-US")).length, 6)
  same("store-capture: each simulator run stores the asked notification flag before its sign-in", asked, ["1", "1"])
  const views = Object.values(JSON.parse(readFileSync(stored, "utf8"))).filter((value) => value.startsWith("{")).map((value) => JSON.parse(value).state.activeView)
  same("store-capture: the All view is stored for the account and not for the signed-out state", views, ["all", "today"])
  const step = (part) => commands("PHONE").findIndex((line) => line.includes(part))
  T("store-capture: the keychain is cleared between the uninstall and the install", step("simctl uninstall") >= 0 && step("simctl uninstall") < step("simctl keychain") && step("simctl keychain") < step("simctl install"), commands("PHONE").join("\n"))
  T("store-capture: each simulator is dark at the default text size", ["PHONE", "PAD"].every((udid) => commands(udid).includes(`simctl ui ${udid} content_size large`) && commands(udid).includes(`simctl ui ${udid} appearance dark`)))
  T("store-capture: only the iPad gets full screen apps, and a smaller iPhone is not used", commands("PAD").some((line) => line.includes("FlexibleWindowing")) && !commands("PHONE").some((line) => line.includes("FlexibleWindowing")) && commands("SMALL").length === 0)
  T("store-capture: each simulator shuts down after its capture", ["PHONE", "PAD"].every((udid) => commands(udid).at(-1) === `simctl shutdown ${udid}`))

  stage(MANIFEST, manifest(false))
  const signedOut = fakeSeams("")
  same("store-capture: a simulator without a signed-in account exits 1", await run(iosArgs, ENV, signedOut), 1)
  T("store-capture: it names the stored view and still shuts the simulator down", signedOut.errors.some((line) => line.includes("no stored view of an account")) && signedOut.log.at(-1) === "simctl shutdown PHONE", signedOut.errors.join("\n"))

  const truncated = manifest(true).slice(0, 40)
  const broken = stage(MANIFEST, truncated)
  same("store-capture: a manifest that does not parse exits 1", await run(iosArgs, ENV, fakeSeams("")), 1)
  same("store-capture: it keeps the manifest that does not parse", readFileSync(broken, "utf8"), truncated)

  const refused = fakeSeams("")
  for (const [name, bad] of [
    ["no --raw", ["--apk", apk]],
    ["no --apk and no --app", ["--raw", raw]],
    ["an app path with no directory", ["--raw", raw, "--app", join(root, "capture", "none.app")]],
    ["an APK path with no file", ["--raw", raw, "--apk", join(root, "capture", "none.apk")]],
    ["a remote API", [...args, "--api", "https://api.useorbit.org"]],
  ]) same(`store-capture: ${name} exits 2`, await run(bad, ENV, refused), 2)
  same("store-capture: a refused run calls no device and no database", refused.log, [])

  check("store-capture.mjs", "prints usage on --help", ["--help"], { status: 0, stdout: /usage: store-capture\.mjs/ })
}
