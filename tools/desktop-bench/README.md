# Installed desktop acceptance

> **At a glance** - runs the installed Windows and macOS shells against one hermetic web build.

`desktop-acceptance.yml` owns installed-shell acceptance on disposable GitHub macOS and Windows
VMs. Its CLI is `node tools/desktop-bench/acceptance.mjs --output <absolute-directory-outside-repository>`.
The CLI requires the GitHub Actions environment and never runs as part of local verification.
It uses the hermetic web build, process host, fixture producer, mock request handler
and proxy. The release build uses the same staging prepare and package commands as
`desktop-release.yml`, with no optional Cargo features and no deployed credentials.

The Windows job builds with `--no-sign`. A push to `main` or a workflow dispatch runs
macOS in the separate `installed-signed` job. That job takes the `desktop-staging` environment with
`deployment: false`, and the Windows job takes no environment. A pull request runs the Windows job only,
and a recorded pass for the same inputs skips it. The Windows job also runs the Windows x86 package build,
`npm run test -w @orbit/desktop`, `cargo test --locked` and the three platform-gated producer test files before the
acceptance run. The macOS VM job runs no producer regression. `Checks` runs every producer test file (`test-acceptance*.ts`,
`test-child-limit.ts`) on `ubuntu-latest`, where the cases gated on `process.platform` skip.
`test-acceptance-support.ts` holds no test case: it gives `test-acceptance.ts` and
`test-acceptance-keys.ts` one inspection context on the real runner source.
`desktop-acceptance-producers.yml` runs every producer test file on `macos-latest` for each push to
`main`, beside the VM jobs. It also starts when a push changes only a producer test or a
fixture, which the VM jobs skip. Both VM jobs restore the Rust compile cache that `Desktop Build` saves on `main`. A pull request never
saves it. The signed build follows `desktop-release.yml`:

- `tauri build --no-bundle` compiles the shell without signing credentials.
- The harness writes the Developer ID provisioning profile into a signing config overlay. It requires
  that the profile names the `com.apple.application-identifier` from `Entitlements.staging.plist`.
- `tauri bundle` imports the PKCS#12 certificate, signs the app and DMG with the hardened runtime and
  `Entitlements.staging.plist`, and signs the updater archive with this run's generated key.

`acceptance.mjs` removes `MACOS_DEVELOPER_ID_CERTIFICATE_BASE64`,
`MACOS_DEVELOPER_ID_CERTIFICATE_PASSWORD`, `MACOS_PROVISIONING_PROFILE_BASE64` and
`MACOS_SIGNING_IDENTITY` from `process.env` first. Only the bundle step receives them, as Tauri's
`APPLE_*` variables. Part of the set fails the job. Notarization is not part of acceptance, because
the runner installs the app locally. `report.json` `signing` keeps the public identity or the reason
for an unsigned build.

The job generates an ephemeral root certificate and Tauri key. It maps the shell's exact web and
update hosts to loopback, trusts the root in the VM's system store, and checks DNS before launching.
The resolver is refreshed once after replacing hosts, then both names are polled without further
cache purges for up to 30 seconds. macOS failures capture the hosts tail, permissions and extended
attributes, resolver configuration, host lookup and two minutes of daemon logs before restoring
hosts. The `origin-isolation-*.log` artifacts include command failures alongside the isolation error.
On macOS a separate listener uses passwordless `sudo` to bind loopback port 443, then clears its
supplementary groups and drops to the runner's user and group before accepting connections. It
forwards the encrypted stream to the user's TLS proxy on port 3443. Binding that listener is the
443 preflight; conflicts and permission errors retain their original errno. The app, proxy and
builds run as the ordinary runner user. Cleanup closes the listener through its input pipe.
Windows binds its TLS proxy directly to port 443 with the runner's existing privileges.
The hermetic builder accepts `HERMETIC_DESKTOP_ORIGIN` for its compiled site and event origins;
ordinary layout builds keep their loopback defaults. TLS, channel validation,
origin capabilities and signature verification remain active. The proxy forwards cookies without
seeding an authenticated session. Email code requests run inside the installed webview through
the real BFF, against the mock's fixed email and code. The report requires both protected cookies
and an authenticated request. No deployed API or account is used.

macOS installs from the mounted DMG into the Applications directory. Windows runs the built NSIS
installer with its silent flag and explicit install directory. Only that installed executable is
launched. The first launch checks Hoje, Orbit, palette structure and native clean quit. On Windows it
also presses the page's theme toggle for light and then dark. The toggle writes the root mode class
that the shell reads and the canvas tokens that the page paints with, and the probe reports that canvas
as `pageCanvas`. The shell sets the window theme to that mode, which sets the WebView2 colour scheme, so
the probe gives `prefers-color-scheme` 15 seconds to follow the mode and reports it as `prefersDark`.
The runner requires `prefersDark` to match the mode in the same poll as the canvas. The `windowbar` command of `acceptance-uia.ps1` reads the window with
`acceptance-window-bar.cs`. The window has no native caption, so the reader requires the client area
to start at the top of the visible frame, no menu bar above the client area, and the `DESIGN.md`
canvas (`#FAFAFA` light, `#09090B` dark) on at least 90% of the sampled middle of the Orbit bar. The
shell keeps its native menu attached, so the reader keeps the `GetMenuBarInfo` rectangle as `menuRect`
and counts a menu bar only when part of it lies above the client area. The reader parks the pointer in
the middle of the window before a reading, so no action shows its hover fill, and crops the middle half
of the menu, minimize, maximize and close areas as `actions`. In each mode every area must be at least
60% canvas, and its pixels at least 64 levels from the canvas must span the glyph of its icon (8 CSS
pixels tall for the menu dots, wide for the minimize line, both for the maximize square and the close
cross). That fails a window painted over the maximize action, as the snap region did before it was
layered; `__fixtures__/window-bar-actions.json` keeps those areas from a light and a dark capture of
that build. Then the runner reads the four bar actions through UI Automation and uses them. The probe
presses the menu action, and the `popup` action of the reader finds the process's visible `#32768`
popup menu, reads it through `MN_GETHMENU`, presses Escape and waits until it closes. UI Automation
lists that open popup as a top-level window of the process in front of the app window, so each
window command of the reader takes the process's `Tauri Window`, never its first window. The runner
requires the popup to equal the window menu (ids, labels, enabled and checked states), to open at the
start of the menu action under the bar, and to close. Then it drags the empty bar. The bar is page
content, so the page asks the shell for the drag, and tao `handle_os_dragging` posts
`WM_NCLBUTTONDOWN` with `HTCAPTION`. The window follows the pointer only from where that move loop
finds it. Thus the `drag` action holds the pointer on the press point until `GetGUIThreadInfo` reports
`GUI_INMOVESIZE` for the window (5 seconds at most), then travels 160 pixels, and the runner requires
the window to travel exactly that far with its size and its top edge unchanged. `report.json` keeps
the wait as `windowBar.actions.drag.moveLoopWait`. The reader writes the wait as an int, so the
runner fails a value that is not a whole number of milliseconds from 0 up, with its own message: such
a value is no measure of the drag start. The runner also fails a wait above 1000 ms
(`moveLoopLimit`), because a late move loop is a bar that stays still under a moving pointer. A
pointer that left the press point in steps of 30 ms moved the window 160, 128 or 96 pixels in
recorded runs. The slowest run lost four steps, so its loop started 120 to 150 ms after the press,
and the limit keeps about seven times that for a loaded runner. Next the `systemmenu` action
right-clicks the same empty part of the bar (`mouse_event` right down and up), reads the open popup
and closes it with Escape, once with the window restored and once maximized. The runner requires the
six window commands (`SC_RESTORE`, `SC_MOVE`, `SC_SIZE`, `SC_MINIMIZE`, `SC_MAXIMIZE`, `SC_CLOSE`)
with the enabled states of that window state, the popup within 8 pixels of the pointer, and the
popup closed. `test-acceptance-readers.ts` runs the `systemmenu` action on a Windows
runner against a restored window with a native caption, where Windows itself shows the window menu. The runner presses the maximize
action twice with the pointer (the `click` action: `SetCursorPos` and `mouse_event` at the middle of the
action, where the snap region of `caption.cpp` takes the press) and requires the window to maximize and
then to restore, double clicks the bar twice, and invokes minimize and restores the window. UI
Automation Invoke would run the page button and never reach the snap region. `report.json`
`windowBar` keeps each reading and the window state after each action. The `window-light.png` and
`window-dark.png` captures of the whole window upload with the job. The Windows 11 snap layouts flyout
has no automation reading, so only a person on Windows 11 can see it. Separate
launches reject a cryptographically corrupted signature and download a correctly signed newer
version. The update package is the built acceptance installer, signed with the newer advertised
version to exercise the verifier. The job tests discovery and download verification; it does not
install that update. The channel manifest also receives a detached signature. Tauri validates the
manifest's platform signature against the downloaded bytes and signed version; its protocol does
not consume a detached manifest signature. The final native restart prompt is left unanswered. The
push phase stops that process and serves no update before it launches the shell again.

`mock.log` names every acceptance route that the shell or the BFF reached, with its status, such as
`POST /api/reminders/done 200`. The harness's own `GET /_test/` polls stay out of it.

Push credentials come only from the job environment. `acceptance.mjs` removes them from
`process.env` before any build or server starts, and the report keeps the WNS host or the token
length, never the channel or token. An unsigned macOS build, or a missing credential, is a skip with
its reason in `report.json` `push.skipped` and in a job warning. Windows registration runs without
the client secret.

Recording starts before native and web builds and continues through installed checks. macOS discovers
its actual AVFoundation screen index from ffmpeg; Windows captures the desktop with gdigrab. The job
requires capture output, a nonempty MP4 and successful full decoding. Device enumeration and capture
logs accompany the video. Setup before the recording tool is available is outside the recording.

Platform readers dump the real AX or UI Automation tree and require web content, interactive
controls, semantic roles and nonempty names. Palette arrows must retain DOM input focus and expose the
next selected result in both the DOM and platform tree. Platform focus may be on the input or its
selected active descendant inside the controlled listbox, matched by captured automation identifiers.
Every native key (the Orbit Escape, the Command+K or Ctrl+K that opens the palette, each palette Down
and the Escape that closes the palette) goes through one helper, `deliverKey` in `acceptance-contract.mjs`.
A key counts as sent when the page records a keydown with its name. The page records keydowns in
`orbit-key` events while Orbit is open, and in `palette-key` events from the Orbit close on. An Escape
or a Command+K that the input method claimed (key code 229 or a composition) still counts, because the
Orbit and palette shortcut handlers act on the key name, and the runner never posts such a key again after
the page recorded it. cmdk ignores a claimed Down, so only an unclaimed ArrowDown counts for a Down, and the
runner posts a claimed Down again under the same bound.
If the page records no keydown that counts within 5 seconds, the runner sends it again, with at most 6
posts (30 seconds) per key. A key that never arrives fails with `OS key delivery failed`, before the
runner checks the app. After a repost, a key from an earlier post can still arrive. The runner then
assumes that every key of this run has the delay of the first post, and watches until the last post's
key would arrive with that delay, plus one 5 second window. A second keydown in that time also fails
with `OS key delivery failed`. One key takes at most about 100 seconds. Thus a run report
tells a lost or doubled OS event from an app defect. `report.json` `keyDelivery` keeps every post of
every key with its native reply and, for a post with no receipt, every event of that probe kind that the
page recorded after the post. The job log prints one `Key <name>: post N of 6` line per post.
A received Down that does not move the selection still fails the focus check.
Each run also logs `Runner vCPUs: N` (the length of Node's `os.cpus()`, one entry for each logical core) and keeps
it in `report.json` `runner.cpus`, because native keys are lost more often on the 5 vCPU macOS runner class.

On macOS, the AX helper posts every key into the event stream of the installed process with
`CGEventPostToPid`, and the key window of the shell receives it as a typed key. One `keyboard` helper process posts every
key of an app process: it reads one key name per line, writes one reply line, and stays alive until the run stops it.
`CGEventPostToPid` returns no delivery result, and a one-shot helper that exits at once can end before its key arrives.
A key posted at the HID
event tap gets its target from the session routing of the window server. On hosted runners, that routing
lost whole keys while the shell was the focused application with a key window and a blinking caret.
The helper first reads the focused application from the system-wide AX element. If the installed process
is not focused, the helper requests activation and sets `AXFrontmost`, because macOS 14 lets the system
refuse an activation request. If another process keeps keyboard focus, the helper posts no key and names
that process. Each native reply names its delivery path, its activation and the focused process. If Orbit does not close after the page received the native Escape, the runner keeps
the `orbit-key` events in `report.json` `orbitKeys` and the AX tree in `trees/orbit-after-escape.json`.
The error states how many Escape keydowns the page received.
An exact macOS access denial is recorded as
a skip, with Windows still required. These are structural checks; a person's spoken screen reader
pass remains separate. Reports, native trees, capture and diagnostic logs upload even on failure.
If a step before acceptance fails, the upload only warns about the missing files, so that step stays
the job's only failure.
Keys, session fixtures and build packages are excluded from the artifact paths. Cleanup stops owned
processes, restores hosts and trust, and removes the hermetic web build. Cleanup failure fails the job.

Every capture retains the complete raw tree before validation. UIA records include automation,
class and framework identifiers, visibility, enabled and focusable state, bounds, localized type
and control/content-view membership. Non-finite rectangle components are written as JSON `null`.
Nodes explicitly outside both UIA assistive views (`IsControlElement=false` and
`IsContentElement=false`) are excluded from control validation, as defined by the
[UIA tree contract](https://learn.microsoft.com/en-us/windows/win32/winauto/uiauto-treeoverview).
Controls explicitly marked `IsOffscreen=true` are also excluded, following the
[UIA visibility property](https://learn.microsoft.com/en-us/dotnet/api/system.windows.automation.automationelement.automationelementinformation.isoffscreen).
Names and rectangle values never determine visibility. Visible disabled controls still require
their role and name. A document with no visible interactive descendants fails even if browser
chrome contains valid controls. The `installed (windows-latest)` job of `desktop-acceptance.yml`
exercises the PowerShell rectangle producer.

Probe failures retain the error message separately from the stack because a webview stack may
contain only frames. Email failures include the BFF path, HTTP status and response body, including
any error code. The mock logs receipt of both email endpoints without recording request bodies.

AX records retain supported identifiers, DOM identifiers and classes, subroles, role descriptions
and hidden state. The SDK's `AXError.h` defines `kAXErrorInvalidUIElement` (`-25202`) as an invalid
element reference. A failed read with that code discards the traversal and creates a new application
element for one complete retry. The discarded partial tree remains in `attempts`; a repeated invalid
element or any other read error fails with its role, path and node record. Failed captures preserve
their partial nodes and error in the artifact instead of passing validation.

The installed acceptance regressions, including compiled AX traversal with injected API failures,
run with `node tools/test-tools.mjs --only desktop-acceptance`. This command never launches the app.
