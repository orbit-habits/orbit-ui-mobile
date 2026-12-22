// The device adapters of the store capture: adb on the dedicated emulator and simctl on an iOS simulator.
// `exec` and `sleep` are the seams. An adapter has name, prepare, reset, open, read, screenshot, showConversation,
// showAll and close. `read` returns { keyboard, nodes }: each node has id, label, its box and the box of its outermost scroll view.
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

const ENTITIES = { quot: '"', apos: "'", lt: "<", gt: ">", amp: "&" }
const decode = (value) => value.replace(/&(?:#(\d+)|(\w+));/g, (entity, code, name) => (code ? String.fromCodePoint(Number(code)) : (ENTITIES[name] ?? entity)))

/** The nodes of a uiautomator dump. */
const dumpNodes = (xml) => {
  const scrolls = [undefined]
  const nodes = []
  for (const [tag, closing, attributes] of xml.matchAll(/<(\/)?node\b([^>]*)>/g)) {
    if (closing) {
      scrolls.pop()
      continue
    }
    const at = (name) => decode(attributes.match(new RegExp(` ${name}="([^"]*)"`))?.[1] ?? "")
    const [left, top, right, bottom] = (at("bounds").match(/\d+/g) ?? []).map(Number)
    nodes.push({ id: at("resource-id"), label: at("text") || at("content-desc"), left, top, right, bottom, scroll: scrolls.at(-1) })
    // WHY: the body of each chat card is a scroll view too, and the thread is the one around all of them.
    if (!tag.endsWith("/>")) scrolls.push(scrolls.at(-1) ?? (at("class").endsWith("ScrollView") ? { left, top, right, bottom } : undefined))
  }
  return nodes
}

/** The nodes of the accessibility tree of `axe describe-ui`. */
const treeNodes = (json) => {
  const walk = (node, scroll) => {
    const { x, y, width, height } = node.frame
    const box = { left: x, top: y, right: x + width, bottom: y + height }
    const inner = scroll ?? (node.type === "ScrollArea" ? box : undefined)
    return [{ id: node.AXUniqueId ?? "", label: node.AXLabel ?? "", ...box, scroll }, ...(node.children ?? []).flatMap((child) => walk(child, inner))]
  }
  return JSON.parse(json).flatMap((node) => walk(node))
}

const center = ({ left, top, right, bottom }) => [Math.round((left + right) / 2), Math.round((top + bottom) / 2)]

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
  const read = async () => {
    // WHY: a dump that fails must not leave the file of an earlier screen.
    shell("rm -f /sdcard/window_dump.xml")
    shell("uiautomator dump /sdcard/window_dump.xml")
    const nodes = dumpNodes(shell("cat /sdcard/window_dump.xml"))
    return { keyboard: shell("dumpsys input_method").includes("mInputShown=true"), nodes }
  }
  // WHY: hide-ime fails when no keyboard is open.
  const hideKeyboard = async () => {
    attempt(() => shell("cmd input_method hide-ime"))
    await sleep(500)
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
    read,
    showConversation: hideKeyboard,
    screenshot: async (file) => {
      await hideKeyboard()
      writeFileSync(file, exec(adbPath, ["-s", serial, "exec-out", "screencap", "-p"], { encoding: "buffer" }))
    },
    showAll: async () => {
      // WHY: a link to Today leaves an open chat on top, and a new start of the app does not.
      shell(`am force-stop ${APP_ID}`)
      open("orbit:///")
      let tab
      for (let tries = 0; !tab && tries < 10; tries++) {
        await sleep(3000)
        tab = (await read()).nodes.find((node) => node.id.startsWith("segment-all-"))
      }
      if (!tab) throw new Error("no All tab in the Android UI dump")
      shell(`input tap ${center(tab).join(" ")}`)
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
  const env = { ...process.env, DEVELOPER_DIR: developerDir }
  const simctl = (...args) => exec("xcrun", ["simctl", ...args], { env })
  const found = Object.values(JSON.parse(simctl("list", "devices", "available", "-j")).devices)
    .flat()
    .filter((device) => SIMULATORS[name].test(device.name))
  const udid = (found.find((device) => device.state === "Booted") ?? found[0])?.udid
  if (!udid) throw new Error(`no available simulator matches ${SIMULATORS[name]}`)
  const spawn = (...args) => simctl("spawn", udid, ...args)
  // AXe (brew install cameroncooke/axe/axe) reads the screen and touches it, which simctl cannot do.
  const axe = (...args) => exec("axe", [...args, "--udid", udid], { env })
  const read = async () => {
    const nodes = treeNodes(axe("describe-ui"))
    // WHY: a simulator with a hardware keyboard keeps the nodes of the screen keyboard below the screen.
    return { keyboard: nodes.some((node) => node.id.startsWith("UIKeyboard") && node.top < nodes[0].bottom), nodes }
  }
  const manifestFile = () => join(simctl("get_app_container", udid, APP_ID, "data").trim(), "Library", "Application Support", APP_ID, "RCTAsyncLocalStorage_V1", "manifest.json")
  const launch = async () => {
    // WHY: the first launch after an install can fail while the simulator registers the app.
    for (let tries = 1; ; tries++) {
      try {
        return simctl("launch", udid, APP_ID)
      } catch (error) {
        if (tries === 30) throw error
        await sleep(4000)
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
    read,
    screenshot: async (file) => simctl("io", udid, "screenshot", file),
    // The composer takes the focus, and the keyboard then moves the thread to its end. So scroll up to the message
    // of the person, then tap it: a tap on a part that takes no touch closes the keyboard.
    showConversation: async (prompt) => {
      const message = async () => (await read()).nodes.find((node) => node.scroll && node.label === prompt)
      let found = await message()
      for (let swipes = 0; swipes < 3 && found && found.top <= found.scroll.top; swipes++) {
        const [x] = center(found.scroll)
        axe("swipe", "--start-x", String(x), "--start-y", String(Math.round(found.scroll.top) + 40), "--end-x", String(x), "--end-y", String(Math.round(found.scroll.bottom) - 20), "--duration", "0.5")
        await sleep(1500)
        found = await message()
      }
      if (!found || !(await read()).keyboard) return
      const [x, y] = center(found)
      axe("tap", "-x", String(x), "-y", String(y))
      await sleep(1500)
    },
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
