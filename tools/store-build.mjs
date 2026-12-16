#!/usr/bin/env node
// The production builds of the store capture: a detached worktree of origin/main, then the iOS simulator app and the Android APK in capture mode.
import { execFileSync } from "node:child_process"
import { existsSync, mkdirSync, readFileSync, rmSync, writeFileSync } from "node:fs"
import { homedir, tmpdir } from "node:os"
import { join, resolve } from "node:path"
import { pathToFileURL } from "node:url"

const DEFAULT_WORKTREE = join(homedir(), ".ecliptic-build", "wt", "orbit-store-ui-capture")
const DEFAULT_API = "http://127.0.0.1:5055"
const DEVELOPER_DIR = "/Applications/Xcode.app/Contents/Developer"
const PLIST_BUDDY = "/usr/libexec/PlistBuddy"

const USAGE = `usage: store-build.mjs [--repo <dir>] [--worktree <dir>] [--ref <ref>] [--api <url>] [--only <apk|app>] [--rebuild]

  Checks out --ref (default origin/main) in a detached worktree and builds the production Orbit variant (org.useorbit.app)
  with EXPO_PUBLIC_CAPTURE_MODE=true and EXPO_PUBLIC_API_BASE=--api: the simulator Orbit.app (Release) and the arm64-v8a APK.
  The input of tools/store-capture.mjs is --apk and --app. The last stdout line is JSON: { sha, apk, app }.

  --repo <dir>      repository with the origin remote (default: the checkout of this script)
  --worktree <dir>  detached worktree (default: ${DEFAULT_WORKTREE})
  --ref <ref>       commit to build (default: origin/main)
  --api <url>       API base of both builds (default: ${DEFAULT_API})
  --only <apk|app>  build one of the two (default: both)
  --rebuild         build again when the cached build has the same apps/mobile and packages/shared trees
  --help, -h        print this usage and exit 0

exit codes: 0 built, 1 a command failed, 2 usage error`

export const parseArgs = (argv, env = {}) => {
  const options = { repo: resolve(import.meta.dirname, ".."), worktree: DEFAULT_WORKTREE, ref: "origin/main", api: DEFAULT_API, only: null, rebuild: false, sdk: env.ANDROID_HOME || env.ANDROID_SDK_ROOT || join(homedir(), "Library", "Android", "sdk") }
  const values = { "--repo": "repo", "--worktree": "worktree", "--ref": "ref", "--api": "api", "--only": "only" }
  for (let i = 0; i < argv.length; i++) {
    const key = values[argv[i]]
    if (argv[i] === "--rebuild") options.rebuild = true
    else if (!key) return { error: `unknown option ${argv[i]}` }
    else if (argv[i + 1] === undefined) return { error: `${argv[i]} needs a value` }
    else options[key] = key === "repo" || key === "worktree" ? resolve(argv[++i]) : argv[++i]
  }
  if (options.only !== null && options.only !== "apk" && options.only !== "app") return { error: "--only is apk or app" }
  try {
    new URL(options.api)
  } catch {
    return { error: `--api is not a URL: ${options.api}` }
  }
  return { options }
}

const readPlist = (exec, file, key) => {
  try {
    return exec(PLIST_BUDDY, ["-c", `Print ${key}`, file]).trim()
  } catch {
    return null
  }
}

/** Allows the cleartext API of the capture in Info.plist: App Transport Security would refuse http to 127.0.0.1. */
const allowCleartextIos = (exec, plist) => {
  exec(PLIST_BUDDY, ["-c", "Set :NSAppTransportSecurity:NSAllowsArbitraryLoads true", plist])
  const verb = readPlist(exec, plist, ":NSAppTransportSecurity:NSAllowsLocalNetworking") === null ? "Add" : "Set"
  exec(PLIST_BUDDY, ["-c", `${verb} :NSAppTransportSecurity:NSAllowsLocalNetworking${verb === "Add" ? " bool" : ""} true`, plist])
}

/** Allows the cleartext API of the capture in the Android manifest. */
export const allowCleartextAndroid = (xml) => {
  if (xml.includes('android:usesCleartextTraffic="false"')) return xml.replace('android:usesCleartextTraffic="false"', 'android:usesCleartextTraffic="true"')
  return xml.includes("android:usesCleartextTraffic=") ? xml : xml.replace("<application", '<application android:usesCleartextTraffic="true"')
}

/** The simulator that the Release build names as its destination. A shut down simulator is enough. */
const iphoneUdid = (exec) => {
  const list = JSON.parse(exec("xcrun", ["simctl", "list", "devices", "available", "-j"], { env: { ...process.env, DEVELOPER_DIR } }))
  const found = Object.values(list.devices).flat().filter((device) => /iPhone.*Pro Max/.test(device.name))
  const udid = (found.find((device) => device.state === "Booted") ?? found[0])?.udid
  if (!udid) throw new Error("no available simulator matches /iPhone.*Pro Max/")
  return udid
}

/** Builds with the seams injected. Returns { sha, apk, app }, and apk or app is null for the build that `only` leaves out. */
export const build = (options, { exec, log = () => {}, cxxDir = join(tmpdir(), "orbit-store-cxx") }) => {
  exec("git", ["-C", options.repo, "fetch", "-q", "origin"])
  const sha = exec("git", ["-C", options.repo, "rev-parse", options.ref]).trim()
  const { worktree } = options
  mkdirSync(join(worktree, ".."), { recursive: true })
  if (existsSync(join(worktree, ".git"))) {
    exec("git", ["-C", worktree, "reset", "--hard"])
    exec("git", ["-C", worktree, "checkout", "-f", "--detach", sha])
  } else {
    rmSync(worktree, { recursive: true, force: true })
    exec("git", ["-C", options.repo, "worktree", "prune"])
    exec("git", ["-C", options.repo, "worktree", "add", "--detach", worktree, sha])
  }
  const tree = (path) => exec("git", ["-C", worktree, "rev-parse", `HEAD:${path}`]).trim()
  const key = [tree("apps/mobile"), tree("packages/shared"), tree("package-lock.json"), tree("patches"), options.api].join(":")
  const mobile = join(worktree, "apps", "mobile")
  const app = join(worktree, ".ios-derived", "Build", "Products", "Release-iphonesimulator", "Orbit.app")
  const apk = join(mobile, "android", "app", "build", "outputs", "apk", "release", "app-release.apk")
  const wanted = { app: options.only !== "apk", apk: options.only !== "app" }
  const stamp = join(worktree, ".capture-build-key")
  const stamped = existsSync(stamp) ? readFileSync(stamp, "utf8").trim().split("\n") : []
  const fresh = (name, file) => !wanted[name] || (!options.rebuild && stamped.includes(`${name} ${key}`) && existsSync(file))
  const reuse = fresh("app", app) && fresh("apk", apk)
  const result = { sha, apk: wanted.apk ? apk : null, app: wanted.app ? app : null }
  if (reuse) {
    log(`store-build: reusing the cached build of ${sha.slice(0, 10)}`)
    return result
  }
  // WHY: the worktree persists, so the node_modules of an earlier run lack the lockfile and the patches of this commit.
  log("store-build: npm ci")
  exec("npm", ["ci", "--prefer-offline", "--no-audit", "--no-fund"], { cwd: worktree, stdio: "inherit" })
  const env = {
    ...process.env,
    LANG: "en_US.UTF-8",
    LC_ALL: "en_US.UTF-8",
    NODE_ENV: "production",
    ANDROID_HOME: options.sdk,
    ANDROID_SDK_ROOT: options.sdk,
    DEVELOPER_DIR,
    ORBIT_APP_VARIANT: "production",
    ORBIT_APP_VERSION: "1.99.0",
    EXPO_PUBLIC_CAPTURE_MODE: "true",
    EXPO_PUBLIC_API_BASE: options.api,
    EXPO_PUBLIC_TURNSTILE_SITE_KEY: "",
    EXPO_NO_TELEMETRY: "1",
    EXPO_NO_METRO_WORKSPACE_ROOT: "1",
    SENTRY_DISABLE_AUTO_UPLOAD: "true",
    CI: "1",
  }
  const step = (message, command, args, cwd = mobile) => {
    log(`store-build: ${message}`)
    exec(command, args, { cwd, env, stdio: "inherit" })
  }
  if (wanted.app) {
    step("expo prebuild ios", "npx", ["expo", "prebuild", "--platform", "ios", "--clean"])
    // WHY: expo prebuild exits 0 when its pod install fails, and only pod install writes the workspace.
    const workspace = join(mobile, "ios", "Orbit.xcworkspace")
    if (!existsSync(workspace)) throw new Error(`expo prebuild left no ${workspace}: pod install failed`)
    allowCleartextIos(exec, join(mobile, "ios", "Orbit", "Info.plist"))
    step("xcodebuild Release for the simulator", "xcodebuild", [
      "-workspace", workspace, "-scheme", "Orbit", "-configuration", "Release", "-sdk", "iphonesimulator",
      "-destination", `platform=iOS Simulator,id=${iphoneUdid(exec)}`, "-derivedDataPath", join(worktree, ".ios-derived"),
      "ONLY_ACTIVE_ARCH=YES", "CODE_SIGNING_ALLOWED=YES", "CODE_SIGN_IDENTITY=-", "-quiet", "build",
    ])
  }
  if (wanted.apk) {
    step("expo prebuild android", "npx", ["expo", "prebuild", "--platform", "android", "--clean", "--no-install"])
    const manifest = join(mobile, "android", "app", "src", "main", "AndroidManifest.xml")
    writeFileSync(manifest, allowCleartextAndroid(readFileSync(manifest, "utf8")))
    rmSync(join(mobile, "android", "build", "generated", "autolinking"), { recursive: true, force: true })
    step("gradle assembleRelease arm64-v8a", "./gradlew", ["assembleRelease", `-Porbit.cmakeBuildStagingDirectory=${cxxDir}`, "-PreactNativeArchitectures=arm64-v8a", "--quiet"], join(mobile, "android"))
  }
  // WHY: each platform has its own line, so a build of one never vouches for the other.
  const built = Object.keys(wanted).filter((name) => wanted[name]).map((name) => `${name} ${key}`)
  writeFileSync(stamp, [...stamped.filter((line) => !built.some((b) => b.split(" ")[0] === line.split(" ")[0])), ...built].join("\n"))
  return result
}

const runCommand = (command, args, options = {}) => {
  const out = execFileSync(command, args, { encoding: "utf8", maxBuffer: 32 * 1024 * 1024, ...options })
  return out ?? ""
}

/** The command with its seams injected. Returns the exit code. */
export const run = (argv, env, { exec = runCommand, out = console.log, err = console.error } = {}) => {
  if (argv.includes("--help") || argv.includes("-h")) {
    out(USAGE)
    return 0
  }
  const parsed = parseArgs(argv, env)
  if (parsed.error) {
    err(`store-build: ${parsed.error}`)
    return 2
  }
  try {
    out(JSON.stringify(build(parsed.options, { exec, log: err })))
    return 0
  } catch (error) {
    err(`store-build: ${error.message}`)
    return 1
  }
}

if (process.argv[1] && import.meta.url === pathToFileURL(resolve(process.argv[1])).href) process.exit(run(process.argv.slice(2), process.env))
