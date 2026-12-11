import { readFileSync } from 'node:fs'

export class NativeTreePendingError extends Error {}

// Each level of the runtime ancestry lists the classes that real captures show; every level matches framework, class and role exactly.
const { levels: runtimeAncestry } = JSON.parse(readFileSync(new URL('./uia-runtime-ancestry.json', import.meta.url), 'utf8'))

function parentOf(node, byId) {
  const cut = node.id.lastIndexOf('/')
  return cut < 0 ? undefined : byId.get(node.id.slice(0, cut))
}

function isWebViewRuntimeRoot(node, byId) {
  let ancestor = node
  return runtimeAncestry.every(({ framework, classes, role }) => {
    if (ancestor?.FrameworkId !== framework || !classes.includes(ancestor.ClassName) || ancestor.role !== role) return false
    ancestor = parentOf(ancestor, byId)
    return true
  })
}

// Name each ancestor of an invalid control, so the next transient state shows in the log at once.
function ancestryOf(node, byId) {
  const ancestry = []
  for (let ancestor = parentOf(node, byId); ancestor; ancestor = parentOf(ancestor, byId)) {
    ancestry.push({ id: ancestor.id, FrameworkId: ancestor.FrameworkId, ClassName: ancestor.ClassName, role: ancestor.role })
  }
  return ancestry
}

export function assertAccessibleTree(tree, platform) {
  if (tree.denied) {
    if (platform !== 'darwin' || !tree.error) throw new Error('Only an explicit macOS accessibility denial may be skipped')
    return { skipped: tree.error }
  }
  if (tree.error) throw new Error(`Native accessibility capture failed: ${tree.error}; ${JSON.stringify(tree.failure)}`)
  const webRoles = platform === 'darwin' ? ['AXWebArea'] : ['Document']
  const documents = tree.nodes.filter((node) => webRoles.includes(node.role))
  if (!documents.length) throw new NativeTreePendingError('Native tree contains no web content')
  const byId = new Map(tree.nodes.map((node) => [node.id, node]))
  // UIA raw-only nodes are absent from both assistive views: https://learn.microsoft.com/en-us/windows/win32/winauto/uiauto-treeoverview
  // IsOffscreen identifies controls scrolled or collapsed out of view: https://learn.microsoft.com/en-us/dotnet/api/system.windows.automation.automationelement.automationelementinformation.isoffscreen
  // WebView2's automation provider is read-only; exclude only its native runtime root (#1560): https://learn.microsoft.com/en-us/microsoft-edge/webview2/reference/win32/icorewebview2compositioncontroller2
  const controls = tree.nodes.filter((node) => node.interactive && !(platform === 'win32' &&
    (node.IsOffscreen === true || node.IsControlElement === false && node.IsContentElement === false || isWebViewRuntimeRoot(node, byId))))
  if (!controls.length) throw new NativeTreePendingError('Native tree contains no interactive controls')
  const invalid = controls.filter((node) => !node.name?.trim() || !node.role || ['Custom', 'AXUnknown'].includes(node.role))
  if (invalid.length) {
    const ancestry = invalid.map((node) => ({ id: node.id, ancestry: ancestryOf(node, byId) }))
    throw new Error(`Interactive controls require role and name: ${JSON.stringify(invalid)}; ancestry of each: ${JSON.stringify(ancestry)}`)
  }
  if (!controls.some((node) => documents.some((document) => node.id.startsWith(`${document.id}/`)))) {
    throw new NativeTreePendingError('Native web content contains no interactive controls')
  }
  return { controls: controls.length }
}

export function assertPaletteFocus(previous, current, tree) {
  if (!previous.inputFocused || !current.inputFocused || current.results.length < 2) throw new Error('Palette must retain keyboard focus in its input')
  const expected = previous.selected + 1
  if (expected >= current.results.length || current.selected !== expected) throw new Error(`Palette result order: expected ${expected}, received ${current.selected}`)
  const focused = tree.nodes.filter((node) => node.focused)
  const selectedName = current.results[current.selected]
  const inputFocused = focused.some((node) => ['Edit', 'ComboBox', 'AXTextField', 'AXComboBox'].includes(node.role) && node.name === current.inputName)
  const listbox = current.listId && tree.nodes.find((node) => node.role === 'List' && node.AutomationId === current.listId)
  // Chromium exposes the active descendant as platform focus while DOM focus stays in the input (#1560).
  const descendantFocused = listbox && current.activeDescendantId && focused.some((node) => node.role === 'ListItem' &&
    node.AutomationId === current.activeDescendantId && node.name === selectedName && node.selected && node.id.startsWith(`${listbox.id}/`))
  if (!inputFocused && !descendantFocused) {
    throw new Error('Platform accessibility tree does not expose focus on the palette input or its selected active descendant')
  }
  if (!tree.nodes.some((node) => node.name === selectedName && (node.selected || node.focused))) {
    throw new Error(`Platform accessibility tree does not expose selected palette result: ${selectedName}`)
  }
}

export function corruptSignature(signature) {
  const lines = Buffer.from(signature, 'base64').toString('utf8').trim().split(/\r?\n/)
  if (lines.length !== 4) throw new Error('Expected the Tauri signer minisign envelope')
  const signed = Buffer.from(lines[1], 'base64')
  if (signed.length !== 74) throw new Error('Expected the Tauri signer signature length')
  signed[10] ^= 1
  lines[1] = signed.toString('base64')
  return Buffer.from(`${lines.join('\n')}\n`).toString('base64')
}

export function assertCookieEvidence(cookies, authenticated) {
  for (const name of ['auth_token', 'refresh_token']) {
    const cookie = cookies.find((entry) => entry.startsWith(`${name}=`))
    if (!cookie || !/;\s*HttpOnly(?:;|$)/i.test(cookie) || !/;\s*Secure(?:;|$)/i.test(cookie) || !/;\s*SameSite=Strict(?:;|$)/i.test(cookie)) {
      throw new Error(`Email BFF must set a secure httpOnly strict ${name} cookie`)
    }
  }
  if (!authenticated) throw new Error('The installed webview did not send its BFF session cookie')
}

export function visibleWindows(platform, reply) {
  if (!Array.isArray(reply?.windows)) throw new Error(`Native reader returned no window list: ${JSON.stringify(reply)}`)
  // Tauri registers its webview windows under this class; tray and dialog windows use other classes.
  return reply.windows.filter((window) => platform === 'win32'
    ? window.visible === true && window.className === 'Tauri Window'
    : window.onscreen === true && window.layer === 0).length
}

function habitLogs(logs, habitId) {
  return logs.filter((log) => log.habitId === habitId).length
}

export function assertDoneDelivered({ logs, habitId, visible }) {
  const count = habitLogs(logs, habitId)
  if (count !== 1) throw new Error(`Done must record exactly one habit log; the API recorded ${count}`)
  if (visible !== 0) throw new Error(`Done must leave the app window hidden; ${visible} window(s) became visible`)
  return { logs: 1, windowVisible: false }
}

// Sign-in paths match apps/desktop/src-tauri/src/auth.rs is_sign_in_path.
const signInPaths = ['/login', '/auth-callback', '/onboarding']

export function assertExpiredDone({ logs, habitId, visible, signIn }) {
  const count = habitLogs(logs, habitId)
  if (count !== 0) throw new Error(`An expired-session Done must record no habit log; the API recorded ${count}`)
  if (visible < 1) throw new Error('An expired-session Done must leave the sign-in window visible')
  if (!signInPaths.includes(signIn?.route)) throw new Error(`An expired-session Done must open the sign-in page, not ${signIn?.route}`)
  return { logs: 0, windowVisible: true, route: signIn.route }
}

// WebKit gives a key that the macOS input method claimed keyCode 229 or a composition (#1560). The Astra and palette shortcut
// handlers act on the key name alone, so a claimed Escape or Command+K counts as received. cmdk ignores a claimed Down, so the
// Down step counts only an unclaimed one, and a claimed Down posts again.
export const claimedKey = (event) => event.keyCode === 229 || Boolean(event.composing)

// The probe POSTs each receipt from its keydown capture listener, so 5 s bounds one loopback request (#2369).
export const keyReceiptWindow = 5000
// On a 5 vCPU macOS runner one Down step lost 3 posts in a row (run 43456283933), so each key gets twice that: 30 s at most.
export const keyPosts = 6

// A native key post can return without reaching WebKit, so only the page's keydown receipt proves delivery (#1560). A key
// posts again only while the page has recorded no matching keydown, and a key that never arrives fails as OS delivery,
// apart from the app check that follows. After a repost, a key from an earlier post can still arrive late, so a second
// keydown fails before a toggle key (Command+K) or a second Down can mislead the app check.
export async function deliverKey({ name, post, events, matches, waitFor, now, record, log }) {
  const receipts = () => events().filter(matches)
  const before = receipts().length
  const attempts = []
  const posted = []
  record.push({ key: name, attempts })
  for (let attempt = 1; attempt <= keyPosts && receipts().length === before; attempt++) {
    const seen = events().length
    const start = now()
    const reply = await post()
    posted.push({ start, end: now() })
    const deadline = now() + keyReceiptWindow
    await waitFor(() => receipts().length > before || now() >= deadline, `${name} keydown receipt`)
    const received = receipts().length > before
    attempts.push(received ? { post: attempt, received, reply } : { post: attempt, received, reply, keys: events().slice(seen) })
    log(`Key ${name}: post ${attempt} of ${keyPosts}: ${received ? 'the page recorded the keydown in this window' : `no ${name} keydown in ${keyReceiptWindow / 1000} s`}`)
  }
  if (receipts().length === before) {
    throw new Error(`OS key delivery failed: the page received no ${name} keydown after ${keyPosts} posts ${keyReceiptWindow / 1000} s apart; ` +
      'report.json keyDelivery lists every other key the page recorded after each post')
  }
  if (attempts.length > 1) {
    // The receipt may be the first post's key, delayed by up to (receipt time - first post start). With that same delay, the
    // key of the last post, sent by its end, arrives by receipt time + (last post end - first post start); one more receipt
    // window covers its loopback POST. Six posts of at most 7.5 s (5 s window plus a 2.5 s raise) make this guard at most
    // 50 s, so one key takes at most about 100 s and five keys about 8.5 min, inside the 60 min job limit.
    const until = now() + (posted.at(-1).end - posted[0].start) + keyReceiptWindow
    await waitFor(() => receipts().length > before + 1 || now() >= until, `late ${name} keydown`)
  }
  const received = receipts().length - before
  if (received > 1) {
    throw new Error(`OS key delivery failed: the page received ${received} ${name} keydowns from ${attempts.length} post${attempts.length === 1 ? '' : 's'}; ` +
      'a key arrived after its window together with its repost')
  }
}
