// The device adapters of the store capture: adb on the dedicated emulator and simctl on an iOS simulator.
// `exec` and `sleep` are the seams. An adapter has name, prepare, reset, open, screenshot, showAll and close.
import { existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs"
import { dirname, join } from "node:path"

export const APP_ID = "org.useorbit.app"

const attempt = (action) => {
  try {
    action()
  } catch {
    // Each caller runs an optional device step. The comment at the caller says why a failure of that step is safe to ignore.
  }
}

export const androidDevice = ({ adbPath, serial, apk, apiPort, exec, sleep }) => {
  const adb = (...args) => exec(adbPath, ["-s", serial, ...args])
  const shell = (command) => adb("shell", command)
  const demo = (command) => shell(`am broadcast -a com.android.systemui.demo -e command ${command}`)
  const statusBar = () => {
    shell("cmd uimode night yes")
    shell("settings put global sysui_demo_allowed 1")
    shell("settings put secure show_ime_with_hard_keyboard 0")
    // WHY: an image without the Google keyboard has nothing to disable.
    attempt(() => shell("ime disable com.google.android.inputmethod.latin/com.android.inputmethod.latin.LatinIME"))
    for (const command of ["enter", "clock -e hhmm 0941", "battery -e level 100 -e plugged false", "network -e wifi show -e level 4", "network -e mobile hide", "notifications -e visible false"]) demo(command)
  }
  const open = (url) => shell(`am start -W -a android.intent.action.VIEW -d '${url}' ${APP_ID}`)
  const tapText = (label) => {
    shell("uiautomator dump /sdcard/window_dump.xml")
    const escaped = label.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")
    const match = shell("cat /sdcard/window_dump.xml").match(new RegExp(`(?:text|content-desc)="${escaped}"[^>]*bounds="\\[(\\d+),(\\d+)\\]\\[(\\d+),(\\d+)\\]"`))
    if (!match) throw new Error(`no "${label}" in the Android UI dump`)
    const [left, top, right, bottom] = match.slice(1).map(Number)
    shell(`input tap ${Math.round((left + right) / 2)} ${Math.round((top + bottom) / 2)}`)
  }
  return {
    name: "android-phone",
    open,
    prepare: async () => {
      // WHY: the app is not installed on a fresh AVD, and uninstall then fails.
      attempt(() => adb("uninstall", APP_ID))
      adb("install", "-r", apk)
      adb("reverse", `tcp:${apiPort}`, `tcp:${apiPort}`)
      statusBar()
    },
    reset: async () => {
      shell(`pm clear ${APP_ID}`)
      shell(`pm grant ${APP_ID} android.permission.POST_NOTIFICATIONS`)
      shell(`am start -W -n ${APP_ID}/.MainActivity`)
      await sleep(4500)
      statusBar()
    },
    screenshot: async (file) => {
      // WHY: hide-ime fails when no keyboard is open.
      attempt(() => shell("cmd input_method hide-ime"))
      await sleep(500)
      writeFileSync(file, exec(adbPath, ["-s", serial, "exec-out", "screencap", "-p"], { encoding: "buffer" }))
    },
    showAll: async (account) => {
      open("orbit:///")
      await sleep(3500)
      tapText(account.allLabel)
      await sleep(3000)
    },
    // WHY: the emulator may have already stopped, and kill then fails.
    close: () => attempt(() => adb("emu", "kill")),
  }
}

// The simulator of each store screen size: the 6.9 inch iPhone and the 13 inch iPad.
const SIMULATORS = { iphone: /iPhone.*Pro Max/, ipad: /iPad Pro (13-inch|12\.9-inch)/ }
// An iPad app in a window shows window controls in the screenshot.
const FULL_SCREEN_APPS = [
  ["SBMedusaMultitaskingEnabled", "-bool", "false"],
  ["SBChamoisWindowingEnabled", "-bool", "false"],
  ["FlexibleWindowing", "-bool", "false"],
  ["SBAutomaticallyShowAndHideMenuBar", "-bool", "true"],
  ["SBBottomRightCornerGestureTouchTypes", "-int", "0"],
  ["SBBottomLeftCornerGestureTouchTypes", "-int", "0"],
]
const STATUS_BAR = "--time 9:41 --dataNetwork wifi --wifiMode active --wifiBars 3 --cellularMode active --cellularBars 4 --batteryState discharging --batteryLevel 100"

/** Stores the All view for each signed-in account in the AsyncStorage manifest of the app. simctl has no tap. */
const storeAllView = (file) => {
  const manifest = JSON.parse(readFileSync(file, "utf8"))
  const keys = Object.keys(manifest).filter((key) => key.startsWith("orbit-ui-store:") && key !== "orbit-ui-store:signed-out")
  if (!keys.length) throw new Error(`no stored view of an account in ${file}`)
  for (const key of keys) {
    const stored = JSON.parse(manifest[key])
    stored.state.activeView = "all"
    manifest[key] = JSON.stringify(stored)
  }
  writeFileSync(file, JSON.stringify(manifest))
}

/**
 * Stores the asked flag of the first use notification prompt in the AsyncStorage manifest of the app, so the system alert
 * "Would Like to Send You Notifications" never opens over a screen. simctl has no tap and no notification grant.
 */
const storeNotificationsAsked = (file) => {
  // WHY: a fresh install has no manifest until the app stores its first value.
  const manifest = existsSync(file) ? JSON.parse(readFileSync(file, "utf8")) : {}
  manifest["orbit:push-permission-asked"] = "1"
  mkdirSync(dirname(file), { recursive: true })
  writeFileSync(file, JSON.stringify(manifest))
}

export const iosDevice = ({ name, app, exec, sleep }) => {
  const developerDir = process.env.DEVELOPER_DIR || "/Applications/Xcode.app/Contents/Developer"
  const simctl = (...args) => exec("xcrun", ["simctl", ...args], { env: { ...process.env, DEVELOPER_DIR: developerDir } })
  const found = Object.values(JSON.parse(simctl("list", "devices", "available", "-j")).devices)
    .flat()
    .filter((device) => SIMULATORS[name].test(device.name))
  const udid = (found.find((device) => device.state === "Booted") ?? found[0])?.udid
  if (!udid) throw new Error(`no available simulator matches ${SIMULATORS[name]}`)
  const spawn = (...args) => simctl("spawn", udid, ...args)
  const manifestFile = () => join(simctl("get_app_container", udid, APP_ID, "data").trim(), "Library", "Application Support", APP_ID, "RCTAsyncLocalStorage_V1", "manifest.json")
  const launch = async () => {
    // WHY: the first launch after an install can fail while the simulator registers the app.
    for (let tries = 1; ; tries++) {
      try {
        return simctl("launch", udid, APP_ID)
      } catch (error) {
        if (tries === 4) throw error
        await sleep(2000)
      }
    }
  }
  return {
    name,
    open: (url) => simctl("openurl", udid, url),
    prepare: async () => {
      simctl("bootstatus", udid, "-b")
      simctl("ui", udid, "appearance", "dark")
      // WHY: a simulator keeps the text size that an earlier test set on it.
      simctl("ui", udid, "content_size", "large")
      simctl("status_bar", udid, "override", "--operatorName", "", ...STATUS_BAR.split(" "))
      if (name !== "ipad") return
      for (const [key, type, value] of FULL_SCREEN_APPS) spawn("defaults", "write", "com.apple.springboard", key, type, value)
      spawn("launchctl", "kickstart", "-k", "system/com.apple.SpringBoard")
      await sleep(7500)
    },
    reset: async () => {
      // WHY: the app is not installed on a fresh simulator, and uninstall then fails.
      attempt(() => simctl("uninstall", udid, APP_ID))
      // WHY: the sign-in of the last account is in the keychain, which an uninstall keeps.
      simctl("keychain", udid, "reset")
      simctl("install", udid, app)
      // Approves the orbit scheme, or each openurl stops at a system dialog.
      spawn("defaults", "write", "com.apple.launchservices.schemeapproval", "com.apple.CoreSimulator.CoreSimulatorBridge-->orbit", "-string", APP_ID)
      // WHY: without this restart the orbit scheme can stay unapproved. Then showAll fails, because the login link signed no account in.
      attempt(() => spawn("launchctl", "kickstart", "-k", "system/com.apple.lsd"))
      await sleep(2500)
      await launch()
      await sleep(3500)
      // The Today screen asks for the permission on its first focus after the sign-in, so the flag is stored before it.
      simctl("terminate", udid, APP_ID)
      await sleep(800)
      storeNotificationsAsked(manifestFile())
      await launch()
      await sleep(3500)
    },
    screenshot: async (file) => simctl("io", udid, "screenshot", file),
    showAll: async () => {
      simctl("terminate", udid, APP_ID)
      await sleep(800)
      storeAllView(manifestFile())
      await launch()
      await sleep(4500)
    },
    // WHY: a simulator that is already shut down rejects shutdown, and this cleanup must not hide the error of the capture.
    close: () => attempt(() => simctl("shutdown", udid)),
  }
}
