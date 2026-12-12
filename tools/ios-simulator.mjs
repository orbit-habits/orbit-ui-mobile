#!/usr/bin/env node

import { spawnSync } from "node:child_process"
import { closeSync, existsSync, mkdirSync, openSync, rmSync } from "node:fs"
import { dirname, join, resolve } from "node:path"
import { fileURLToPath } from "node:url"
import { setTimeout } from "node:timers/promises"

import { repositorySlug } from "./lib/github-auth.mjs"

const USAGE = `usage: node tools/ios-simulator.mjs [--device <udid>] [--app-version <x.y.z>]

  Prebuild, compile, install and open Orbit Staging on an installed iPhone simulator.
  Uses a Release build with bundled JavaScript and local ad hoc signing, without a development server.
  Retains Keychain entitlements without an Apple account or provisioning profile.
  Prefers a booted iPhone, otherwise the first available iPhone from simctl.
  Stamps the newest staging Android release version from GitHub Deployments.
  Refuses an unavailable or invalid version; never uses the checkout version implicitly.
  Exports the public build variables of the iOS Release workflow's staging variant.
  Each comes from the caller environment, else the ios-staging GitHub environment,
  else the repository; only GitHub variables are read, never a secret.
  Reports each variable name and its source on stderr, never a value.
  Refuses to build without EXPO_PUBLIC_TURNSTILE_SITE_KEY, which staging sign-in needs.

  --device <udid>  select an available iPhone by its simulator identifier
  --app-version <x.y.z>  override the release version without a GitHub lookup
  --help, -h       print usage and exit 0

  Requires macOS, Xcode with first-launch setup complete, an iOS runtime with an
  iPhone simulator, CocoaPods on PATH, and npm ci dependencies in this checkout.
  Requires authenticated gh access to release deployments unless --app-version is set.
  Requires gh access to repository variables unless the caller exports every build variable.
  DEVELOPER_DIR selects Xcode; defaults to the standard Xcode application.
  Logs and DerivedData stay in apps/mobile/.artifacts/ios-simulator (ignored).
  Prints the device, installed bundle identifier, version, PID and liveness as JSON.
  Replaces generated apps/mobile/ios; preserves installed app storage on repeat runs.
  stdin: unused
  exit codes: 0 launched and alive after five seconds, 1 operation failed,
              2 invalid arguments, 3 missing prerequisites, requested device or
              EXPO_PUBLIC_TURNSTILE_SITE_KEY`

let requestedDevice
let requestedAppVersion
const isAppVersion = (value) => typeof value === "string" && /^\d+\.\d+\.\d+$/.test(value) && value === value.trim()
for (let index = 2; index < process.argv.length; index++) {
  const argument = process.argv[index]
  if (argument === "--help" || argument === "-h") {
    process.stdout.write(`${USAGE}\n`)
    process.exit(0)
  }
  if (argument === "--app-version" && requestedAppVersion === undefined) {
    requestedAppVersion = process.argv[++index]
    if (!isAppVersion(requestedAppVersion)) {
      process.stderr.write("ios-simulator: --app-version requires x.y.z\n")
      process.exit(2)
    }
    continue
  }
  if (argument !== "--device" || requestedDevice) {
    process.stderr.write(`ios-simulator: unknown or repeated option: ${argument}\n`)
    process.exit(2)
  }
  requestedDevice = process.argv[++index]
  if (!requestedDevice || !/^[A-Fa-f0-9-]{36}$/.test(requestedDevice)) {
    process.stderr.write("ios-simulator: --device requires a simulator UUID\n")
    process.exit(2)
  }
}

const repository = resolve(dirname(fileURLToPath(import.meta.url)), "..")
const mobile = join(repository, "apps", "mobile")
const artifacts = join(mobile, ".artifacts", "ios-simulator")
const developerDirectory = process.env.DEVELOPER_DIR || join("/Applications", "Xcode.app", "Contents", "Developer")
const simulatorApplication = join(developerDirectory, "..", "Applications", "DeviceHub.app")
const expo = join(repository, "node_modules", "expo", "bin", "cli")
const workspace = join(mobile, "ios", "OrbitStaging.xcworkspace")
const bundleIdentifier = "org.useorbit.app.staging"
const environment = {
  ...process.env,
  DEVELOPER_DIR: developerDirectory,
  // CocoaPods stops with Encoding::CompatibilityError when the caller sets no UTF-8 locale.
  LANG: "en_US.UTF-8",
  LC_ALL: "en_US.UTF-8",
  ORBIT_APP_VARIANT: "staging",
  EXPO_PUBLIC_SENTRY_ENVIRONMENT: "staging",
  EXPO_PUBLIC_API_BASE: "https://api-staging.useorbit.org",
  EXPO_NO_TELEMETRY: "1",
  EXPO_NO_METRO_WORKSPACE_ROOT: "1",
  SENTRY_DISABLE_AUTO_UPLOAD: "true",
  CI: "1",
}

const githubRepository = repositorySlug(repository)
const githubEnvironment = "ios-staging"
const requiredBuildVariable = "EXPO_PUBLIC_TURNSTILE_SITE_KEY"
const publicBuildVariables = [
  [requiredBuildVariable, requiredBuildVariable],
  ["EXPO_PUBLIC_APP_STORE_MONTHLY_PRODUCT_ID", "EXPO_PUBLIC_APP_STORE_MONTHLY_PRODUCT_ID"],
  ["EXPO_PUBLIC_APP_STORE_YEARLY_PRODUCT_ID", "EXPO_PUBLIC_APP_STORE_YEARLY_PRODUCT_ID"],
  ["EXPO_PUBLIC_APPLE_CLIENT_ID", "EXPO_PUBLIC_APPLE_CLIENT_ID"],
  ["EXPO_PUBLIC_GOOGLE_CLIENT_ID", "EXPO_PUBLIC_GOOGLE_CLIENT_ID"],
  ["EXPO_PUBLIC_SENTRY_DSN", "EXPO_PUBLIC_SENTRY_DSN"],
  ["EXPO_PUBLIC_POSTHOG_KEY", "STAGING_EXPO_PUBLIC_POSTHOG_KEY"],
  ["ORBIT_IOS_APP_STORE_ID", "ORBIT_IOS_APP_STORE_ID"],
]

function fail(message, code = 1) {
  throw Object.assign(new Error(message), { exitCode: code })
}

let logDescriptor
function run(command, argumentsList, timeout = 60000) {
  const result = spawnSync(command, argumentsList, {
    cwd: mobile,
    env: environment,
    encoding: "utf8",
    timeout,
    maxBuffer: 32 * 1024 * 1024,
    stdio: logDescriptor === undefined ? ["ignore", "pipe", "pipe"] : ["ignore", "pipe", logDescriptor],
  })
  if (result.error || result.status !== 0) {
    fail(`${command} ${argumentsList.join(" ")} failed (${result.status ?? result.error?.message}). See ${artifacts}. ${result.stderr ?? ""}`)
  }
  return result.stdout.trim()
}

function resolveAppVersion() {
  if (requestedAppVersion !== undefined) return requestedAppVersion
  try {
    const path = `repos/${githubRepository}/deployments?task=android-release&environment=staging&per_page=1`
    const deployments = JSON.parse(run("gh", ["api", path]))
    if (!Array.isArray(deployments) || deployments.length === 0) fail("No staging Android deployment record")
    const payload = deployments[0]?.payload
    if (payload?.track !== "internal" || payload?.api_base !== environment.EXPO_PUBLIC_API_BASE) {
      fail("The newest staging Android deployment does not match the internal track and staging API")
    }
    if (!isAppVersion(payload.app_version)) fail("The staging Android deployment has an invalid payload.app_version; expected x.y.z")
    return payload.app_version
  } catch (error) {
    fail(`Cannot resolve the simulator app version: ${error.message}. Use --app-version <x.y.z> to supply it explicitly.`)
  }
}

function readGitHubVariables(scope, label) {
  const scopeArguments = scope === undefined ? [] : ["--env", scope]
  let listing
  try {
    listing = run("gh", ["variable", "list", "--repo", githubRepository, ...scopeArguments, "--json", "name,value"])
  } catch (error) {
    process.stderr.write(`ios-simulator: cannot read the ${label} variables: ${error.message}\n`)
    return new Map()
  }
  let entries
  try { entries = JSON.parse(listing) } catch { entries = undefined }
  if (!Array.isArray(entries)) {
    process.stderr.write(`ios-simulator: cannot read the ${label} variables: gh returned an unexpected response\n`)
    return new Map()
  }
  return new Map(entries
    .filter((entry) => typeof entry?.name === "string" && typeof entry.value === "string" && entry.value.trim() !== "")
    .map((entry) => [entry.name, entry.value]))
}

function resolveBuildVariables() {
  const callerValue = (name) => process.env[name]?.trim() ? process.env[name] : undefined
  const needsGitHub = publicBuildVariables.some(([name]) => callerValue(name) === undefined)
  const scopes = needsGitHub
    ? [[`${githubEnvironment} environment`, readGitHubVariables(githubEnvironment, `${githubEnvironment} environment`)],
       ["repository", readGitHubVariables(undefined, "repository")]]
    : []
  for (const [name, githubName] of publicBuildVariables) {
    const sourceSuffix = githubName === name ? "" : ` ${githubName}`
    if (callerValue(name) !== undefined) {
      process.stderr.write(`ios-simulator: build variable ${name}: caller environment\n`)
      continue
    }
    const scope = scopes.find(([, values]) => values.has(githubName))
    if (scope === undefined) {
      process.stderr.write(`ios-simulator: build variable ${name}: missing from the caller environment, ` +
        `the ${githubEnvironment} environment and the repository${sourceSuffix ? ` (GitHub name${sourceSuffix})` : ""}\n`)
      continue
    }
    environment[name] = scope[1].get(githubName)
    process.stderr.write(`ios-simulator: build variable ${name}: ${scope[0]}${sourceSuffix}\n`)
  }
  if (!environment[requiredBuildVariable]?.trim()) {
    fail(`${requiredBuildVariable} is missing. Staging enforces Turnstile, so a build without it cannot sign in. ` +
      `Set it in the ${githubEnvironment} GitHub environment or export it before the build.`, 3)
  }
}

function compile(device) {
  for (const [name, command, argumentsList] of [
    ["prebuild", process.execPath, [expo, "prebuild", "--platform", "ios"]],
    ["build", "xcodebuild", [
      "-workspace", "ios/OrbitStaging.xcworkspace", "-scheme", "OrbitStaging",
      "-configuration", "Release", "-sdk", "iphonesimulator",
      "-destination", `platform=iOS Simulator,id=${device.udid}`, "-jobs", "2",
      "-derivedDataPath", join(artifacts, "DerivedData"), "ONLY_ACTIVE_ARCH=YES",
      "CODE_SIGNING_ALLOWED=YES", "CODE_SIGN_IDENTITY=-", "build",
    ]],
  ]) {
    const logPath = join(artifacts, `${name}.log`)
    process.stderr.write(`ios-simulator: ${name}; log: ${logPath}\n`)
    // expo prebuild runs pod install only when it copies a missing ios directory, so replace the generated directory.
    if (name === "prebuild") rmSync(join(mobile, "ios"), { recursive: true, force: true })
    const descriptor = openSync(logPath, "w")
    try {
      const result = spawnSync(command, argumentsList, {
        cwd: mobile, env: environment, stdio: ["ignore", descriptor, descriptor], timeout: 45 * 60 * 1000,
      })
      if (result.error || result.status !== 0) fail(`${name} failed (${result.status ?? result.error?.message}); see ${logPath}`)
      if (name === "prebuild" && !existsSync(workspace)) fail(`prebuild left no ${workspace}; the pod install probably failed, see ${logPath}`)
    } finally {
      closeSync(descriptor)
    }
  }
}

function selectDevice() {
  const listing = JSON.parse(run("xcrun", ["simctl", "list", "devices", "-j"]))
  const phones = Object.values(listing.devices).flat().filter((device) =>
    device.isAvailable === true && device.deviceTypeIdentifier.startsWith("com.apple.CoreSimulator.SimDeviceType.iPhone-"))
  const selected = requestedDevice
    ? phones.find((device) => device.udid.toLowerCase() === requestedDevice.toLowerCase())
    : phones.find((device) => device.state === "Booted") ?? phones[0]
  if (!selected) fail("No matching available iPhone simulator. Install an iOS runtime and create an iPhone in Xcode Devices and Simulators.", 3)
  return selected
}

const started = Date.now()
let lockHeld = false
const lock = join(artifacts, "running")
try {
  if (process.platform !== "darwin" || !existsSync(join(developerDirectory, "usr", "bin", "xcodebuild")) || !existsSync(simulatorApplication) || !existsSync(expo)) {
    fail("Requires macOS, full Xcode with Device Hub and npm ci dependencies. See --help.", 3)
  }
  const version = resolveAppVersion()
  environment.ORBIT_APP_VERSION = version
  process.stderr.write(`ios-simulator: app version ${version}\n`)
  resolveBuildVariables()
  run("xcodebuild", ["-checkFirstLaunchStatus"])
  run("pod", ["--version"])
  mkdirSync(artifacts, { recursive: true })
  try { mkdirSync(lock) } catch (error) {
    if (error.code === "EEXIST") fail(`Another build owns ${lock}. Remove this directory only after confirming that build has stopped.`)
    throw error
  }
  lockHeld = true
  logDescriptor = openSync(join(artifacts, "simulator.log"), "w")
  const device = selectDevice()
  process.stderr.write(`ios-simulator: booting ${device.name} (${device.udid})\n`)
  run("xcrun", ["simctl", "bootstatus", device.udid, "-b"], 5 * 60 * 1000)
  compile(device)
  const app = join(artifacts, "DerivedData", "Build", "Products", "Release-iphonesimulator", "OrbitStaging.app")
  const readProperty = (path, key) => run("/usr/libexec/PlistBuddy", ["-c", `Print :${key}`, join(path, "Info.plist")])
  if (readProperty(app, "CFBundleIdentifier") !== bundleIdentifier) fail("Build has an unexpected bundle identifier")
  if (readProperty(app, "CFBundleShortVersionString") !== version) fail("Build app version does not match the requested release version")
  run("xcrun", ["simctl", "install", device.udid, app])
  const installed = run("xcrun", ["simctl", "get_app_container", device.udid, bundleIdentifier, "app"])
  const installedIdentifier = readProperty(installed, "CFBundleIdentifier")
  const installedVersion = readProperty(installed, "CFBundleShortVersionString")
  const buildNumber = readProperty(installed, "CFBundleVersion")
  if (installedIdentifier !== bundleIdentifier) fail("Installed app has an unexpected bundle identifier")
  if (installedVersion !== version) fail("Installed app version does not match the requested release version")
  run("open", ["-a", simulatorApplication])
  const launch = run("xcrun", ["simctl", "launch", "--terminate-running-process", device.udid, bundleIdentifier])
  const matched = launch.match(/^org\.useorbit\.app\.staging: ([1-9]\d*)$/)
  if (!matched) fail(`Cannot verify launch PID: ${launch}`)
  const pid = Number(matched[1])
  await setTimeout(5000)
  try { process.kill(pid, 0) } catch { fail(`Orbit Staging exited within five seconds of launch (PID ${pid})`) }
  process.stdout.write(`${JSON.stringify({ simulator: device.name, udid: device.udid, bundleIdentifier: installedIdentifier, version, buildNumber, pid, alive: true, elapsedSeconds: (Date.now() - started) / 1000, app, logs: artifacts }, null, 2)}\n`)
} catch (error) {
  process.stderr.write(`ios-simulator: ${error.message}\n`)
  process.exitCode = error.exitCode ?? 1
} finally {
  if (logDescriptor !== undefined) closeSync(logDescriptor)
  if (lockHeld) rmSync(lock, { recursive: true })
}
