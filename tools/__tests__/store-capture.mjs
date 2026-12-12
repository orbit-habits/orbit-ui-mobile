import { readdirSync } from "node:fs"
import { join } from "node:path"

import { run } from "../store-capture.mjs"
import { T, check, root, same, stage } from "./_harness.mjs"

const ENV = { STORE_SEED_ENCRYPTION_KEY: Buffer.alloc(32, 9).toString("base64") }

/** The emulator, the database and the API as one recorder: `log` holds each command and SQL text in its order. */
const fakeSeams = (dump, failing) => {
  const log = []
  let habits = 0
  const exec = (command, args) => {
    const line = args.join(" ")
    log.push(line)
    if (failing && line.includes(failing)) throw new Error(`adb failed: ${line}`)
    if (line.includes("android-emulator.mjs")) return JSON.stringify({ serial: "emulator-5562", sdk: "/sdk" })
    if (line.includes("shell cat")) return dump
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

  const refused = fakeSeams("")
  for (const [name, bad] of [
    ["no --raw", ["--apk", apk]],
    ["no --apk", ["--raw", raw]],
    ["an APK path with no file", ["--raw", raw, "--apk", join(root, "capture", "none.apk")]],
    ["a remote API", [...args, "--api", "https://api.useorbit.org"]],
  ]) same(`store-capture: ${name} exits 2`, await run(bad, ENV, refused), 2)
  same("store-capture: a refused run calls no device and no database", refused.log, [])

  check("store-capture.mjs", "prints usage on --help", ["--help"], { status: 0, stdout: /usage: store-capture\.mjs/ })
}
