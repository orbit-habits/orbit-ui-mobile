import { mkdirSync, readFileSync, rmSync, writeFileSync } from "node:fs"
import { join } from "node:path"

import { allowCleartextAndroid, parseArgs, run } from "../store-build.mjs"
import { T, root, same } from "./_harness.mjs"

const SIMULATORS = JSON.stringify({ devices: { "iOS-27-0": [
  { udid: "SMALL", name: "iPhone 18 Pro", state: "Booted" },
  { udid: "PHONE", name: "iPhone 18 Pro Max", state: "Shutdown" },
  { udid: "PAD", name: "iPad Pro 13-inch (M5)", state: "Shutdown" },
] } })

/** git, npx, xcodebuild, gradle and PlistBuddy as one recorder: `log` holds each command line in its order. */
const fakeSeams = (worktree, { failing, plist = "missing", lock = "a", podsFail = false } = {}) => {
  const log = []
  const envs = []
  const errors = []
  const lines = []
  const exec = (command, args, options = {}) => {
    const line = `${command} ${args.join(" ")}`
    log.push(line)
    if (options.env) envs.push([command, options.env])
    if (failing && line.includes(failing)) throw new Error(`failed: ${line}`)
    if (line.startsWith("npm ci")) mkdirSync(join(worktree, "apps", "mobile", "node_modules"), { recursive: true })
    if (line.includes("rev-parse HEAD:package-lock.json")) return `lock-${lock}\n`
    if (line.includes("rev-parse HEAD:")) return `tree-${args.at(-1)}\n`
    if (line.includes("rev-parse origin/main")) return "abcdef0123456789\n"
    if (line.includes("worktree add")) mkdirSync(join(worktree, ".git"), { recursive: true })
    if (line.includes("simctl list")) return SIMULATORS
    if (line.includes("Print :NSAppTransportSecurity:NSAllowsLocalNetworking")) {
      if (plist === "missing") throw new Error("Does Not Exist")
      return "false\n"
    }
    if (line.includes("expo prebuild --platform ios")) {
      // Like expo prebuild --clean: a new ios directory, with a workspace only when pod install passed, and exit 0 in both cases.
      const ios = join(worktree, "apps", "mobile", "ios")
      rmSync(ios, { recursive: true, force: true })
      if (!podsFail) mkdirSync(join(ios, "Orbit.xcworkspace"), { recursive: true })
    }
    if (line.includes("expo prebuild --platform android")) {
      const manifest = join(worktree, "apps", "mobile", "android", "app", "src", "main")
      mkdirSync(manifest, { recursive: true })
      writeFileSync(join(manifest, "AndroidManifest.xml"), `<manifest><application android:usesCleartextTraffic="false"></application></manifest>`)
    }
    if (line.startsWith("xcodebuild")) mkdirSync(join(worktree, ".ios-derived", "Build", "Products", "Release-iphonesimulator", "Orbit.app"), { recursive: true })
    if (line.startsWith("./gradlew")) {
      const dir = join(worktree, "apps", "mobile", "android", "app", "build", "outputs", "apk", "release")
      mkdirSync(dir, { recursive: true })
      writeFileSync(join(dir, "app-release.apk"), "apk")
    }
    return ""
  }
  return { log, envs, errors, lines, exec, out: (line) => lines.push(line), err: (line) => errors.push(line) }
}

export const cases = async () => {
  const worktree = join(root, "store-build", "wt")
  const args = ["--repo", join(root, "store-build", "repo"), "--worktree", worktree]
  const mobile = join(worktree, "apps", "mobile")

  same("store-build: --only needs apk or app", parseArgs(["--only", "ipa"]).error, "--only is apk or app")
  same("store-build: --api needs a URL", parseArgs(["--api", "nope"]).error, "--api is not a URL: nope")
  same("store-build: an unknown option is refused", parseArgs(["--now"]).error, "unknown option --now")
  same("store-build: --help exits 0", run(["--help"], {}, { out: () => {} }), 0)
  same("store-build: a usage error exits 2", run(["--only"], {}, { err: () => {} }), 2)

  const first = fakeSeams(worktree)
  same("store-build: the first run exits 0", run(args, {}, first), 0)
  const at = (text) => first.log.findIndex((line) => line.includes(text))
  T("store-build: the worktree is added detached at the commit of origin/main", at("worktree add --detach") >= 0 && first.log[at("worktree add --detach")].endsWith("abcdef0123456789"), first.log.join("\n"))
  const result = JSON.parse(first.lines.at(-1))
  same("store-build: the last line names the commit and both builds", result, { sha: "abcdef0123456789", apk: join(mobile, "android", "app", "build", "outputs", "apk", "release", "app-release.apk"), app: join(worktree, ".ios-derived", "Build", "Products", "Release-iphonesimulator", "Orbit.app") })
  T("store-build: each compile follows the prebuild of its own platform", at("expo prebuild --platform ios --clean") < at("xcodebuild") && at("expo prebuild --platform android") < at("./gradlew"))
  T("store-build: the simulator is the Pro Max, not the small iPhone", at("platform=iOS Simulator,id=PHONE") >= 0 && at("id=SMALL") < 0)
  T("store-build: the missing local networking key is added, not set", at("Add :NSAppTransportSecurity:NSAllowsLocalNetworking bool true") >= 0 && at("Set :NSAppTransportSecurity:NSAllowsArbitraryLoads true") >= 0)
  const build = first.envs.find(([command]) => command === "xcodebuild")[1]
  T("store-build: the build is the production variant in capture mode on the API of the capture", build.ORBIT_APP_VARIANT === "production" && build.EXPO_PUBLIC_CAPTURE_MODE === "true" && build.EXPO_PUBLIC_API_BASE === "http://127.0.0.1:5055" && build.EXPO_PUBLIC_TURNSTILE_SITE_KEY === "")
  T("store-build: the APK build is arm64-v8a with the cleartext manifest", at("-PreactNativeArchitectures=arm64-v8a") >= 0 && readFileSync(join(mobile, "android", "app", "src", "main", "AndroidManifest.xml"), "utf8").includes(`usesCleartextTraffic="true"`))

  const again = fakeSeams(worktree, { plist: "present" })
  same("store-build: the second run exits 0", run(args, {}, again), 0)
  T("store-build: the same trees reuse the builds", !again.log.some((line) => /xcodebuild|gradlew|expo prebuild/.test(line)) && again.errors.some((line) => line.includes("reusing")), again.log.join("\n"))
  const locked = fakeSeams(worktree, { plist: "present", lock: "b" })
  same("store-build: a new lockfile exits 0", run(args, {}, locked), 0)
  T("store-build: a new lockfile installs again over the present node_modules and builds both", locked.log.some((line) => line.startsWith("npm ci")) && locked.log.some((line) => line.startsWith("xcodebuild")) && locked.log.some((line) => line.includes("gradlew")), locked.log.join("\n"))
  const settled = fakeSeams(worktree, { plist: "present", lock: "b" })
  same("store-build: the run after it exits 0", run(args, {}, settled), 0)
  T("store-build: the same lockfile installs nothing and reuses the builds", !settled.log.some((line) => /^npm ci|xcodebuild|gradlew/.test(line)), settled.log.join("\n"))
  const forced = fakeSeams(worktree, { plist: "present" })
  same("store-build: --rebuild exits 0", run([...args, "--rebuild", "--only", "app"], {}, forced), 0)
  T("store-build: --rebuild builds only the app asked for, and sets the present key", forced.log.some((line) => line.startsWith("xcodebuild")) && !forced.log.some((line) => line.includes("gradlew")) && forced.log.some((line) => line.includes("Set :NSAppTransportSecurity:NSAllowsLocalNetworking true")) && JSON.parse(forced.lines.at(-1)).apk === null)
  const moved = fakeSeams(worktree)
  same("store-build: another API base builds again", run([...args, "--api", "http://127.0.0.1:6000"], {}, moved), 0)
  T("store-build: it rebuilds both for the new base", moved.log.some((line) => line.startsWith("xcodebuild")) && moved.log.some((line) => line.includes("gradlew")))

  const broken = fakeSeams(worktree, { failing: "gradlew" })
  same("store-build: a failed Gradle build exits 1", run([...args, "--rebuild"], {}, broken), 1)
  T("store-build: it names the failed command", broken.errors.some((line) => line.includes("gradlew")), broken.errors.join("\n"))

  const podless = fakeSeams(worktree, { plist: "present", podsFail: true })
  same("store-build: a prebuild whose pod install failed exits 1", run([...args, "--rebuild", "--only", "app"], {}, podless), 1)
  T("store-build: it names pod install and starts no compile", podless.errors.some((line) => line.includes("pod install failed")) && !podless.log.some((line) => line.startsWith("xcodebuild")), podless.errors.join("\n"))

  same("store-build: a manifest without the attribute gets it", allowCleartextAndroid("<application a>"), `<application android:usesCleartextTraffic="true" a>`)
  same("store-build: a manifest with true stays as it is", allowCleartextAndroid(`<application android:usesCleartextTraffic="true">`), `<application android:usesCleartextTraffic="true">`)
}
