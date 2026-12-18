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
`npm run test -w @orbit/desktop`, `cargo test --locked` and the four platform-gated producer test files before the
acceptance run. The macOS VM job runs no producer regression. `Checks` runs every producer test file (`test-acceptance*.ts`,
`test-child-limit.ts`) on `ubuntu-latest`, where the cases gated on `process.platform` skip, and fails when
a file that imports `node:test` is not started there. `test-acceptance-support.ts` holds no test case: it
gives `test-acceptance.ts` and `test-acceptance-keys.ts` one inspection context on the real runner source.
`desktop-acceptance-producers.yml` runs each file with such a gate on `macos-latest` for each push to
`main`, beside the VM jobs. It also starts when a push changes only a producer test or a
fixture, which the VM jobs skip. `node tools/test-tools.mjs --only desktop-acceptance` fails when a
gated file is missing from that job or from the Windows job, or a gated platform has no runner. Both VM jobs restore the Rust compile cache that `Desktop Build` saves on `main`. A pull request never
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
launched. The first launch checks Hoje, Astra, palette structure and native clean quit. On Windows it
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
popup closed. `test-acceptance-readers.ts` runs the `drag` and `systemmenu` actions on a Windows
runner against a restored window with a native caption, where Windows itself runs the move loop and
shows the window menu. The runner presses the maximize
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

### Repeat reminder push

The push phase proves the desktop Done action with a real push service. The runner relaunches the
installed shell, and the probe turns on the real Perfil Notificações switch. The mock API records the
registration and lists it with the API's endpoint hash, so the switch reaches its registered state.
The runner then sends a repeat reminder to the recorded channel or device token. Its payload copies
orbit-api `ReminderSchedulerService.Repeat.cs` `RecordRepeat`, `PushNotificationService.CreateWebPushPayload`
and `ApnsPushSender.CreatePayload`, with a one-use token that the mock issues.

- Windows: the build compiles `ORBIT_DESKTOP_WNS_OBJECT_ID`, the shell creates a WNS channel, and the
  runner sends a `wns/raw` notification with a client-credentials token for `https://wns.windows.com/.default`.
  It sends that token only to an `https` `notify.windows.com` channel, as `WnsEndpointPolicy` does.
- macOS: APNs needs `com.apple.developer.aps-environment` in the installed code signature. The runner
  reads it with `codesign`, parses the plist with `plutil`, selects the sandbox or production host from
  its value, and signs an ES256 provider token. An unsigned build without the key is a skip that names
  the missing signing material. A Developer ID signed build without the key fails the job. Output that
  `plutil` cannot parse, or an unknown key value, fails the job with the raw output lengths and first
  bytes. The macos-latest image leaves `com.apple.apsd` and `com.apple.notificationcenterui.agent`
  unloaded. Then `apsctl status` answers "Connection invalid", no authorization alert shows and no APNs
  token arrives. An `open -b` start of Notification Center does not help, because launchd vends no
  service for it. Thus, before it turns on the Perfil switch, `startPushServices` in
  `acceptance-platform.mjs` loads both services through launchd, as a login does. For `com.apple.apsd`
  in the `system` domain and `com.apple.notificationcenterui.agent` in the `gui/<uid>` domain, it runs
  `launchctl enable`, then `bootstrap` only when `launchctl print` cannot find the service, then
  `kickstart`. The image also keeps one apsd device identity in `/Library/Keychains/apsd.keychain`, so
  every runner presents the same token. The courier rejects it, apsd rolls it, and the reminder push
  then arrives for "a completely unknown token" that apsd discards. Thus apsd always starts without
  that keychain: a loaded apsd is first stopped with `launchctl bootout`, then `sudo rm -f` removes the
  keychain before `bootstrap`. apsd creates a new keychain and gets a new public token from the courier.
  It waits until `apsctl status` shows `daemon status: Running` and `connection status: Yes`,
  and until the `NotificationCenter` process runs. `report.json` `pushServices` keeps the apsd status
  lines. If apsd never reaches the courier, the error keeps the last status lines instead.
  The runner allows the first authorization alert through AX. The alert leaves the screen once it is
  allowed, so `report.json` `push.authorization` records whether a search found and invoked it.

Microsoft's app notification quickstart states that app notifications are not supported for elevated
apps. The Windows App SDK makes this decision from the token integrity level only: `AppNotificationManager::IsSupported`
is false at `SECURITY_MANDATORY_HIGH_RID` or above (`dev/Common/Security.IntegrityLevel.h`). The Windows
harness runs at High integrity, because it edits the hosts file and the machine root store. A scheduled
task with `-RunLevel Limited` still gave the runner account a High token. A copy of the harness token
with only its integrity level lowered keeps the Administrators group and the admin privileges, and
WebView2 fails under it with "failed to create webview" and HRESULT `0x80010108`. Thus `windows-unelevated.ps1`
computes a standard-user token from the harness token with
[`SaferComputeTokenFromLevel`](https://learn.microsoft.com/en-us/windows/win32/api/winsafer/nf-winsafer-safercomputetokenfromlevel)
at `SAFER_LEVELID_NORMALUSER`, as `runas /trustlevel:0x20000` does. That level makes the Administrators
group deny-only and removes the admin privileges. The token then takes an explicit Medium label
(`S-1-16-8192`), and `CreateProcessAsUser` starts a PowerShell launcher with it, as Microsoft's
[low integrity guide](https://learn.microsoft.com/en-us/previous-versions/dotnet/articles/bb625960(v=msdn.10))
shows. The launcher inherits the harness desktop, so the shell stays in the runner's interactive session.
The launcher removes the proxy variables and starts the shell, which inherits the standard-user token. The shell
writes stderr to `<launch>.log` and stdout to `<launch>.stdout.log`. `Add-Type` compiles through CodeDom,
which fails at Medium integrity with "A required privilege is not held by the client". Thus the High start
mode compiles the token helper in `windows-unelevated.cs` into `OrbitIntegrity-<id>.dll` in the output
directory, and the Medium launcher only loads that library. The harness copies the script and
`windows-unelevated.cs` into the output directory. A launcher that cannot load the library writes the
error to its status file.

Before each launch, the harness grants the user SID modify access to the output directory. It also gives
the directory and every file in it an explicit, inherited Medium label with `icacls /setintegritylevel`.
Mandatory Integrity Control refuses a write from Medium to a High object, so this label lets the Medium
launcher and shell create and append to their logs and status file. `<launch>-launch.jsonl` keeps the
launcher's token, the shell's process ID and token, and its exit code. Each token record names the user,
the SID, the last SID subauthority (500 for the built-in Administrator), the integrity level, the
`TokenIsElevated` value, the state of the Administrators group (`S-1-5-32-544`: `enabled`, `denyOnly`,
`disabled` or `absent`) and the session. `TokenIsElevated` stays true for the standard-user token of the
built-in Administrator, so the real launch test asserts that the Administrators group is not `enabled`. `report.json` `launchContexts` keeps these records for the shell,
the launcher and the harness, and the output directory label. A shell at High integrity or above fails
the job. When the launcher cannot read the shell token, the launcher's token decides, because the shell
inherits it.

The first unsupported push answer in each shell process writes one stderr line, which names the native
branch: `manager=null`, or the `AppNotificationManager.Setting()` value and `PushNotificationManager.IsSupported()`.
The line also names the integrity level that the Windows App SDK reads, whether that level counts as
elevated, and `TokenIsElevated`. On macOS the line names the missing APNs entitlement. The runner gathers these
lines from every launch log into `report.json` `push.nativeUnsupported`, and copies the earlier
launches' lines into `push.log`.

The runner hides the main window through its close control. On macOS it invokes Done on the system
notification through AX. On Windows the UIA reader only finds the toast with its Done button, and the
activator client below makes the Done click. If the banner is gone, the reader opens the notification list once.
On Windows, the GitHub image turns Do not disturb on, which holds every banner back, and the
notification center lists the toast collapsed. Windows + N opens that center and moves keyboard focus
into it. The reader searches the UIA root windows, every visible top-level window of a process that
runs from the Windows directory, and the top-level ancestor of the focused UIA element. It walks the
top-level windows with `FindWindowEx`, because the `EnumWindows` reference says that function lists
only the windows of desktop apps, and the open center never appeared in an `EnumWindows` walk. Where a
title has no Done action, it expands the collapsed entries in the toast and searches again. Each
Windows reply names the `ToastNotificationManagerForUser.NotificationMode`, and `report.json`
`push.notificationMode` keeps the first one.
Each Windows reply also reads the notification history of the shell's AUMID. The Windows App SDK
keeps an unpackaged app's AUMID in the `NotificationGUID` value under
`HKCU\Software\Classes\AppUserModelId\<executable path with each backslash replaced by a dot>`.
The reader reads that history before it invokes Done, so `report.json` `push.history` keeps the last
reply of each search, and the report says whether the shell posted the toast at all.
The mock must record exactly one habit log for that habit, and the app window must stay hidden.

The second check uses another reminder and stops the shell while its notification is visible. macOS
sends that reminder before the first one, as the APNs paragraph below explains.
From the push launch on, the mock refuses the long-lived sign-in token, so the BFF refreshes it into
65 second tokens. After the shell stops, the mock also refuses the refresh token. A Done on that
notification launches the shell. On Windows the activator client makes that Done, and COM starts the
shell from its `LocalServer32` command, as it does for a click while no shell runs. The runner finds and adopts that process before it waits for the
sign-in page, so cleanup stops it on every outcome. Its first page load finds a due token, fails the
refresh and goes to sign-in, which must show in a visible window. The mock must record no habit log
for that reminder.

On macOS, usernoted starts the shell for that Done at the copy that LaunchServices finds for the bundle
identifier. The build output registers a second copy, and LaunchServices can rank it first. Thus, right
after the install, the runner reads every registered copy from the AX helper's `bundles` command. A copy
outside the repository and the output directory fails the run. The runner unregisters each present copy
in those directories with `lsregister -u` and deletes it. `sudo ditto` leaves the installed copy
unregistered, so the runner then registers it with `lsregister -f`. After that, LaunchServices must rank
`/Applications/Orbit Staging.app` first, or the run fails. `report.json` `install.launchServices` keeps
the removed copies.

Each run keeps the platform evidence that the notification readers use, also when a match fails:

- `codesign-entitlements.stdout.log` and `codesign-entitlements.stderr.log` keep the raw macOS
  `codesign -d --entitlements - --xml` output.
- `trees/notification-*.json` keeps the last reply of each notification search. On Windows, a reply
  holds the candidate windows with their source (`automation`, `system` or `focus`), the AUMID
  history and, after a match, the UIA subtree of the toast that holds Done.
  A host that shows the title without one Done action keeps its UIA subtree in `titled`.
- On Windows, `trees/notification-done-activator.json` and `trees/notification-expired-activator.json` keep each
  activator reply: the confirmed SDK header, the activator registration, the argument keys, the client token and the
  `Activate` HRESULT. `notification-*-activator.jsonl` keeps the status lines of the Medium client.
  On macOS, a reply holds the AX tree of `com.apple.notificationcenterui`, and
  `trees/notification-authorization.json` keeps the tree from the authorization alert search.
  `trees/notification-authorization-found.json` keeps the reply of the search that found the alert.
- On macOS, after the push phase, `push-apsctl-status.log` keeps the whole `apsctl status` with the
  device token bytes redacted. `report.json` `pushDiagnostics.apsdApplication` keeps the apsd block that
  lists the shell's topic. For an app alert topic that block is usernoted's, which opens with `process:`
  because it has no port name. It holds the topic category, the incoming pushes per topic and the pushes
  that apsd gave to the process. `push-unified.log` keeps the unified log of `apsd`, `usernoted`,
  `NotificationCenter`, `orbit-desktop` and the `com.apple.UserNotifications` subsystem from the start
  of the phase. Together they show whether a reminder reached the device, reached the shell, or was
  not presented.

On macOS, APNs answers HTTP 200 when it accepts a push, not when the device receives it. usernoted lists
the shell's topic as nonwaking, and APNs holds a push to a nonwaking topic until apsd next writes to the
courier. The registration's filter write is the last write before the Done click. In the hosted runs
that `#1560` names, a push sent at most 8.3 seconds after a filter write arrived in less than 0.2
seconds. A push sent 13 to 25 seconds after a filter write waited for the next write, or never arrived.
Thus the macOS phase sends the expired reminder and then the done reminder right after the main window
hides. Notification Center shows the newest notification on top, so the done reminder goes last.
Windows sends the expired reminder after the Done proof, because WNS has no such hold.

Before the send, the phase reads apsd's incoming push count for the shell's topic. After the send, it
waits up to 60 seconds for the count to rise by the number of reminders. `report.json` `push.receipt`
keeps the counts and the seconds that the pushes took. If apsd does not count each push, the phase fails
with the counts and the last arrival, before any Notification Center search.

The macOS reader presses the menu bar clock to open Notification Center only while the center is closed.
The press toggles the center, and only the open center lists its history and the Edit Widgets button.

On Windows, right after the Done invoke, `trees/notification-done-activation.json` keeps the token
integrity and elevation of `explorer`, `ShellExperienceHost`, `sihost` and the per-user
`WpnUserService`, and every running shell instance with its command line. The UIA reader reads each
token with `OrbitIntegrity` from `windows-unelevated.cs`, the same reader that the launcher uses. `report.json`
`push.activation` keeps a summary. A Done habit log that never arrives keeps a second capture in
`trees/notification-done-activation-timeout.json`, and the failure names the host levels, the
instance count and the process ID and integrity level of each shell instance. `push.log` holds the
shell's own lines: `Desktop push: notification Done activation received` when a click reaches the
running shell, and `a notification activation started a second process` when Windows started a new
instance instead.

The Windows App SDK registers the activator of the running shell with `CoRegisterClassObject` in
`AppNotificationManager::Register`. That registration has no APPID, so COM activates it as the
activator, and COM uses a running activate-as-activator registration only for an activator whose token
matches the server's token ([Activate-As-Activator activates as activator](https://learn.microsoft.com/en-us/archive/blogs/larryosterman/activate-as-activator-activates-as-activator)).
On the hosted `windows-latest` image the runner signs in as the built-in Administrator, and
`explorer`, `sihost` and `WpnUserService` run at High integrity. A UIA click on Done then makes the Medium
shell log `a notification activation started a second process`, and no habit log arrives. A
shell at the hosts' High integrity cannot take their place: `AppNotificationManager::IsSupported` is
false at High integrity and above, and `Register` then returns without a registration
(`dev/AppNotifications/AppNotificationManager.cpp` in microsoft/WindowsAppSDK). Thus a toast click
reaches the running shell only on a machine whose shell hosts run at Medium integrity, as they do for
a person who signs in under UAC.

Thus the Windows phase makes the call that Windows makes on a Done click, from a Medium client with the
shell's token. The `activate` mode of `windows-unelevated.ps1` runs at High and does these steps:

1. It confirms the `INotificationActivationCallback` IID of its COM type against `NotificationActivationCallback.h`
   in every installed Windows SDK under `Windows Kits\10\Include`.
2. It reads the activator registration that the Windows App SDK v1.7.9 writes for an unpackaged app
   (`AppNotificationUtility.cpp`): the AUMID in the `NotificationGUID` value, the CLSID in the `CustomActivator`
   value under `HKCU\Software\Classes\AppUserModelId\<AUMID>`, and the `LocalServer32` command of that CLSID. That
   command must be `"<installed shell>" ----AppNotificationActivated:`.
3. It reads the posted toast from the notification history of the AUMID and takes the `arguments` attribute of
   its one Done action. `AppNotificationButton` writes that attribute, and a click passes it unchanged.
4. It writes the call to `notification-*-activator-request.json`, which the artifacts never upload, because the
   arguments hold the one-use Done token.
5. It starts the `notify` mode with the standard-user token that the shell launch computes, with
   `SaferComputeTokenFromLevel` and a Medium label.

The `notify` mode calls `CoCreateInstance` with `CLSCTX_LOCAL_SERVER` for the CLSID. Then it calls
`Activate` with the AUMID, the Done arguments and no user input, because the Done toast has no input
field. The phase requires the client token to match the push shell's token in its SID, integrity
level, Administrators group state and session. It also requires `Activate` to return `S_OK`. The
outcome must then match macOS: exactly one Done habit log with the window hidden, and for the
stopped shell, the sign-in page in a visible window and no habit log. A failed call names the client
error or the HRESULT, the host levels and each shell instance, and `trees/notification-*-activator-failure.json`
keeps that capture.

This check has a limit. A hosted runner does not exercise the dispatch of the operating system
itself, from the toast button to the activator. A click on Done on a real Windows machine, in a
standard-user session, proves that dispatch.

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
Every native key (the Astra Escape, the Command+K or Ctrl+K that opens the palette, each palette Down
and the Escape that closes the palette) goes through one helper, `deliverKey` in `acceptance-contract.mjs`.
A key counts as sent when the page records a keydown with its name. The page records keydowns in
`astra-key` events while Astra is open, and in `palette-key` events from the Astra close on. An Escape
or a Command+K that the input method claimed (key code 229 or a composition) still counts, because the
Astra and palette shortcut handlers act on the key name, and the runner never posts such a key again after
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
that process. Each native reply names its delivery path, its activation and the focused process. If Astra does not close after the page received the native Escape, the runner keeps
the `astra-key` events in `report.json` `astraKeys` and the AX tree in `trees/astra-after-escape.json`.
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
