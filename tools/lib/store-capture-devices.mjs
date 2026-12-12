// The device adapter of the store capture: adb on the dedicated emulator. `exec` and `sleep` are the seams.
// An adapter has prepare, reset, open, screenshot, showAll and close.
import { writeFileSync } from "node:fs"

export const APP_ID = "org.useorbit.app"

const attempt = (action) => {
  try {
    action()
  } catch {}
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
