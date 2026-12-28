import assert from "node:assert/strict"
import { spawn, spawnSync } from "node:child_process"
import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, utimesSync, writeFileSync } from "node:fs"
import { tmpdir } from "node:os"
import { dirname, join } from "node:path"
import { after, test } from "node:test"
import { fileURLToPath, pathToFileURL } from "node:url"
import { buildOnce } from "./app.mjs"

// Ticket 3213: a phone build that was killed mid-way left apps/<platform>.lock behind, and each later `app.mjs up android`
// waited for it with no time limit. Here a real process takes the lock through `buildOnce` of app.mjs and is killed with SIGKILL.
const here = dirname(fileURLToPath(import.meta.url))
const folder = mkdtempSync(join(tmpdir(), "orbit-build-lock-"))
after(() => rmSync(folder, { recursive: true, force: true }))

let count = 0
/** A new apps folder with its lock, its target file and a built file that a build gives back. */
function apps() {
  const dir = join(folder, `apps-${(count += 1)}`)
  mkdirSync(dir)
  const built = join(dir, "built.apk")
  writeFileSync(built, "fresh build")
  return { dir, lock: join(dir, "android.lock"), file: join(dir, "fingerprint.apk"), built }
}

/** A node process that takes the lock and builds. Its build writes `building` and then takes `seconds`, or never ends. */
function holder({ lock, file, dir }, seconds) {
  const building = join(dir, "building")
  const source = join(dir, "holder.apk")
  writeFileSync(source, "holder build")
  const script = `
    import { writeFileSync } from "node:fs"
    import { buildOnce } from ${JSON.stringify(pathToFileURL(join(here, "app.mjs")).href)}
    await buildOnce({ name: "android", lock: ${JSON.stringify(lock)}, file: ${JSON.stringify(file)}, build: () => {
      writeFileSync(${JSON.stringify(building)}, "")
      Atomics.wait(new Int32Array(new SharedArrayBuffer(4)), 0, 0, ${seconds === Infinity ? 3_600_000 : seconds * 1000})
      return ${JSON.stringify(source)}
    } })
  `
  const child = spawn(process.execPath, ["--input-type=module", "-e", script], { stdio: ["ignore", "ignore", "pipe"] })
  let errors = ""
  child.stderr.setEncoding("utf8").on("data", (chunk) => { errors += chunk })
  const exited = new Promise((done) => child.once("exit", done))
  const started = (async () => {
    for (let wait = 0; !existsSync(building); wait += 1) {
      if (child.exitCode !== null || wait > 300) throw new Error(`The holder did not start its build: ${errors}`)
      await new Promise((done) => setTimeout(done, 100))
    }
  })()
  return { child, exited, started }
}

const neverBuild = () => {
  throw new Error("This process built, although another process holds the lock")
}

test("a lock whose holder was killed mid-build is taken over, and the build runs", { timeout: 60_000 }, async () => {
  const place = apps()
  const { child, exited, started } = holder(place, Infinity)
  await started
  child.kill("SIGKILL")
  await exited
  assert.ok(existsSync(place.lock), "the killed build leaves its lock, as in the ticket")

  const file = await buildOnce({ name: "android", lock: place.lock, file: place.file, build: () => place.built })
  assert.equal(readFileSync(file, "utf8"), "fresh build")
  assert.ok(!existsSync(place.lock), "the build releases the lock that it took over")
})

test("an empty lock that an older app.mjs left hours ago is taken over", { timeout: 60_000 }, async () => {
  const place = apps()
  mkdirSync(place.lock)
  const old = new Date(Date.now() - 2 * 3_600_000)
  utimesSync(place.lock, old, old)

  const file = await buildOnce({ name: "android", lock: place.lock, file: place.file, build: () => place.built })
  assert.equal(readFileSync(file, "utf8"), "fresh build")
  assert.ok(!existsSync(place.lock))
})

test("a live holder that keeps the lock past the time limit stops the wait with its process number", { timeout: 60_000 }, async () => {
  const place = apps()
  mkdirSync(place.lock)
  const started = spawnSync("ps", ["-o", "lstart=", "-p", String(process.pid)], { encoding: "utf8" }).stdout.trim()
  writeFileSync(join(place.lock, "holder.json"), JSON.stringify({ pid: process.pid, started, since: Date.now() - 2 * 3_600_000 }))

  await assert.rejects(
    buildOnce({ name: "android", lock: place.lock, file: place.file, build: neverBuild }),
    (error) => error.message.includes(`process ${process.pid}`) && error.message.includes(place.lock),
  )
  assert.ok(existsSync(place.lock), "the lock of a live process stays")
})

test("a process waits for a live holder and takes its build", { timeout: 60_000 }, async () => {
  const place = apps()
  const { exited, started } = holder(place, 3)
  await started

  const file = await buildOnce({ name: "android", lock: place.lock, file: place.file, build: neverBuild, poll: 200 })
  assert.equal(readFileSync(file, "utf8"), "holder build")
  assert.equal(await exited, 0)
  assert.ok(!existsSync(place.lock))
})
