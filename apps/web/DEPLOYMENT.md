# Web image deployment

> **At a glance** - `Dockerfile` builds the web workspace into a standalone Next.js image. CI authenticates its Node base pulls through GHCR; a daily workflow refreshes the official image copy. The manual release workflow builds and deploys a selected branch to staging or `main` to production.

The image lives at `ghcr.io/<owner>/orbit-web`, where `<owner>` is the lowercase owner of the repository. The release workflow tags it with the source commit SHA, then deploys the immutable digest. Render services `orbit-web-staging` and `orbit-web` must be image-backed web services configured to pull this GHCR image. Give each service a GHCR registry credential, set port `3000`, and check `/api/health`. The image runs `node server.js` as the `orbit` user. The image carries `WEB_COMMIT_SHA`; the health response includes that SHA so the workflows can verify the served build. The builder stage also inlines it as `NEXT_PUBLIC_WEB_COMMIT_SHA`, and the About screen shows its first 7 characters as the web version.

## Negotiated habit rankings

Deploy the API's `habitRanking` producer and `/api/chat/habit-ranking` paging and refresh endpoint
before releasing clients that advertise that part kind. Release the paired web and Android
renderers with shared validation and action support. Run the ranking cases in the Astra capability
evaluation against the deployed producer before activation, including calendar-month windows,
complete multi-page results, stale cursors, exact-query refresh and legacy clients without the kind.
Android text and TalkBack acceptance requires a device; hermetic web or Yoga checks do not replace it.

To stop new ranking emission, remove only `habitRanking` from carrying clients' advertised
`partKinds`. Retain its parser and both registries so historical valid answers remain readable.
Use normal web and Android rollback without changing the minimum supported version. Paging and
refresh retain the producer's `habit_ranking_query` telemetry and send no names or prompts.

## GitHub settings

In repository **Settings > Secrets and variables > Actions**, set the repository secrets `SMOKE_TEST_EMAIL` and `SMOKE_TEST_CODE`. The smoke credentials must belong to the dedicated production smoke account. Set `STAGING_SMOKE_TEST_EMAIL` and `STAGING_SMOKE_TEST_CODE` in the same Actions secret screen for a dedicated staging account whose code is seeded through the staging API `TEST_ACCOUNTS` configuration. The release refuses missing staging credentials; production credentials are not reused. In **Settings > Environments**, restrict both `production` and `staging` to deployments from `main` and leave required reviewers empty. Both environments hold their own `RENDER_API_KEY` secret. Dispatch every web release with `--ref main`; staging can still build the branch selected by the workflow input. The Android internal track uses `android-internal` so it can build its selected branch without entering the web staging environment. After both web release paths succeed and `/api/health` reports their selected commits, delete the repository secret `RENDER_API_KEY` from **Settings > Secrets and variables > Actions**. Set these repository variables:

| Variable | Purpose |
| --- | --- |
| `RENDER_WEB_STAGING_SERVICE_ID` | Render service ID for `orbit-web-staging`, used by the release workflow and planner |
| `RENDER_WEB_SERVICE_ID` | Render service ID for `orbit-web` |
| `PRODUCTION_WEB_HOST` | Production hostname, without `https://` or a path |
| `STAGING_NEXT_PUBLIC_APPLE_CLIENT_ID`, `PRODUCTION_NEXT_PUBLIC_APPLE_CLIENT_ID` | Required. The web app reads it only to show the Sign in with Apple button; the API's `AppleSignIn__WebClientId` sets the client ID that goes to Apple. By convention it holds that Services ID: `org.useorbit.app.staging.web` for staging and `org.useorbit.app.web` for production. The release stops before the build when the value is empty |
| `STAGING_NEXT_PUBLIC_GOOGLE_CLIENT_ID`, `PRODUCTION_NEXT_PUBLIC_GOOGLE_CLIENT_ID` | Public Google OAuth web client ID |
| `STAGING_NEXT_PUBLIC_VAPID_PUBLIC_KEY`, `PRODUCTION_NEXT_PUBLIC_VAPID_PUBLIC_KEY` | Public push key |
| `STAGING_NEXT_PUBLIC_EVENT_API_BASE`, `PRODUCTION_NEXT_PUBLIC_EVENT_API_BASE` | Browser reachable API origin for event streaming |
| `STAGING_NEXT_PUBLIC_SITE_URL`, `PRODUCTION_NEXT_PUBLIC_SITE_URL` | Public web origin for metadata, Google OAuth callbacks, and auth redirects; staging releases also verify `/api/health` at the staging origin |
| `STAGING_NEXT_PUBLIC_TURNSTILE_SITE_KEY`, `PRODUCTION_NEXT_PUBLIC_TURNSTILE_SITE_KEY` | Public Turnstile site key |
| `STAGING_NEXT_PUBLIC_SENTRY_DSN`, `PRODUCTION_NEXT_PUBLIC_SENTRY_DSN` | Public browser Sentry DSN |

For smoke authentication under bot protection enforcement, set `SMOKE_BOT_BYPASS` in **Settings > Environments > staging > Environment secrets** to match the staging API's `BotProtection__SmokeBypassSecret`. The staging smoke email must match the API's `SMOKE_TEST_EMAIL`. Set the same secret key with the production API's own bypass value in **Settings > Environments > production > Environment secrets**; the production post-deploy smoke needs it while production enforces Turnstile. The workflow treats the secret as optional, so an unset value adds no header. Each smoke job reads its own environment's value and adds the `X-Orbit-Smoke-Bypass` header only to the smoke origin's `/api/auth/send-code` and `/api/auth/verify-code` requests; those two BFF routes forward one bounded value to the API without returning or logging it. A passing staging smoke suite under enforcement proves the configured bypass works, and the workflow records `web-staging-smoke` on the selected commit.

These `NEXT_PUBLIC_*` values are embedded during the image build. Set server-only values such as `API_BASE`, Sentry server configuration, and auth credentials in **Render Dashboard > service > Environment**. Do not pass them as Docker build arguments. The Render services must have their own environment settings before deployment.

Keep automatic deploys disabled on both Render services; releases use explicit digest deployments.

In **Settings > Branches > main > Branch protection**, remove the retired `Post-deploy smoke (required)` check if it is listed as required. The production smoke suite now runs as the final job of the manual release workflow and fails that run when a core flow fails.


## Workflows

Both Dockerfile stages use `NODE_IMAGE`, which defaults to `public.ecr.aws/docker/library/node:22-bookworm-slim` for local builds without registry credentials. Both release builds override it with `ghcr.io/<owner>/orbit-node-base:22-bookworm-slim` after signing in to GHCR with `GITHUB_TOKEN`, and request `packages: write`. Both builds use the engine's `docker` driver, which needs no separate BuildKit image or Dockerfile frontend image.

`refresh-node-base.yml` runs daily and on dispatch. It resolves `docker.io/library/node:22-bookworm-slim` once, copies the complete index by digest to GHCR, and fails unless the copied index digest matches. It preserves every platform and attestation without changing labels or annotations. Release builds pull the authenticated GHCR copy. They contact Docker Hub only when that copy is missing. Refresh failures appear in Actions so the workflow can be rerun.

A release build restores a missing copy before it builds, and records the restore in its summary. The next refresh checks the copied index digest.

Publishing with the repository's `GITHUB_TOKEN` automatically links the new package to this repository. In **<owner> > Packages > orbit-node-base > Package settings > Manage Actions access**, confirm `orbit-ui-mobile` has **Write** access. The refresh publishes with it, and each release build pulls with it. If access is absent, add that repository with **Write** access. A successful refresh and a successful release build prove the grant. No personal token is needed. See GitHub's [workflow package access](https://docs.github.com/en/packages/learn-github-packages/configuring-a-packages-access-control-and-visibility#ensuring-workflow-access-to-your-package) documentation. GitHub's [package billing](https://docs.github.com/en/billing/concepts/product-billing/github-packages#package-downloads-by-github-actions) documentation states that downloads authenticated with `GITHUB_TOKEN` do not count against package data transfer usage, so shared runner IPs do not consume an anonymous ECR allowance.

Web releases use `release.yml` through `workflow_dispatch` from `main`. Choose `production` for `main`, or `staging` and enter the branch to release. Pass the planned full commit SHA through `sha`; staging requires it, while production defaults to the dispatch commit if it is omitted. The workflow verifies checkout identity and selected-branch ancestry, builds with the matching repository `NEXT_PUBLIC_*` variables, and pushes the image. Production refuses any other source branch. Both release adapters require successful PR Tests and Guards push or `workflow_dispatch` runs and their checks on the selected SHA before building. Pull request runs test a merge result and cannot admit a release of the feature head. Web builds require the selected environment's browser Sentry DSN and `NEXT_PUBLIC_APPLE_CLIENT_ID` variable, and Android validates `EXPO_PUBLIC_SENTRY_DSN` and `EXPO_PUBLIC_APPLE_CLIENT_ID`. Staging runs the smoke suite against the healthy selected commit and records a successful `web-staging-smoke` status on that SHA only after a pass. Immediately before staging smoke signs in, the release polls `${STAGING_NEXT_PUBLIC_EVENT_API_BASE%/}/health` for HTTP 200 and `Healthy` for up to five minutes, with bounded requests, to wake the free API instance before authentication starts. A new staging attempt first marks that context pending so an older pass cannot admit a failed retry. Production requires both that smoke status and healthy staging at the selected commit unless `force_unstaged` is enabled with a non-empty `override_reason`. Both admission steps record that reason in the run summary. Each target uses its own environment's Render API key. Each release job deploys the selected digest and waits for that deploy to reach `live` before checking `/api/health` and recording a GitHub Deployment. Production checks both the service URL and public host; staging checks the public staging URL. For `production`, the post-deploy smoke job still runs and uploads its Playwright report. Tests and Guards run automatically on pushes to `main` and on pull requests. For a branch-selected staging or internal release, dispatch `test.yml` and `guards.yml` on that branch in **Actions > PR Tests / Guards > Run workflow**, wait for both runs to succeed on the selected SHA, then rerun the release. Push and dispatch runs retain separate concurrency groups per SHA.

If `RENDER_WEB_SERVICE_ID` is absent during the first production release, the workflow pushes the image, records its digest in the job summary, and fails with the missing service ID. Create the production image-backed Render service from that digest, then set `RENDER_WEB_SERVICE_ID` in **Settings > Secrets and variables > Actions > Variables** and rerun the release. The service's existence and a successful release with a matching health commit prove the setting took effect.

Production releases require `https://<PRODUCTION_WEB_HOST>/api/health` to return the deployed SHA and healthy status for 60 s without a break, because Render can send a read to the old instance for that long after the switch. Staging requires the same of its public origin. `.github/scripts/verify-web-health.mjs` holds this check. An unreachable host, missing health route, or different SHA fails the deploy job. The smoke job runs against the public host, and the GitHub Deployment URL points there. The web proxy redirects the Render service host to the public site, so a release never smoke-tests a different host than the one people use.

The Render API request uses `POST /v1/services/{serviceId}/deploys` with `imageUrl` set to `ghcr.io/<owner>/orbit-web@sha256:...`. Each job reads the deploy ID from Render's HTTP 201 response to that request, checks that the response names the same image reference, and polls that deploy. Any other response status fails the job, because an HTTP 202 (queued) response has no body and so cannot name the deploy the release created. A refused Render request prints the HTTP status and the first 500 bytes of the response body. A later deploy that supersedes this one leaves it `canceled`. Both jobs accept Render's `live` status and fail on terminal failure statuses, `canceled` included.

## Repository transfer

The workflows push to `ghcr.io/<owner>/`, so the image paths change with the repository owner. Render keeps the old image path. It [refuses a deploy from another image repository](https://api-docs.render.com/reference/create-deploy) with HTTP 400. The release reads `imagePath` of the target service and stops with both paths when they differ.

After a transfer, do these steps before the next release:

1. Make the `orbit-web` package of the new owner public (package settings, Danger Zone, Change visibility), or give each web service a GHCR registry credential that can pull it. GitHub has no API for package visibility. A new package under an organization starts private.
2. Set the image of each service with [`PATCH /v1/services/{serviceId}`](https://api-docs.render.com/reference/update-service). Send `image.ownerId`, `image.imagePath` and `image.registryCredentialId`.
3. Do the same for the API services, and set the `GHCR_OWNER` repository variable in `orbit-api`.

The image must exist under the new path before step 2. Render fetches the image when it takes the PATCH. A private package with no credential gets HTTP 400 `unable to fetch image with provided input`, and the service keeps the old path. The build job runs beside the check, so a release that stops there still pushes the image.

## Streaming shutdown

Terraform owns the production web shutdown delay: `render_web_service.production_web` in
`orbit-api` `infra/production.tf` sets `max_shutdown_delay_seconds = 300`. Apply that resource
before the next production web release. Read back `GET /v1/services/{serviceId}` for `orbit-web`;
`serviceDetails.maxShutdownDelaySeconds` must be the number `300`. The production release
workflow checks that value before requesting a deploy and fails if the read fails or the value
is missing or different. It reports the Terraform resource to apply and never writes the setting.

The free `orbit-web-staging` service has no configurable shutdown delay. Its release job neither
sets nor checks that value, so staging cannot prove the production drain window. The
[Render shutdown contract](https://render.com/docs/deploys#graceful-shutdown) allows up to
300 seconds after SIGTERM before SIGKILL when the delay is configured.

The standalone image runs Node directly. Next.js handles SIGTERM by closing the HTTP listener,
waiting for active responses, then closing its runtime. Keep `NEXT_MANUAL_SIG_HANDLE` unset so
Next.js retains this handler. Streams that exceed the platform window can still be interrupted;
failed sends retain the original composer draft and require an explicit Retry on web and Android.
Automatic resend requires the API idempotency contract tracked by #1675.

PostHog's `/ingest` route streams through a Route Handler instead of Next.js's external
rewrite proxy. Static SDK and `/array` configuration requests use the US asset host; all
other paths use the US ingestion host. The handler strips application credentials and
hop-by-hop headers and streams the body that Node's fetch decoded, without the upstream
`content-encoding` header. Keep the SDK's `api_host` at `/ingest` and preserve trailing slashes.

Browser Sentry envelopes post to the `/monitoring` Route Handler through the SDK's `tunnel`
option, not through the `withSentryConfig` `tunnelRoute` rewrite. Next.js forwards every
request header on an external rewrite, so that rewrite sent the session cookies to Sentry. The
handler forwards an envelope only when its header names the build's `NEXT_PUBLIC_SENTRY_DSN`,
and it sends the body to that project's ingest endpoint with only a `Content-Type` header.
`isRouteHandlerPath` in `proxy.ts` passes `/monitoring` through before session resolution,
so a signed-out visitor reaches it. `SENTRY_TUNNEL_ROUTE` in `lib/public-paths.ts` keeps the
pages under `/monitoring/` public.

Do not set `tunnelRoute` again. Today `next.config.ts` has no `rewrites()`, so Next.js loads the
`tunnelRoute` rewrite in `afterFiles`, after the `/monitoring` Route Handler, and it does nothing.
If `rewrites()` later returns an object, Sentry prepends the rewrite to `beforeFiles`, ahead of
the handler. Then the rewrite sends the session cookies and the `proxy.ts` request headers to
Sentry again.

## Focused read block rollout

Deploy #1616's API contracts before shipping the client advertisement for `periodTotal`,
`periodComparison`, dated habit lists and habit history. Verify the carrying context advertises
only its paired renderers. `POST /api/chat/reads/refresh` must accept the saved signed query token
and return that query's kind, snapshot and read metadata; signed paging must retain its revision.
Historical replies without optional read metadata remain readable. No minimum client version
change is needed. Roll back the carrying client or remove new-kind advertisement to stop new
period cards. The existing lazy conversation import keeps these renderers out of Today loading.

## Astra composition rollout

Release the API composition producer and its query-bound reads before the paired web/Android
consumer. Use the existing manually dispatched `release.yml` production path from `main` and the
normal Android release workflow. Keep API flag `astra_block_first` restricted to evaluation
accounts until #26 records passing English and Portuguese composition evidence against the real
pipeline and carrying consumers. Local Vitest proves rendering and transport behavior only.
Missing or skipped assertions cannot approve activation. Disable the same API flag or negotiated
capability to roll back while preserving legacy history and approval gates. Model and quota
configuration are independent. The harness instructions remain in evals/astra/README.md under Astra capability
eval; #26 owns their implementation.
