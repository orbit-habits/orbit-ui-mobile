# Installed desktop acceptance

This harness runs the installed Windows and macOS shells against one hermetic web build.

`desktop-acceptance.yml` owns installed-shell acceptance on disposable GitHub macOS and Windows
VMs. Its CLI is `node tools/desktop-bench/acceptance.mjs --output <absolute-directory-outside-repository>`.
The CLI requires the GitHub Actions environment and never runs as part of local verification.
It uses the hermetic web build, process host, fixture producer, mock request handler
and proxy. The release build uses the same staging prepare and package commands as
`desktop-release.yml`, with no optional Cargo features and no deployed credentials.
Exit code 0 means a pass, 1 means an acceptance failure and 2 means invalid input.
`--help` lists the optional push and signing variables.

## CI jobs

| job | when it runs | what it runs |
|---|---|---|
| `installed (windows-latest)` | a push to `main` that changes its inputs, or a dispatch | three platform-gated producer test files, the desktop tests, `cargo test --locked`, an x86 package build and the acceptance |
| `installed (macos-latest, Developer ID)` | a push to `main` that changes its inputs, or a dispatch, through `desktop-staging` | a signed build and the acceptance |
| `producers (macos-latest)` | a push to `main` that changes its inputs, or a dispatch | every `test-*.ts` file |

The Windows job skips when a pass exists for the same inputs, except on a dispatch.
The `Packages, factory and tools` job of `suites.yml` runs the `test-*.ts` files on Linux through `tools/test-tools.mjs`, where platform-gated cases skip.

## What a run does

The job generates an ephemeral root certificate and Tauri key. It maps the shell's exact web and
update hosts to loopback, trusts the root in the VM's system store, and checks DNS before launching.

macOS installs from the mounted DMG into the Applications directory. Windows runs the built NSIS
installer with its silent flag and explicit install directory. Only that installed executable is
launched. The run then checks these behaviors:

- Email sign-in through the real BFF sets both protected cookies and makes an authenticated request.
- The main views expose accessible native trees, take native keys and quit cleanly.
- On Windows, the window bar passes in light and dark mode, and each window action works.
- The updater refuses a corrupted signature and downloads a signed newer version. It does not install it.
- The Done action of a real WNS or APNs notification logs once, or opens sign-in after session expiry.

On Windows, the shell starts with a standard-user token at Medium integrity. A client with the same
token makes the Done click through the shell's COM activator. A hosted runner does not exercise the
path from the toast button to that activator. Only a click by a standard user on real Windows does.

`acceptance.mjs` removes `MACOS_DEVELOPER_ID_CERTIFICATE_BASE64`,
`MACOS_DEVELOPER_ID_CERTIFICATE_PASSWORD`, `MACOS_PROVISIONING_PROFILE_BASE64` and
`MACOS_SIGNING_IDENTITY` from `process.env` first. Only the bundle step receives them, as Tauri's
`APPLE_*` variables. Part of the set fails the job. Notarization is not part of acceptance, because
the runner installs the app locally. `report.json` `signing` keeps the public identity or the reason
for an unsigned build.

## What the report holds

The job uploads `report.json`, the update manifest and its signature, the screen recording, the logs,
the native trees under `trees/` and, on Windows, the `window-*.png` captures.

| `report.json` key | what it records |
|---|---|
| `passed`, `error`, `cleanupErrors` | the verdict and each failure |
| `signing`, `install` | the signing state and the installed build |
| `launchChecks`, `launchContexts` | the recording time of each phase and the context of each launch |
| `email`, `cleanQuit` | the cookie evidence and the clean quit |
| `accessibility`, `paletteFocus`, `keyDelivery` | the tree verdicts, the focus steps and each native key post |
| `windowBar` | each Windows bar reading and window state |
| `updateRequests`, `update-bad`, `update-valid` | the updater requests and results |
| `push` | the transport, the registration and the delivery evidence or skip reason |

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
An exact macOS access denial is recorded as
a skip, with Windows still required. These are structural checks; a person's spoken screen reader
pass remains separate. Reports, native trees, capture and diagnostic logs upload even on failure.
If a step before acceptance fails, the upload only warns about the missing files, so that step stays
the job's only failure.
Keys, session fixtures and build packages are excluded from the artifact paths. Cleanup stops owned
processes, restores hosts and trust, and removes the hermetic web build. Cleanup failure fails the job.

## Test

The installed acceptance regressions, including compiled AX traversal with injected API failures,
run with `node tools/test-tools.mjs --only desktop-acceptance`. This command never launches the app.
