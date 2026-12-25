# Release facts

Facts that the code does not hold.

## Release and infrastructure facts

- Each release job reads `RENDER_API_KEY` from its own GitHub environment: `production`, `staging`, and `render-operations` for the API scheduled Render jobs. Each environment deploys only from `main`.
- The Render web services have auto-deploy off.
- Service origins:
  - production web: `https://orbit-web-3qmv.onrender.com`
  - staging web: `https://orbit-web-staging-eakn.onrender.com`
  - production API: `https://api.useorbit.org`
  - staging API: `https://api-staging.useorbit.org`
  - landing staging: `https://orbit-landing-staging.onrender.com`
  - landing production: `https://useorbit.org`
- Staging stays on the Render free plan. Free web services sleep after 15 minutes. A waking staging API answers 429. All free services of the workspace share 750 hours a month, and Render suspends them when the hours end. A suspended service answers with the header `x-render-routing: suspend`. The section `Staging pinger` of `infra/staging.md` in `orbit-api` holds the hours that the pinger keeps the API awake.
- Free Postgres expires 30 days after creation, has no backups and allows one per workspace. At expiry, create a free one and reseed it.
- `apps/web/public/.well-known/assetlinks.json` lists SHA-256 `4C:00:41:28:FC:34:AE:9A:5F:4E:F0:A5:AE:6F:25:E0:D7:F7:75:BB:B5:78:3C:62:13:44:7F:8F:42:70:F2:BB` for `org.useorbit.app` and `62:AC:19:77:F5:55:4E:89:4B:09:C3:21:F6:E4:0B:C8:27:77:37:3F:0A:F8:FE:A1:F1:23:CE:67:D2:FD:59:AA` for `org.useorbit.app.staging`. Each entry must hold the Play app signing key from Play Console (App signing), never the shared upload keystore (`51:C9:EC:F1:F7:35:51:E1:1A:EF:83:9B:9B:E5:C7:76:53:5B:2E:6D:99:A9:9B:A4:59:18:03:FA:CD:4A:D8:3F`).
- Configure an external service from its current documentation, never from memory. Pick the current option over a legacy one.
- Keep the repositories public. Hosted CI is free only for public repositories, and CodeQL covers only open source code. Never commit Terraform state or a secret.

## Render and Terraform facts

- Terraform for Render lives in `orbit-api` `infra/`. State lives in S3 bucket `orbit-terraform-state-713285551626` (us-east-2). Secrets live in SSM `/orbit/<environment>/<service>/<KEY>`.
- Plan and apply from the `orbit-api` checkout with `RENDER_API_KEY=$RENDER_MCP_TOKEN`, `CLOUDFLARE_API_TOKEN` from the Keychain, the default AWS profile (`orbit-operator`) and an ignored `infra/local.tfvars` with the web image digests.
- Apply only with `-target` lists. Never run an untargeted apply.
- Never update a web service through Terraform. Provider v1.9.1 turns a digest image path into a tag on any web service update. The release workflows own the digests.
- Key project environments by their live names. Another key plans a destroy. An empty `custom_domains` must be null.
- The imported production API ignores its own env vars.
- Render does not redeploy a linked service when its env group changes. Redeploy the unchanged commit and confirm `/health`. A service created before its env group is linked needs a redeploy.
- The Hobby workspace allows two environments for each project and keeps no HTTP request logs. No API exposes a deploy hook URL. The trigger-deploy API can answer 202 with no body.
- The Render MCP creates services, triggers deploys, edits environment variables and reads logs, metrics and read-only SQL. It cannot delete anything or change other settings.
- Service ids:
  - production API `srv-d6tc2isr85hc739bf75g`
  - production Postgres `dpg-dasotg8473hc739a5gpg-a`
  - production API env group `evg-dasotr7pn0mc739cm050`
  - staging API `srv-dasotg8473hc739a5gjg`
  - staging web `srv-dass1t0jo6nc73d5s340`
  - staging Postgres `dpg-dbes71vavr4c73bv8bt0-a`
- Both Postgres allow lists hold only the operator Mac. Run read-only SQL through local `psql`.
- The staging reseed workflow opens the allow list to the runner address only and restores it after each step. The `orbit-staging-reseed` AWS role trusts only the `render-operations` environment of `orbit-api`.
- Staging billing runs on Stripe test mode. Ids and secrets live in SSM `/orbit/staging/api/Stripe__*`.
- AWS SES has production access (50,000 sends a day, us-east-2). CloudWatch has only account-level SES metrics. Time one isolated simulator send to attribute a send.
- `useorbit.org` DNS is on Cloudflare (zone `3f80ecc2735314886702b6643b15d150`) and has DNSSEC. Its DS record sits at Spaceship. Never add a DS record for a zone that is not the delegated, signed zone.
- The Keychain token `orbit-cloudflare-api-token` is an Account API Token on account `29945c90bc934c629c8e5a11cbfd146b` with Workers Admin. Verify it at `/accounts/<id>/tokens/verify`. It cannot read Workers Observability, so read the `orbit-staging-pinger` invocations in the dashboard.

## Secrets and accounts

- Never read a live secret into the transcript. Pipe it from its source (an environment variable, the Keychain or SSM) into its destination, such as `gh secret set` on stdin.
- Do not use a secret that exists only in a dashboard with no API.
- The owner stores a secret that only a browser can create in the macOS Keychain. Read it with `security find-generic-password -s <service> -w` and never print it. The services are `orbit-cloudflare-api-token`, `orbit-cloudflare-read-only-api-token` and `orbit-stripe-test-secret-key`.
- Read a staging test sign-in code from `/orbit/staging/api/TEST_ACCOUNTS` in SSM. Never print it.
- Never request a production sign-in code for the owner's own account. The owner solves CAPTCHAs and reads emailed codes.
- Never advise a key rotation because a key showed in a redacted log or a worker report.
- Do not sign in to staging web through Google in Chrome. Do not sign in to a third-party dashboard through an OAuth grant.
- Never retry a call that the permission classifier refused. Name it in one line so the owner can allow it, and keep working.
- Sentry organization `orbit-ai-habit-tracker`, region `https://us.sentry.io`. Read it through the Sentry MCP.
- The Azure CLI is signed in to the Orbit directory. For company facts read the brain note `2 Areas/10-19 Orbit Business/13 Legal & LTDA/Orbit legal entity.md`, then `CARTAO CNPJ.pdf` in Drive.

## Packages and Play

- Staging and production install side by side.
  - The `internal` track builds `org.useorbit.app.staging` ("Orbit Staging"). It is its own Play app with the same testers, and it calls the staging API.
  - The `production` track builds `org.useorbit.app` and calls the production API. The app is on it since 2026-12-22. The `open` track is from before the launch, and the workflow refuses it.
- The Firebase config for both packages is the `GOOGLE_SERVICES_JSON` secret of the `android-internal` environment. The other tracks use the repository secret.
- Orbit Staging has its own app signing key. SHA-256: `62:AC:19:77:F5:55:4E:89:4B:09:C3:21:F6:E4:0B:C8:27:77:37:3F:0A:F8:FE:A1:F1:23:CE:67:D2:FD:59:AA`. Each App Link host in its manifest needs that key in `assetlinks.json`.
- A binary never moves between tracks, because its API base is fixed when the build runs.
- Play numbers `versionCode` once for each package across every track. The workflow derives each new code from the last run across tracks.
- Play validates every active track. An old internal build blocks an upload on another track, so replace it first.
- A tester gets the highest `versionCode` across tracks.
- A successful upload does not say when Play makes the build available to testers. Play reviews a new app only with its first closed, open or production release.
- Each successful upload records an Android GitHub Deployment with the commit, version and `versionCode`. The release script reads the newest record, because a failure after submission does not undo a Play upload.
- A new default listing language needs a translation of every subscription. The Orbit Staging listing needs tablet screenshots.
- Copy a data safety form through "Exportar para .csv" and "Importar de arquivo CSV". A data safety change waits until the build it describes is live.
- The public Play developer name is TL SOFTWARE ENGINEERING LTDA.
- Before you retry an upload that failed, check all recent release runs, deployment records and the Play history of package `org.useorbit.app`. Current tracks alone do not prove that a code never reached Play. Unknown history is a stop.

## Sentry source map upload

- The upload stays fatal. The message `organization not found` does not show a bad token, a wrong slug or an outage. Do not rotate a credential or change the target because of it.
- The target is organization `orbit-ai-habit-tracker`, project `orbit-mobile`, on `https://sentry.io`.
- An auth token for an organization embeds that organization and a URL. In native CLI 3.8.0, the embedded values win over the Expo configuration and over `SENTRY_ORG`. See `src/config.rs` and `src/utils/auth_token/org_auth_token.rs` in the `getsentry/sentry-cli` repository at tag 3.8.0.
- A native environment override applies only to a token that embeds no organization. So a change of Expo configuration or `SENTRY_ORG` cannot move a token that embeds an old organization. A human administrator must replace the `SENTRY_AUTH_TOKEN` repository secret with a token that Sentry issued for the configured organization. Never send that token through chat, a ticket or a dispatch input.
- Read access to the target uses these GET routes, in this order:
  1. `https://sentry.io/api/0/`
  2. `https://sentry.io/api/0/organizations/orbit-ai-habit-tracker/chunk-upload/`
  3. `https://sentry.io/api/0/projects/orbit-ai-habit-tracker/orbit-mobile/releases/?per_page=1`
- A pass on these routes proves read access only. It does not prove upload permission.

## Device repro recipe

- Build a universal APK from the `android-release-aab` artifact of the release run: `bundletool build-apks --mode=universal` with a local key. Install it.
- Approve the App Link: `adb shell pm set-app-links --package org.useorbit.app STATE_APPROVED app.useorbit.org`.
- Skip the first run of Chrome. Write `_ --disable-fre --no-default-browser-check --no-first-run` to `/data/local/tmp/chrome-command-line`, then run `adb shell am set-debug-app --persistent com.android.chrome`.
- To deliver a Google redirect with no password, read `state` from the Custom Tab over `adb forward tcp:9333 localabstract:chrome_devtools_remote`. Inject a link to `https://app.useorbit.org/auth-callback?state=<state>&code=<fake>` through DevTools. Tap the link.
- A device bug repro may boot a separate throwaway AVD. Never use the owner's `Orbit_Pixel_9_API_35`, never sign in as the owner, and delete the AVD after the proof.

## Instrumented local build

Temporary `[DEBUG-xxxx]` `console.warn` lines reach logcat as `ReactNativeJS`. Build in a scratch worktree only.

- Run `node scripts/set-app-version.js <version> <code>` first. The committed version is below `MinSupportedVersion`.
- Write a placeholder `google-services.json` with `node -e` and `fs.writeFileSync`. The `permissions.deny` rule on that name also refuses the Write tool and shell redirects.
- Set the release `EXPO_PUBLIC_*` values and the shipped public Google client id.
- Set `usesCleartextTraffic: true` under `expo-build-properties` for a local mock at `http://10.0.2.2:5186`.
- Set `ORBIT_APP_VARIANT=staging` for Orbit Staging.
- Use a new `TMPDIR` for each build. Metro reuses an older `EXPO_PUBLIC_*` value.
