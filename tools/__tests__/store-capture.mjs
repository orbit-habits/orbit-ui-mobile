import { readFileSync, readdirSync, writeFileSync } from "node:fs"
import { join } from "node:path"

import * as devices from "../lib/store-capture-devices.mjs"
import { getDemoAccounts } from "../lib/store-demo-accounts.mjs"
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

const { chat, habits: seededHabits } = getDemoAccounts()[0]

// Each adapter that the device module exports, with its devices. Each device must sign in through run() below.
const ADAPTERS = { androidDevice: ["android-phone"], iosDevice: ["iphone", "ipad"] }
const SIMULATOR_DEVICES = { PHONE: "iphone", PAD: "ipad" }
const asked = () => JSON.parse(readFileSync(join(root, MANIFEST), "utf8"))["orbit:push-permission-asked"] === "1"
/** The devices of the sign-ins at which the app could still show the notification prompt. */
const promptable = (signIns) => signIns.filter(([, canPrompt]) => canPrompt).map(([device]) => device)

/**
 * The app of the fake devices: a link opens the chat over Today and only a new start of the app closes it. On iOS the
 * chat takes the keyboard and shows the end of its thread. `faults` holds a state that the adapter cannot leave.
 */
const fakeApp = (faults) => {
  const state = {}
  const start = () => Object.assign(state, { chat: false, all: false, keyboard: false, end: false, unread: 0, route: "login" })
  start()
  const parts = () => {
    const tab = { id: `segment-all-${state.all ? "selected" : "unselected"}-enabled`, label: "All", box: [376, 342, 670, 468] }
    const marker = { id: `capture-route-${state.route}`, box: [0, 0, 1, 1] }
    if (!state.chat) return [marker, tab]
    const y = state.end ? -1000 : 0
    const labels = [chat.userPrompt, ...[chat.walkIndex, chat.readIndex, chat.journalIndex].map((index) => seededHabits[index].title)]
    const [message, ...titles] = labels.map((label, i) => ({ label, box: [42, y + 363 + i * 200, 996, y + 500 + i * 200] }))
    // WHY: the body of each card of the app is a scroll view of its own, inside the scroll view of the thread.
    const card = { type: "ScrollArea", box: [42, y + 563, 996, y + 1100], children: titles }
    const thread = { type: "ScrollArea", box: [0, 289, 1080, 1982], children: [message, card] }
    return [marker, tab, { id: "shell-conversation", box: [0, 0, 1080, 2424], children: [thread] }]
  }
  const xml = ({ id = "", label = "", type, box: [left, top, right, bottom], children = [] }) => {
    const attributes = `resource-id="${id}" text="${label.replaceAll("'", "&apos;")}" class="${type ? "android.widget.ScrollView" : "android.view.View"}" bounds="[${left},${top}][${right},${bottom}]"`
    return children.length ? `<node ${attributes}>${children.map(xml).join("")}</node>` : `<node ${attributes} />`
  }
  const tree = ({ id, label, type, box: [left, top, right, bottom], children = [] }) => ({ AXUniqueId: id, AXLabel: label, type: type ?? "Group", frame: { x: left, y: top, width: right - left, height: bottom - top }, children: children.map(tree) })
  return {
    state,
    // WHY: a busy Mac draws a screen some reads after the command that opens it.
    xml: () => (state.unread-- > 0 ? "" : parts().map(xml).join("")),
    tree: () => JSON.stringify([{ box: [0, 0, 440, 956] }, ...parts(), { id: "UIKeyboardLayoutStar Preview", box: state.keyboard ? [0, 653, 440, 898] : [0, 956, 440, 1201] }].map(tree)),
    act: (line) => {
      const link = line.match(/orbit:\/\/\/([a-z/]*)/)?.[1]
      if (link !== undefined && link !== faults.stuckScreen) Object.assign(state, { route: ["", "login"].includes(link) ? "tabs-index" : link.replace("/", "-"), unread: faults.slow ?? 0 })
      if (/orbit:\/\/\/chat/.test(line)) Object.assign(state, { chat: true, keyboard: Boolean(faults.androidKeyboard) || line.startsWith("simctl"), end: line.startsWith("simctl"), unread: faults.slow ?? 0 })
      if (/pm clear|simctl uninstall/.test(line)) start()
      if (/am force-stop|simctl terminate/.test(line) && !faults.stuckChat) start()
      if (line.includes("am force-stop")) state.unread = faults.slow ?? 0
      if (line.startsWith("simctl terminate")) state.all = true
      if (line.includes("input tap") && !faults.stuckTab) state.all = true
      if (line.startsWith("swipe") && !faults.stuckThread) state.end = false
      if (line.startsWith("tap") && !faults.stuckKeyboard) state.keyboard = false
    },
  }
}

/** The devices, the database and the API as one recorder: `log` holds each command and SQL text in its order. */
const fakeSeams = (faults = {}, failing, onLine) => {
  const log = []
  const shots = []
  const signIns = []
  // WHY: Android can show the prompt until a known grant, so an adapter that uses an unknown method fails.
  let canPrompt = true
  const app = fakeApp(faults)
  let habits = 0
  const exec = (command, args) => {
    const line = args.join(" ")
    log.push(line)
    onLine?.(line)
    app.act(line)
    if (line.includes("screencap") || line.startsWith("simctl io")) shots.push({ ...app.state })
    if (failing && line.includes(failing)) throw new Error(`adb failed: ${line}`)
    if (line.includes("pm clear org.useorbit.app")) canPrompt = true
    if (line.endsWith("pm grant org.useorbit.app android.permission.POST_NOTIFICATIONS")) canPrompt = false
    if (/orbit:\/\/\/login/.test(line)) {
      const udid = line.match(/^simctl openurl (\S+)/)?.[1]
      signIns.push(udid ? [SIMULATOR_DEVICES[udid], !asked()] : ["android-phone", canPrompt])
    }
    if (line.includes("android-emulator.mjs")) return JSON.stringify({ serial: "emulator-5562", sdk: "/sdk" })
    if (line.includes("shell cat")) return app.xml()
    if (line.includes("dumpsys input_method")) return `mInputShown=${app.state.keyboard}`
    if (command === "axe" && line.startsWith("describe-ui")) return app.tree()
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
  return { log, errors, shots, signIns, exec, api, psql: (sql) => log.push(`sql ${sql}`), sleep: async () => {}, out: () => {}, err: (line) => errors.push(line) }
}

export const cases = async () => {
  const apk = stage("capture/app.apk", "apk")
  const raw = join(root, "capture", "raw")
  const args = ["--today", "2026-12-12", "--time-zone", "America/Sao_Paulo", "--locale", "en-US", "--raw", raw, "--apk", apk]

  const ok = fakeSeams()
  const at = (text) => ok.log.findIndex((line) => line.includes(text))
  same("store-capture: the run exits 0", await run(args, ENV, ok), 0)
  same("store-capture: the screens land under device and locale", readdirSync(join(raw, "android-phone", "en-US")).sort(), ["01-conversation.png", "02-today.png", "03-create.png", "04-calendar.png", "05-progress.png", "06-routine.png"])
  T("store-capture: the emulator of the store boots and the app reaches the API through adb reverse", at("--avd Orbit_Store_API_35 --port 5562") >= 0 && at("reverse tcp:5055 tcp:5055") >= 0)
  const login = at("orbit:///login?email=demo-en%40useorbit.org&code=111111")
  const banner = ok.log.findLastIndex((line) => line.includes(`SET "Text"`))
  const ended = at(`SET "EndedAtUtc" = NOW()`)
  T("store-capture: the banner is set after the sign-in and ends before the chat", login >= 0 && login < banner && banner < ended && ended < at("'orbit:///chat'"))
  T("store-capture: the calendar opens 3 days back", at("orbit:///calendar?date=2026-12-09") >= 0)
  T("store-capture: the All view is tapped at the middle of its bounds", at("shell input tap 523 405") >= 0)
  same("store-capture: the conversation is taken with no keyboard", [ok.shots[4].chat, ok.shots[4].keyboard], [true, false])
  same("store-capture: the All tab is taken with the chat closed", [ok.shots[5].chat, ok.shots[5].all], [false, true])
  T("store-capture: the emulator stops at the end", ok.log.at(-1).endsWith("emu kill"), ok.log.at(-1))

  for (const [name, faults, slug, reason] of [
    ["a chat that stays open", { stuckChat: true }, "06-routine", "the chat is open"],
    ["a tab that stays on Today", { stuckTab: true }, "06-routine", "the All tab is not selected"],
    ["an open keyboard", { androidKeyboard: true, stuckKeyboard: true }, "01-conversation", "the keyboard is open"],
    ["a calendar that does not open", { stuckScreen: "calendar" }, "04-calendar", "the screen calendar is not open"],
  ]) {
    const stale = fakeSeams(faults)
    same(`store-capture: ${name} exits 1`, await run(args, ENV, stale), 1)
    T(`store-capture: ${name} is named, its screen is not taken and the emulator stops`, stale.errors.some((line) => line.includes(`${slug}: ${reason}`)) && stale.shots.length === { "06-routine": 5, "01-conversation": 4, "04-calendar": 1 }[slug] && stale.log.at(-1).endsWith("emu kill"), stale.errors.join("\n"))
  }

  const dump = `<node class="android.widget.ScrollView" bounds="[0,0][9,9]"><node text="in" bounds="[0,0][9,5]" /></node><node text="after" bounds="[0,9][9,18]" />`
  const { nodes } = await devices.androidDevice({ exec: (command, list) => (list.at(-1).startsWith("cat") ? dump : "") }).read()
  same("store-capture: a node after a scroll view is in no scroll view", nodes.map((node) => Boolean(node.scroll)), [false, true, false])

  const slow = fakeSeams({ slow: 3 })
  same("store-capture: each screen that is drawn late is waited for", await run(args, ENV, slow), 0)

  const denied = fakeSeams({}, "pm grant")
  same("store-capture: a failed notification permission grant exits 1", await run(args, ENV, denied), 1)
  T("store-capture: it names the failed grant and still stops the emulator", denied.errors.some((line) => line.includes("pm grant")) && denied.log.at(-1).endsWith("emu kill"), denied.errors.join("\n"))

  const app = join(stage("capture/Orbit.app/Info.plist", "plist"), "..")
  const iosRaw = join(root, "capture", "ios-raw")
  const iosArgs = [...args.slice(0, -4), "--raw", iosRaw, "--app", app]
  const stored = stage(MANIFEST, manifest(true))
  // A fresh install holds the manifest of the first launch only.
  const freshInstall = (line) => {
    if (line.startsWith("simctl install")) writeFileSync(stored, manifest(true))
  }
  const ios = fakeSeams({}, undefined, freshInstall)
  const commands = (udid) => ios.log.filter((line) => line.includes(` ${udid}`))
  same("store-capture: the simulator run exits 0", await run(iosArgs, ENV, ios), 0)
  same("store-capture: each simulator takes the conversation at its start with no keyboard", [ios.shots[4], ios.shots[10]].map((shot) => [shot?.chat, shot?.keyboard, shot?.end]), [[true, false, false], [true, false, false]])
  for (const device of ["iphone", "ipad"]) same(`store-capture: the ${device} screens land under device and locale`, readdirSync(join(iosRaw, device, "en-US")).length, 6)
  const signIns = [...ok.signIns, ...ios.signIns]
  same("store-capture: each device of each adapter signs in once", signIns.map(([device]) => device), Object.values(ADAPTERS).flat())
  same("store-capture: no device can show the notification prompt when it signs in", promptable(signIns), [])
  same("store-capture: the sign-in check runs each adapter that the device module exports", Object.keys(devices).filter((name) => typeof devices[name] === "function").sort(), Object.keys(ADAPTERS).sort())
  const views = Object.values(JSON.parse(readFileSync(stored, "utf8"))).filter((value) => value.startsWith("{")).map((value) => JSON.parse(value).state.activeView)
  same("store-capture: the All view is stored for the account and not for the signed-out state", views, ["all", "today"])
  const step = (part) => commands("PHONE").findIndex((line) => line.includes(part))
  T("store-capture: the keychain is cleared between the uninstall and the install", step("simctl uninstall") >= 0 && step("simctl uninstall") < step("simctl keychain") && step("simctl keychain") < step("simctl install"), commands("PHONE").join("\n"))
  T("store-capture: each simulator is dark at the default text size", ["PHONE", "PAD"].every((udid) => commands(udid).includes(`simctl ui ${udid} content_size large`) && commands(udid).includes(`simctl ui ${udid} appearance dark`)))
  T("store-capture: only the iPad gets full screen apps, and a smaller iPhone is not used", commands("PAD").some((line) => line.includes("FlexibleWindowing")) && !commands("PHONE").some((line) => line.includes("FlexibleWindowing")) && commands("SMALL").length === 0)
  T("store-capture: each simulator shuts down after its capture", ["PHONE", "PAD"].every((udid) => commands(udid).at(-1) === `simctl shutdown ${udid}`))

  for (const [name, faults, reason] of [
    ["a keyboard that stays open on the simulator", { stuckKeyboard: true }, "the keyboard is open"],
    ["a thread that stays at its end", { stuckThread: true }, `"${chat.userPrompt}" is not in view`],
  ]) {
    const stale = fakeSeams(faults, undefined, freshInstall)
    same(`store-capture: ${name} exits 1`, await run(iosArgs, ENV, stale), 1)
    T(`store-capture: ${name} is named and the simulator shuts down`, stale.errors.some((line) => line.includes(`01-conversation: ${reason}`)) && stale.log.at(-1) === "simctl shutdown PHONE", stale.errors.join("\n"))
  }

  const onlyPad = fakeSeams({}, undefined, freshInstall)
  same("store-capture: --device ipad exits 0", await run([...iosArgs, "--device", "ipad"], ENV, onlyPad), 0)
  T("store-capture: --device ipad uses no iPhone", !onlyPad.log.some((line) => line.includes(" PHONE")) && onlyPad.log.some((line) => line.includes(" PAD")))
  same("store-capture: an unknown --device exits 2", await run([...iosArgs, "--device", "watch"], ENV, fakeSeams()), 2)

  let failures = 0
  const deaf = fakeSeams({}, undefined, (line) => {
    freshInstall(line)
    if (line.startsWith("describe-ui") && failures++ < 3) throw new Error("axe failed")
  })
  same("store-capture: a failed read of the screen is one more wait", await run(iosArgs, ENV, deaf), 0)

  const lost = fakeSeams({}, undefined, (line) => {
    freshInstall(line)
    if (/orbit:\/\/\/login/.test(line)) writeFileSync(stored, manifest(true))
  })
  await run(iosArgs, ENV, lost)
  same("store-capture: a simulator that loses the flag before its sign-in is reported", promptable(lost.signIns), ["iphone", "ipad"])

  stage(MANIFEST, manifest(false))
  const signedOut = fakeSeams()
  same("store-capture: a simulator without a signed-in account exits 1", await run(iosArgs, ENV, signedOut), 1)
  T("store-capture: it names the stored view and still shuts the simulator down", signedOut.errors.some((line) => line.includes("no stored view of an account")) && signedOut.log.at(-1) === "simctl shutdown PHONE", signedOut.errors.join("\n"))

  const truncated = manifest(true).slice(0, 40)
  const broken = stage(MANIFEST, truncated)
  same("store-capture: a manifest that does not parse exits 1", await run(iosArgs, ENV, fakeSeams()), 1)
  same("store-capture: it keeps the manifest that does not parse", readFileSync(broken, "utf8"), truncated)

  const refused = fakeSeams()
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
