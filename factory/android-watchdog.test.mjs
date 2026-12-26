import assert from "node:assert/strict"
import { spawn, spawnSync } from "node:child_process"
import { existsSync } from "node:fs"
import { homedir } from "node:os"
import { dirname, join } from "node:path"
import { after, test } from "node:test"
import { fileURLToPath } from "node:url"
import { context } from "./app.mjs"

// Ticket 3083: on a Mac at load 250 the factory emulator starved, and Android's 60 s watchdog killed its system server
// every few minutes ("WATCHDOG KILLING SYSTEM PROCESS"), so `adb install` failed with "Can't find service: package".
// `am hang` holds the ActivityManager lock as a starved thread does, so the watchdog of the real phone that `up android` leaves
// sees a blocked system server. With Android's 60 s timeout it kills the system server about 105 s after the hang starts.
const here = dirname(fileURLToPath(import.meta.url))
const ui = join(here, "..")
const SDK = process.env.ANDROID_HOME ?? join(homedir(), "Library", "Android", "sdk")
const ADB = join(SDK, "platform-tools", "adb")
const serial = `emulator-${context().ports.emulatorPort}`
const HANG_SECONDS = 180

const IMAGE = join(SDK, "system-images", "android-36.1", "google_apis", "arm64-v8a")
const missing = [join(SDK, "emulator", "emulator"), ADB, IMAGE].every(existsSync) ? false : "the Android emulator with the system image of the factory phone is not installed"

const adb = (...args) => spawnSync(ADB, ["-s", serial, ...args], { encoding: "utf8", timeout: 20_000 }).stdout?.trim() ?? ""
const wait = (ms) => new Promise((done) => setTimeout(done, ms))
const answers = () => adb("shell", "cmd", "activity", "get-current-user") === "0" && /: found/.test(adb("shell", "service", "check", "package"))

async function until(check, seconds) {
  for (const end = Date.now() + seconds * 1000; Date.now() < end; await wait(5000)) if (check()) return true
  return false
}

let hang
let hangPid

/**
 * Ends the stall. The hang lets go when its shell command dies, but that news comes on a binder thread, and on a busy phone
 * every binder thread can wait for the lock that the hang holds. Then only a restart of the Android framework frees the phone.
 */
async function release() {
  if (!hang) return
  if (hangPid) adb("shell", "kill", hangPid)
  if (hang.exitCode === null) hang.kill("SIGKILL")
  hang = undefined
  if (await until(answers, 30)) return
  adb("shell", "su 0 stop; su 0 start")
  await until(answers, 600)
}

after(release)

test("the factory phone keeps its system server through a 3 minute stall", { skip: missing, timeout: 2_400_000 }, async () => {
  const up = spawnSync("node", [join(here, "app.mjs"), "up", "android"], { cwd: ui, encoding: "utf8" })
  assert.equal(up.status, 0, up.stdout + up.stderr)
  const before = adb("shell", "pidof", "system_server")
  assert.match(before, /^\d+$/, "the system server runs after up")
  adb("logcat", "-c")

  hang = spawn(ADB, ["-s", serial, "shell", "echo hang $$; exec cmd activity hang --allow-restart"], { stdio: ["ignore", "pipe", "pipe"] })
  await new Promise((started, failed) => {
    hang.once("error", failed)
    hang.stdout.setEncoding("utf8").on("data", (text) => {
      hangPid ??= /hang (\d+)/.exec(text)?.[1]
      if (/Hanging the system/.test(text)) started()
    })
  })
  const end = Date.now() + HANG_SECONDS * 1000
  let now = before
  while (Date.now() < end && now === before) {
    await wait(5000)
    now = adb("shell", "pidof", "system_server")
  }
  const killed = adb("logcat", "-d", "-s", "Watchdog:W").split("\n").find((line) => /WATCHDOG KILLING SYSTEM PROCESS/.test(line))
  assert.equal(killed, undefined, "the watchdog kills the system server of a stalled phone")
  assert.equal(now, before, "the system server keeps running through the stall")
  await release()
  assert.equal(answers(), true, "the package and activity services answer after the stall")
})
